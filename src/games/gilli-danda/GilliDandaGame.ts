import {
  analytics as defaultAnalytics,
  type AnalyticsRingBuffer,
} from '../../engine/analytics';
import { JuiceManager } from '../../engine/juice';
import { clamp } from '../../engine/math';
import {
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
  type IAudioEngine,
  type IStorageService,
  type Vec2,
} from '../../engine/types';
import type { GameLaunchContext, MountedGameSession } from '../gameRegistry';
import {
  GilliDandaOverlay,
  type GilliOverlayCallbacks,
  type IGilliDandaOverlay,
} from './GilliDandaOverlay';
import { GilliDandaRenderer } from './GilliDandaRenderer';
import {
  GROUND_Y,
  PIT_X,
  advanceAttempt,
  attemptAirStrike,
  createGilliDandaState,
  getHudSnapshot,
  getStrikeZoneStatus,
  performFlip,
  stepGilliDanda,
} from './rules';
import type { GilliDandaState, GilliEvent } from './types';

const SWIPE_SMASH_MIN_UP_PX = 16;
const PENDING_STRIKE_MAX_MS = 85;
const FLIP_RELEASE_GUARD_SEC = 0.14;

export type GilliOverlayFactory = (
  parent: HTMLElement,
  callbacks: GilliOverlayCallbacks,
  audio: IAudioEngine,
  storage: IStorageService,
  analyticsBuf: AnalyticsRingBuffer,
) => IGilliDandaOverlay;

interface PendingStrikeGesture {
  pointerId: number;
  downPos: Vec2;
  elapsedMs: number;
}

export class GilliDandaGame implements MountedGameSession {
  private readonly context: GameLaunchContext;
  private readonly audio: IAudioEngine;
  private readonly storage: IStorageService;
  private readonly juice: JuiceManager;
  private readonly analyticsBuf: AnalyticsRingBuffer;
  private readonly onExit: () => void;

  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: GilliDandaRenderer;
  private readonly overlay: IGilliDandaOverlay;

  private state: GilliDandaState;
  private rafId = 0;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private flipReleaseGuardSec = 0;
  private pendingStrike: PendingStrikeGesture | null = null;
  private roundRecorded = false;
  private hintPendingOnLaunch = false;
  private flipHintSeen = false;
  private destroyed = false;

  private readonly handlePointerDown = (e: PointerEvent): void => {
    if (this.destroyed) return;
    if (e.isPrimary === false) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') {
      return;
    }

    this.audio.unlock();

    if (this.state.phase === 'flip-aim') {
      const events = performFlip(this.state);
      this.flipReleaseGuardSec = FLIP_RELEASE_GUARD_SEC;
      this.processEvents(events);
      this.syncHud();
      return;
    }

    if (this.state.phase === 'air-strike') {
      if (this.flipReleaseGuardSec > 0 || this.state.whiffedThisAttempt) {
        return;
      }

      const status = getStrikeZoneStatus(this.state.gilli);
      if (!status.isDescendingReady) {
        return;
      }

      // Dead-center hits resolve immediately on pointerdown for zero-latency timing.
      if (status.inDeadCenter) {
        const events = attemptAirStrike(this.state, 'tap');
        this.processEvents(events);
        this.syncHud();
        return;
      }

      const pos = this.toVirtualCoords(e) ?? { x: PIT_X, y: GROUND_Y - 136 };
      this.clearPendingStrike();
      this.pendingStrike = {
        pointerId: e.pointerId,
        downPos: pos,
        elapsedMs: 0,
      };
      this.capturePointer(e.pointerId);
      return;
    }

    if (this.state.phase === 'attempt-result') {
      const events = advanceAttempt(this.state);
      this.processEvents(events);
      this.syncHud();
    }
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (this.destroyed || !this.pendingStrike) return;
    if (e.pointerId !== this.pendingStrike.pointerId) return;
    if (this.state.phase !== 'air-strike') {
      this.pendingStrike = null;
      return;
    }

    const pos = this.toVirtualCoords(e);
    if (!pos) return;

    const dx = pos.x - this.pendingStrike.downPos.x;
    const dy = pos.y - this.pendingStrike.downPos.y;
    if (dy <= -SWIPE_SMASH_MIN_UP_PX && dx >= -16) {
      this.releasePointer(e.pointerId);
      this.pendingStrike = null;
      const events = attemptAirStrike(this.state, 'swipe-smash');
      this.processEvents(events);
      this.syncHud();
    }
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (!this.pendingStrike || e.pointerId !== this.pendingStrike.pointerId) {
      return;
    }
    this.releasePointer(e.pointerId);
    const pending = this.pendingStrike;
    this.pendingStrike = null;

    if (this.destroyed || this.state.phase !== 'air-strike') return;

    const pos = this.toVirtualCoords(e) ?? pending.downPos;
    const dx = pos.x - pending.downPos.x;
    const dy = pos.y - pending.downPos.y;
    const gesture =
      dy <= -SWIPE_SMASH_MIN_UP_PX && dx >= -16 ? 'swipe-smash' : 'tap';

    const events = attemptAirStrike(this.state, gesture);
    this.processEvents(events);
    this.syncHud();
  };

  private readonly handlePointerCancel = (e: PointerEvent): void => {
    if (this.pendingStrike && e.pointerId === this.pendingStrike.pointerId) {
      this.releasePointer(e.pointerId);
      this.pendingStrike = null;
    }
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (this.destroyed) return;
    const target = e.target as { tagName?: string; isContentEditable?: boolean } | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    if (this.state.phase === 'round-end') {
      return;
    }
    if (e.repeat) {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowUp') {
        e.preventDefault();
      }
      return;
    }

    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      this.audio.unlock();
      if (this.state.phase === 'flip-aim') {
        this.clearPendingStrike();
        const events = performFlip(this.state);
        this.flipReleaseGuardSec = FLIP_RELEASE_GUARD_SEC;
        this.processEvents(events);
        this.syncHud();
      } else if (
        this.state.phase === 'air-strike' &&
        this.flipReleaseGuardSec <= 0
      ) {
        this.clearPendingStrike();
        const events = attemptAirStrike(this.state, 'tap');
        this.processEvents(events);
        this.syncHud();
      } else if (this.state.phase === 'attempt-result') {
        this.clearPendingStrike();
        const events = advanceAttempt(this.state);
        this.processEvents(events);
        this.syncHud();
      }
    } else if (e.code === 'ArrowUp' || e.code === 'KeyW') {
      if (this.state.phase === 'air-strike' && this.flipReleaseGuardSec <= 0) {
        e.preventDefault();
        this.audio.unlock();
        this.clearPendingStrike();
        const events = attemptAirStrike(this.state, 'swipe-smash');
        this.processEvents(events);
        this.syncHud();
      }
    }
  };

  constructor(
    context: GameLaunchContext,
    overlayFactory?: GilliOverlayFactory,
  ) {
    this.context = context;
    this.audio = context.audio;
    this.storage = context.storage;
    this.juice = context.juice ?? new JuiceManager();
    this.analyticsBuf = context.analytics ?? defaultAnalytics;
    this.onExit = context.onExitToMap ?? context.onExitToHub;

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'goli-canvas';
    this.canvas.setAttribute('data-testid', 'game-canvas');
    if (this.canvas.style) {
      this.canvas.style.touchAction = 'none';
    }
    this.context.container.appendChild(this.canvas);

    this.renderer = new GilliDandaRenderer(this.canvas);

    const makeOverlay: GilliOverlayFactory =
      overlayFactory ??
      ((parent, callbacks, audio, storage, analyticsBuf) =>
        new GilliDandaOverlay(parent, callbacks, audio, storage, analyticsBuf));

    this.overlay = makeOverlay(
      this.context.container,
      {
        onBackToMap: () => this.onExit(),
        onRestart: () => this.resetRound(true),
        onToggleMute: () => this.handleToggleMute(),
        onPlayAgain: () => this.resetRound(true),
      },
      this.audio,
      this.storage,
      this.analyticsBuf,
    );

    this.state = createGilliDandaState(1);
    this.resetRound(true);

    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointercancel', this.handlePointerCancel);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('keydown', this.handleKeyDown);
    }

    this.lastFrameMs = this.nowMs();
    this.scheduleNextFrame();
  }

  public getState(): GilliDandaState {
    return this.state;
  }

  private resetRound(emitGameStarted: boolean): void {
    this.juice.reset();
    this.renderer.resetTrail();
    this.overlay.hidePostRun();

    this.state = createGilliDandaState(1);
    this.clearPendingStrike();
    this.flipReleaseGuardSec = 0;
    this.roundRecorded = false;
    const seen = Boolean(this.storage.load().seenGameHints?.includes('gilli-danda'));
    this.hintPendingOnLaunch = !seen;
    this.flipHintSeen = seen;

    if (emitGameStarted) {
      this.analyticsBuf.trackEvent('game_started', {
        gameId: 'gilli-danda',
        mode: 'arcade',
      });
    }

    this.syncHud();
    this.renderFrame({ x: 0, y: 0 });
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

  private scheduleNextFrame(): void {
    if (this.destroyed) return;
    if (typeof requestAnimationFrame === 'function') {
      this.rafId = requestAnimationFrame((nowMs) => this.tick(nowMs));
    }
  }

  public tick(nowMs: number): void {
    if (this.destroyed) return;

    const realDtMs = clamp(nowMs - this.lastFrameMs, 0, 64);
    this.lastFrameMs = nowMs;
    const realDtSec = realDtMs / 1000;
    this.elapsedSec += realDtSec;

    if (this.flipReleaseGuardSec > 0) {
      this.flipReleaseGuardSec = Math.max(0, this.flipReleaseGuardSec - realDtSec);
    }

    if (this.pendingStrike) {
      this.pendingStrike.elapsedMs += realDtMs;
      if (this.pendingStrike.elapsedMs >= PENDING_STRIKE_MAX_MS) {
        this.releasePointer(this.pendingStrike.pointerId);
        this.pendingStrike = null;
        if (this.state.phase === 'air-strike') {
          const events = attemptAirStrike(this.state, 'tap');
          this.processEvents(events);
          this.syncHud();
        }
      }
    }

    const juiceStep = this.juice.update(realDtMs);
    const fxDtSec = juiceStep.isFrozen
      ? realDtSec * 0.35
      : realDtSec * juiceStep.timeScale;
    this.renderer.updateEffects(fxDtSec);

    if (juiceStep.simDt > 0 && this.state.phase !== 'round-end') {
      const events = stepGilliDanda(this.state, juiceStep.simDt);
      if (events.length > 0) {
        this.processEvents(events);
      }
      this.syncHud();
    }

    this.renderFrame(juiceStep.shakeOffset);
    this.scheduleNextFrame();
  }

  private processEvents(events: GilliEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'flipped': {
          this.markFlipHintSeen();
          this.audio.playWoodCrack(0.55);
          this.juice.spawnChalkBurst(
            { x: PIT_X, y: GROUND_Y - 10 },
            12,
            '#f5b971',
          );
          this.juice.spawnChalkBurst(
            { x: PIT_X, y: GROUND_Y - 2 },
            8,
            '#fff3d6',
          );
          this.juice.triggerShake(ev.quality === 'sweet' ? 3.5 : 2.0);
          const label =
            ev.quality === 'sweet'
              ? 'SWEET FLIP!'
              : ev.quality === 'good'
                ? 'GOOD FLIP!'
                : 'LOW POP!';
          const color = ev.quality === 'sweet' ? '#82f0a5' : '#ffd966';
          this.juice.spawnPopup(
            { x: PIT_X + 28, y: GROUND_Y - 40 },
            label,
            color,
          );
          break;
        }

        case 'juggled': {
          this.audio.playWoodCrack(0.75 + 0.1 * ev.combo);
          this.juice.spawnSparkBurst(
            { x: ev.gilliX, y: GROUND_Y - ev.gilliZ },
            '#ffd966',
            14,
          );
          this.juice.spawnChalkBurst(
            { x: ev.gilliX, y: GROUND_Y - ev.gilliZ },
            6,
            '#f5b971',
          );
          this.juice.triggerShake(3.2, { x: 0, y: -1 });
          this.juice.spawnPopup(
            { x: ev.gilliX + 34, y: GROUND_Y - ev.gilliZ - 16 },
            `+JUGGLE x${ev.combo}!`,
            '#ffd966',
          );
          break;
        }

        case 'smashed': {
          this.juice.triggerHitStop(50);
          this.juice.triggerShake(9.5, { x: 0.85, y: -0.52 });
          this.audio.playWoodCrack(1.15);
          this.audio.playWhoosh();
          this.juice.spawnSparkBurst(
            { x: ev.gilliX, y: GROUND_Y - ev.gilliZ },
            ev.multiplier >= 3 ? '#56f2ff' : '#ffd966',
            22,
          );
          this.juice.spawnChalkBurst(
            { x: ev.gilliX, y: GROUND_Y - ev.gilliZ },
            10,
            '#f5b971',
          );
          this.juice.spawnPopup(
            { x: ev.gilliX + 36, y: GROUND_Y - ev.gilliZ - 20 },
            ev.multiplier > 1 ? `SMASH x${ev.multiplier}!` : 'FULL SMASH!',
            '#82f0a5',
          );
          break;
        }

        case 'whiffed': {
          this.audio.playWhoosh();
          this.juice.spawnPopup(
            { x: ev.gilliX + 28, y: GROUND_Y - ev.gilliZ - 14 },
            'SWING & MISS!',
            '#ff5a5f',
          );
          break;
        }

        case 'roof-bounce': {
          this.audio.playWoodCrack(0.78);
          this.juice.spawnChalkBurst(
            { x: ev.x, y: GROUND_Y - ev.z },
            10,
            '#f5b971',
          );
          this.juice.triggerShake(4, { x: 0.4, y: -0.9 });
          this.renderer.spawnWorldPopup(
            ev.x,
            GROUND_Y - ev.z - 16,
            'ROOF BOUNCE!',
            '#ffe2a6',
          );
          break;
        }

        case 'ground-bounce': {
          if (ev.bounceIndex === 1) {
            this.audio.playChalkScrape(0.75);
          }
          this.juice.spawnChalkBurst(
            { x: ev.x, y: GROUND_Y - 2 },
            7,
            '#fff3d6',
          );
          break;
        }

        case 'caught-out': {
          this.audio.playScratchFoul();
          this.juice.triggerShake(6.5);
          this.juice.spawnChalkBurst(
            { x: ev.x, y: GROUND_Y - ev.z },
            14,
            '#ff5a5f',
          );
          this.juice.spawnSparkBurst(
            { x: ev.x, y: GROUND_Y - ev.z - 14 },
            '#ffe2a6',
            10,
          );
          this.renderer.spawnWorldPopup(
            ev.x,
            GROUND_Y - ev.z - 22,
            'CAUGHT OUT!',
            '#ff5a5f',
          );
          this.renderer.spawnWorldPopup(
            ev.x + 18,
            GROUND_Y - ev.z - 38,
            'HOWZAT!',
            '#ffe2a6',
          );
          break;
        }

        case 'dropped-dead': {
          this.audio.playScratchFoul();
          this.juice.spawnChalkBurst(
            { x: ev.x, y: GROUND_Y - 4 },
            10,
            '#ff5a5f',
          );
          this.juice.spawnPopup(
            { x: ev.x + 24, y: GROUND_Y - 28 },
            ev.reason === 'whiff' ? 'MISS! 0D' : 'DROPPED! 0D',
            '#ff5a5f',
          );
          break;
        }

        case 'attempt-complete': {
          if (ev.summary.outcome === 'scored') {
            this.audio.playUiTap();
            this.renderer.spawnWorldPopup(
              this.state.gilli.x,
              GROUND_Y - 30,
              `+${ev.summary.shotDandas} DANDAS!`,
              '#82f0a5',
            );
          }
          break;
        }

        case 'round-complete': {
          if (!this.roundRecorded) {
            this.roundRecorded = true;
            const prevBest = this.storage.load().gilliBestDandas;
            const updated = this.storage.recordGilliDandaRun(
              ev.totalDandas,
              ev.bestCombo,
              ev.coinsEarned,
            );
            this.analyticsBuf.trackEvent('game_run_ended', {
              gameId: 'gilli-danda',
              score: ev.totalDandas,
              bestScore: updated.gilliBestDandas,
              won: ev.totalDandas > 0,
            });
            if (ev.totalDandas > 0) {
              this.audio.playVictoryFanfare();
            } else {
              this.audio.playDefeatTone();
            }
            this.overlay.showPostRun(this.state, prevBest);
            if (!this.destroyed) {
              this.context.onRoundComplete?.('gilli-danda');
            }
          }
          break;
        }
      }
    }
  }

  private markFlipHintSeen(): void {
    if (this.flipHintSeen) return;
    this.flipHintSeen = true;
    this.storage.markGameHintSeen?.('gilli-danda');
  }

  public shouldShowOnboardingHint(): boolean {
    if (this.state.phase === 'flip-aim') {
      if (this.flipHintSeen) return false;
      if (this.storage.load().seenGameHints?.includes('gilli-danda')) {
        this.flipHintSeen = true;
        return false;
      }
      return true;
    }
    return (
      this.hintPendingOnLaunch &&
      this.state.attemptIndex === 1 &&
      !this.state.whiffedThisAttempt &&
      this.state.phase === 'air-strike' &&
      this.state.currentJuggleCount === 0
    );
  }

  private renderFrame(shakeOffset: Vec2): void {
    this.renderer.render({
      state: this.state,
      juice: this.juice,
      shakeOffset,
      elapsedSec: this.elapsedSec,
      showOnboardingHint: this.shouldShowOnboardingHint(),
    });
  }

  private syncHud(): void {
    this.overlay.updateHud(getHudSnapshot(this.state), this.audio.isMuted());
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
    return {
      x: ((e.clientX - rect.left) * VIRTUAL_WIDTH) / rect.width,
      y: ((e.clientY - rect.top) * VIRTUAL_HEIGHT) / rect.height,
    };
  }

  private clearPendingStrike(): void {
    if (!this.pendingStrike) return;
    this.releasePointer(this.pendingStrike.pointerId);
    this.pendingStrike = null;
  }

  private capturePointer(pointerId: number): void {
    try {
      this.canvas.setPointerCapture?.(pointerId);
    } catch {
      // Ignore synthetic events without pointer capture support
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
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('keydown', this.handleKeyDown);
    }
    this.clearPendingStrike();
    this.renderer.destroy();
    this.overlay.destroy();
    this.juice.reset();
    this.canvas.remove();
  }
}
