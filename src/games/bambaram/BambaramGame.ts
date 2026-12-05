import { analytics, type AnalyticsRingBuffer } from '../../engine/analytics';
import { JuiceManager } from '../../engine/juice';
import { clamp, dist, normalize, sub } from '../../engine/math';
import {
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
  type IAudioEngine,
  type IStorageService,
  type Vec2,
} from '../../engine/types';
import type { GameLaunchContext, MountedGameSession } from '../gameRegistry';
import {
  createBambaramOverlays,
  type BambaramOverlayFactory,
  type IBambaramOverlays,
} from './BambaramOverlays';
import { BambaramRenderer } from './renderer';
import {
  advanceNextWave,
  computeWhipTension,
  createBambaramState,
  getBambaramSnapshot,
  launchPlayerTop,
  stepBambaram,
  triggerNailBash,
} from './rules';
import {
  ARENA_CENTER,
  MAX_WHIP_PULL,
  MIN_WHIP_PULL,
  SWEET_SPOT_MAX,
  SWEET_SPOT_MIN,
  type BambaramEvent,
  type BambaramState,
  type WhipLaunchState,
} from './types';

export interface BambaramGameOptions {
  context: GameLaunchContext;
  overlayFactory?: BambaramOverlayFactory;
}

export class BambaramGame implements MountedGameSession {
  private readonly context: GameLaunchContext;
  private readonly audio: IAudioEngine;
  private readonly storage: IStorageService;
  private readonly juice: JuiceManager;
  private readonly analyticsBuf: AnalyticsRingBuffer;
  private readonly exitToMap: () => void;

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: BambaramRenderer;
  private readonly overlays: IBambaramOverlays;

  private state!: BambaramState;
  private whipState: WhipLaunchState | null = null;
  private steerTarget: Vec2 | null = null;
  private activePointerId: number | null = null;
  private whipAnchor: Vec2 = { x: 0, y: 0 };
  private whipDownMs = 0;

  private isPointerDragging = false;
  private waveDownMs = 0;
  private waveMovedDist = 0;
  private lastWaveMovePos: Vec2 = { x: 0, y: 0 };
  private lastWaveTapMs = -1000;
  private lastWaveTapPos: Vec2 = { x: 0, y: 0 };
  private bashTriggeredOnDown = false;
  private whipHintSeen = false;

  private humCooldownSec = 0;
  private runEndedHandled = false;
  private lastReportedWave = 0;
  private lastHudKey = '';
  private rafId = 0;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private destroyed = false;

  constructor(options: BambaramGameOptions) {
    this.context = options.context;
    this.audio = options.context.audio;
    this.storage = options.context.storage;
    this.juice = options.context.juice ?? new JuiceManager();
    this.analyticsBuf = options.context.analytics ?? analytics;
    this.exitToMap = options.context.onExitToMap ?? options.context.onExitToHub;

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'goli-canvas';
    this.canvas.setAttribute('data-testid', 'game-canvas');
    if (this.canvas.style) {
      this.canvas.style.touchAction = 'none';
    }
    this.context.container.appendChild(this.canvas);

    this.renderer = new BambaramRenderer(this.canvas);
    const factory = options.overlayFactory ?? createBambaramOverlays;
    this.overlays = factory(
      this.context.container,
      {
        onBackToMap: () => this.handleExitToMap(),
        onRestart: () => this.startNewRun(),
        onToggleMute: () => this.handleToggleMute(),
      },
      this.audio,
      this.storage,
      this.analyticsBuf,
    );

    this.bindInputEvents();
    this.startNewRun();

    this.lastFrameMs = this.nowMs();
    this.scheduleNextFrame();
  }

  public getState(): BambaramState {
    return this.state;
  }

  public shouldShowWhipHint(): boolean {
    if (this.whipHintSeen) return false;
    if (this.storage.load().seenGameHints?.includes('bambaram')) {
      this.whipHintSeen = true;
      return false;
    }
    return this.state.phase === 'whip-launch' && !this.state.hasWhipLaunchedOnce;
  }

  private startNewRun(): void {
    this.flushMidRunRecordIfNeeded();
    this.stopSpinHum();
    this.juice.reset();
    this.overlays.hideEndOfRun();

    this.state = createBambaramState(`bambaram:${Date.now() & 0xffff}`);
    this.syncHintFromStorage();
    this.whipState = null;
    this.steerTarget = null;
    this.activePointerId = null;
    this.isPointerDragging = false;
    this.bashTriggeredOnDown = false;
    this.lastWaveTapMs = -1000;
    this.lastWaveTapPos = { x: 0, y: 0 };
    this.humCooldownSec = 0;
    this.runEndedHandled = false;
    this.lastReportedWave = 0;
    this.lastHudKey = '';

    this.analyticsBuf.trackEvent('game_started', {
      gameId: 'bambaram',
      mode: 'arcade',
    });

    this.syncHud(true);
    this.renderFrame({ x: 0, y: 0 });
  }

  private syncHintFromStorage(): void {
    const seen = Boolean(this.storage.load().seenGameHints?.includes('bambaram'));
    this.whipHintSeen = seen;
    if (seen) {
      this.state.hasWhipLaunchedOnce = true;
      this.state.hasSteeredOnce = true;
    }
  }

  private handleExitToMap(): void {
    this.flushMidRunRecordIfNeeded();
    this.stopSpinHum();
    this.exitToMap();
  }

  private flushMidRunRecordIfNeeded(): void {
    if (this.runEndedHandled || !this.state) return;
    if (
      this.state.koCount > 0 ||
      this.state.coinsEarned > 0 ||
      this.state.wave > 1
    ) {
      this.storage.recordBambaramRun(
        this.state.wave,
        this.state.koCount,
        this.state.coinsEarned,
      );
      this.runEndedHandled = true;
    }
  }

  private handleToggleMute(): void {
    const nextMuted = !this.audio.isMuted();
    this.audio.setMuted(nextMuted);
    this.storage.setMuted(nextMuted);
    if (nextMuted) {
      this.stopSpinHum();
    } else {
      this.audio.unlock();
      this.audio.playUiTap();
    }
    this.syncHud(true);
  }

  private bindInputEvents(): void {
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerCancel);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('keydown', this.onKeyDown);
    }
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (this.destroyed || this.runEndedHandled) return;
    const target = e.target as { tagName?: string } | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }

    if (
      e.code === 'Space' &&
      this.state.phase === 'wave-active' &&
      !this.isPointerDragging
    ) {
      e.preventDefault();
      this.audio.unlock();
      this.executeNailBash(null);
    }
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (
      this.destroyed ||
      this.runEndedHandled ||
      this.state.phase === 'game-over'
    ) {
      return;
    }
    if (this.activePointerId !== null) return;
    if (e.isPrimary === false) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;

    const pos = this.toVirtualCoords(e);
    if (!pos) return;

    this.audio.unlock();
    this.activePointerId = e.pointerId;
    this.capturePointer(e.pointerId);

    if (this.state.phase === 'whip-launch') {
      this.whipAnchor = { x: pos.x, y: pos.y };
      this.whipDownMs = this.nowMs();
      this.whipState = {
        isDragging: true,
        isCancelled: true,
        tension: 0,
        inSweetSpot: false,
        aimDir: { x: 0, y: -1 },
        pullOffset: { x: 0, y: 0 },
      };
      return;
    }

    if (this.state.phase === 'wave-active') {
      const nowMs = this.nowMs();
      this.isPointerDragging = true;
      this.lastWaveMovePos = { x: pos.x, y: pos.y };
      this.waveDownMs = nowMs;
      this.waveMovedDist = 0;
      this.bashTriggeredOnDown = false;
      this.steerTarget = pos;

      if (
        nowMs - this.lastWaveTapMs <= 320 &&
        dist(pos, this.lastWaveTapPos) <= 44
      ) {
        this.bashTriggeredOnDown = this.executeNailBash(pos);
      }
      return;
    }

    if (this.state.phase === 'wave-clear') {
      advanceNextWave(this.state);
      this.syncHintFromStorage();
      this.syncHud(true);
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.destroyed || e.pointerId !== this.activePointerId) return;
    const pos = this.toVirtualCoords(e);
    if (!pos) return;

    if (this.state.phase === 'whip-launch' && this.whipState?.isDragging) {
      this.updateWhipState(pos);
      return;
    }

    if (this.state.phase === 'wave-active') {
      this.waveMovedDist += dist(pos, this.lastWaveMovePos);
      this.lastWaveMovePos = { x: pos.x, y: pos.y };
      this.steerTarget = pos;
    }
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (this.destroyed || e.pointerId !== this.activePointerId) return;
    this.releasePointer(e.pointerId);
    const fallbackPos =
      this.state.phase === 'wave-active'
        ? this.lastWaveMovePos
        : this.whipAnchor;
    const pos = this.toVirtualCoords(e) ?? fallbackPos;
    this.activePointerId = null;

    if (this.state.phase === 'whip-launch' && this.whipState?.isDragging) {
      this.updateWhipState(pos);
      const snapshot = this.whipState;
      this.whipState = null;

      if (!snapshot.isCancelled) {
        this.executeWhipLaunch(snapshot);
      }
      return;
    }

    if (this.state.phase === 'wave-active') {
      const elapsedMs = this.nowMs() - this.waveDownMs;
      this.isPointerDragging = false;
      this.steerTarget = null;

      const isQuickTap = this.waveMovedDist <= 14 && elapsedMs <= 240;
      if (isQuickTap) {
        if (!this.bashTriggeredOnDown) {
          const fired = this.executeNailBash(pos);
          if (fired) {
            this.lastWaveTapMs = -1000;
          } else {
            this.lastWaveTapMs = this.nowMs();
            this.lastWaveTapPos = { x: pos.x, y: pos.y };
          }
        } else {
          this.lastWaveTapMs = -1000;
        }
      }
      this.bashTriggeredOnDown = false;
    }
  };

  private readonly onPointerCancel = (e: PointerEvent): void => {
    if (e.pointerId !== this.activePointerId) return;
    this.releasePointer(e.pointerId);
    this.activePointerId = null;
    this.isPointerDragging = false;
    this.bashTriggeredOnDown = false;
    this.whipState = null;
    this.steerTarget = null;
  };

  private updateWhipState(pos: Vec2): void {
    const delta = sub(pos, this.whipAnchor);
    const pullDist = Math.hypot(delta.x, delta.y);
    const elapsedMs = this.nowMs() - this.whipDownMs;
    const quickSwipeSpeed =
      elapsedMs >= 18 && elapsedMs <= 260
        ? pullDist / (elapsedMs / 1000)
        : 0;

    if (pullDist < MIN_WHIP_PULL) {
      this.whipState = {
        isDragging: true,
        isCancelled: true,
        tension: 0,
        inSweetSpot: false,
        aimDir: { x: 0, y: -1 },
        pullOffset: delta,
      };
      return;
    }

    const tension = computeWhipTension(pullDist, MAX_WHIP_PULL, quickSwipeSpeed);
    const inSweetSpot = tension >= SWEET_SPOT_MIN && tension <= SWEET_SPOT_MAX;

    // Support both slingshot pull-back (drag down -> launch up) and upward whip-swipe
    const aimVec =
      delta.y < -18 ? delta : { x: -delta.x, y: -delta.y };
    const aimDir = normalize(
      Math.hypot(aimVec.x, aimVec.y) > 0.01 ? aimVec : { x: 0, y: -1 },
    );

    this.whipState = {
      isDragging: true,
      isCancelled: false,
      tension,
      inSweetSpot,
      aimDir,
      pullOffset: {
        x: clamp(delta.x, -MAX_WHIP_PULL, MAX_WHIP_PULL),
        y: clamp(delta.y, -MAX_WHIP_PULL, MAX_WHIP_PULL),
      },
    };
  }

  private executeWhipLaunch(whip: WhipLaunchState): void {
    if (this.destroyed || this.state.phase !== 'whip-launch') return;
    const outcome = launchPlayerTop(this.state, whip.tension, whip.aimDir);
    this.whipHintSeen = true;
    this.storage.markGameHintSeen?.('bambaram');

    this.audio.playWhoosh();
    this.humCooldownSec = 0.16;
    this.emitTopSpinHum();

    this.juice.spawnChalkBurst(this.state.player.pos, 12, '#fff3d6');
    if (outcome.isTurbo) {
      this.juice.spawnSparkBurst(this.state.player.pos, '#ffd966', 18);
      this.juice.triggerShake(3.2, { x: 0, y: -1 });
      this.juice.spawnPopup(this.state.player.pos, 'TURBO SPIN! 100%', '#ffd966');
    } else {
      this.juice.spawnPopup(
        this.state.player.pos,
        `${outcome.startingRpm}% RPM`,
        '#ffe2a6',
      );
    }

    this.syncHud(true);
  }

  private executeNailBash(targetPos: Vec2 | null): boolean {
    if (this.destroyed || this.runEndedHandled || this.state.phase !== 'wave-active') {
      return false;
    }
    const result = triggerNailBash(this.state, targetPos);
    if (!result.triggered) return false;
    this.handleSimEvents(result.events);
    this.syncHud(true);
    return true;
  }

  private emitTopSpinHum(): void {
    if (
      this.destroyed ||
      this.runEndedHandled ||
      this.state.phase !== 'wave-active' ||
      this.state.player.removed ||
      this.state.player.rpm <= 0 ||
      this.audio.isMuted()
    ) {
      return;
    }
    this.audio.playTopSpinHum(this.state.player.rpm / 100);
  }

  private stopSpinHum(): void {
    this.humCooldownSec = 0;
    const audioExt = this.audio as IAudioEngine & {
      stopTopSpinHum?: () => void;
    };
    audioExt.stopTopSpinHum?.();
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
      const prevWave = this.state.wave;
      const prevPhase = this.state.phase;
      const { events } = stepBambaram(
        this.state,
        juiceStep.simDt,
        this.state.phase === 'wave-active' ? this.steerTarget : null,
      );

      this.handleSimEvents(events);

      if (
        !this.destroyed &&
        !this.runEndedHandled &&
        this.state.phase === 'wave-active' &&
        !this.state.player.removed &&
        this.state.player.rpm > 0
      ) {
        this.humCooldownSec -= juiceStep.simDt;
        if (this.humCooldownSec <= 0) {
          this.humCooldownSec = 0.16;
          this.emitTopSpinHum();
        }
      }

      if (this.state.wave !== prevWave || this.state.phase !== prevPhase) {
        this.syncHud(true);
      } else {
        this.syncHud(false);
      }
    }

    this.renderFrame(juiceStep.shakeOffset);
    this.scheduleNextFrame();
  }

  private renderFrame(shakeOffset: Vec2): void {
    this.renderer.render({
      state: this.state,
      whip: this.whipState,
      steerTarget: this.steerTarget,
      juice: this.juice,
      shakeOffset,
      elapsedSec: this.elapsedSec,
      showWhipHint: this.shouldShowWhipHint(),
    });
  }

  private handleSimEvents(events: BambaramEvent[]): void {
    for (const ev of events) {
      if (ev.type === 'nail-bash') {
        this.audio.playMetalClash(0.95);
        this.juice.spawnSparkBurst(ev.pos, '#56f2ff', 20);
        this.juice.spawnSparkBurst(ev.pos, '#fff9df', 10);
        this.juice.triggerShake(3.8, ev.dir);
        this.juice.spawnPopup(ev.pos, 'NAIL BASH!', '#56f2ff');
      } else if (ev.type === 'clash') {
        this.audio.playMetalClash(ev.intensity);
        this.juice.spawnSparkBurst(
          ev.pos,
          ev.isPlayerInvolved ? '#ffd966' : '#f5b971',
          ev.intensity > 0.7 ? 18 : 11,
        );
        if (ev.intensity > 0.6) {
          this.juice.spawnSparkBurst(ev.pos, '#ffffff', 8);
        }
        if (ev.isPlayerInvolved) {
          if (ev.intensity >= 0.45) {
            this.juice.triggerHitStop(32);
          }
          this.juice.triggerShake(clamp(ev.intensity * 4.8, 1.8, 6.2), ev.normal);
        }
      } else if (ev.type === 'wobble-start') {
        this.juice.spawnPopup(ev.pos, 'WOBBLE!', '#ff5a5f');
      } else if (ev.type === 'boost-pickup') {
        this.audio.playStoneStack(5);
        this.juice.spawnSparkBurst(ev.pos, '#38b764', 12);
        this.juice.spawnPopup(ev.pos, '+SPIN BOOST!', '#38b764');
      } else if (ev.type === 'ring-out') {
        if (!ev.isPlayer) {
          this.audio.playRingExit(ev.koCount);
          this.juice.spawnChalkBurst(ev.pos, 16, '#fff3d6');
          this.juice.spawnSparkBurst(ev.pos, '#38b764', 14);
          this.juice.triggerShake(5.5);
          this.juice.spawnPopup(ev.pos, 'RING OUT!', '#38b764');
        } else {
          this.juice.spawnChalkBurst(ev.pos, 20, '#ff5a5f');
          this.juice.triggerShake(8);
          this.juice.spawnPopup(ev.pos, 'RING OUT!', '#ff5a5f');
          this.finishRun();
        }
      } else if (ev.type === 'spin-out') {
        this.juice.spawnChalkBurst(ev.pos, 16, '#ff5a5f');
        this.juice.triggerShake(5.5);
        this.juice.spawnPopup(ev.pos, 'SPIN OUT!', '#ff5a5f');
        this.finishRun();
      } else if (ev.type === 'wave-clear') {
        this.stopSpinHum();
        this.isPointerDragging = false;
        this.steerTarget = null;
        this.audio.playVictoryFanfare();
        this.juice.spawnSparkBurst(ARENA_CENTER, '#ffd966', 24);
        this.juice.spawnPopup(
          ARENA_CENTER,
          `WAVE CLEAR! +${ev.coinsAwarded}🪙`,
          '#ffd966',
        );
        this.reportRoundComplete(ev.wave);
      }
    }
  }

  private reportRoundComplete(wave: number): void {
    if (wave <= this.lastReportedWave) return;
    this.lastReportedWave = wave;
    this.context.onRoundComplete?.('bambaram');
  }

  private finishRun(): void {
    if (this.runEndedHandled) return;
    this.runEndedHandled = true;
    this.stopSpinHum();
    this.isPointerDragging = false;
    this.steerTarget = null;
    this.whipState = null;

    this.audio.playDefeatTone();
    this.audio.playScratchFoul();

    const updatedSave = this.storage.recordBambaramRun(
      this.state.wave,
      this.state.koCount,
      this.state.coinsEarned,
    );

    this.analyticsBuf.trackEvent('game_run_ended', {
      gameId: 'bambaram',
      score: this.state.koCount,
      wave: this.state.wave,
      bestScore: updatedSave.bambaramBestKO,
      won: this.state.wave > 1 || this.state.koCount >= 2,
    });

    const snapshot = getBambaramSnapshot(this.state);
    this.syncHud(true);
    this.overlays.showEndOfRun(
      snapshot,
      updatedSave.bambaramBestKO,
      updatedSave.bambaramBestWave,
    );
    this.reportRoundComplete(this.state.wave);
  }

  private syncHud(force: boolean): void {
    const snap = getBambaramSnapshot(this.state);
    const muted = this.audio.isMuted();
    const key = `${snap.wave}|${snap.phase}|${snap.koCount}|${snap.coinsEarned}|${snap.playerRpm}|${snap.isTurbo}|${snap.isWobbling}|${snap.rivalsRemaining}|${muted}`;
    if (!force && key === this.lastHudKey) return;
    this.lastHudKey = key;
    this.overlays.updateHud(snap, muted);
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
    const x = clamp(((e.clientX - rect.left) * VIRTUAL_WIDTH) / rect.width, 0, VIRTUAL_WIDTH);
    const y = clamp(((e.clientY - rect.top) * VIRTUAL_HEIGHT) / rect.height, 0, VIRTUAL_HEIGHT);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
  }

  private capturePointer(pointerId: number): void {
    try {
      this.canvas.setPointerCapture?.(pointerId);
    } catch {
      // Ignore synthetic pointer events
    }
  }

  private releasePointer(pointerId: number): void {
    try {
      if (this.canvas.hasPointerCapture?.(pointerId)) {
        this.canvas.releasePointerCapture(pointerId);
      }
    } catch {
      // Ignore synthetic pointer events
    }
  }

  private nowMs(): number {
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.stopSpinHum();
    this.whipState = null;
    this.steerTarget = null;
    this.activePointerId = null;
    this.isPointerDragging = false;
    this.bashTriggeredOnDown = false;
    this.lastWaveTapMs = -1000;
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('keydown', this.onKeyDown);
    }
    this.renderer.destroy();
    this.overlays.destroy();
    this.juice.reset();
    this.canvas.remove();
  }
}
