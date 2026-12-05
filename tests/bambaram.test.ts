import { describe, expect, it } from 'vitest';
import { analytics, type RecordedAnalyticsEvent } from '../src/engine/analytics';
import { dist } from '../src/engine/math';
import { StorageService } from '../src/engine/storage';
import type { IAudioEngine } from '../src/engine/types';
import { BambaramGame } from '../src/games/bambaram/BambaramGame';
import {
  BambaramOverlays,
  type BambaramOverlayCallbacks,
  type IBambaramOverlays,
} from '../src/games/bambaram/BambaramOverlays';
import { BAMBARAM_GAME_MODULE } from '../src/games/bambaram/index';
import {
  advanceNextWave,
  buildBambaramShareText,
  computeWaveCoinReward,
  computeWhipLaunchResult,
  computeWhipTension,
  createBambaramState,
  getBambaramSnapshot,
  getWaveRivalCount,
  launchPlayerTop,
  spawnSpinBoostPickup,
  stepBambaram,
  triggerNailBash,
} from '../src/games/bambaram/rules';
import {
  ARENA_CENTER,
  ARENA_RADIUS,
  BOOST_RPM_AMOUNT,
  MAX_WHIP_PULL,
  NAIL_BASH_COOLDOWN_SEC,
  NAIL_BASH_KNOCKBACK_BONUS,
  NAIL_BASH_RPM_COST,
  SWEET_SPOT_MAX,
  SWEET_SPOT_MIN,
  WOBBLE_RPM_THRESHOLD,
  type BambaramEvent,
} from '../src/games/bambaram/types';

function createSpyAudio(): {
  audio: IAudioEngine & { stopTopSpinHum: () => void };
  calls: string[];
} {
  const calls: string[] = [];
  const audio: IAudioEngine & { stopTopSpinHum: () => void } = {
    unlock() {},
    setMuted() {},
    isMuted: () => false,
    playMarbleClack() {},
    playObstacleHit() {},
    playChalkScrape() {},
    playFlickLaunch() {},
    playRingExit(combo: number) {
      calls.push(`playRingExit:${combo}`);
    },
    playScratchFoul() {
      calls.push('playScratchFoul');
    },
    playSuddenDeathHeartbeat() {},
    playVictoryFanfare() {
      calls.push('playVictoryFanfare');
    },
    playDefeatTone() {
      calls.push('playDefeatTone');
    },
    playUiTap() {
      calls.push('playUiTap');
    },
    playStoneShatter() {},
    playStoneStack(step: number) {
      calls.push(`playStoneStack:${step}`);
    },
    playWoodCrack() {},
    playTopSpinHum(rpmRatio: number) {
      calls.push(`playTopSpinHum:${rpmRatio.toFixed(2)}`);
    },
    stopTopSpinHum() {
      calls.push('stopTopSpinHum');
    },
    playMetalClash(intensity: number) {
      calls.push(`playMetalClash:${intensity.toFixed(2)}`);
    },
    playWhoosh() {
      calls.push('playWhoosh');
    },
  };
  return { audio, calls };
}

describe('Bambaram Module Contract', () => {
  it('exports BAMBARAM_GAME_MODULE with exact StreetGameModule metadata', () => {
    expect(BAMBARAM_GAME_MODULE.id).toBe('bambaram');
    expect(BAMBARAM_GAME_MODULE.title).toBe('BAMBARAM');
    expect(BAMBARAM_GAME_MODULE.subtitle).toBe('Spinning Top Battle');
    expect(BAMBARAM_GAME_MODULE.badge).toBe('PLAY');
    expect(BAMBARAM_GAME_MODULE.status).toBe('playable');
    expect(BAMBARAM_GAME_MODULE.accentColor).toBe('#38b764');
    expect(typeof BAMBARAM_GAME_MODULE.mount).toBe('function');
  });
});

describe('Bambaram Whip-Launch & Sweet Spot', () => {
  it('maps tension to 70%-100% RPM and awards TURBO SPIN inside 82%-96% sweet spot', () => {
    const low = computeWhipLaunchResult(0);
    expect(low.startingRpm).toBeGreaterThanOrEqual(70);
    expect(low.startingRpm).toBeLessThan(100);
    expect(low.isTurbo).toBe(false);
    expect(low.knockbackMultiplier).toBe(1.0);

    const justBelow = computeWhipLaunchResult(SWEET_SPOT_MIN - 0.01);
    expect(justBelow.isTurbo).toBe(false);
    expect(justBelow.startingRpm).toBeGreaterThanOrEqual(70);
    expect(justBelow.startingRpm).toBeLessThan(100);

    for (const t of [SWEET_SPOT_MIN, 0.89, SWEET_SPOT_MAX]) {
      const turbo = computeWhipLaunchResult(t);
      expect(turbo.isTurbo).toBe(true);
      expect(turbo.startingRpm).toBe(100);
      expect(turbo.knockbackMultiplier).toBeGreaterThan(1.2);
    }

    const overPulled = computeWhipLaunchResult(1.0);
    expect(overPulled.isTurbo).toBe(false);
    expect(overPulled.startingRpm).toBeGreaterThanOrEqual(70);
    expect(overPulled.startingRpm).toBeLessThan(100);

    // Quick whip-swipe speed increases tension cleanly while remaining clamped <= 1
    expect(computeWhipTension(55, MAX_WHIP_PULL, 0)).toBeCloseTo(55 / MAX_WHIP_PULL, 5);
    expect(computeWhipTension(55, MAX_WHIP_PULL, 900)).toBeGreaterThan(55 / MAX_WHIP_PULL);
    expect(computeWhipTension(MAX_WHIP_PULL, MAX_WHIP_PULL, 2000)).toBe(1);
  });

  it('launches player top inside the chalk ring and activates turbo trail state', () => {
    const state = createBambaramState('whip-test');
    expect(state.phase).toBe('whip-launch');
    expect(state.rivals).toHaveLength(2);

    const outcome = launchPlayerTop(state, 0.88, { x: 0.2, y: -1 });
    expect(outcome.isTurbo).toBe(true);
    expect(outcome.startingRpm).toBe(100);
    expect(state.phase).toBe('wave-active');
    expect(state.player.rpm).toBe(100);
    expect(state.player.isTurbo).toBe(true);
    expect(dist(state.player.pos, ARENA_CENTER)).toBeLessThan(ARENA_RADIUS);
    expect(Math.hypot(state.player.vel.x, state.player.vel.y)).toBeGreaterThan(180);
  });
});

describe('Bambaram Steering, RPM Decay & Wobble', () => {
  it('steers player smoothly toward pointer with momentum and triggers WOBBLE below 25% RPM', () => {
    const state = createBambaramState('steer-wobble');
    launchPlayerTop(state, 0.4);
    state.player.pos = { x: ARENA_CENTER.x, y: ARENA_CENTER.y };
    state.player.vel = { x: 0, y: 0 };

    // Steer right toward (240, 330)
    const steerTarget = { x: ARENA_CENTER.x + 60, y: ARENA_CENTER.y };
    for (let i = 0; i < 15; i++) {
      stepBambaram(state, 1 / 60, steerTarget);
    }
    expect(state.hasSteeredOnce).toBe(true);
    expect(state.player.pos.x).toBeGreaterThan(ARENA_CENTER.x + 5);
    expect(state.player.vel.x).toBeGreaterThan(20);
    expect(state.player.trail.length).toBeGreaterThan(0);

    // Lower RPM just above wobble threshold and step to cross below 25%
    state.player.pos = { x: ARENA_CENTER.x, y: ARENA_CENTER.y };
    state.player.vel = { x: 0, y: 0 };
    state.player.rpm = WOBBLE_RPM_THRESHOLD + 0.1;

    let sawWobbleStart = false;
    for (let i = 0; i < 20; i++) {
      const { events } = stepBambaram(state, 1 / 60, null);
      if (events.some((e) => e.type === 'wobble-start')) {
        sawWobbleStart = true;
      }
    }
    expect(sawWobbleStart).toBe(true);
    expect(state.player.rpm).toBeLessThan(WOBBLE_RPM_THRESHOLD);
    expect(state.player.isWobbling).toBe(true);
  });
});

describe('Bambaram Clash Physics, Boost Pickups & Ring-Out Waves', () => {
  it('resolves top-to-top impulse clash with knockback scaled by RPM & Turbo Spin', () => {
    const state = createBambaramState('clash-test');
    launchPlayerTop(state, 0.89); // Turbo Spin 100% RPM

    const rival = state.rivals[0];
    state.rivals[1].pos = { x: ARENA_CENTER.x - 90, y: ARENA_CENTER.y - 70 };
    state.player.pos = { x: ARENA_CENTER.x - 10, y: ARENA_CENTER.y };
    state.player.vel = { x: 240, y: 0 };
    rival.pos = { x: ARENA_CENTER.x + 16, y: ARENA_CENTER.y };
    rival.vel = { x: -40, y: 0 };
    rival.rpm = 70;

    const beforeRpm = state.player.rpm;
    const { events } = stepBambaram(state, 1 / 60, null);
    const clash = events.find((e) => e.type === 'clash' && e.isPlayerInvolved);

    expect(clash).toBeDefined();
    expect(rival.vel.x).toBeGreaterThan(150);
    expect(state.player.rpm).toBeLessThan(beforeRpm);
  });

  it('triggers Nail Bash lunge with 0.9s cooldown, 4% RPM stamina cost, and +35% knockback impulse bonus on impact', () => {
    const baseState = createBambaramState('bash-baseline');
    launchPlayerTop(baseState, 0.5); // non-turbo
    baseState.rivals[1].pos = { x: ARENA_CENTER.x - 100, y: ARENA_CENTER.y - 80 };
    baseState.player.pos = { x: ARENA_CENTER.x - 10, y: ARENA_CENTER.y };
    baseState.player.vel = { x: 260, y: 0 };
    baseState.player.rpm = 80;
    baseState.rivals[0].pos = { x: ARENA_CENTER.x + 15, y: ARENA_CENTER.y };
    baseState.rivals[0].vel = { x: 0, y: 0 };
    baseState.rivals[0].rpm = 80;

    const baseStep = stepBambaram(baseState, 1 / 60, null);
    expect(baseStep.events.some((e) => e.type === 'clash' && e.isPlayerInvolved)).toBe(true);
    const baselineRivalSpeed = baseState.rivals[0].vel.x;

    // Identical clash geometry, except Nail Bash active on player
    const bashState = createBambaramState('bash-active');
    launchPlayerTop(bashState, 0.5);
    bashState.rivals[1].pos = { x: ARENA_CENTER.x - 100, y: ARENA_CENTER.y - 80 };
    bashState.player.pos = { x: ARENA_CENTER.x - 10, y: ARENA_CENTER.y };
    bashState.player.rpm = 80 + NAIL_BASH_RPM_COST;
    bashState.rivals[0].pos = { x: ARENA_CENTER.x + 15, y: ARENA_CENTER.y };
    bashState.rivals[0].vel = { x: 0, y: 0 };
    bashState.rivals[0].rpm = 80;

    const bashRes = triggerNailBash(bashState, bashState.rivals[0].pos);
    expect(bashRes.triggered).toBe(true);
    expect(bashRes.events[0]?.type).toBe('nail-bash');
    expect(bashState.player.rpm).toBe(80);
    expect(bashState.player.bashCooldown).toBeCloseTo(NAIL_BASH_COOLDOWN_SEC, 5);
    expect(bashState.player.bashTimer).toBeGreaterThan(0);

    // Match pre-impact speed exactly to isolate the +35% knockback bonus
    bashState.player.vel = { x: 260, y: 0 };
    const bashStep = stepBambaram(bashState, 1 / 60, null);
    const bashClash = bashStep.events.find(
      (e): e is Extract<(typeof bashStep.events)[number], { type: 'clash' }> =>
        e.type === 'clash' && e.isPlayerInvolved,
    );
    expect(bashClash).toBeDefined();
    expect(bashClash!.intensity).toBeGreaterThanOrEqual(0.95);
    expect(bashState.rivals[0].vel.x / baselineRivalSpeed).toBeGreaterThanOrEqual(
      NAIL_BASH_KNOCKBACK_BONUS - 0.05,
    );

    // Cooldown prevents spamming immediately; expires cleanly after 0.9s
    expect(triggerNailBash(bashState, { x: ARENA_CENTER.x + 40, y: ARENA_CENTER.y }).triggered).toBe(false);
    for (let i = 0; i < 60; i++) {
      stepBambaram(bashState, 1 / 60, null);
    }
    expect(bashState.player.bashCooldown).toBe(0);
    expect(triggerNailBash(bashState, { x: ARENA_CENTER.x + 40, y: ARENA_CENTER.y }).triggered).toBe(true);
  });

  it('collects Spin Boost pickup for +22% RPM recovery and clears wobble', () => {
    const state = createBambaramState('boost-test');
    launchPlayerTop(state, 0.5);
    state.player.pos = { x: ARENA_CENTER.x, y: ARENA_CENTER.y };
    state.player.vel = { x: 0, y: 0 };
    state.player.rpm = 18;
    state.player.isWobbling = true;

    const pickup = spawnSpinBoostPickup(state);
    expect(dist(pickup.pos, ARENA_CENTER)).toBeLessThan(ARENA_RADIUS);
    pickup.pos = { x: state.player.pos.x + 4, y: state.player.pos.y };

    const { events } = stepBambaram(state, 1 / 60, null);
    const boostEv = events.find((e) => e.type === 'boost-pickup');
    expect(boostEv).toBeDefined();
    expect(state.pickups).toHaveLength(0);
    expect(state.player.rpm).toBeGreaterThanOrEqual(18 + BOOST_RPM_AMOUNT - 1);
    expect(state.player.isWobbling).toBe(false);
  });

  it('scores rival ring-out KOs, rewards 15 + wave * 10 coins on Wave Clear, and scales rival count to 4', () => {
    expect(getWaveRivalCount(1)).toBe(2);
    expect(getWaveRivalCount(2)).toBe(3);
    expect(getWaveRivalCount(3)).toBe(3);
    expect(getWaveRivalCount(4)).toBe(4);
    expect(computeWaveCoinReward(1)).toBe(25);
    expect(computeWaveCoinReward(2)).toBe(35);

    const state = createBambaramState('wave-clear-test');
    launchPlayerTop(state, 0.88);
    state.player.pos = { x: ARENA_CENTER.x, y: ARENA_CENTER.y };
    state.player.vel = { x: 0, y: 0 };

    // Push both wave 1 rivals outside chalk ring
    state.rivals[0].pos = { x: ARENA_CENTER.x + ARENA_RADIUS + 6, y: ARENA_CENTER.y };
    state.rivals[1].pos = { x: ARENA_CENTER.x - ARENA_RADIUS - 6, y: ARENA_CENTER.y };

    const { events } = stepBambaram(state, 1 / 60, null);
    const ringOuts = events.filter((e) => e.type === 'ring-out' && !e.isPlayer);
    const waveClear = events.find((e) => e.type === 'wave-clear');

    expect(ringOuts).toHaveLength(2);
    expect(state.koCount).toBe(2);
    expect(waveClear).toBeDefined();
    if (waveClear && waveClear.type === 'wave-clear') {
      expect(waveClear.coinsAwarded).toBe(25);
    }
    expect(state.coinsEarned).toBe(25);
    expect(state.phase).toBe('wave-clear');

    advanceNextWave(state);
    expect(state.wave).toBe(2);
    expect(state.phase).toBe('whip-launch');
    expect(state.rivals).toHaveLength(3);
  });

  it('ends the run on self ring-out or 0% RPM spin-out', () => {
    // Self ring-out
    const sRing = createBambaramState('self-ring-out');
    launchPlayerTop(sRing, 0.5);
    sRing.player.pos = { x: ARENA_CENTER.x + ARENA_RADIUS + 8, y: ARENA_CENTER.y };
    const ringRes = stepBambaram(sRing, 1 / 60, null);
    expect(sRing.phase).toBe('game-over');
    expect(sRing.lossReason).toBe('ring-out');
    expect(ringRes.events.some((e) => e.type === 'ring-out' && e.isPlayer)).toBe(true);

    // Self spin-out
    const sSpin = createBambaramState('self-spin-out');
    launchPlayerTop(sSpin, 0.5);
    sSpin.player.pos = { x: ARENA_CENTER.x, y: ARENA_CENTER.y };
    sSpin.player.vel = { x: 0, y: 0 };
    sSpin.player.rpm = 0.02;
    const spinRes = stepBambaram(sSpin, 1 / 60, null);
    expect(sSpin.phase).toBe('game-over');
    expect(sSpin.lossReason).toBe('spin-out');
    expect(spinRes.events.some((e) => e.type === 'spin-out')).toBe(true);

    const share = buildBambaramShareText({
      wave: 3,
      koCount: 7,
      bestKO: 7,
      coinsEarned: 60,
      lossReason: 'spin-out',
    });
    expect(share).toContain('BAMBARAM');
    expect(share).toContain('Wave 3');
    expect(share).toContain('7 KOs');
    expect(getBambaramSnapshot(sSpin).playerRpm).toBe(0);
  });
});

describe('BambaramGame Integration, Persistence & Analytics', () => {
  it('handles whip-launch audio/analytics, end-of-run defeat audio, and storage.recordBambaramRun persistence', () => {
    const scope = globalThis as unknown as {
      document?: unknown;
      requestAnimationFrame?: unknown;
      cancelAnimationFrame?: unknown;
      __GULLY_ANALYTICS__?: unknown;
    };
    const hadDocument = Object.prototype.hasOwnProperty.call(scope, 'document');
    const prevDocument = scope.document;
    const hadRaf = Object.prototype.hasOwnProperty.call(scope, 'requestAnimationFrame');
    const prevRaf = scope.requestAnimationFrame;
    const hadCancelRaf = Object.prototype.hasOwnProperty.call(scope, 'cancelAnimationFrame');
    const prevCancelRaf = scope.cancelAnimationFrame;
    const hadGlobalAnalytics = Object.prototype.hasOwnProperty.call(scope, '__GULLY_ANALYTICS__');
    const prevGlobalAnalytics = scope.__GULLY_ANALYTICS__;

    let game: BambaramGame | null = null;

    try {
      type PointerListener = (event: PointerEvent) => void;
      const listeners = new Map<string, Set<PointerListener>>();
      const attrs = new Map<string, string>();
      let rafCallback: ((t: number) => void) | null = null;
      const invokeRaf = (time: number): void => {
        rafCallback?.(time);
      };
      let nextRafId = 1;
      let canvasRemoved = false;
      let endOfRunBestKO = -1;
      let endOfRunBestWave = -1;

      const stubCanvas = {
        className: '',
        width: 0,
        height: 0,
        style: {} as Record<string, string>,
        setAttribute(name: string, value: string) {
          attrs.set(name, value);
        },
        getAttribute(name: string) {
          return attrs.get(name) ?? null;
        },
        getContext() {
          return null;
        },
        getBoundingClientRect() {
          return {
            left: 0,
            top: 0,
            right: 360,
            bottom: 640,
            width: 360,
            height: 640,
            x: 0,
            y: 0,
            toJSON() {
              return {};
            },
          };
        },
        addEventListener(type: string, fn: PointerListener) {
          const set = listeners.get(type) ?? new Set<PointerListener>();
          set.add(fn);
          listeners.set(type, set);
        },
        removeEventListener(type: string, fn: PointerListener) {
          listeners.get(type)?.delete(fn);
        },
        setPointerCapture() {},
        hasPointerCapture() {
          return false;
        },
        releasePointerCapture() {},
        remove() {
          canvasRemoved = true;
        },
      };

      const stubContainer = {
        appendChild(child: unknown) {
          return child;
        },
      } as unknown as HTMLElement;

      scope.document = {
        createElement(tag: string) {
          if (tag === 'canvas') return stubCanvas;
          return {};
        },
      };
      scope.requestAnimationFrame = (cb: (t: number) => void) => {
        rafCallback = cb;
        return nextRafId++;
      };
      scope.cancelAnimationFrame = () => {};

      const testStorage = new StorageService('test_bambaram_persistence', null);
      const { audio, calls } = createSpyAudio();
      analytics.clear();

      const stubOverlays: IBambaramOverlays = {
        updateHud() {},
        showEndOfRun(_snapshot, bestKO, bestWave) {
          endOfRunBestKO = bestKO;
          endOfRunBestWave = bestWave;
        },
        hideEndOfRun() {},
        destroy() {},
      };

      game = new BambaramGame({
        context: {
          container: stubContainer,
          audio,
          storage: testStorage,
          mode: 'endless',
          onExitToHub: () => {},
          onOpenLocker: () => {},
        },
        overlayFactory: () => stubOverlays,
      });

      expect(attrs.get('data-testid')).toBe('game-canvas');
      expect(stubCanvas.className).toBe('goli-canvas');
      expect(stubCanvas.style.touchAction).toBe('none');

      const startedEv = analytics
        .getRecentEvents()
        .find((e): e is RecordedAnalyticsEvent<'game_started'> => e.name === 'game_started');
      expect(startedEv?.props).toEqual({ gameId: 'bambaram', mode: 'arcade' });

      const dispatchPointer = (
        type: 'pointerdown' | 'pointermove' | 'pointerup',
        clientX: number,
        clientY: number,
      ) => {
        const event = {
          pointerId: 1,
          isPrimary: true,
          button: 0,
          pointerType: 'mouse',
          clientX,
          clientY,
        } as unknown as PointerEvent;
        for (const fn of listeners.get(type) ?? []) {
          fn(event);
        }
      };

      // Pull back 80px (0.888 tension -> Turbo Spin sweet spot!) and release
      dispatchPointer('pointerdown', 180, 520);
      dispatchPointer('pointermove', 180, 600);
      dispatchPointer('pointerup', 180, 600);

      expect(calls).toContain('playWhoosh');
      expect(calls.some((c) => c.startsWith('playTopSpinHum:'))).toBe(true);

      // Drive simulation frames until player spins out (0% RPM) or gets ringed out
      let t = performance.now() + 50;
      const internalState = (game as unknown as { state: ReturnType<typeof createBambaramState> })
        .state;
      // Clear wave 1 first to verify wave coin persistence through run end!
      internalState.rivals[0].pos = { x: ARENA_CENTER.x + ARENA_RADIUS + 8, y: ARENA_CENTER.y };
      internalState.rivals[1].pos = { x: ARENA_CENTER.x - ARENA_RADIUS - 8, y: ARENA_CENTER.y };
      invokeRaf(t);
      expect(internalState.coinsEarned).toBe(25);
      expect(internalState.koCount).toBe(2);
      expect(calls).toContain('playVictoryFanfare');

      // Advance to Wave 2, re-launch, then drain RPM to trigger spin-out defeat
      advanceNextWave(internalState);
      dispatchPointer('pointerdown', 180, 520);
      dispatchPointer('pointermove', 180, 600);
      dispatchPointer('pointerup', 180, 600);

      internalState.player.pos = { x: ARENA_CENTER.x, y: ARENA_CENTER.y };
      internalState.player.vel = { x: 0, y: 0 };
      internalState.player.rpm = 0.05;
      t += 50;
      invokeRaf(t);

      expect(internalState.phase).toBe('game-over');
      expect(calls).toContain('playDefeatTone');
      expect(calls).toContain('playScratchFoul');
      expect(endOfRunBestKO).toBe(2);
      expect(endOfRunBestWave).toBe(2);

      const saved = testStorage.load();
      expect(saved.bambaramBestWave).toBe(2);
      expect(saved.bambaramBestKO).toBe(2);
      expect(saved.coins).toBe(60 + 25);

      const endedEv = analytics
        .getRecentEvents()
        .find((e): e is RecordedAnalyticsEvent<'game_run_ended'> => e.name === 'game_run_ended');
      expect(endedEv?.props).toEqual({
        gameId: 'bambaram',
        score: 2,
        wave: 2,
        bestScore: 2,
        won: true,
      });

      game.destroy();
      game = null;
      expect(canvasRemoved).toBe(true);
    } finally {
      game?.destroy();
      analytics.clear();
      if (hadDocument) {
        scope.document = prevDocument;
      } else {
        delete scope.document;
      }
      if (hadRaf) {
        scope.requestAnimationFrame = prevRaf;
      } else {
        delete scope.requestAnimationFrame;
      }
      if (hadCancelRaf) {
        scope.cancelAnimationFrame = prevCancelRaf;
      } else {
        delete scope.cancelAnimationFrame;
      }
      if (hadGlobalAnalytics) {
        scope.__GULLY_ANALYTICS__ = prevGlobalAnalytics;
      } else {
        delete scope.__GULLY_ANALYTICS__;
      }
    }
  });

  it('supports Nail Bash via quick tap & Space (not while dragging), renders ◀ HOME / HOME / PLAY AGAIN, tracks seenGameHints, and cleans up spin-hum + listeners on destroy()', () => {
    const scope = globalThis as unknown as {
      document?: unknown;
      window?: unknown;
      requestAnimationFrame?: unknown;
      cancelAnimationFrame?: unknown;
    };
    const hadDocument = Object.prototype.hasOwnProperty.call(scope, 'document');
    const prevDocument = scope.document;
    const hadWindow = Object.prototype.hasOwnProperty.call(scope, 'window');
    const prevWindow = scope.window;
    const hadRaf = Object.prototype.hasOwnProperty.call(scope, 'requestAnimationFrame');
    const prevRaf = scope.requestAnimationFrame;
    const hadCancelRaf = Object.prototype.hasOwnProperty.call(scope, 'cancelAnimationFrame');
    const prevCancelRaf = scope.cancelAnimationFrame;

    let game: BambaramGame | null = null;
    let overlays: BambaramOverlays | null = null;

    try {
      type PointerListener = (event: PointerEvent) => void;
      type KeyListener = (event: KeyboardEvent) => void;
      const canvasListeners = new Map<string, Set<PointerListener>>();
      const windowListeners = new Map<string, Set<KeyListener>>();
      const activeRafs = new Map<number, (t: number) => void>();
      const cancelledRafIds: number[] = [];
      let nextRafId = 1;
      let canvasRemoved = false;

      const makeStubElement = () => ({
        className: '',
        innerHTML: '',
        textContent: '',
        disabled: false,
        value: '',
        style: {},
        setAttribute() {},
        addEventListener() {},
        remove() {},
        querySelector() {
          return makeStubElement();
        },
      });

      const appended: Array<Record<string, unknown>> = [];
      const stubCanvas = {
        className: '',
        width: 0,
        height: 0,
        style: {} as Record<string, string>,
        setAttribute() {},
        getAttribute: () => null,
        getContext: () => null,
        getBoundingClientRect: () => ({
          left: 0,
          top: 0,
          right: 360,
          bottom: 640,
          width: 360,
          height: 640,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }),
        addEventListener(type: string, fn: PointerListener) {
          const set = canvasListeners.get(type) ?? new Set<PointerListener>();
          set.add(fn);
          canvasListeners.set(type, set);
        },
        removeEventListener(type: string, fn: PointerListener) {
          canvasListeners.get(type)?.delete(fn);
        },
        setPointerCapture() {},
        hasPointerCapture: () => false,
        releasePointerCapture() {},
        remove() {
          canvasRemoved = true;
        },
      };

      const stubContainer = {
        appendChild(child: Record<string, unknown>) {
          appended.push(child);
          return child;
        },
      } as unknown as HTMLElement;

      scope.document = {
        createElement: (tag: string) =>
          tag === 'canvas' ? stubCanvas : makeStubElement(),
      };
      scope.window = {
        addEventListener(type: string, fn: KeyListener) {
          const set = windowListeners.get(type) ?? new Set<KeyListener>();
          set.add(fn);
          windowListeners.set(type, set);
        },
        removeEventListener(type: string, fn: KeyListener) {
          windowListeners.get(type)?.delete(fn);
        },
      };
      scope.requestAnimationFrame = (cb: (t: number) => void) => {
        const id = nextRafId++;
        activeRafs.set(id, cb);
        return id;
      };
      scope.cancelAnimationFrame = (id: number) => {
        cancelledRafIds.push(id);
        activeRafs.delete(id);
      };

      const storage = new StorageService('test_bambaram_nail_bash_lifecycle', null);
      const { audio, calls } = createSpyAudio();

      // Verify BambaramOverlays copy
      overlays = new BambaramOverlays(
        stubContainer,
        { onBackToMap() {}, onRestart() {}, onToggleMute() {} },
        audio,
        storage,
        analytics,
      );
      const hudHtml = String(appended[0]?.innerHTML ?? '');
      expect(hudHtml).toContain('data-testid="hud-back-btn"');
      expect(hudHtml).toContain('◀ HOME');
      expect(hudHtml).not.toContain('◀ MAP');

      overlays.showEndOfRun(
        {
          wave: 2,
          phase: 'game-over',
          koCount: 3,
          coinsEarned: 25,
          lastWaveCoins: 25,
          playerRpm: 0,
          isTurbo: false,
          isWobbling: false,
          rivalsRemaining: 1,
          totalRivalsInWave: 3,
          lossReason: 'spin-out',
        },
        3,
        2,
      );
      const modalHtml = String(appended[1]?.innerHTML ?? '');
      expect(modalHtml).toContain('data-testid="postmatch-rematch-btn"');
      expect(modalHtml).toContain('PLAY AGAIN');
      expect(modalHtml).toContain('data-testid="postmatch-map-btn"');
      expect(modalHtml).toContain('HOME');
      expect(modalHtml).not.toMatch(/>\s*MAP\s*</);
      overlays.destroy();
      overlays = null;

      // Mount BambaramGame on fresh storage
      game = new BambaramGame({
        context: {
          container: stubContainer,
          audio,
          storage,
          mode: 'endless',
          onExitToHub: () => {},
          onOpenLocker: () => {},
        },
      });

      expect(game.shouldShowWhipHint()).toBe(true);
      expect(windowListeners.get('keydown')?.size).toBe(1);
      expect(activeRafs.size).toBe(1);

      const dispatchPointer = (
        type: 'pointerdown' | 'pointermove' | 'pointerup',
        clientX: number,
        clientY: number,
      ) => {
        const event = {
          pointerId: 1,
          isPrimary: true,
          button: 0,
          pointerType: 'mouse',
          clientX,
          clientY,
        } as unknown as PointerEvent;
        for (const fn of canvasListeners.get(type) ?? []) {
          fn(event);
        }
      };

      const dispatchSpace = () => {
        for (const fn of windowListeners.get('keydown') ?? []) {
          fn({
            code: 'Space',
            target: null,
            preventDefault() {},
          } as unknown as KeyboardEvent);
        }
      };

      // Whip-launch marks seenGameHints('bambaram') and hides hint
      dispatchPointer('pointerdown', 180, 520);
      dispatchPointer('pointermove', 180, 600);
      dispatchPointer('pointerup', 180, 600);
      expect(storage.load().seenGameHints).toContain('bambaram');
      expect(game.shouldShowWhipHint()).toBe(false);

      // Quick tap toward target triggers Nail Bash (0.95 metal clash + -4% RPM + 0.9s cooldown)
      const state = game.getState();
      expect(state.phase).toBe('wave-active');
      state.player.pos = { x: ARENA_CENTER.x, y: ARENA_CENTER.y + 40 };
      state.player.vel = { x: 0, y: 0 };
      const rpmBeforeTap = state.player.rpm;
      calls.length = 0;

      dispatchPointer('pointerdown', ARENA_CENTER.x, ARENA_CENTER.y - 20);
      dispatchPointer('pointerup', ARENA_CENTER.x, ARENA_CENTER.y - 20);

      expect(calls).toContain('playMetalClash:0.95');
      expect(state.player.rpm).toBeCloseTo(rpmBeforeTap - NAIL_BASH_RPM_COST, 4);
      expect(state.player.bashCooldown).toBeCloseTo(NAIL_BASH_COOLDOWN_SEC, 4);

      // Advance simulation past 0.9s cooldown safely at arena center
      state.player.pos = { x: ARENA_CENTER.x, y: ARENA_CENTER.y };
      state.player.vel = { x: 0, y: 0 };
      let simNow = performance.now();
      for (let i = 0; i < 65; i++) {
        simNow += 16.7;
        state.player.pos = { x: ARENA_CENTER.x, y: ARENA_CENTER.y };
        state.player.vel = { x: 0, y: 0 };
        const pending = Array.from(activeRafs.values());
        activeRafs.clear();
        for (const cb of pending) cb(simNow);
      }
      expect(state.phase).toBe('wave-active');
      expect(state.player.bashCooldown).toBe(0);

      // Space key must NOT trigger while pointer is dragging
      calls.length = 0;
      dispatchPointer('pointerdown', 180, 320);
      dispatchPointer('pointermove', 210, 300);
      dispatchSpace();
      expect(calls.includes('playMetalClash:0.95')).toBe(false);
      dispatchPointer('pointerup', 210, 300);

      // Space key DOES trigger when pointer is NOT dragging
      const rpmBeforeSpace = state.player.rpm;
      dispatchSpace();
      expect(calls).toContain('playMetalClash:0.95');
      expect(state.player.rpm).toBeCloseTo(rpmBeforeSpace - NAIL_BASH_RPM_COST, 4);

      // Destroy cancels rAF, stops spin-hum, removes pointer & keydown listeners, and guards post-destroy ticks
      const stopCountBeforeDestroy = calls.filter((c) => c === 'stopTopSpinHum').length;
      const staleRafs = Array.from(activeRafs.values());
      game.destroy();
      game = null;

      expect(cancelledRafIds.length).toBeGreaterThanOrEqual(1);
      expect(activeRafs.size).toBe(0);
      expect(canvasRemoved).toBe(true);
      expect(windowListeners.get('keydown')?.size ?? 0).toBe(0);
      for (const evType of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
        expect(canvasListeners.get(evType)?.size ?? 0).toBe(0);
      }
      expect(calls.filter((c) => c === 'stopTopSpinHum').length).toBeGreaterThan(
        stopCountBeforeDestroy,
      );

      // Stale rAF callback after destroy must not fire spin-hum
      calls.length = 0;
      for (const cb of staleRafs) cb(simNow + 100);
      expect(calls.some((c) => c.startsWith('playTopSpinHum'))).toBe(false);

      // Second launch with seenGameHints skips whip hint
      const game2 = new BambaramGame({
        context: {
          container: stubContainer,
          audio,
          storage,
          mode: 'endless',
          onExitToHub: () => {},
          onOpenLocker: () => {},
        },
      });
      game = game2;
      expect(game2.shouldShowWhipHint()).toBe(false);
      game2.destroy();
      game = null;
    } finally {
      overlays?.destroy();
      game?.destroy();
      if (hadDocument) scope.document = prevDocument;
      else delete scope.document;
      if (hadWindow) scope.window = prevWindow;
      else delete scope.window;
      if (hadRaf) scope.requestAnimationFrame = prevRaf;
      else delete scope.requestAnimationFrame;
      if (hadCancelRaf) scope.cancelAnimationFrame = prevCancelRaf;
      else delete scope.cancelAnimationFrame;
    }
  });

  it('wires context.onRoundComplete on wave-clear and finishRun() without double-firing or firing on mid-wave restart/exit', () => {
    const scope = globalThis as unknown as {
      document?: unknown;
      window?: unknown;
      requestAnimationFrame?: unknown;
      cancelAnimationFrame?: unknown;
    };
    const hadDocument = Object.prototype.hasOwnProperty.call(scope, 'document');
    const prevDocument = scope.document;
    const hadWindow = Object.prototype.hasOwnProperty.call(scope, 'window');
    const prevWindow = scope.window;
    const hadRaf = Object.prototype.hasOwnProperty.call(scope, 'requestAnimationFrame');
    const prevRaf = scope.requestAnimationFrame;
    const hadCancelRaf = Object.prototype.hasOwnProperty.call(scope, 'cancelAnimationFrame');
    const prevCancelRaf = scope.cancelAnimationFrame;

    let game: BambaramGame | null = null;

    try {
      type PointerListener = (event: PointerEvent) => void;
      const canvasListeners = new Map<string, Set<PointerListener>>();
      let rafCallback: ((t: number) => void) | null = null;
      const invokeRaf = (time: number): void => {
        rafCallback?.(time);
      };
      let nextRafId = 1;

      const stubCanvas = {
        className: '',
        width: 0,
        height: 0,
        style: {} as Record<string, string>,
        setAttribute() {},
        getAttribute: () => null,
        getContext: () => null,
        getBoundingClientRect: () => ({
          left: 0,
          top: 0,
          right: 360,
          bottom: 640,
          width: 360,
          height: 640,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }),
        addEventListener(type: string, fn: PointerListener) {
          const set = canvasListeners.get(type) ?? new Set<PointerListener>();
          set.add(fn);
          canvasListeners.set(type, set);
        },
        removeEventListener(type: string, fn: PointerListener) {
          canvasListeners.get(type)?.delete(fn);
        },
        setPointerCapture() {},
        hasPointerCapture: () => false,
        releasePointerCapture() {},
        remove() {},
      };

      const stubContainer = {
        appendChild(child: unknown) {
          return child;
        },
      } as unknown as HTMLElement;

      scope.document = {
        createElement: (tag: string) => (tag === 'canvas' ? stubCanvas : {}),
      };
      scope.window = {
        addEventListener() {},
        removeEventListener() {},
      };
      scope.requestAnimationFrame = (cb: (t: number) => void) => {
        rafCallback = cb;
        return nextRafId++;
      };
      scope.cancelAnimationFrame = () => {};

      const storage = new StorageService('test_bambaram_round_complete', null);
      const { audio } = createSpyAudio();
      const completedRounds: string[] = [];
      let overlayCallbacks: BambaramOverlayCallbacks | null = null;

      const stubOverlays: IBambaramOverlays = {
        updateHud() {},
        showEndOfRun() {},
        hideEndOfRun() {},
        destroy() {},
      };

      game = new BambaramGame({
        context: {
          container: stubContainer,
          audio,
          storage,
          mode: 'endless',
          onExitToMap: () => {},
          onExitToHub: () => {},
          onOpenLocker: () => {},
          onRoundComplete: (gameId) => {
            completedRounds.push(gameId);
          },
        },
        overlayFactory: (_parent, callbacks) => {
          overlayCallbacks = callbacks;
          return stubOverlays;
        },
      });

      const dispatchWhipLaunch = () => {
        const dispatch = (
          type: 'pointerdown' | 'pointermove' | 'pointerup',
          clientX: number,
          clientY: number,
        ) => {
          const event = {
            pointerId: 1,
            isPrimary: true,
            button: 0,
            pointerType: 'mouse',
            clientX,
            clientY,
          } as unknown as PointerEvent;
          for (const fn of canvasListeners.get(type) ?? []) {
            fn(event);
          }
        };
        dispatch('pointerdown', 180, 520);
        dispatch('pointermove', 180, 600);
        dispatch('pointerup', 180, 600);
      };

      const gameInternals = game as unknown as {
        handleSimEvents: (events: BambaramEvent[]) => void;
        finishRun: () => void;
      };

      // 1. Wave 1 clear fires onRoundComplete('bambaram') once
      dispatchWhipLaunch();
      let state = game.getState();
      state.rivals[0].pos = { x: ARENA_CENTER.x + ARENA_RADIUS + 8, y: ARENA_CENTER.y };
      state.rivals[1].pos = { x: ARENA_CENTER.x - ARENA_RADIUS - 8, y: ARENA_CENTER.y };
      let simNow = performance.now() + 30;
      invokeRaf(simNow);

      expect(state.phase).toBe('wave-clear');
      expect(completedRounds).toEqual(['bambaram']);

      // Repeated wave-clear event for the same wave does not double-fire
      gameInternals.handleSimEvents([
        {
          type: 'wave-clear',
          wave: 1,
          coinsAwarded: 25,
          totalCoins: 25,
        },
      ]);
      expect(completedRounds).toEqual(['bambaram']);

      // 2. Advance to Wave 2, re-launch, and lose Wave 2 via spin-out -> fires once more
      advanceNextWave(state);
      dispatchWhipLaunch();
      state.player.pos = { x: ARENA_CENTER.x, y: ARENA_CENTER.y };
      state.player.vel = { x: 0, y: 0 };
      state.player.rpm = 0.02;
      simNow += 30;
      invokeRaf(simNow);

      expect(state.phase).toBe('game-over');
      expect(state.lossReason).toBe('spin-out');
      expect(completedRounds).toEqual(['bambaram', 'bambaram']);

      // Repeated finishRun() / spin-out trigger does not double-fire
      gameInternals.finishRun();
      gameInternals.handleSimEvents([
        { type: 'spin-out', pos: { x: ARENA_CENTER.x, y: ARENA_CENTER.y } },
      ]);
      expect(completedRounds).toEqual(['bambaram', 'bambaram']);

      // 3. Restarting resets the wave guard; clearing Wave 1 then restarting/exiting mid-Wave 2
      // does NOT fire onRoundComplete for the aborted Wave 2
      completedRounds.length = 0;
      overlayCallbacks!.onRestart();
      state = game.getState();
      expect(state.wave).toBe(1);

      dispatchWhipLaunch();
      state.rivals[0].pos = { x: ARENA_CENTER.x + ARENA_RADIUS + 8, y: ARENA_CENTER.y };
      state.rivals[1].pos = { x: ARENA_CENTER.x - ARENA_RADIUS - 8, y: ARENA_CENTER.y };
      simNow += 30;
      invokeRaf(simNow);
      expect(completedRounds).toEqual(['bambaram']);

      advanceNextWave(state);
      dispatchWhipLaunch();
      // Mid-wave 2 restart (calls flushMidRunRecordIfNeeded): no extra onRoundComplete
      overlayCallbacks!.onRestart();
      expect(completedRounds).toEqual(['bambaram']);

      // 4. Losing Wave 1 directly via self ring-out fires once; exit mid-wave / destroy does not
      completedRounds.length = 0;
      dispatchWhipLaunch();
      state = game.getState();
      state.player.pos = { x: ARENA_CENTER.x + ARENA_RADIUS + 8, y: ARENA_CENTER.y };
      simNow += 30;
      invokeRaf(simNow);
      expect(state.phase).toBe('game-over');
      expect(state.lossReason).toBe('ring-out');
      expect(completedRounds).toEqual(['bambaram']);

      // Start fresh run, clear Wave 1, verify finishRun() on the already-cleared Wave 1 does not double-fire,
      // then restart into a mid-wave 2 exit & destroy -> must not fire extra onRoundComplete
      completedRounds.length = 0;
      overlayCallbacks!.onRestart();
      dispatchWhipLaunch();
      state = game.getState();
      state.rivals[0].pos = { x: ARENA_CENTER.x + ARENA_RADIUS + 8, y: ARENA_CENTER.y };
      state.rivals[1].pos = { x: ARENA_CENTER.x - ARENA_RADIUS - 8, y: ARENA_CENTER.y };
      simNow += 30;
      invokeRaf(simNow);
      expect(completedRounds).toEqual(['bambaram']);
      gameInternals.finishRun();
      expect(completedRounds).toEqual(['bambaram']);

      // Mid-wave 1 exit -> must not fire onRoundComplete
      completedRounds.length = 0;
      overlayCallbacks!.onRestart();
      dispatchWhipLaunch();
      overlayCallbacks!.onBackToMap();
      expect(completedRounds).toEqual([]);

      // Mid-wave 2 exit & destroy -> must not fire extra onRoundComplete for wave 2
      completedRounds.length = 0;
      overlayCallbacks!.onRestart();
      dispatchWhipLaunch();
      state = game.getState();
      state.rivals[0].pos = { x: ARENA_CENTER.x + ARENA_RADIUS + 8, y: ARENA_CENTER.y };
      state.rivals[1].pos = { x: ARENA_CENTER.x - ARENA_RADIUS - 8, y: ARENA_CENTER.y };
      simNow += 30;
      invokeRaf(simNow);
      advanceNextWave(state);
      dispatchWhipLaunch();
      overlayCallbacks!.onBackToMap();
      game.destroy();
      game = null;
      expect(completedRounds).toEqual(['bambaram']);
    } finally {
      game?.destroy();
      if (hadDocument) scope.document = prevDocument;
      else delete scope.document;
      if (hadWindow) scope.window = prevWindow;
      else delete scope.window;
      if (hadRaf) scope.requestAnimationFrame = prevRaf;
      else delete scope.requestAnimationFrame;
      if (hadCancelRaf) scope.cancelAnimationFrame = prevCancelRaf;
      else delete scope.cancelAnimationFrame;
    }
  });
});
