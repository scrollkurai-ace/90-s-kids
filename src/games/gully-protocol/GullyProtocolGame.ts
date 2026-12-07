import {
  analytics as defaultAnalytics,
  type AnalyticsRingBuffer,
} from '../../engine/analytics';
import { JuiceManager } from '../../engine/juice';
import type { IAudioEngine, IStorageService } from '../../engine/types';
import type { GameLaunchContext, MountedGameSession } from '../gameRegistry';
import {
  GullyProtocolOverlay,
  type GullyProtocolOverlayCallbacks,
  type IGullyProtocolOverlay,
} from './overlay';
import { GullyProtocolRenderer } from './renderer';
import {
  createProtocolState,
  getProtocolHudSnapshot,
  loadStageIntoState,
  requestJump,
  requestSmash,
  stepProtocolSimulation,
} from './rules';
import { mountProtocolStyles } from './styles';
import {
  BOSS_X,
  BOSS_Y,
  CLEAR_COINS_REWARD,
  GP_HEIGHT,
  GP_WIDTH,
  STAGE_HINT_DURATION_SEC,
  type ProtocolEvent,
  type ProtocolHudSnapshot,
  type ProtocolState,
  type StageNumber,
} from './types';

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    Boolean(el.isContentEditable)
  );
}

export interface GullyProtocolGameOptions {
  overlayFactory?: (
    root: HTMLElement,
    callbacks: GullyProtocolOverlayCallbacks,
    audio: IAudioEngine,
  ) => IGullyProtocolOverlay;
}

export class GullyProtocolGame implements MountedGameSession {
  private readonly context: GameLaunchContext;
  private readonly audio: IAudioEngine;
  private readonly storage: IStorageService;
  private readonly juice: JuiceManager;
  private readonly analyticsBuf: AnalyticsRingBuffer;
  private readonly exitHandler: () => void;

  private readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: GullyProtocolRenderer;
  private readonly overlay: IGullyProtocolOverlay;
  private readonly cleanupStyles: () => void;

  private state: ProtocolState;
  private introActive = false;
  private hintSeenBeforeLaunch = false;
  private heldLeft = false;
  private heldRight = false;
  private runEndHandled = false;
  private roundCompleteFiredForAttempt = false;
  private resizeObserver: ResizeObserver | null = null;

  private rafId = 0;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private destroyed = false;

  private readonly handleWindowKeyDown = (e: KeyboardEvent): void => {
    if (this.destroyed || isEditableTarget(e.target)) return;

    const code = e.code || e.key;
    if (this.introActive) {
      if (
        code === 'Space' ||
        code === ' ' ||
        code === 'Enter' ||
        code === 'KeyX' ||
        code === 'x' ||
        code === 'X' ||
        code === 'ArrowRight' ||
        code === 'ArrowUp' ||
        code === 'KeyW'
      ) {
        if (e.repeat) {
          e.preventDefault?.();
          return;
        }
        e.preventDefault?.();
        this.audio.unlock();
        this.audio.playUiTap();
        this.skipIntro();
      }
      return;
    }

    if (this.state.phase !== 'playing') {
      return;
    }

    if (code === 'ArrowLeft' || code === 'KeyA' || code === 'a' || code === 'A') {
      if (code === 'ArrowLeft') e.preventDefault?.();
      this.heldLeft = true;
      return;
    }

    if (code === 'KeyD' || code === 'd' || code === 'D') {
      this.heldRight = true;
      return;
    }

    if (code === 'ArrowRight') {
      e.preventDefault?.();
      this.heldRight = true;
      if (!e.repeat) {
        this.audio.unlock();
        this.triggerSmash();
      }
      return;
    }

    if (
      code === 'Space' ||
      code === ' ' ||
      code === 'ArrowUp' ||
      code === 'KeyW' ||
      code === 'w' ||
      code === 'W'
    ) {
      e.preventDefault?.();
      if (e.repeat) return;
      this.audio.unlock();
      this.triggerJump();
      return;
    }

    if (code === 'KeyX' || code === 'x' || code === 'X') {
      if (e.repeat) return;
      this.audio.unlock();
      this.triggerSmash();
    }
  };

  private readonly handleWindowKeyUp = (e: KeyboardEvent): void => {
    const code = e.code || e.key;
    if (code === 'ArrowLeft' || code === 'KeyA' || code === 'a' || code === 'A') {
      this.heldLeft = false;
    }
    if (
      code === 'ArrowRight' ||
      code === 'KeyD' ||
      code === 'd' ||
      code === 'D'
    ) {
      this.heldRight = false;
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.heldLeft = false;
    this.heldRight = false;
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.destroyed || typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      this.heldLeft = false;
      this.heldRight = false;
      this.audio.stopProtocolTheme?.();
    } else if (!this.introActive && this.state.phase === 'playing') {
      this.lastFrameMs = this.nowMs();
      this.audio.startProtocolTheme?.(this.state.player.sugarRushTimer > 0);
    }
  };

  private readonly handleWindowResize = (): void => {
    this.syncResponsiveLayout();
  };

  private readonly handleCanvasPointerDown = (e: PointerEvent): void => {
    if (this.destroyed) return;
    if (e.isPrimary === false) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') {
      return;
    }
    this.audio.unlock();

    if (this.introActive) {
      this.audio.playUiTap();
      this.skipIntro();
      return;
    }

    if (this.state.phase === 'playing') {
      this.triggerSmash();
    }
  };

  constructor(
    context: GameLaunchContext,
    options?: GullyProtocolGameOptions,
  ) {
    this.context = context;
    this.audio = context.audio;
    this.storage = context.storage;
    this.juice = context.juice ?? new JuiceManager();
    this.analyticsBuf = context.analytics ?? defaultAnalytics;
    this.exitHandler =
      context.onExitToHub ?? context.onExitToMap ?? (() => {});

    const doc =
      typeof document !== 'undefined' ? document : undefined;
    this.root = (doc?.createElement('div') ?? {}) as HTMLElement;
    this.root.className = 'gully-protocol-root';
    this.root.setAttribute?.('data-testid', 'gully-protocol-root');
    this.context.container.appendChild?.(this.root);

    this.cleanupStyles = mountProtocolStyles(this.root);

    const overlayCallbacks: GullyProtocolOverlayCallbacks = {
      onSkipIntro: () => this.skipIntro(),
      onJump: () => {
        this.audio.unlock();
        this.triggerJump();
      },
      onSmash: () => {
        this.audio.unlock();
        this.triggerSmash();
      },
      onRetryStage: () => this.retryCurrentStage(),
      onPlayAgain: () => this.playAgainFromStart(),
      onExitHome: () => this.exitToHome(),
    };

    this.overlay = options?.overlayFactory
      ? options.overlayFactory(this.root, overlayCallbacks, this.audio)
      : new GullyProtocolOverlay(this.root, overlayCallbacks, this.audio);

    this.canvas = (doc?.createElement('canvas') ?? {}) as HTMLCanvasElement;
    this.canvas.className = 'gp-canvas';
    this.canvas.width = GP_WIDTH;
    this.canvas.height = GP_HEIGHT;
    this.canvas.setAttribute?.('data-testid', 'game-canvas');
    if (this.canvas.style) {
      this.canvas.style.touchAction = 'none';
    }
    this.overlay.getCanvasMount().appendChild?.(this.canvas);

    this.renderer = new GullyProtocolRenderer(this.canvas);

    const initialStage: StageNumber =
      context.startStage === 2 ? 2 : context.startStage === 3 ? 3 : 1;
    this.hintSeenBeforeLaunch = Boolean(
      this.storage.load().seenGameHints?.includes('gully-protocol'),
    );

    this.state = createProtocolState(initialStage, false);
    this.juice.reset();

    if (initialStage === 1) {
      this.introActive = true;
      this.overlay.showIntroCard();
    } else {
      this.introActive = false;
      this.audio.startProtocolTheme?.(false);
    }

    this.bindEvents();
    this.syncResponsiveLayout();
    this.syncHud();
    this.renderFrame({ x: 0, y: 0 });

    this.analyticsBuf.trackEvent('game_started', {
      gameId: 'gully-protocol',
      mode: `stage-${initialStage}`,
    });

    this.lastFrameMs = this.nowMs();
    this.scheduleNextFrame();
  }

  public skipIntro(): void {
    if (this.destroyed || !this.introActive) return;
    this.introActive = false;
    this.overlay.hideIntroCard();
    this.activateStage1HintIfNeeded();
    this.audio.startProtocolTheme?.(false);
    this.syncHud();
    this.renderFrame({ x: 0, y: 0 });
  }

  public triggerJump(): void {
    if (this.destroyed || this.introActive || this.state.phase !== 'playing') {
      return;
    }
    requestJump(this.state);
  }

  public triggerSmash(): void {
    if (this.destroyed || this.introActive || this.state.phase !== 'playing') {
      return;
    }
    const initiated = requestSmash(this.state);
    if (initiated) {
      this.audio.playDandaWhack?.();
      this.juice.spawnChalkBurst(
        { x: this.state.player.x + 26, y: this.state.player.y - 22 },
        6,
        '#fef08a',
      );
    }
  }

  public shouldShowControlHint(): boolean {
    return (
      !this.hintSeenBeforeLaunch &&
      this.state.stage === 1 &&
      this.state.hintTimer > 0 &&
      !this.introActive
    );
  }

  public getState(): ProtocolState {
    return this.state;
  }

  public getSnapshot(): ProtocolHudSnapshot {
    return getProtocolHudSnapshot(this.state);
  }

  public tick(nowMs: number): void {
    if (this.destroyed) return;

    const realDtMs = clamp(nowMs - this.lastFrameMs, 0, 64);
    this.lastFrameMs = nowMs;
    this.elapsedSec += realDtMs / 1000;

    const juiceStep = this.juice.update(realDtMs);

    if (
      !this.introActive &&
      juiceStep.simDt > 0 &&
      this.state.phase === 'playing'
    ) {
      const moveX = (this.heldRight ? 1 : 0) - (this.heldLeft ? 1 : 0);
      let remaining = juiceStep.simDt;
      while (remaining > 1e-5) {
        const dt = Math.min(remaining, 1 / 60);
        const events = stepProtocolSimulation(this.state, dt, { moveX });
        this.processEvents(events);
        if (this.destroyed) return;
        remaining -= dt;
        if (this.state.phase !== 'playing') {
          break;
        }
      }
      this.syncHud();
    } else if (juiceStep.simDt > 0) {
      // Advance decorative popups after end state
      stepProtocolSimulation(this.state, juiceStep.simDt);
    }

    if (this.destroyed) return;
    this.renderFrame(juiceStep.shakeOffset);
  }

  private activateStage1HintIfNeeded(): void {
    if (this.state.stage !== 1) return;
    if (this.hintSeenBeforeLaunch) {
      this.state.hintTimer = 0;
      return;
    }
    this.state.hintTimer = STAGE_HINT_DURATION_SEC;
    this.storage.markGameHintSeen?.('gully-protocol');
  }

  private retryCurrentStage(): void {
    if (this.destroyed) return;
    this.overlay.hideGameOver();
    this.overlay.hideReportCard();
    this.juice.reset();
    this.heldLeft = false;
    this.heldRight = false;
    this.runEndHandled = false;
    this.roundCompleteFiredForAttempt = false;

    const stage = this.state.stage;
    loadStageIntoState(this.state, stage, {
      isRetry: true,
      showHint: false,
    });
    this.audio.setProtocolThemeTempo?.(false);
    this.audio.startProtocolTheme?.(false);
    this.syncHud();
    this.renderFrame({ x: 0, y: 0 });
  }

  private playAgainFromStart(): void {
    if (this.destroyed) return;
    this.overlay.hideGameOver();
    this.overlay.hideReportCard();
    this.overlay.hideIntroCard();
    this.juice.reset();
    this.heldLeft = false;
    this.heldRight = false;
    this.introActive = false;
    this.runEndHandled = false;
    this.roundCompleteFiredForAttempt = false;
    this.hintSeenBeforeLaunch = Boolean(
      this.storage.load().seenGameHints?.includes('gully-protocol'),
    );

    this.state = createProtocolState(1, false);
    this.activateStage1HintIfNeeded();
    this.audio.setProtocolThemeTempo?.(false);
    this.audio.startProtocolTheme?.(false);
    this.syncHud();
    this.renderFrame({ x: 0, y: 0 });
  }

  private exitToHome(): void {
    if (this.destroyed) return;
    this.audio.setProtocolThemeTempo?.(false);
    this.audio.stopProtocolTheme?.();
    this.exitHandler();
  }

  private processEvents(events: ProtocolEvent[]): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      switch (ev.type) {
        case 'jumped':
          this.audio.playJump?.();
          this.juice.spawnChalkBurst(
            ev.pos,
            ev.isDoubleJump ? 10 : 6,
            ev.isDoubleJump ? '#facc15' : '#fff3d6',
          );
          break;

        case 'smashed':
          this.audio.playDandaWhack?.();
          break;

        case 'marble-collected':
          this.audio.playMarbleClack?.(280, 0.9);
          this.juice.spawnSparkBurst(ev.pos, '#38bdf8', 7);
          break;

        case 'bot-smashed':
          this.audio.playDandaWhack?.();
          this.juice.triggerHitStop(32);
          this.juice.triggerShake(4.5, { x: 1, y: -0.2 });
          this.juice.spawnSparkBurst(
            ev.pos,
            ev.viaSugarRush ? '#fb923c' : '#facc15',
            14,
          );
          break;

        case 'sugar-rush-start':
          this.audio.playIceStickPowerup?.();
          this.audio.setProtocolThemeTempo?.(true);
          this.juice.triggerShake(5);
          this.juice.spawnSparkBurst(ev.pos, '#fb923c', 18);
          break;

        case 'sugar-rush-end':
          this.audio.setProtocolThemeTempo?.(false);
          break;

        case 'player-hit':
          this.audio.playTvStaticHit?.();
          this.juice.triggerHitStop(45);
          this.juice.triggerShake(8);
          this.juice.spawnChalkBurst(ev.pos, 14, '#f87171');
          break;

        case 'stage-clear':
          this.audio.playBellCheckpoint?.();
          this.audio.setProtocolThemeTempo?.(false);
          this.juice.spawnSparkBurst({ x: 540, y: 240 }, '#facc15', 22);
          break;

        case 'orb-reflected':
          this.audio.playDandaWhack?.();
          this.juice.triggerHitStop(36);
          this.juice.triggerShake(5.5, { x: 1, y: -0.25 });
          this.juice.spawnSparkBurst(ev.pos, '#facc15', 14);
          break;

        case 'boss-hit':
          this.audio.playBellCheckpoint?.();
          this.juice.triggerHitStop(50);
          this.juice.triggerShake(7.5, { x: 1, y: 0.2 });
          this.juice.spawnSparkBurst(ev.pos, '#4ade80', 18);
          break;

        case 'victory':
          this.handleVictory(ev);
          break;

        case 'game-over':
          this.handleGameOver(ev);
          break;
      }
    }
  }

  private handleVictory(
    ev: Extract<ProtocolEvent, { type: 'victory' }>,
  ): void {
    if (this.runEndHandled) return;
    this.runEndHandled = true;
    this.heldLeft = false;
    this.heldRight = false;

    this.audio.setProtocolThemeTempo?.(false);
    this.audio.stopProtocolTheme?.();
    this.audio.playBossDefeat?.();

    this.juice.triggerSlowMo(0.4, 550);
    this.juice.triggerShake(10);
    this.juice.spawnSparkBurst({ x: BOSS_X, y: BOSS_Y }, '#facc15', 26);
    this.juice.spawnSparkBurst(
      { x: BOSS_X - 24, y: BOSS_Y + 14 },
      '#38bdf8',
      18,
    );
    this.juice.spawnSparkBurst(
      { x: BOSS_X + 20, y: BOSS_Y - 12 },
      '#4ade80',
      18,
    );

    const updatedSave = this.storage.recordProtocolRun(
      ev.timeMs,
      ev.score,
      true,
      CLEAR_COINS_REWARD,
    );

    this.analyticsBuf.trackEvent('game_run_ended', {
      gameId: 'gully-protocol',
      score: ev.score,
      wave: 3,
      bestScore: updatedSave.protocolBestScore,
      won: true,
    });

    this.reportRoundCompleteOnce();

    if (!this.destroyed) {
      this.syncHud();
      this.overlay.showReportCard({
        timeMs: ev.timeMs,
        score: ev.score,
        scrollBotsSmashed: ev.scrollBotsSmashed,
        iceSticksGrabbed: ev.iceSticksGrabbed,
        coinsAwarded: CLEAR_COINS_REWARD,
      });
    }
  }

  private handleGameOver(
    ev: Extract<ProtocolEvent, { type: 'game-over' }>,
  ): void {
    if (this.runEndHandled) return;
    this.runEndHandled = true;
    this.heldLeft = false;
    this.heldRight = false;

    this.audio.setProtocolThemeTempo?.(false);
    this.audio.stopProtocolTheme?.();
    this.audio.playDefeatTone?.();

    const updatedSave = this.storage.recordProtocolRun(
      ev.timeMs,
      ev.score,
      false,
      0,
    );

    this.analyticsBuf.trackEvent('game_run_ended', {
      gameId: 'gully-protocol',
      score: ev.score,
      wave: ev.stage,
      bestScore: updatedSave.protocolBestScore,
      won: false,
    });

    this.reportRoundCompleteOnce();

    if (!this.destroyed) {
      this.syncHud();
      this.overlay.showGameOver(ev.stage, ev.score);
    }
  }

  private reportRoundCompleteOnce(): void {
    if (this.roundCompleteFiredForAttempt) return;
    this.roundCompleteFiredForAttempt = true;
    this.context.onRoundComplete?.('gully-protocol');
  }

  private syncHud(): void {
    this.overlay.updateHud(getProtocolHudSnapshot(this.state));
  }

  private renderFrame(shakeOffset: { x: number; y: number }): void {
    this.renderer.render({
      state: this.state,
      juice: this.juice,
      shakeOffset,
      elapsedSec: this.elapsedSec,
    });
  }

  private syncResponsiveLayout(): void {
    if (this.destroyed) return;
    let isPortrait = false;
    const hasWindowDims =
      typeof window !== 'undefined' &&
      window.innerWidth > 0 &&
      window.innerHeight > 0;
    const viewportPortrait = hasWindowDims
      ? window.innerWidth < window.innerHeight
      : false;
    const rect = this.root.getBoundingClientRect?.();
    if (rect && rect.width > 0 && rect.height > 0) {
      isPortrait =
        rect.width < rect.height || (viewportPortrait && rect.width <= 640);
    } else if (hasWindowDims) {
      isPortrait = viewportPortrait || window.innerWidth <= 540;
    }
    this.overlay.updateLayoutMode(isPortrait);
  }

  private bindEvents(): void {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('keydown', this.handleWindowKeyDown);
      window.addEventListener('keyup', this.handleWindowKeyUp);
      window.addEventListener('blur', this.handleWindowBlur);
      window.addEventListener('resize', this.handleWindowResize);
    }

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    this.canvas.addEventListener?.('pointerdown', this.handleCanvasPointerDown);

    if (typeof ResizeObserver === 'function' && this.root) {
      try {
        this.resizeObserver = new ResizeObserver(() => {
          this.syncResponsiveLayout();
        });
        this.resizeObserver.observe(this.root);
      } catch {
        this.resizeObserver = null;
      }
    }
  }

  private scheduleNextFrame(): void {
    if (this.destroyed) return;
    if (typeof requestAnimationFrame === 'function') {
      this.rafId = requestAnimationFrame((nowMs) => {
        this.tick(nowMs);
        this.scheduleNextFrame();
      });
    }
  }

  private nowMs(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    if (this.rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }

    this.audio.setProtocolThemeTempo?.(false);
    this.audio.stopProtocolTheme?.();

    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('keydown', this.handleWindowKeyDown);
      window.removeEventListener('keyup', this.handleWindowKeyUp);
      window.removeEventListener('blur', this.handleWindowBlur);
      window.removeEventListener('resize', this.handleWindowResize);
    }

    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }

    this.canvas.removeEventListener?.('pointerdown', this.handleCanvasPointerDown);

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    this.overlay.destroy();
    this.renderer.destroy();
    this.juice.reset();
    this.cleanupStyles();
    this.canvas.remove?.();
    this.root.remove?.();
  }
}
