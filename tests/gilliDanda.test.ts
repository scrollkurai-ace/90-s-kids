import { describe, expect, it } from 'vitest';
import {
  AnalyticsRingBuffer,
  type RecordedAnalyticsEvent,
} from '../src/engine/analytics';
import { JuiceManager } from '../src/engine/juice';
import { StorageService } from '../src/engine/storage';
import type { IAudioEngine } from '../src/engine/types';
import {
  GILLI_DANDA_GAME_MODULE,
  GilliDandaGame,
  PIT_X,
  PIXELS_PER_DANDA,
  STRIKE_CENTER_RADIUS,
  STRIKE_OUTER_RADIUS,
  STRIKE_ZONE_X,
  STRIKE_ZONE_Z,
  advanceAttempt,
  attemptAirStrike,
  buildGilliShareText,
  computeBaseDandas,
  computeCoinsEarned,
  computeShotDandas,
  createGilliDandaState,
  evaluateFlipTiming,
  performFlip,
  stepGilliDanda,
  type GilliDandaState,
  type GilliEvent,
} from '../src/games/gilli-danda';
import {
  GilliDandaOverlay,
  type GilliOverlayCallbacks,
} from '../src/games/gilli-danda/GilliDandaOverlay';
import { GilliDandaRenderer } from '../src/games/gilli-danda/GilliDandaRenderer';

function stepUntil(
  state: GilliDandaState,
  predicate: (s: GilliDandaState, events: GilliEvent[]) => boolean,
  maxSeconds = 8,
  dt = 1 / 120,
): GilliEvent[] {
  const collected: GilliEvent[] = [];
  const maxSteps = Math.ceil(maxSeconds / dt);
  for (let i = 0; i < maxSteps; i++) {
    const events = stepGilliDanda(state, dt);
    collected.push(...events);
    if (predicate(state, events)) {
      return collected;
    }
  }
  return collected;
}

function createStubAudio() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const audio: IAudioEngine = {
    unlock() {},
    setMuted() {},
    isMuted: () => false,
    playMarbleClack() {},
    playObstacleHit() {},
    playChalkScrape(intensity = 0.5) {
      calls.push({ method: 'playChalkScrape', args: [intensity] });
    },
    playFlickLaunch() {},
    playRingExit() {},
    playScratchFoul() {
      calls.push({ method: 'playScratchFoul', args: [] });
    },
    playSuddenDeathHeartbeat() {},
    playVictoryFanfare() {
      calls.push({ method: 'playVictoryFanfare', args: [] });
    },
    playDefeatTone() {
      calls.push({ method: 'playDefeatTone', args: [] });
    },
    playUiTap() {
      calls.push({ method: 'playUiTap', args: [] });
    },
    playStoneShatter() {},
    playStoneStack() {},
    playWoodCrack(power: number) {
      calls.push({ method: 'playWoodCrack', args: [power] });
    },
    playTopSpinHum() {},
    playMetalClash() {},
    playWhoosh() {
      calls.push({ method: 'playWhoosh', args: [] });
    },
  };
  return { audio, calls };
}

describe('Gilli Danda rules & physics', () => {
  it('exposes exact StreetGameModule metadata', () => {
    expect(GILLI_DANDA_GAME_MODULE.id).toBe('gilli-danda');
    expect(GILLI_DANDA_GAME_MODULE.title).toBe('GILLI DANDA');
    expect(GILLI_DANDA_GAME_MODULE.subtitle).toBe('Peg-Flick Slugger');
    expect(GILLI_DANDA_GAME_MODULE.badge).toBe('PLAY');
    expect(GILLI_DANDA_GAME_MODULE.status).toBe('playable');
    expect(GILLI_DANDA_GAME_MODULE.accentColor).toBe('#f5b971');
    expect(typeof GILLI_DANDA_GAME_MODULE.mount).toBe('function');
  });

  it('scales flip peak height monotonically from edge to sweet-spot center', () => {
    const sweet = evaluateFlipTiming(0.5);
    const nearSweet = evaluateFlipTiming(0.58);
    const good = evaluateFlipTiming(0.68);
    const edge = evaluateFlipTiming(0.95);

    expect(sweet.quality).toBe('sweet');
    expect(nearSweet.quality).toBe('sweet');
    expect(good.quality).toBe('good');
    expect(edge.quality).toBe('edge');

    expect(sweet.expectedPeakZ).toBeGreaterThan(nearSweet.expectedPeakZ);
    expect(nearSweet.expectedPeakZ).toBeGreaterThan(good.expectedPeakZ);
    expect(good.expectedPeakZ).toBeGreaterThan(edge.expectedPeakZ);

    // Lower gravity on sweet spot yields floatier air-time than off-center edge pop
    expect(sweet.airGravity).toBeLessThan(edge.airGravity);

    // Verify simulated peak matches expected high & floaty arc
    const sweetState = createGilliDandaState();
    sweetState.flipCursor = 0.5;
    performFlip(sweetState);
    stepUntil(sweetState, (s) => s.gilli.vz <= 0);
    const simulatedSweetPeak = sweetState.gilli.peakZ;

    const edgeState = createGilliDandaState();
    edgeState.flipCursor = 0.95;
    performFlip(edgeState);
    stepUntil(edgeState, (s) => s.gilli.vz <= 0);
    const simulatedEdgePeak = edgeState.gilli.peakZ;

    expect(simulatedSweetPeak).toBeGreaterThan(simulatedEdgePeak + 100);
  });

  it('stacks outer-zone tip-juggles x2..x4 cap and launches dead-center smash trajectories', () => {
    const state = createGilliDandaState();
    state.flipCursor = 0.5;
    const flipEvents = performFlip(state);
    expect(flipEvents[0]?.type).toBe('flipped');
    expect(state.phase).toBe('air-strike');

    const juggledCombos: number[] = [];
    const crackPowers: number[] = [];

    // Perform 4 outer-zone tip-juggles to verify x2 -> x3 -> x4 -> x4 cap
    for (let i = 0; i < 4; i++) {
      stepUntil(state, (s) => {
        const d = Math.hypot(
          s.gilli.x - STRIKE_ZONE_X,
          s.gilli.z - STRIKE_ZONE_Z,
        );
        return (
          s.gilli.vz < 0 &&
          d <= STRIKE_OUTER_RADIUS - 4 &&
          d > STRIKE_CENTER_RADIUS + 4
        );
      });

      const events = attemptAirStrike(state, 'tap');
      expect(events).toHaveLength(1);
      expect(events[0].type).toBe('juggled');
      if (events[0].type === 'juggled') {
        juggledCombos.push(events[0].combo);
        crackPowers.push(events[0].power);
      }
      expect(state.phase).toBe('air-strike');
    }

    expect(juggledCombos).toEqual([2, 3, 4, 4]);
    expect(crackPowers[0]).toBeCloseTo(0.95, 5);
    expect(crackPowers[1]).toBeCloseTo(1.05, 5);
    expect(crackPowers[2]).toBeCloseTo(1.15, 5);
    expect(state.currentMultiplier).toBe(4);
    expect(state.bestCombo).toBe(4);

    // Wait for gilli to descend dead-center and smash it
    stepUntil(state, (s) => {
      const d = Math.hypot(
        s.gilli.x - STRIKE_ZONE_X,
        s.gilli.z - STRIKE_ZONE_Z,
      );
      return s.gilli.vz < 0 && d <= STRIKE_CENTER_RADIUS - 2;
    });

    const smashEvents = attemptAirStrike(state, 'tap');
    expect(smashEvents).toHaveLength(1);
    expect(smashEvents[0]).toMatchObject({
      type: 'smashed',
      smashKind: 'dead-center',
      multiplier: 4,
    });
    expect(state.phase).toBe('flight');
    expect(state.gilli.vx).toBeGreaterThan(360);
    expect(state.gilli.vz).toBeGreaterThan(300);

    // Compare direct swipe-smash in outer zone vs dead-center trajectory
    const swipeState = createGilliDandaState();
    swipeState.flipCursor = 0.5;
    performFlip(swipeState);
    stepUntil(swipeState, (s) => {
      const d = Math.hypot(
        s.gilli.x - STRIKE_ZONE_X,
        s.gilli.z - STRIKE_ZONE_Z,
      );
      return (
        s.gilli.vz < 0 &&
        d <= STRIKE_OUTER_RADIUS - 4 &&
        d > STRIKE_CENTER_RADIUS + 4
      );
    });
    const swipeEv = attemptAirStrike(swipeState, 'swipe-smash');
    expect(swipeEv[0]).toMatchObject({ type: 'smashed', smashKind: 'swipe' });
    expect(swipeState.phase).toBe('flight');
  });

  it('detects pre-bounce fielder catch-out on low pop-up vs safe post-bounce roll', () => {
    // Case 1: Low pop-up descending directly into a fielder's catch circle before first bounce
    const catchState = createGilliDandaState();
    catchState.phase = 'flight';
    catchState.currentFlipQuality = 'edge';
    catchState.currentFlipAccuracy = 0.1;
    catchState.currentSmashType = 'swipe';
    catchState.currentMultiplier = 1;
    catchState.flightElapsed = 0.4;
    catchState.fielders[0].x = 295;
    catchState.gilli = {
      x: 295,
      z: 36,
      vx: 140,
      vz: -160,
      spinAngle: 0,
      spinRate: 14,
      bounces: 0,
      roofBounces: 0,
      peakZ: 90,
      launchedFromSmash: true,
    };

    const catchEvents = stepUntil(
      catchState,
      (s) => s.phase === 'attempt-result',
      2,
    );
    expect(catchEvents.some((e) => e.type === 'caught-out')).toBe(true);
    expect(catchState.lastAttemptSummary?.outcome).toBe('caught-out');
    expect(catchState.lastAttemptSummary?.shotDandas).toBe(0);
    expect(catchState.totalDandas).toBe(0);

    // Case 2: Post-bounce gilli passing right through a fielder's catch radius MUST NOT be caught out
    const postBounceState = createGilliDandaState();
    postBounceState.phase = 'flight';
    postBounceState.currentFlipQuality = 'good';
    postBounceState.currentFlipAccuracy = 0.65;
    postBounceState.currentSmashType = 'dead-center';
    postBounceState.currentMultiplier = 2;
    postBounceState.flightElapsed = 1.5;
    postBounceState.fielders[0].x = 420;
    postBounceState.gilli = {
      x: 416,
      z: 22,
      vx: 220,
      vz: -90,
      spinAngle: 0,
      spinRate: 12,
      bounces: 1,
      roofBounces: 0,
      peakZ: 150,
      launchedFromSmash: true,
    };

    const safeEvents = stepUntil(
      postBounceState,
      (s) => s.phase === 'attempt-result',
      4,
    );
    expect(safeEvents.some((e) => e.type === 'caught-out')).toBe(false);
    expect(postBounceState.lastAttemptSummary?.outcome).toBe('scored');
    expect(postBounceState.lastAttemptSummary?.shotDandas).toBeGreaterThan(0);
    expect(postBounceState.totalDandas).toBe(
      postBounceState.lastAttemptSummary!.baseDistance * 2,
    );
  });

  it('bounces off compound roof ledges for extra street carry', () => {
    const state = createGilliDandaState();
    state.phase = 'flight';
    state.currentMultiplier = 1;
    state.currentFlipQuality = 'good';
    state.currentSmashType = 'dead-center';
    const ledge = state.roofLedges[0];
    state.gilli = {
      x: (ledge.xStart + ledge.xEnd) * 0.5,
      z: ledge.z + 2,
      vx: 300,
      vz: -140,
      spinAngle: 0,
      spinRate: 20,
      bounces: 0,
      roofBounces: 0,
      peakZ: 180,
      launchedFromSmash: true,
    };

    const events = stepGilliDanda(state, 1 / 30);
    const roofEvent = events.find((e) => e.type === 'roof-bounce');
    expect(roofEvent).toBeDefined();
    expect(state.gilli.roofBounces).toBe(1);
    expect(state.gilli.vz).toBeGreaterThan(100);
  });

  it('calculates exact baseDistance * juggleMultiplier and coinsEarned = floor(total/5)', () => {
    expect(computeBaseDandas(PIT_X + 35 * PIXELS_PER_DANDA)).toBe(35);
    expect(computeShotDandas(35, 3)).toBe(105);
    expect(computeShotDandas(35, 99)).toBe(140); // capped at x4
    expect(computeCoinsEarned(144)).toBe(28);
    expect(computeCoinsEarned(0)).toBe(0);
  });

  it('completes a full 3-attempt round and produces share text', () => {
    const state = createGilliDandaState();
    let roundEvents: GilliEvent[] = [];

    for (let attempt = 1; attempt <= 3; attempt++) {
      expect(state.attemptIndex).toBe(attempt);
      expect(state.phase).toBe('flip-aim');

      state.flipCursor = 0.5;
      performFlip(state);

      if (attempt === 2) {
        // One outer tip-juggle x2 on attempt 2
        stepUntil(state, (s) => {
          const d = Math.hypot(
            s.gilli.x - STRIKE_ZONE_X,
            s.gilli.z - STRIKE_ZONE_Z,
          );
          return (
            s.gilli.vz < 0 &&
            d <= STRIKE_OUTER_RADIUS - 4 &&
            d > STRIKE_CENTER_RADIUS + 4
          );
        });
        attemptAirStrike(state, 'tap');
      }

      // Dead-center smash
      stepUntil(state, (s) => {
        const d = Math.hypot(
          s.gilli.x - STRIKE_ZONE_X,
          s.gilli.z - STRIKE_ZONE_Z,
        );
        return s.gilli.vz < 0 && d <= STRIKE_CENTER_RADIUS - 2;
      });
      attemptAirStrike(state, 'tap');
      expect(state.phase).toBe('flight');

      // Step through flight to attempt-result
      stepUntil(state, (s) => s.phase === 'attempt-result', 10);
      expect(state.attempts).toHaveLength(attempt);
      expect(state.attempts[attempt - 1].outcome).toBe('scored');

      // Advance to next attempt or round-end
      const advEvents = advanceAttempt(state);
      roundEvents.push(...advEvents);
    }

    expect(state.phase).toBe('round-end');
    expect(state.attempts).toHaveLength(3);
    expect(state.bestCombo).toBe(2);

    const expectedTotal = state.attempts.reduce(
      (sum, a) => sum + a.shotDandas,
      0,
    );
    expect(state.totalDandas).toBe(expectedTotal);
    expect(state.totalDandas).toBeGreaterThan(100);
    expect(state.coinsEarned).toBe(Math.floor(state.totalDandas / 5));

    const roundComplete = roundEvents.find((e) => e.type === 'round-complete');
    expect(roundComplete).toMatchObject({
      type: 'round-complete',
      totalDandas: state.totalDandas,
      bestCombo: 2,
      coinsEarned: Math.floor(state.totalDandas / 5),
    });

    const share = buildGilliShareText(state);
    expect(share).toContain('GILLI DANDA');
    expect(share).toContain(`TOTAL: ${state.totalDandas} DANDAS`);
    expect(share).toContain('TRY 1:');
    expect(share).toContain('TRY 2:');
    expect(share).toContain('TRY 3:');
  });

  it('misses outside the strike ring and drops dead for 0 Dandas', () => {
    const state = createGilliDandaState();
    state.flipCursor = 0.5;
    performFlip(state);

    // Step slightly past apex while still well above the strike ring
    stepUntil(state, (s) => s.gilli.vz < -10 && s.gilli.z > STRIKE_ZONE_Z + STRIKE_OUTER_RADIUS + 18);
    const whiffEvents = attemptAirStrike(state, 'tap');
    expect(whiffEvents).toHaveLength(1);
    expect(whiffEvents[0].type).toBe('whiffed');

    const dropEvents = stepUntil(state, (s) => s.phase === 'attempt-result', 5);
    expect(dropEvents.some((e) => e.type === 'dropped-dead')).toBe(true);
    expect(state.lastAttemptSummary?.outcome).toBe('whiff');
    expect(state.lastAttemptSummary?.shotDandas).toBe(0);
  });
});

describe('GilliDandaGame session & storage.recordGilliDandaRun persistence', () => {
  it('runs a 3-attempt session, triggers hitStop/audio/analytics, and persists recordGilliDandaRun', () => {
    const scope = globalThis as Record<string, unknown>;
    const prevDoc = scope.document;
    const prevRaf = scope.requestAnimationFrame;
    const prevCancelRaf = scope.cancelAnimationFrame;

    const listeners = new Map<string, Set<(e: PointerEvent) => void>>();
    const attrs = new Map<string, string>();
    let canvasRemoved = false;
    let overlayDestroyed = false;
    let postRunShown = false;
    let nextRafId = 1;

    const stubCanvas = {
      className: '',
      width: 0,
      height: 0,
      style: { touchAction: '' },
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
        };
      },
      addEventListener(type: string, fn: (e: PointerEvent) => void) {
        const set = listeners.get(type) ?? new Set();
        set.add(fn);
        listeners.set(type, set);
      },
      removeEventListener(type: string, fn: (e: PointerEvent) => void) {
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
    scope.requestAnimationFrame = () => nextRafId++;
    scope.cancelAnimationFrame = () => {};

    const storage = new StorageService('test_gilli_danda_run', null);
    const startingCoins = storage.load().coins;
    const { audio, calls: audioCalls } = createStubAudio();
    const juice = new JuiceManager();
    const analyticsBuf = new AnalyticsRingBuffer();

    let game: GilliDandaGame | null = null;
    try {
      game = new GilliDandaGame(
        {
          container: stubContainer,
          audio,
          storage,
          juice,
          analytics: analyticsBuf,
          mode: 'rival',
          onExitToHub: () => {},
          onOpenLocker: () => {},
        },
        () => ({
          updateHud() {},
          showPostRun() {
            postRunShown = true;
          },
          hidePostRun() {},
          destroy() {
            overlayDestroyed = true;
          },
        }),
      );

      expect(attrs.get('data-testid')).toBe('game-canvas');
      expect(stubCanvas.className).toBe('goli-canvas');
      const startedEv = analyticsBuf
        .getRecentEvents()
        .find(
          (e): e is RecordedAnalyticsEvent<'game_started'> =>
            e.name === 'game_started',
        );
      expect(startedEv?.props).toEqual({
        gameId: 'gilli-danda',
        mode: 'arcade',
      });

      const dispatchPointer = (
        type: 'pointerdown' | 'pointerup',
        clientX: number,
        clientY: number,
      ) => {
        const ev = {
          pointerId: 1,
          isPrimary: true,
          button: 0,
          pointerType: 'mouse',
          clientX,
          clientY,
        } as unknown as PointerEvent;
        for (const fn of listeners.get(type) ?? []) {
          fn(ev);
        }
      };

      let simNowMs = 1000;
      const stepFrame = (ms = 16) => {
        simNowMs += ms;
        game!.tick(simNowMs);
      };

      for (let attempt = 1; attempt <= 3; attempt++) {
        const state = game.getState();
        // Wait until cursor reaches near sweet spot
        for (let f = 0; f < 120; f++) {
          if (Math.abs(state.flipCursor - 0.5) <= 0.08) break;
          stepFrame(16);
        }
        dispatchPointer('pointerdown', 180, 560);
        dispatchPointer('pointerup', 180, 560);
        expect(state.phase).toBe('air-strike');

        // Clear flip release guard
        for (let f = 0; f < 12; f++) stepFrame(16);

        // On Attempt 1 perform 1 outer Tip-Juggle first
        if (attempt === 1) {
          for (let f = 0; f < 220; f++) {
            const d = Math.hypot(
              state.gilli.x - STRIKE_ZONE_X,
              state.gilli.z - STRIKE_ZONE_Z,
            );
            if (
              state.gilli.vz < 0 &&
              d <= STRIKE_OUTER_RADIUS - 4 &&
              d > STRIKE_CENTER_RADIUS + 4
            ) {
              break;
            }
            stepFrame(16);
          }
          dispatchPointer('pointerdown', 180, 350);
          dispatchPointer('pointerup', 180, 350);
          expect(state.currentMultiplier).toBe(2);
        }

        // Wait for dead-center and smash
        for (let f = 0; f < 240; f++) {
          const d = Math.hypot(
            state.gilli.x - STRIKE_ZONE_X,
            state.gilli.z - STRIKE_ZONE_Z,
          );
          if (state.gilli.vz < 0 && d <= STRIKE_CENTER_RADIUS - 2) {
            break;
          }
          stepFrame(16);
        }
        dispatchPointer('pointerdown', 180, 350);
        dispatchPointer('pointerup', 180, 350);
        expect(state.phase).toBe('flight');

        // Advance through hitstop (50ms) and flight to attempt-result -> next attempt / round-end
        for (let f = 0; f < 900; f++) {
          if (
            state.phase === 'round-end' ||
            (attempt < 3 && state.attemptIndex === attempt + 1)
          ) {
            break;
          }
          stepFrame(16);
        }
      }

      const finalState = game.getState();
      expect(finalState.phase).toBe('round-end');
      expect(finalState.totalDandas).toBeGreaterThan(100);
      expect(finalState.bestCombo).toBe(2);
      expect(postRunShown).toBe(true);

      const saved = storage.load();
      expect(saved.gilliBestDandas).toBe(finalState.totalDandas);
      expect(saved.gilliBestCombo).toBe(2);
      expect(saved.coins).toBe(
        startingCoins + Math.floor(finalState.totalDandas / 5),
      );

      // Verify audio signatures from prompt
      const crackPowers = audioCalls
        .filter((c) => c.method === 'playWoodCrack')
        .map((c) => c.args[0] as number);
      expect(crackPowers).toContain(0.55); // Step 1 flip
      expect(crackPowers.some((p) => Math.abs(p - 0.95) < 1e-6)).toBe(true); // Step 2 juggle x2
      expect(crackPowers).toContain(1.15); // Step 2 smash
      expect(audioCalls.some((c) => c.method === 'playWhoosh')).toBe(true);
      expect(audioCalls.some((c) => c.method === 'playVictoryFanfare')).toBe(
        true,
      );

      const endedEv = analyticsBuf
        .getRecentEvents()
        .find((e) => e.name === 'game_run_ended');
      expect(endedEv?.props).toEqual({
        gameId: 'gilli-danda',
        score: finalState.totalDandas,
        bestScore: finalState.totalDandas,
        won: true,
      });

      game.destroy();
      game = null;
      expect(canvasRemoved).toBe(true);
      expect(overlayDestroyed).toBe(true);
    } finally {
      game?.destroy();
      if (prevDoc !== undefined) scope.document = prevDoc;
      else delete scope.document;
      if (prevRaf !== undefined) scope.requestAnimationFrame = prevRaf;
      else delete scope.requestAnimationFrame;
      if (prevCancelRaf !== undefined) scope.cancelAnimationFrame = prevCancelRaf;
      else delete scope.cancelAnimationFrame;
    }
  });

  it('shows first-launch hint via seenGameHints, marks seen on flip, renders ◀ HOME / HOME / PLAY AGAIN copy, and removes window keydown + canvas listeners on destroy()', () => {
    const scope = globalThis as Record<string, unknown>;
    const hadDoc = 'document' in scope;
    const prevDoc = scope.document;
    const hadWindow = 'window' in scope;
    const prevWindow = scope.window;
    const hadRaf = 'requestAnimationFrame' in scope;
    const prevRaf = scope.requestAnimationFrame;
    const hadCancelRaf = 'cancelAnimationFrame' in scope;
    const prevCancelRaf = scope.cancelAnimationFrame;

    let game: GilliDandaGame | null = null;
    let overlay: GilliDandaOverlay | null = null;

    try {
      type PointerListener = (e: PointerEvent) => void;
      type KeyListener = (e: KeyboardEvent) => void;
      const canvasListeners = new Map<string, Set<PointerListener>>();
      const windowListeners = new Map<string, Set<KeyListener>>();
      const activeRafs = new Map<number, FrameRequestCallback>();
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
        style: { touchAction: '' },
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
      scope.requestAnimationFrame = (cb: FrameRequestCallback) => {
        const id = nextRafId++;
        activeRafs.set(id, cb);
        return id;
      };
      scope.cancelAnimationFrame = (id: number) => {
        cancelledRafIds.push(id);
        activeRafs.delete(id);
      };

      const storage = new StorageService('test_gilli_hints_destroy', null);
      const { audio } = createStubAudio();
      const juice = new JuiceManager();
      const analyticsBuf = new AnalyticsRingBuffer();

      // Verify GilliDandaOverlay copy
      overlay = new GilliDandaOverlay(
        stubContainer,
        {
          onBackToMap() {},
          onRestart() {},
          onToggleMute() {},
          onPlayAgain() {},
        },
        audio,
        storage,
        analyticsBuf,
      );
      const hudHtml = String(appended[0]?.innerHTML ?? '');
      expect(hudHtml).toContain('data-testid="hud-back-btn"');
      expect(hudHtml).toContain('◀ HOME');
      expect(hudHtml).not.toContain('◀ MAP');

      const dummyState = createGilliDandaState(1);
      dummyState.phase = 'round-end';
      dummyState.totalDandas = 120;
      dummyState.bestShotDandas = 65;
      overlay.showPostRun(dummyState, 80);
      const modalHtml = String(appended[1]?.innerHTML ?? '');
      expect(modalHtml).toContain('data-testid="postmatch-rematch-btn"');
      expect(modalHtml).toContain('PLAY AGAIN');
      expect(modalHtml).toContain('data-testid="postmatch-map-btn"');
      expect(modalHtml).toContain('HOME');
      expect(modalHtml).not.toMatch(/>\s*MAP\s*</);
      overlay.destroy();
      overlay = null;

      // Verify first-launch hint + Space flip + destroy cleanup
      game = new GilliDandaGame({
        container: stubContainer,
        audio,
        storage,
        juice,
        analytics: analyticsBuf,
        mode: 'rival',
        onExitToHub: () => {},
        onOpenLocker: () => {},
      });

      expect(game.shouldShowOnboardingHint()).toBe(true);
      expect(windowListeners.get('keydown')?.size).toBe(1);
      expect(activeRafs.size).toBe(1);

      let prevented = false;
      for (const fn of windowListeners.get('keydown') ?? []) {
        fn({
          code: 'Space',
          target: null,
          preventDefault() {
            prevented = true;
          },
        } as unknown as KeyboardEvent);
      }

      expect(prevented).toBe(true);
      expect(game.getState().phase).toBe('air-strike');
      expect(storage.load().seenGameHints).toContain('gilli-danda');

      game.destroy();
      game = null;
      expect(cancelledRafIds.length).toBeGreaterThanOrEqual(1);
      expect(activeRafs.size).toBe(0);
      expect(canvasRemoved).toBe(true);
      expect(windowListeners.get('keydown')?.size ?? 0).toBe(0);
      for (const evType of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
        expect(canvasListeners.get(evType)?.size ?? 0).toBe(0);
      }

      // Second launch skips onboarding hint
      const game2 = new GilliDandaGame({
        container: stubContainer,
        audio,
        storage,
        juice,
        analytics: analyticsBuf,
        mode: 'rival',
        onExitToHub: () => {},
        onOpenLocker: () => {},
      });
      game = game2;
      expect(game2.shouldShowOnboardingHint()).toBe(false);
      game2.destroy();
      game = null;
    } finally {
      overlay?.destroy();
      game?.destroy();
      if (hadDoc) scope.document = prevDoc;
      else delete scope.document;
      if (hadWindow) scope.window = prevWindow;
      else delete scope.window;
      if (hadRaf) scope.requestAnimationFrame = prevRaf;
      else delete scope.requestAnimationFrame;
      if (hadCancelRaf) scope.cancelAnimationFrame = prevCancelRaf;
      else delete scope.cancelAnimationFrame;
    }
  });

  it('fires onRoundComplete("gilli-danda") once on round-end, ignores repeat round-complete and mid-round reset/exit, and re-arms on play-again', () => {
    const scope = globalThis as Record<string, unknown>;
    const hadDoc = 'document' in scope;
    const prevDoc = scope.document;
    const hadWindow = 'window' in scope;
    const prevWindow = scope.window;
    const hadRaf = 'requestAnimationFrame' in scope;
    const prevRaf = scope.requestAnimationFrame;
    const hadCancelRaf = 'cancelAnimationFrame' in scope;
    const prevCancelRaf = scope.cancelAnimationFrame;

    let game: GilliDandaGame | null = null;

    try {
      type PointerListener = (e: PointerEvent) => void;
      const canvasListeners = new Map<string, Set<PointerListener>>();
      let nextRafId = 1;

      const stubCanvas = {
        className: '',
        width: 0,
        height: 0,
        style: { touchAction: '' },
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
      scope.requestAnimationFrame = () => nextRafId++;
      scope.cancelAnimationFrame = () => {};

      const storage = new StorageService('test_gilli_on_round_complete', null);
      const { audio } = createStubAudio();
      const juice = new JuiceManager();
      const analyticsBuf = new AnalyticsRingBuffer();
      const roundCompleteCalls: string[] = [];
      let capturedCallbacks: GilliOverlayCallbacks | null = null;

      game = new GilliDandaGame(
        {
          container: stubContainer,
          audio,
          storage,
          juice,
          analytics: analyticsBuf,
          mode: 'rival',
          onExitToHub: () => {},
          onOpenLocker: () => {},
          onRoundComplete: (gameId) => {
            roundCompleteCalls.push(gameId);
          },
        },
        (_parent, callbacks) => {
          capturedCallbacks = callbacks;
          return {
            updateHud() {},
            showPostRun() {},
            hidePostRun() {},
            destroy() {},
          };
        },
      );

      const dispatchPointer = (
        type: 'pointerdown' | 'pointerup',
        clientX: number,
        clientY: number,
      ) => {
        const ev = {
          pointerId: 1,
          isPrimary: true,
          button: 0,
          pointerType: 'mouse',
          clientX,
          clientY,
        } as unknown as PointerEvent;
        for (const fn of canvasListeners.get(type) ?? []) {
          fn(ev);
        }
      };

      let simNowMs = 1000;
      const stepFrame = (ms = 16) => {
        simNowMs += ms;
        game!.tick(simNowMs);
      };

      const playSingleAttempt = () => {
        const state = game!.getState();
        const startingAttempt = state.attemptIndex;
        for (let f = 0; f < 120; f++) {
          if (Math.abs(state.flipCursor - 0.5) <= 0.1) break;
          stepFrame(16);
        }
        dispatchPointer('pointerdown', 180, 560);
        dispatchPointer('pointerup', 180, 560);
        expect(state.phase).toBe('air-strike');

        for (let f = 0; f < 12; f++) stepFrame(16);

        for (let f = 0; f < 240; f++) {
          const d = Math.hypot(
            state.gilli.x - STRIKE_ZONE_X,
            state.gilli.z - STRIKE_ZONE_Z,
          );
          if (state.gilli.vz < 0 && d <= STRIKE_CENTER_RADIUS - 2) {
            break;
          }
          stepFrame(16);
        }
        dispatchPointer('pointerdown', 180, 350);
        dispatchPointer('pointerup', 180, 350);
        expect(state.phase).toBe('flight');

        for (let f = 0; f < 900; f++) {
          if (
            state.phase === 'round-end' ||
            (startingAttempt < 3 && state.attemptIndex === startingAttempt + 1)
          ) {
            break;
          }
          stepFrame(16);
        }
      };

      // Mid-round restart & exit must NOT fire onRoundComplete
      playSingleAttempt();
      expect(game.getState().attemptIndex).toBe(2);
      expect(roundCompleteCalls).toEqual([]);

      capturedCallbacks!.onRestart();
      expect(game.getState().attemptIndex).toBe(1);
      expect(game.getState().phase).toBe('flip-aim');
      expect(roundCompleteCalls).toEqual([]);

      playSingleAttempt();
      capturedCallbacks!.onBackToMap();
      expect(roundCompleteCalls).toEqual([]);

      capturedCallbacks!.onRestart();
      for (let attempt = 1; attempt <= 3; attempt++) {
        playSingleAttempt();
      }
      expect(game.getState().phase).toBe('round-end');
      expect(roundCompleteCalls).toEqual(['gilli-danda']);

      // Repeat round-complete event must not double-fire
      const st = game.getState();
      (
        game as unknown as { processEvents: (events: GilliEvent[]) => void }
      ).processEvents([
        {
          type: 'round-complete',
          totalDandas: st.totalDandas,
          bestShotDandas: st.bestShotDandas,
          bestCombo: st.bestCombo,
          coinsEarned: st.coinsEarned,
        },
      ]);
      stepFrame(16);
      expect(roundCompleteCalls).toEqual(['gilli-danda']);

      // Play-again resets roundRecorded and fires once more when round 2 finishes
      capturedCallbacks!.onPlayAgain();
      expect(game.getState().phase).toBe('flip-aim');
      expect(game.getState().attemptIndex).toBe(1);
      expect(roundCompleteCalls).toEqual(['gilli-danda']);

      for (let attempt = 1; attempt <= 3; attempt++) {
        playSingleAttempt();
      }
      expect(game.getState().phase).toBe('round-end');
      expect(roundCompleteCalls).toEqual(['gilli-danda', 'gilli-danda']);

      game.destroy();
      game = null;
      expect(roundCompleteCalls).toEqual(['gilli-danda', 'gilli-danda']);
    } finally {
      game?.destroy();
      if (hadDoc) scope.document = prevDoc;
      else delete scope.document;
      if (hadWindow) scope.window = prevWindow;
      else delete scope.window;
      if (hadRaf) scope.requestAnimationFrame = prevRaf;
      else delete scope.requestAnimationFrame;
      if (hadCancelRaf) scope.cancelAnimationFrame = prevCancelRaf;
      else delete scope.cancelAnimationFrame;
    }
  });

  it('ignores key auto-repeat on Space and renders world-space popups on-screen during camera-scrolled flight', () => {
    const scope = globalThis as Record<string, unknown>;
    const hadDoc = 'document' in scope;
    const prevDoc = scope.document;
    const hadWindow = 'window' in scope;
    const prevWindow = scope.window;
    const hadRaf = 'requestAnimationFrame' in scope;
    const prevRaf = scope.requestAnimationFrame;
    const hadCancelRaf = 'cancelAnimationFrame' in scope;
    const prevCancelRaf = scope.cancelAnimationFrame;

    let game: GilliDandaGame | null = null;

    try {
      type KeyListener = (e: KeyboardEvent) => void;
      const windowListeners = new Map<string, Set<KeyListener>>();
      let nextRafId = 1;

      const stubCanvas = {
        className: '',
        width: 0,
        height: 0,
        style: { touchAction: '' },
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
        }),
        addEventListener() {},
        removeEventListener() {},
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
        addEventListener(type: string, fn: KeyListener) {
          const set = windowListeners.get(type) ?? new Set<KeyListener>();
          set.add(fn);
          windowListeners.set(type, set);
        },
        removeEventListener(type: string, fn: KeyListener) {
          windowListeners.get(type)?.delete(fn);
        },
      };
      scope.requestAnimationFrame = () => nextRafId++;
      scope.cancelAnimationFrame = () => {};

      const storage = new StorageService('test_gilli_repeat_world_popup', null);
      const { audio } = createStubAudio();

      game = new GilliDandaGame(
        {
          container: stubContainer,
          audio,
          storage,
          juice: new JuiceManager(),
          analytics: new AnalyticsRingBuffer(),
          mode: 'rival',
          onExitToHub: () => {},
          onOpenLocker: () => {},
        },
        () => ({
          updateHud() {},
          showPostRun() {},
          hidePostRun() {},
          destroy() {},
        }),
      );

      const fireKey = (code: string, repeat: boolean) => {
        for (const fn of windowListeners.get('keydown') ?? []) {
          fn({
            code,
            repeat,
            target: null,
            preventDefault() {},
          } as unknown as KeyboardEvent);
        }
      };

      // Non-repeat Space flips the gilli
      fireKey('Space', false);
      expect(game.getState().phase).toBe('air-strike');

      let simNowMs = 1000;
      const stepFrame = (ms = 16) => {
        simNowMs += ms;
        game!.tick(simNowMs);
      };

      // Clear flip release guard and wait until gilli is descending above the strike ring
      for (let f = 0; f < 140; f++) {
        const s = game.getState();
        if (
          f >= 15 &&
          s.gilli.vz <= 45 &&
          s.gilli.z > STRIKE_ZONE_Z + STRIKE_OUTER_RADIUS + 18
        ) {
          break;
        }
        stepFrame(16);
      }

      // Held Space auto-repeat must NOT trigger an accidental whiff
      fireKey('Space', true);
      expect(game.getState().whiffedThisAttempt).toBe(false);

      game.destroy();
      game = null;

      // Verify GilliDandaRenderer world-space popups render on screen at x = 650 with camX = 535
      const stack: Array<{ tx: number; ty: number }> = [];
      let tx = 0;
      let ty = 0;
      const drawnPopups: Array<{ text: string; screenX: number; fillStyle: string }> = [];

      const spyCtx = {
        imageSmoothingEnabled: true,
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: '',
        textBaseline: '',
        globalAlpha: 1,
        lineCap: '',
        save() {
          stack.push({ tx, ty });
        },
        restore() {
          const prev = stack.pop();
          if (prev) {
            tx = prev.tx;
            ty = prev.ty;
          }
        },
        translate(dx: number, dy: number) {
          tx += dx;
          ty += dy;
        },
        scale() {},
        rotate() {},
        setLineDash() {},
        fillRect() {},
        strokeRect() {},
        beginPath() {},
        arc() {},
        ellipse() {},
        moveTo() {},
        lineTo() {},
        closePath() {},
        fill() {},
        stroke() {},
        fillText(text: string, x: number) {
          drawnPopups.push({ text, screenX: tx + x, fillStyle: String(this.fillStyle) });
        },
      };

      const renderCanvas = {
        width: 0,
        height: 0,
        getContext: () => spyCtx as unknown as CanvasRenderingContext2D,
      } as unknown as HTMLCanvasElement;

      const renderer = new GilliDandaRenderer(renderCanvas);
      const flightState = createGilliDandaState(1);
      flightState.phase = 'flight';
      flightState.cameraX = 535;
      flightState.gilli.x = 650;
      flightState.gilli.z = 110;

      renderer.spawnWorldPopup(650, 360, 'ROOF BOUNCE!', '#ffe2a6');
      renderer.render({
        state: flightState,
        juice: new JuiceManager(),
        shakeOffset: { x: 0, y: 0 },
        elapsedSec: 1.2,
        showOnboardingHint: false,
      });

      const roofDraws = drawnPopups.filter((p) => p.text === 'ROOF BOUNCE!');
      const mainRoofDraw = roofDraws.find((p) => p.fillStyle.toLowerCase() === '#ffe2a6');
      expect(roofDraws.length).toBeGreaterThan(0);
      expect(mainRoofDraw?.screenX).toBe(115);
      renderer.destroy();
    } finally {
      game?.destroy();
      if (hadDoc) scope.document = prevDoc;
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
