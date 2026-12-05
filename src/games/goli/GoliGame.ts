import { analytics, trackEvent } from '../../engine/analytics';
import { InputController } from '../../engine/input';
import { JuiceManager } from '../../engine/juice';
import {
  clamp,
  createRng,
  dist,
  hashString,
  normalize,
  sub,
  vec2,
} from '../../engine/math';
import {
  isWorldSettled,
  launchStriker,
  predictTrajectory,
  stepPhysics,
} from '../../engine/physics';
import { GameRenderer } from '../../engine/renderer';
import type {
  AimState,
  IAudioEngine,
  IStorageService,
  PhysicsEvent,
  PhysicsWorld,
  Vec2,
} from '../../engine/types';
import { MAX_SHOT_SPEED } from '../../engine/types';
import type { GoliOverlayFactory, IGoliOverlays } from '../../ui/contracts';
import type { GameLaunchContext, MountedGameSession } from '../gameRegistry';
import { chooseRivalShot } from './ai';
import {
  buildDailyShareText,
  getDailyPuzzle,
  getLocalDateKey,
} from './dailyChallenge';
import {
  buildEndlessShareText,
  computeEndlessRoundCoins,
  createEndlessRoundSpec,
  MAX_ENDLESS_HEARTS,
} from './endless';
import { getRivalById, RIVALS } from './rivals';
import {
  computeCoinReward,
  computeMatchStars,
  createDailyWorld,
  createEndlessWorld,
  createRivalWorld,
  evaluateTurnOutcome,
  getRemainingTargetCount,
  prepareTurnStriker,
  syncPlayerStrikerSpec,
} from './rules';
import type {
  CourtyardStyle,
  DailyPuzzleSpec,
  EndlessRoundSpec,
  MatchPhase,
  MatchSnapshot,
  RivalSpec,
} from './types';

const AI_TELEGRAPH_DURATION_MS = 320;
const AI_SIM_SPEED_MULTIPLIER = 1.45;
const INTRO_AUTO_DISMISS_MS = 1400;
const SUDDEN_DEATH_BANNER_MS = 1200;
const ENDLESS_CLEAR_BANNER_MS = 900;
const MAX_SHOT_DURATION_SEC = 6.2;

let sessionFirstFlickTracked = false;

export interface GoliGameOptions {
  context: GameLaunchContext;
  overlayFactory: GoliOverlayFactory;
}

export class GoliGame implements MountedGameSession {
  private readonly context: GameLaunchContext;
  private readonly audio: IAudioEngine;
  private readonly storage: IStorageService;
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: GameRenderer;
  private readonly juice: JuiceManager;
  private readonly overlays: IGoliOverlays;
  private readonly input: InputController;

  private mode: 'rival' | 'daily' | 'endless';
  private rival: RivalSpec;
  private dailyPuzzle: DailyPuzzleSpec | null = null;
  private endlessRoundSpec: EndlessRoundSpec | null = null;
  private world!: PhysicsWorld;
  private courtyardStyle: CourtyardStyle = 'sunny-asphalt';
  private currentStrikerId: string;

  private phase: MatchPhase = 'intro';
  private turn: 'player' | 'ai' = 'player';
  private playerScore = 0;
  private aiScore = 0;
  private playerShots = 0;
  private combo = 0;
  private maxComboThisMatch = 0;
  private bankShotsThisMatch = 0;
  private scratchesThisMatch = 0;
  private isSuddenDeath = false;
  private winner: 'player' | 'ai' | null = null;
  private starsEarned = 0;
  private coinsEarned = 0;

  private dailyShotsLeft = 3;
  private dailyShareText: string | undefined;
  private dailyShotLog: Array<'hit' | 'bank' | 'miss' | 'scratch'> = [];

  private endlessRound = 1;
  private endlessStreak = 0;
  private endlessHearts = MAX_ENDLESS_HEARTS;
  private endlessTotalCoins = 0;
  private endlessShareText: string | undefined;
  private pendingEndlessAdvance = false;

  private activeQuip: MatchSnapshot['activeQuip'] = null;
  private aimState: AimState | null = null;
  private aiTelegraph: { from: Vec2; to: Vec2; progress: number } | null = null;
  private pendingAiVelocity: Vec2 | null = null;
  private phaseTimerMs = 0;

  private physState = { accumulator: 0 };
  private activeLaunchArc = { y: 515, minX: 54, maxX: 306 };
  private rng: () => number;
  private lastSlideSoundMs = 0;
  private lastSlideX = 180;

  private shotSlowMoTriggered = false;
  private shotScratched = false;
  private shotEvents: PhysicsEvent[] = [];
  private preserveSpotNextTurn = false;
  private isComboContinuation = false;
  private roundCompleteReported = false;

  private rafId = 0;
  private lastFrameMs = 0;
  private elapsedSec = 0;
  private destroyed = false;

  constructor(options: GoliGameOptions) {
    this.context = options.context;
    this.audio = options.context.audio;
    this.storage = options.context.storage;
    this.mode = options.context.mode;
    this.rival = getRivalById(options.context.rivalId ?? RIVALS[0].id);
    this.currentStrikerId =
      this.mode === 'daily'
        ? 'classic-kanche'
        : this.storage.load().strikers.selectedId;
    this.rng = createRng(hashString(`${this.mode}:${this.rival.id}:init`));

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'goli-canvas';
    this.canvas.setAttribute('data-testid', 'game-canvas');
    if (this.canvas.style) {
      this.canvas.style.touchAction = 'none';
    }
    this.context.container.appendChild(this.canvas);

    this.renderer = new GameRenderer(this.canvas);
    this.juice = options.context.juice ?? new JuiceManager();

    this.overlays = options.overlayFactory(
      this.context.container,
      {
        onRestart: () => this.resetMatch(),
        onBackToMap: () => (this.context.onExitToMap ?? this.context.onExitToHub)(),
        onToggleMute: () => this.handleToggleMute(),
        onOpenLocker: () => this.context.onOpenLocker(),
        onNextRival: () => this.advanceToNextRival(),
        onStartEndless: () => {
          if (this.context.onStartEndless) {
            this.context.onStartEndless();
          } else {
            this.mode = 'endless';
            this.resetMatch();
          }
        },
        onDismissIntro: () => this.dismissIntro(),
      },
      this.audio,
      this.storage,
    );

    this.resetMatch();

    this.input = new InputController(this.canvas, {
      getStrikerPos: () => this.getActivePlayerStrikerPos(),
      canAim: () =>
        !this.destroyed && this.phase === 'player-aim' && this.turn === 'player',
      canSlideBaseline: () =>
        !this.destroyed &&
        this.phase === 'player-aim' &&
        this.turn === 'player' &&
        (this.mode === 'daily' || !this.isComboContinuation),
      launchArc: this.activeLaunchArc,
      onSlideStriker: (x) => this.handleSlideStriker(x),
      onAimUpdate: (aim) => {
        this.aimState = aim;
      },
      onFire: (vel) => this.handlePlayerFire(vel),
      onTapSkip: () => this.handleTapSkip(),
      computePreview: (vel) =>
        predictTrajectory(this.world, 'player-striker', vel, 34),
    });

    this.lastFrameMs =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.scheduleNextFrame();
  }

  private resetMatch(): void {
    this.juice.reset();
    this.overlays.hideMatchEnd();
    this.overlays.hideQuip();

    this.currentStrikerId =
      this.mode === 'daily'
        ? 'classic-kanche'
        : this.storage.load().strikers.selectedId;
    this.turn = 'player';
    this.playerScore = 0;
    this.aiScore = 0;
    this.playerShots = 0;
    this.combo = 0;
    this.maxComboThisMatch = 0;
    this.bankShotsThisMatch = 0;
    this.scratchesThisMatch = 0;
    this.isSuddenDeath = false;
    this.winner = null;
    this.starsEarned = 0;
    this.coinsEarned = 0;
    this.dailyShareText = undefined;
    this.dailyShotLog = [];
    this.endlessRound = 1;
    this.endlessStreak = 0;
    this.endlessHearts = MAX_ENDLESS_HEARTS;
    this.endlessTotalCoins = 0;
    this.endlessShareText = undefined;
    this.pendingEndlessAdvance = false;
    this.phaseTimerMs = 0;
    this.aimState = null;
    this.aiTelegraph = null;
    this.pendingAiVelocity = null;
    this.shotSlowMoTriggered = false;
    this.shotScratched = false;
    this.shotEvents = [];
    this.preserveSpotNextTurn = false;
    this.isComboContinuation = false;
    this.roundCompleteReported = false;
    this.physState.accumulator = 0;

    if (this.mode === 'daily') {
      this.endlessRoundSpec = null;
      const dateKey = getLocalDateKey();
      this.dailyPuzzle = getDailyPuzzle(dateKey);
      this.dailyShotsLeft = this.dailyPuzzle.maxShots;
      this.courtyardStyle = this.dailyPuzzle.board.courtyardStyle;
      this.world = createDailyWorld(this.dailyPuzzle, this.currentStrikerId);
      this.rng = createRng(hashString(`daily:${dateKey}`));
      this.phase = 'player-aim';
      this.activeQuip = {
        speaker: 'announcer',
        text: this.dailyPuzzle.subtitle,
      };
      this.syncHud();
      this.overlays.showQuip(
        'announcer',
        `DAILY #${this.dailyPuzzle.puzzleNumber}`,
        this.dailyPuzzle.subtitle,
        undefined,
        2000,
      );
    } else if (this.mode === 'endless') {
      this.dailyPuzzle = null;
      this.endlessRoundSpec = createEndlessRoundSpec(this.endlessRound);
      this.courtyardStyle = this.endlessRoundSpec.board.courtyardStyle;
      this.world = createEndlessWorld(this.endlessRoundSpec, this.currentStrikerId);
      this.rng = createRng(hashString(`endless:${this.endlessRound}`));
      this.phase = 'player-aim';
      this.activeQuip = {
        speaker: 'announcer',
        text: `3 HEARTS • Clear the ring to keep your streak alive!`,
      };
      this.syncHud();
      this.overlays.showQuip(
        'announcer',
        this.endlessRoundSpec.title,
        '3 HEARTS • Knock out targets to build your streak!',
        undefined,
        1600,
      );
    } else {
      this.dailyPuzzle = null;
      this.endlessRoundSpec = null;
      this.courtyardStyle = this.rival.board.courtyardStyle;
      this.world = createRivalWorld(this.rival, this.currentStrikerId);
      this.rng = createRng(
        hashString(`rival:${this.rival.id}:${Date.now() & 0xffff}`),
      );
      const isFirstTimeInstantPlay =
        this.rival.order === 1 && !this.storage.load().tutorialSeen;
      if (isFirstTimeInstantPlay) {
        this.phase = 'player-aim';
        this.phaseTimerMs = 0;
        this.activeQuip = null;
        this.syncHud();
      } else {
        this.phase = 'intro';
        this.phaseTimerMs = INTRO_AUTO_DISMISS_MS;
        this.activeQuip = {
          speaker: 'rival',
          text: this.rival.introQuip,
        };
        // Update snapshot BEFORE showQuip so goliOverlays knows phase === 'intro'
        this.syncHud();
        this.overlays.showQuip(
          'rival',
          `${this.rival.name} • ${this.rival.nickname}`,
          this.rival.introQuip,
          this.rival.avatarPalette,
          INTRO_AUTO_DISMISS_MS + 400,
        );
      }
    }

    Object.assign(this.activeLaunchArc, this.world.zones.launchArc);
  }

  private advanceToNextRival(): void {
    const next = RIVALS.find((r) => r.order === this.rival.order + 1);
    if (!next) {
      (this.context.onExitToMap ?? this.context.onExitToHub)();
      return;
    }
    this.rival = next;
    this.mode = 'rival';
    this.resetMatch();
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

  private dismissIntro(): void {
    if (this.phase !== 'intro') return;
    if (this.pendingEndlessAdvance) {
      this.advanceToNextEndlessRound();
      return;
    }
    this.phase = 'player-aim';
    this.phaseTimerMs = 0;
    this.activeQuip = null;
    this.overlays.hideQuip();
    this.syncHud();
  }

  private advanceToNextEndlessRound(): void {
    this.pendingEndlessAdvance = false;
    this.roundCompleteReported = false;
    this.phaseTimerMs = 0;
    this.overlays.hideQuip();
    this.activeQuip = null;
    this.preserveSpotNextTurn = false;
    this.isComboContinuation = false;
    this.combo = 0;
    this.endlessRoundSpec = createEndlessRoundSpec(this.endlessRound);
    this.courtyardStyle = this.endlessRoundSpec.board.courtyardStyle;
    this.world = createEndlessWorld(this.endlessRoundSpec, this.currentStrikerId);
    Object.assign(this.activeLaunchArc, this.world.zones.launchArc);
    this.phase = 'player-aim';
    this.syncHud();
  }

  private handleTapSkip(): void {
    if (this.destroyed) return;
    if (this.phase === 'intro') {
      this.audio.playUiTap();
      this.dismissIntro();
    } else if (this.phase === 'ai-telegraph') {
      this.firePendingAiShot();
    } else if (this.phase === 'sudden-death-banner') {
      this.phaseTimerMs = 0;
      this.overlays.hideQuip();
      this.activeQuip = null;
      this.beginTurn(this.turn);
    }
  }

  private getActivePlayerStrikerPos(): Vec2 | null {
    const striker = this.world.marbles.find(
      (m) => m.id === 'player-striker' && !m.removed,
    );
    return striker ? { x: striker.pos.x, y: striker.pos.y } : null;
  }

  private handleSlideStriker(x: number): void {
    if (this.phase !== 'player-aim' || this.turn !== 'player') return;
    const striker = this.world.marbles.find(
      (m) => m.id === 'player-striker' && !m.removed,
    );
    if (!striker) return;

    const arc = this.world.zones.launchArc;
    const nextX = clamp(x, arc.minX, arc.maxX);
    striker.pos.x = nextX;
    striker.pos.y = arc.y;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (
      Math.abs(nextX - this.lastSlideX) >= 4 &&
      now - this.lastSlideSoundMs >= 95
    ) {
      this.lastSlideX = nextX;
      this.lastSlideSoundMs = now;
      this.audio.playChalkScrape(0.6);
    }
  }

  private handlePlayerFire(velocity: Vec2): void {
    if (this.destroyed || this.phase !== 'player-aim' || this.turn !== 'player') {
      return;
    }

    // Ensure equipped striker matches locker selection right up to shot release
    this.syncEquippedStriker();

    const isFirstVisit = !this.storage.load().tutorialSeen;
    if (isFirstVisit) {
      this.storage.markTutorialSeen();
    }
    this.storage.markGameHintSeen?.('goli');
    if (!sessionFirstFlickTracked) {
      sessionFirstFlickTracked = true;
      trackEvent('first_flick_completed', {
        timeToFirstFlickMs: analytics.getSessionAgeMs(),
        isFirstVisit,
      });
    }

    this.overlays.hideQuip();
    this.activeQuip = null;
    this.aimState = null;

    const striker = this.world.marbles.find(
      (m) => m.id === 'player-striker' && !m.removed,
    );
    if (!striker) return;

    const power = clamp(
      Math.hypot(velocity.x, velocity.y) / MAX_SHOT_SPEED,
      0.1,
      1,
    );
    this.audio.playFlickLaunch(power);
    this.juice.spawnChalkBurst(striker.pos, 8, '#fff3d6');

    this.playerShots += 1;
    this.shotSlowMoTriggered = false;
    this.shotScratched = false;
    this.shotEvents = [];
    this.physState.accumulator = 0;
    this.phase = 'simulating';

    launchStriker(this.world, 'player-striker', velocity);
    this.syncHud();
  }

  private firePendingAiShot(): void {
    if (this.destroyed || this.phase !== 'ai-telegraph') return;
    const vel = this.pendingAiVelocity ?? vec2(0, -520);
    this.pendingAiVelocity = null;
    this.aiTelegraph = null;

    const aiStriker = this.world.marbles.find(
      (m) => m.id === 'rival-striker' && !m.removed,
    );
    if (aiStriker) {
      this.juice.spawnChalkBurst(aiStriker.pos, 8, '#f5b971');
    }

    const power = clamp(Math.hypot(vel.x, vel.y) / MAX_SHOT_SPEED, 0.15, 1);
    this.audio.playFlickLaunch(power);

    this.shotSlowMoTriggered = false;
    this.shotScratched = false;
    this.shotEvents = [];
    this.physState.accumulator = 0;
    this.phase = 'simulating';

    launchStriker(this.world, 'rival-striker', vel);
    this.syncHud();
  }

  private syncEquippedStriker(): void {
    if (this.mode === 'daily') return;
    const selectedId = this.storage.load().strikers.selectedId;
    if (selectedId !== this.currentStrikerId) {
      this.currentStrikerId = selectedId;
      syncPlayerStrikerSpec(this.world, selectedId);
      this.syncHud();
    }
  }

  private scheduleNextFrame(): void {
    if (this.destroyed) return;
    if (typeof requestAnimationFrame === 'function') {
      this.rafId = requestAnimationFrame((nowMs) => this.tick(nowMs));
    }
  }

  public shouldShowTutorialHand(): boolean {
    return (
      !this.storage.load().tutorialSeen &&
      this.phase === 'player-aim' &&
      this.turn === 'player' &&
      this.playerShots === 0
    );
  }

  public getSnapshot(): MatchSnapshot {
    return this.buildSnapshot();
  }

  private tick(nowMs: number): void {
    if (this.destroyed) return;
    const realDtMs = clamp(nowMs - this.lastFrameMs, 0, 64);
    this.lastFrameMs = nowMs;
    this.elapsedSec += realDtMs / 1000;

    if (this.phase === 'player-aim') {
      this.syncEquippedStriker();
    } else if (this.phase === 'intro') {
      this.phaseTimerMs -= realDtMs;
      if (this.phaseTimerMs <= 0) {
        this.dismissIntro();
      }
    } else if (this.phase === 'sudden-death-banner') {
      this.phaseTimerMs -= realDtMs;
      if (this.phaseTimerMs <= 0) {
        this.overlays.hideQuip();
        this.activeQuip = null;
        this.beginTurn(this.turn);
      }
    } else if (this.phase === 'ai-telegraph') {
      this.phaseTimerMs -= realDtMs;
      if (this.aiTelegraph) {
        this.aiTelegraph.progress = clamp(
          1 - this.phaseTimerMs / AI_TELEGRAPH_DURATION_MS,
          0,
          1,
        );
      }
      if (this.phaseTimerMs <= 0) {
        this.firePendingAiShot();
      }
    }

    const juiceStep = this.juice.update(realDtMs);

    if (this.phase === 'simulating' && juiceStep.simDt > 0) {
      this.checkSuddenDeathClosePassSlowMo();
      const simDt =
        this.turn === 'ai' && !this.isSuddenDeath
          ? juiceStep.simDt * AI_SIM_SPEED_MULTIPLIER
          : juiceStep.simDt;
      const events = stepPhysics(this.world, simDt, this.physState);

      if (this.world.elapsedShotTime >= MAX_SHOT_DURATION_SEC) {
        for (const m of this.world.marbles) {
          m.vel.x = 0;
          m.vel.y = 0;
        }
        this.world.shotActive = false;
        events.push({ type: 'settled' });
      }

      this.handlePhysicsEvents(events);
    }

    const showTutorialHand = this.shouldShowTutorialHand();

    this.renderer.render({
      world: this.world,
      courtyardStyle: this.courtyardStyle,
      aim: this.aimState,
      aiTelegraph: this.aiTelegraph,
      juice: this.juice,
      shakeOffset: juiceStep.shakeOffset,
      isSuddenDeath: this.isSuddenDeath,
      showTutorialHand,
      elapsedSec: this.elapsedSec,
    });

    this.scheduleNextFrame();
  }

  private checkSuddenDeathClosePassSlowMo(): void {
    if (!this.isSuddenDeath || this.shotSlowMoTriggered) return;
    const strikerId = this.world.activeStrikerId;
    if (!strikerId) return;

    const striker = this.world.marbles.find(
      (m) => m.id === strikerId && !m.removed,
    );
    const raja = this.world.marbles.find(
      (m) => m.kind === 'raja' && !m.removed,
    );
    if (!striker || !raja) return;

    const speed = Math.hypot(striker.vel.x, striker.vel.y);
    if (speed < 130) return;

    const d = dist(striker.pos, raja.pos);
    if (d <= striker.radius + raja.radius + 16) {
      this.shotSlowMoTriggered = true;
      this.juice.triggerSlowMo(0.36, 440);
    }
  }

  private handlePhysicsEvents(events: PhysicsEvent[]): void {
    let settled = false;
    this.shotEvents.push(...events);

    for (const ev of events) {
      if (ev.type === 'marble-hit') {
        this.audio.playMarbleClack(ev.speed, 1.0);
        if (ev.speed > 240) {
          const hitA = this.world.marbles.find((m) => m.id === ev.aId);
          const hitB = this.world.marbles.find((m) => m.id === ev.bId);
          const dir =
            hitA && hitB ? normalize(sub(hitB.pos, hitA.pos)) : vec2(1, 0);
          this.juice.triggerShake(clamp(ev.speed / 135, 1.5, 5.5), dir);
          this.juice.spawnSparkBurst(
            ev.pos,
            ev.isTargetHit ? '#ffd966' : '#fff3d6',
            10,
          );
        }
        if (ev.isTargetHit && ev.speed > 420) {
          this.juice.triggerHitStop(32);
        }
      } else if (ev.type === 'obstacle-hit') {
        this.audio.playObstacleHit(ev.obstacleKind, ev.speed);
        this.juice.spawnChalkBurst(ev.pos, 7, '#fff3d6');
        if (ev.speed > 260) {
          this.juice.triggerShake(clamp(ev.speed / 165, 1.0, 4.0));
        }
      } else if (ev.type === 'ring-exit') {
        if (!this.shotScratched) {
          this.combo += 1;
        }
        const liveCombo = Math.max(1, this.combo);
        this.audio.playRingExit(liveCombo, ev.kind === 'raja', ev.bankShot);
        this.juice.spawnSparkBurst(
          ev.pos,
          ev.kind === 'raja' ? '#ffd447' : '#38b764',
          ev.kind === 'raja' ? 22 : 14,
        );
        this.juice.triggerHitStop(ev.kind === 'raja' ? 65 : 34);
        this.juice.triggerShake(ev.kind === 'raja' ? 8 : 4.5);

        const label =
          ev.kind === 'raja'
            ? 'RAJA +2!'
            : ev.bankShot
              ? 'BANK +1!'
              : liveCombo >= 2
                ? `COMBO x${liveCombo}!`
                : '+1!';
        const color =
          ev.kind === 'raja'
            ? '#ffd447'
            : ev.bankShot
              ? '#56f2ff'
              : '#38b764';
        this.juice.spawnPopup(ev.pos, label, color);
      } else if (ev.type === 'scratch') {
        this.shotScratched = true;
        this.audio.playScratchFoul();
        this.juice.triggerShake(6);
        this.juice.spawnChalkBurst(ev.pos, 16, '#ff5a5f');
        this.juice.spawnPopup(ev.pos, 'FOUL! -1', '#ff5a5f');
      } else if (ev.type === 'settled') {
        settled = true;
      }
    }

    if (settled || isWorldSettled(this.world)) {
      const allShotEvents = this.shotEvents;
      this.shotEvents = [];
      this.resolveShot(allShotEvents);
    }
  }

  private resolveShot(events: PhysicsEvent[]): void {
    const shooter = this.turn;
    const outcome = evaluateTurnOutcome({
      mode: this.mode,
      world: this.world,
      shooter,
      events,
      playerScore: this.playerScore,
      aiScore: this.aiScore,
      isSuddenDeath: this.isSuddenDeath,
      rival: this.mode === 'rival' ? this.rival : undefined,
      dailyShotsLeft: this.dailyShotsLeft,
    });

    this.playerScore = outcome.playerScore;
    this.aiScore = outcome.aiScore;
    this.isSuddenDeath = outcome.isSuddenDeath;
    this.bankShotsThisMatch += outcome.bankShotCount;

    if (outcome.scratched) {
      this.scratchesThisMatch += 1;
      this.combo = 0;
    } else if (outcome.pointsScoredByShooter === 0) {
      this.combo = 0;
    }
    this.maxComboThisMatch = Math.max(this.maxComboThisMatch, this.combo);

    if (this.mode === 'endless') {
      if (outcome.scratched || outcome.pointsScoredByShooter === 0) {
        this.endlessHearts = Math.max(0, this.endlessHearts - 1);
        this.combo = 0;
        this.preserveSpotNextTurn = false;
        this.isComboContinuation = false;

        if (this.endlessHearts <= 0) {
          this.finishMatch('ai');
          return;
        }

        this.overlays.showQuip(
          'announcer',
          outcome.scratched ? 'FOUL! -1 HEART' : 'MISS! -1 HEART',
          `${this.endlessHearts} ${this.endlessHearts === 1 ? 'heart' : 'hearts'} left! Keep your cool!`,
          undefined,
          1300,
        );
        this.beginTurn('player');
        return;
      }

      if (outcome.winner === 'player') {
        this.endlessStreak += 1;
        const roundCoins = computeEndlessRoundCoins({
          roundCleared: this.endlessStreak,
          bankShots: outcome.bankShotCount,
          maxCombo: Math.max(1, this.combo),
        });
        this.endlessTotalCoins += roundCoins;
        this.storage.addCoins(roundCoins);
        this.storage.recordEndlessStreak(this.endlessStreak);
        this.endlessRound += 1;
        this.audio.playVictoryFanfare();
        this.pendingEndlessAdvance = true;
        this.phase = 'intro';
        this.phaseTimerMs = ENDLESS_CLEAR_BANNER_MS;
        this.syncHud();
        this.overlays.showQuip(
          'announcer',
          `🔥 STREAK ${this.endlessStreak}!`,
          `Board cleared! +${roundCoins} coins — Round ${this.endlessRound} next!`,
          undefined,
          ENDLESS_CLEAR_BANNER_MS + 150,
        );
        this.reportRoundComplete();
        return;
      }

      this.preserveSpotNextTurn = true;
      this.isComboContinuation = true;
      this.beginTurn('player');
      return;
    }

    if (this.mode === 'daily') {
      this.dailyShotsLeft = Math.max(0, this.dailyShotsLeft - 1);
      this.dailyShotLog.push(
        outcome.scratched
          ? 'scratch'
          : outcome.bankShotCount > 0
            ? 'bank'
            : outcome.pointsScoredByShooter > 0
              ? 'hit'
              : 'miss',
      );
    }

    if (outcome.winner !== null) {
      this.finishMatch(outcome.winner);
      return;
    }

    if (outcome.nextTurn !== shooter) {
      this.combo = 0;
    }
    const shooterContinues =
      this.mode === 'rival' &&
      !this.isSuddenDeath &&
      !outcome.triggerSuddenDeath &&
      !outcome.scratched &&
      outcome.pointsScoredByShooter > 0 &&
      outcome.nextTurn === shooter;
    this.preserveSpotNextTurn = shooterContinues;
    this.isComboContinuation = shooterContinues && outcome.nextTurn === 'player';
    this.turn = outcome.nextTurn;

    if (outcome.triggerSuddenDeath) {
      this.phase = 'sudden-death-banner';
      this.phaseTimerMs = SUDDEN_DEATH_BANNER_MS;
      this.audio.playSuddenDeathHeartbeat();
      this.activeQuip = {
        speaker: 'announcer',
        text: 'Golden Raja Goli (+2 pts)! 1-shot-per-turn pressure!',
      };
      this.syncHud();
      this.overlays.showQuip(
        'announcer',
        '⚡ SUDDEN DEATH!',
        'Golden Raja Goli (+2 pts)! 1-shot-per-turn pressure!',
        undefined,
        SUDDEN_DEATH_BANNER_MS + 250,
      );
      return;
    }

    if (outcome.rajaRespawnedForTie) {
      this.audio.playSuddenDeathHeartbeat();
      this.overlays.showQuip(
        'announcer',
        'TIED UP!',
        'Golden Raja re-spotted — sink it to take the crown!',
        undefined,
        1500,
      );
    } else if (this.mode === 'rival' && outcome.scratched) {
      this.overlays.showQuip(
        'rival',
        this.rival.name,
        this.rival.scratchQuip,
        this.rival.avatarPalette,
        1600,
      );
    } else if (
      this.mode === 'rival' &&
      outcome.bankShotCount > 0 &&
      shooter === 'player'
    ) {
      this.overlays.showQuip(
        'rival',
        this.rival.name,
        this.rival.bankQuip,
        this.rival.avatarPalette,
        1600,
      );
    }

    this.beginTurn(this.turn);
  }

  private beginTurn(turn: 'player' | 'ai'): void {
    this.turn = turn;
    const preserveSpot = this.preserveSpotNextTurn;
    this.preserveSpotNextTurn = false;

    if (turn === 'player' || this.mode === 'daily') {
      this.currentStrikerId =
        this.mode === 'daily'
          ? 'classic-kanche'
          : this.storage.load().strikers.selectedId;
      prepareTurnStriker(
        this.world,
        'player',
        this.currentStrikerId,
        this.mode === 'rival' ? this.rival : undefined,
        undefined,
        preserveSpot,
      );
      this.phase = 'player-aim';
      this.aiTelegraph = null;
      this.pendingAiVelocity = null;
      this.syncHud();
      return;
    }

    const arc = this.world.zones.launchArc;
    const aiLaunchX =
      arc.minX + 26 + this.rng() * Math.max(20, arc.maxX - arc.minX - 52);
    prepareTurnStriker(
      this.world,
      'ai',
      this.currentStrikerId,
      this.rival,
      aiLaunchX,
      preserveSpot,
    );

    const choice = chooseRivalShot(
      this.world,
      'rival-striker',
      this.rival,
      this.rng,
    );
    const aiStriker = this.world.marbles.find(
      (m) => m.id === 'rival-striker' && !m.removed,
    );

    this.pendingAiVelocity = choice.velocity;
    this.aiTelegraph = {
      from: aiStriker
        ? { x: aiStriker.pos.x, y: aiStriker.pos.y }
        : vec2(aiLaunchX, arc.y),
      to: choice.targetPreview,
      progress: 0,
    };
    this.phase = 'ai-telegraph';
    this.phaseTimerMs = AI_TELEGRAPH_DURATION_MS;
    this.syncHud();
  }

  private finishMatch(winner: 'player' | 'ai'): void {
    this.phase = 'match-end';
    this.winner = winner;
    this.aimState = null;
    this.aiTelegraph = null;
    this.pendingAiVelocity = null;

    const won = winner === 'player';

    if (this.mode === 'endless') {
      const updatedSave = this.storage.recordEndlessStreak(this.endlessStreak);
      this.starsEarned = 0;
      this.coinsEarned = this.endlessTotalCoins;
      this.endlessShareText = buildEndlessShareText({
        streak: this.endlessStreak,
        bestStreak: updatedSave.bestEndlessStreak,
        coinsEarned: this.endlessTotalCoins,
        bankShots: this.bankShotsThisMatch,
        maxCombo: this.maxComboThisMatch,
      });
      trackEvent('endless_run_ended', {
        streak: this.endlessStreak,
        bestStreak: updatedSave.bestEndlessStreak,
      });
    } else if (this.mode === 'daily' && this.dailyPuzzle) {
      this.starsEarned = won ? 3 : 0;
      let streak = this.storage.load().daily.streak;

      if (won) {
        const updated = this.storage.recordDailyCompletion(
          this.dailyPuzzle.dateKey,
          {
            shots: Math.max(1, this.playerShots),
            bankShot: this.bankShotsThisMatch > 0,
            combo: this.maxComboThisMatch,
          },
        );
        streak = updated.daily.streak;
      }

      this.coinsEarned = computeCoinReward({
        mode: 'daily',
        won,
        baseReward: 75,
        stars: this.starsEarned,
        bankShots: this.bankShotsThisMatch,
        maxCombo: this.maxComboThisMatch,
        streak,
      });

      if (this.coinsEarned > 0) {
        this.storage.addCoins(this.coinsEarned);
      }

      this.dailyShareText = buildDailyShareText({
        dateKey: this.dailyPuzzle.dateKey,
        puzzleNumber: this.dailyPuzzle.puzzleNumber,
        title: this.dailyPuzzle.title,
        shotsUsed: this.playerShots,
        maxShots: this.dailyPuzzle.maxShots,
        bankShots: this.bankShotsThisMatch,
        maxCombo: this.maxComboThisMatch,
        streak,
        won,
        shotLog: this.dailyShotLog,
      });
    } else {
      this.starsEarned = computeMatchStars({
        won,
        playerShots: Math.max(1, this.playerShots),
        parShots: this.rival.parShots,
        playerScore: this.playerScore,
        aiScore: this.aiScore,
        scratches: this.scratchesThisMatch,
      });
      this.coinsEarned = computeCoinReward({
        mode: 'rival',
        won,
        baseReward: this.rival.coinReward,
        stars: this.starsEarned,
        bankShots: this.bankShotsThisMatch,
        maxCombo: this.maxComboThisMatch,
      });

      this.storage.recordRivalResult(
        this.rival.id,
        won,
        this.starsEarned,
        Math.max(1, this.playerShots),
      );
      if (this.coinsEarned > 0) {
        this.storage.addCoins(this.coinsEarned);
      }
      if (this.rival.order === 1) {
        trackEvent('match_1_completed', {
          won,
          shotsTaken: this.playerShots,
        });
      }
    }

    if (won || (this.mode === 'endless' && this.endlessStreak >= 1)) {
      this.audio.playVictoryFanfare();
    } else {
      this.audio.playDefeatTone();
    }

    const snapshot = this.buildSnapshot();
    const hasNextRival =
      this.mode === 'rival' && this.rival.order < RIVALS.length;

    this.overlays.updateSnapshot(snapshot, this.audio.isMuted());
    this.overlays.showMatchEnd(snapshot, hasNextRival);
    this.reportRoundComplete();
  }

  private reportRoundComplete(): void {
    if (this.destroyed || this.roundCompleteReported) return;
    this.roundCompleteReported = true;
    this.context.onRoundComplete?.('goli');
  }

  private buildSnapshot(): MatchSnapshot {
    return {
      mode: this.mode,
      phase: this.phase,
      turn: this.turn,
      playerScore: this.playerScore,
      aiScore: this.aiScore,
      playerShots: this.playerShots,
      combo: this.combo,
      maxComboThisMatch: this.maxComboThisMatch,
      bankShotsThisMatch: this.bankShotsThisMatch,
      scratchesThisMatch: this.scratchesThisMatch,
      remainingTargets: getRemainingTargetCount(this.world),
      isSuddenDeath: this.isSuddenDeath,
      parShots:
        this.mode === 'daily'
          ? (this.dailyPuzzle?.maxShots ?? 3)
          : this.rival.parShots,
      winner: this.winner,
      starsEarned: this.starsEarned,
      coinsEarned: this.coinsEarned,
      dailyDateKey: this.dailyPuzzle?.dateKey,
      dailyTitle: this.dailyPuzzle?.title,
      dailyShotsLeft: this.mode === 'daily' ? this.dailyShotsLeft : undefined,
      dailyMaxShots:
        this.mode === 'daily' ? this.dailyPuzzle?.maxShots : undefined,
      dailyShareText: this.dailyShareText,
      endlessStreak: this.mode === 'endless' ? this.endlessStreak : undefined,
      endlessHearts: this.mode === 'endless' ? this.endlessHearts : undefined,
      endlessMaxHearts: this.mode === 'endless' ? MAX_ENDLESS_HEARTS : undefined,
      bestEndlessStreak:
        this.mode === 'endless' ? this.storage.load().bestEndlessStreak : undefined,
      endlessShareText: this.endlessShareText,
      rival: this.mode === 'rival' ? this.rival : undefined,
      activeQuip: this.activeQuip,
    };
  }

  private syncHud(): void {
    this.overlays.updateSnapshot(this.buildSnapshot(), this.audio.isMuted());
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.aimState = null;
    this.aiTelegraph = null;
    this.pendingAiVelocity = null;
    this.input.destroy();
    this.renderer.destroy();
    this.overlays.destroy();
    this.juice.reset();
    this.canvas.remove();
  }
}
