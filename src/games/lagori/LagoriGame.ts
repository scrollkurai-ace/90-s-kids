import { analytics, type AnalyticsRingBuffer } from '../../engine/analytics';
import { JuiceManager } from '../../engine/juice';
import { clamp, dist, sub } from '../../engine/math';
import type { IAudioEngine, IStorageService, Vec2 } from '../../engine/types';
import type { GameLaunchContext, MountedGameSession } from '../gameRegistry';
import {
  LagoriOverlay,
  type ILagoriOverlay,
  type LagoriOverlayCallbacks,
} from './LagoriOverlay';
import { LagoriRenderer } from './LagoriRenderer';
import {
  buildLagoriSnapshot,
  computeThrowVelocity,
  createLagoriState,
  launchThrowBall,
  nudgeRunnerTarget,
  predictThrowPreview,
  setRunnerMoveTarget,
  stepLagoriSimulation,
} from './rules';
import {
  LAGORI_HEIGHT,
  LAGORI_WIDTH,
  TOWER_CENTER,
  type LagoriAimState,
  type LagoriSimEvent,
  type LagoriSnapshot,
  type LagoriState,
} from './types';

export interface LagoriGameOptions {
  overlayFactory?: (
    root: HTMLElement,
    callbacks: LagoriOverlayCallbacks,
    audio: IAudioEngine,
    storage: IStorageService,
    analyticsClient: AnalyticsRingBuffer,
  ) => ILagoriOverlay;
  seed?: number;
}

export class LagoriGame implements MountedGameSession {
  private readonly context: GameLaunchContext;
  private readonly audio: IAudioEngine;
  private readonly storage: IStorageService;
  private readonly juice: JuiceManager;
  private readonly analyticsClient: AnalyticsRingBuffer;
  private readonly exitHandler: () => void;

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: LagoriRenderer;
  private readonly overlay: ILagoriOverlay;

  private state: LagoriState;
  private aimState: LagoriAimState | null = null;
  private runPersisted = false;
  private lastReportedWave = 0;
  private hintSeenOnLaunch = false;
  private firstInteractionRecorded = false;

  private activePointerId: number | null = null;
  private pointerMode: 'none' | 'sling' | 'drag-runner' = 'none';
  private dragOrigin: Vec2 = { x: 0, y: 0 };
  private dragCurrent: Vec2 = { x: 0, y: 0 };
  private lastDragPos: Vec2 = { x: 0, y: 0 };
  private downTimeMs = 0;
  private totalDragDist = 0;
  private hasStartedDragMove = false;
  private dragGain = 1.0;

  private rafId = 0;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private destroyed = false;

  private readonly handlePointerDown = (e: PointerEvent): void => {
    if (this.destroyed) return;
    if (this.activePointerId !== null) return;
    if (e.isPrimary === false) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;

    const pos = this.toVirtualCoords(e);
    if (!pos) return;

    this.audio.unlock();
    this.activePointerId = e.pointerId;
    this.dragOrigin = pos;
    this.dragCurrent = pos;
    this.lastDragPos = pos;
    this.downTimeMs = performance.now();
    this.totalDragDist = 0;
    this.capturePointer(e.pointerId);

    if (this.state.phase === 'smash-aim') {
      this.pointerMode = 'sling';
      this.updateSlingAim(pos);
    } else if (this.state.phase === 'restack') {
      this.pointerMode = 'drag-runner';
      this.state.restackHintTimer = 0;
      this.markControlHintSeen();
      this.hasStartedDragMove = false;
      const nearRunner = dist(pos, this.state.runner.pos) <= 48;
      this.dragGain = nearRunner ? 1.0 : 1.22;
    } else {
      this.pointerMode = 'none';
    }
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (this.destroyed || e.pointerId !== this.activePointerId) return;
    const pos = this.toVirtualCoords(e);
    if (!pos) return;

    if (this.pointerMode === 'sling' && this.state.phase === 'smash-aim') {
      this.dragCurrent = pos;
      this.updateSlingAim(pos);
      return;
    }

    if (this.pointerMode === 'drag-runner' && this.state.phase === 'restack') {
      const delta = sub(pos, this.lastDragPos);
      this.lastDragPos = pos;
      this.totalDragDist += Math.hypot(delta.x, delta.y);
      if (!this.hasStartedDragMove && this.totalDragDist > 3) {
        this.hasStartedDragMove = true;
        this.state.runner.targetPos = {
          x: this.state.runner.pos.x,
          y: this.state.runner.pos.y,
        };
      }
      if (this.hasStartedDragMove) {
        nudgeRunnerTarget(this.state, {
          x: delta.x * this.dragGain,
          y: delta.y * this.dragGain,
        });
      }
    } else if (this.pointerMode === 'none' && this.state.phase === 'restack') {
      // Transition seamlessly if finger was pressed just as shatter-pause ended
      this.pointerMode = 'drag-runner';
      this.state.restackHintTimer = 0;
      this.markControlHintSeen();
      this.hasStartedDragMove = false;
      this.lastDragPos = pos;
      this.dragGain = 1.15;
    }
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (this.destroyed) return;
    if (e.pointerId !== this.activePointerId) return;
    this.releasePointer(e.pointerId);

    const pos = this.toVirtualCoords(e) ?? this.dragCurrent;
    const elapsedMs = performance.now() - this.downTimeMs;

    if (this.pointerMode === 'sling' && this.state.phase === 'smash-aim') {
      this.updateSlingAim(pos);
      const aim = this.aimState;
      this.aimState = null;
      this.resetPointerState();
      if (aim && !aim.isCancelled && aim.power > 0) {
        const events = launchThrowBall(this.state, aim.velocity);
        if (events.length > 0) {
          this.markControlHintSeen();
        }
        this.processSimEvents(events);
        this.syncHud();
      }
      return;
    }

    if (this.pointerMode === 'drag-runner' && this.state.phase === 'restack') {
      if (!this.hasStartedDragMove && this.totalDragDist <= 10 && elapsedMs <= 380) {
        setRunnerMoveTarget(this.state, pos);
      }
      this.resetPointerState();
      return;
    }

    this.resetPointerState();
  };

  private readonly handlePointerCancel = (e: PointerEvent): void => {
    if (this.destroyed) return;
    if (e.pointerId !== this.activePointerId) return;
    this.releasePointer(e.pointerId);
    this.aimState = null;
    this.resetPointerState();
  };

  constructor(context: GameLaunchContext, options?: LagoriGameOptions) {
    this.context = context;
    this.audio = context.audio;
    this.storage = context.storage;
    this.juice = context.juice ?? new JuiceManager();
    this.analyticsClient = context.analytics ?? analytics;
    this.exitHandler = context.onExitToMap ?? context.onExitToHub;

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'goli-canvas';
    this.canvas.setAttribute('data-testid', 'game-canvas');
    if (this.canvas.style) {
      this.canvas.style.touchAction = 'none';
    }
    this.context.container.appendChild(this.canvas);

    this.renderer = new LagoriRenderer(this.canvas);
    const overlayCallbacks: LagoriOverlayCallbacks = {
      onBackToMap: () => this.handleExitToMap(),
      onRestart: () => this.restartRun(),
      onToggleMute: () => this.handleToggleMute(),
    };
    this.overlay = options?.overlayFactory
      ? options.overlayFactory(
          this.context.container,
          overlayCallbacks,
          this.audio,
          this.storage,
          this.analyticsClient,
        )
      : new LagoriOverlay(
          this.context.container,
          overlayCallbacks,
          this.audio,
          this.storage,
          this.analyticsClient,
        );

    this.state = createLagoriState(options?.seed ?? (Date.now() ^ 0x9e3779b9));
    this.syncHintStateFromStorage();
    this.juice.reset();
    this.syncHud();

    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointercancel', this.handlePointerCancel);

    this.analyticsClient.trackEvent('game_started', {
      gameId: 'lagori',
      mode: 'arcade',
    });

    this.lastFrameMs =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.renderFrame({ x: 0, y: 0 });
    this.scheduleNextFrame();
  }

  private renderFrame(shakeOffset: Vec2): void {
    this.renderer.render({
      state: this.state,
      aim: this.aimState,
      dragOrigin: this.pointerMode === 'sling' ? this.dragOrigin : null,
      dragCurrent: this.pointerMode === 'sling' ? this.dragCurrent : null,
      juice: this.juice,
      shakeOffset,
      elapsedSec: this.elapsedSec,
      showSmashHint: this.shouldShowControlHint(),
      showRestackHint:
        !this.hintSeenOnLaunch &&
        this.state.wave === 1 &&
        this.state.restackHintTimer > 0,
    });
  }

  private syncHintStateFromStorage(): void {
    const save = this.storage.load();
    const seen = Boolean(save.seenGameHints?.includes('lagori'));
    this.hintSeenOnLaunch = seen;
    this.firstInteractionRecorded = seen;
    if (seen) {
      this.state.smashHintTimer = 0;
      this.state.restackHintTimer = 0;
    }
  }

  private markControlHintSeen(): void {
    if (this.firstInteractionRecorded) return;
    this.firstInteractionRecorded = true;
    this.state.smashHintTimer = 0;
    this.storage.markGameHintSeen?.('lagori');
  }

  public shouldShowControlHint(): boolean {
    if (this.firstInteractionRecorded) return false;
    if (this.storage.load().seenGameHints?.includes('lagori')) {
      this.firstInteractionRecorded = true;
      return false;
    }
    return this.state.phase === 'smash-aim' && !this.aimState?.isDragging;
  }

  private restartRun(): void {
    this.flushMidRunRecordIfNeeded();
    this.juice.reset();
    this.overlay.hidePostMatch();
    this.aimState = null;
    this.resetPointerState();
    this.runPersisted = false;
    this.lastReportedWave = 0;
    this.state = createLagoriState((Date.now() ^ (Math.random() * 0xffff)) >>> 0);
    this.syncHintStateFromStorage();
    this.syncHud();
  }

  private handleExitToMap(): void {
    this.flushMidRunRecordIfNeeded();
    this.exitHandler();
  }

  private flushMidRunRecordIfNeeded(): void {
    if (this.runPersisted) return;
    if (
      this.state.score > 0 ||
      this.state.wavesCleared > 0 ||
      this.state.coinsEarned > 0
    ) {
      this.storage.recordLagoriRun(
        this.state.bestWaveReached,
        this.state.score,
        this.state.coinsEarned,
      );
      this.runPersisted = true;
    }
  }

  private handleToggleMute(): void {
    const nextMuted = !this.audio.isMuted();
    this.audio.setMuted(nextMuted);
    this.storage.setMuted(nextMuted);
    if (!nextMuted) {
      this.audio.unlock();
      this.audio.playUiTap();
    }
    this.syncHud();
  }

  private updateSlingAim(pos: Vec2): void {
    const pullVec = sub(this.dragOrigin, pos);
    const { velocity, power, isCancelled } = computeThrowVelocity(pullVec);
    if (isCancelled) {
      this.aimState = {
        isDragging: true,
        isCancelled: true,
        power: 0,
        velocity: { x: 0, y: 0 },
        previewPoints: [],
        willHitTower: false,
      };
      return;
    }

    const preview = predictThrowPreview(this.state, velocity);
    this.aimState = {
      isDragging: true,
      isCancelled: false,
      power,
      velocity,
      previewPoints: preview.previewPoints,
      willHitTower: preview.willHitTower,
    };
  }

  private scheduleNextFrame(): void {
    if (this.destroyed) return;
    if (typeof requestAnimationFrame === 'function') {
      this.rafId = requestAnimationFrame((nowMs) => this.tick(nowMs));
    }
  }

  private tick(nowMs: number): void {
    if (this.destroyed) return;

    const realDtMs = clamp(nowMs - this.lastFrameMs, 0, 64);
    this.lastFrameMs = nowMs;
    this.elapsedSec += realDtMs / 1000;

    const juiceStep = this.juice.update(realDtMs);

    if (juiceStep.simDt > 0 && this.state.phase !== 'game-over') {
      // Sub-step simulation at <= 1/60s for crisp hit/dodge precision
      let remaining = juiceStep.simDt;
      while (remaining > 1e-5) {
        const dt = Math.min(remaining, 1 / 60);
        const events = stepLagoriSimulation(this.state, dt);
        this.processSimEvents(events);
        if (this.destroyed) return;
        remaining -= dt;
        if (events.some((ev) => ev.type === 'game-over')) {
          break;
        }
      }
      this.syncHud();
    }

    if (this.destroyed) return;
    this.renderFrame(juiceStep.shakeOffset);

    this.scheduleNextFrame();
  }

  private processSimEvents(events: LagoriSimEvent[]): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      switch (ev.type) {
        case 'throw-launched':
          this.audio.playFlickLaunch(ev.power);
          this.juice.spawnChalkBurst(ev.pos, 8, '#fff3d6');
          break;

        case 'tower-shattered':
          this.audio.playStoneShatter();
          this.juice.triggerShake(8, ev.dir);
          this.juice.triggerHitStop(55);
          this.juice.spawnChalkBurst(ev.pos, 22, '#e5c9a8');
          this.juice.spawnChalkBurst({ x: ev.pos.x, y: ev.pos.y + 4 }, 14, '#c47c5a');
          this.juice.spawnSparkBurst(ev.pos, '#ffd447', 16);
          this.juice.spawnPopup(ev.pos, 'SHATTER! +150', '#ffd447');
          break;

        case 'throw-missed':
          if (ev.heartLost) {
            this.audio.playScratchFoul();
            this.juice.triggerShake(6);
            this.juice.spawnChalkBurst(ev.pos, 14, '#ff5a5f');
            this.juice.spawnPopup(ev.pos, 'OUT! -1 ♥', '#ff5a5f');
          } else {
            this.juice.spawnChalkBurst(ev.pos, 8, '#fff3d6');
            this.juice.spawnPopup(
              { x: TOWER_CENTER.x, y: TOWER_CENTER.y - 42 },
              `MISS! ${ev.throwsLeft} LEFT`,
              '#f5b971',
            );
          }
          break;

        case 'stone-picked':
          this.audio.playUiTap();
          this.juice.spawnChalkBurst(ev.pos, 6, '#ffe2a6');
          break;

        case 'stone-stacked':
          this.audio.playStoneStack(ev.stepIndex);
          this.juice.spawnChalkBurst(ev.pos, 12, '#38b764');
          this.juice.spawnPopup(ev.pos, `${ev.stackedCount}/7 +${ev.points}`, '#38b764');
          break;

        case 'defender-throw':
          this.audio.playWhoosh();
          this.juice.spawnChalkBurst(ev.pos, 5, '#ff5a5f');
          break;

        case 'close-call':
          this.juice.spawnSparkBurst(ev.pos, '#56f2ff', 10);
          this.juice.spawnPopup(ev.pos, `+${ev.bonus} CLOSE CALL!`, '#56f2ff');
          break;

        case 'runner-hit':
          this.audio.playScratchFoul();
          this.juice.triggerShake(7.5);
          this.juice.spawnChalkBurst(ev.pos, 16, '#ff5a5f');
          this.juice.spawnPopup(ev.pos, 'HIT! -1 ♥', '#ff5a5f');
          break;

        case 'wave-clear':
          this.juice.triggerSlowMo(0.35, 650);
          this.juice.spawnSparkBurst(TOWER_CENTER, '#ffd447', 26);
          this.juice.spawnPopup(TOWER_CENTER, 'LAGORI!', '#ffd447');
          this.juice.spawnPopup(
            { x: TOWER_CENTER.x, y: TOWER_CENTER.y + 24 },
            `+${ev.waveCoins} COINS`,
            '#38b764',
          );
          this.audio.playVictoryFanfare();
          if (this.lastReportedWave < ev.clearedWave) {
            this.lastReportedWave = ev.clearedWave;
            this.context.onRoundComplete?.('lagori');
          }
          break;

        case 'game-over':
          this.finishRun();
          break;
      }
    }
  }

  private finishRun(): void {
    this.aimState = null;
    this.resetPointerState();
    this.audio.playDefeatTone();

    const snapshot = buildLagoriSnapshot(this.state);
    const updatedSave = this.storage.recordLagoriRun(
      snapshot.bestWaveReached,
      snapshot.score,
      snapshot.coinsEarned,
    );
    this.runPersisted = true;

    this.analyticsClient.trackEvent('game_run_ended', {
      gameId: 'lagori',
      score: snapshot.score,
      wave: snapshot.bestWaveReached,
      bestScore: updatedSave.lagoriBestScore,
      won: snapshot.wavesCleared > 0,
    });

    if (this.lastReportedWave < this.state.wave) {
      this.lastReportedWave = this.state.wave;
      this.context.onRoundComplete?.('lagori');
    }

    if (this.destroyed) return;
    this.syncHud();
    this.overlay.showPostMatch(snapshot);
  }

  private syncHud(): void {
    this.overlay.updateHud(buildLagoriSnapshot(this.state), this.audio.isMuted());
  }

  public getState(): LagoriState {
    return this.state;
  }

  public getSnapshot(): LagoriSnapshot {
    return buildLagoriSnapshot(this.state);
  }

  private toVirtualCoords(e: PointerEvent): Vec2 | null {
    if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (
      !Number.isFinite(rect.left) ||
      !Number.isFinite(rect.top) ||
      !Number.isFinite(rect.width) ||
      !Number.isFinite(rect.height) ||
      rect.width <= 0 ||
      rect.height <= 0
    ) {
      return null;
    }
    const x = ((e.clientX - rect.left) * LAGORI_WIDTH) / rect.width;
    const y = ((e.clientY - rect.top) * LAGORI_HEIGHT) / rect.height;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
  }

  private capturePointer(pointerId: number): void {
    try {
      this.canvas.setPointerCapture?.(pointerId);
    } catch {
      // Ignore synthetic events
    }
  }

  private releasePointer(pointerId: number): void {
    try {
      if (this.canvas.hasPointerCapture?.(pointerId)) {
        this.canvas.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore synthetic events
    }
  }

  private resetPointerState(): void {
    this.activePointerId = null;
    this.pointerMode = 'none';
    this.totalDragDist = 0;
    this.hasStartedDragMove = false;
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.activePointerId !== null) {
      this.releasePointer(this.activePointerId);
    }
    this.aimState = null;
    this.resetPointerState();
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
    this.renderer.destroy();
    this.overlay.destroy();
    this.juice.reset();
    this.canvas.remove();
  }
}
