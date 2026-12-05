import { describe, expect, it } from 'vitest';
import { analytics, type RecordedAnalyticsEvent } from '../src/engine/analytics';
import { JuiceManager } from '../src/engine/juice';
import { dist, sub, vec2 } from '../src/engine/math';
import { StorageService } from '../src/engine/storage';
import type { IAudioEngine, Vec2 } from '../src/engine/types';
import {
  CENTER_RING_RADIUS,
  computeDefenderAimTarget,
  computeThrowVelocity,
  computeWaveCoins,
  createLagoriState,
  DEFENDER_TELEGRAPH_SEC,
  DODGE_BALL_RADIUS,
  getDefenderBallSpeed,
  getDefenderCooldownSec,
  getDefenderCountForWave,
  getDefenderLeadFactor,
  LAGORI_GAME_MODULE,
  LagoriGame,
  launchThrowBall,
  MAX_HEARTS,
  MAX_THROWS_PER_WAVE,
  NEAR_MISS_BONUS,
  PLAYFIELD_BOUNDS,
  predictThrowPreview,
  RUNNER_RADIUS,
  setRunnerMoveTarget,
  shatterTower,
  startLagoriWave,
  stepLagoriSimulation,
  THROWER_ORIGIN,
  TOTAL_STONES,
  TOWER_CENTER,
  type ILagoriOverlay,
  type LagoriOverlayCallbacks,
  type LagoriSimEvent,
  type LagoriSnapshot,
  type LagoriState,
} from '../src/games/lagori';
import { LagoriOverlay } from '../src/games/lagori/LagoriOverlay';
import { LagoriRenderer } from '../src/games/lagori/LagoriRenderer';
import type { MountedGameSession } from '../src/games/gameRegistry';

function stepFor(state: LagoriState, totalSec: number, dt = 1 / 60): LagoriSimEvent[] {
  const all: LagoriSimEvent[] = [];
  const steps = Math.ceil(totalSec / dt);
  for (let i = 0; i < steps; i++) {
    all.push(...stepLagoriSimulation(state, dt));
  }
  return all;
}

function stepUntil(
  state: LagoriState,
  predicate: (s: LagoriState) => boolean,
  maxSec = 2.5,
  dt = 1 / 60,
): LagoriSimEvent[] {
  const all: LagoriSimEvent[] = [];
  const steps = Math.ceil(maxSec / dt);
  for (let i = 0; i < steps; i++) {
    all.push(...stepLagoriSimulation(state, dt));
    if (predicate(state)) break;
  }
  return all;
}

describe('Seven Stones (Lagori) module contract', () => {
  it('exports LAGORI_GAME_MODULE with exact StreetGameModule metadata', () => {
    expect(LAGORI_GAME_MODULE.id).toBe('lagori');
    expect(LAGORI_GAME_MODULE.title).toBe('SEVEN STONES');
    expect(LAGORI_GAME_MODULE.subtitle).toBe('Lagori Street Stack');
    expect(LAGORI_GAME_MODULE.badge).toBe('PLAY');
    expect(LAGORI_GAME_MODULE.status).toBe('playable');
    expect(LAGORI_GAME_MODULE.accentColor).toBe('#d96b43');
    expect(typeof LAGORI_GAME_MODULE.mount).toBe('function');
  });
});

describe('Phase 1: Tower shatter & 3-miss heart deduction', () => {
  it('shatters all 7 stones outward outside the center ring when hit', () => {
    const state = createLagoriState(12345);
    expect(state.phase).toBe('smash-aim');
    expect(state.stones).toHaveLength(TOTAL_STONES);
    expect(state.stones.every((s) => s.state === 'tower')).toBe(true);

    // Pull straight down to aim straight up at TOWER_CENTER
    const pullVec = sub(vec2(THROWER_ORIGIN.x, THROWER_ORIGIN.y), vec2(THROWER_ORIGIN.x, THROWER_ORIGIN.y + 72));
    const { velocity, isCancelled } = computeThrowVelocity(pullVec);
    expect(isCancelled).toBe(false);

    const preview = predictThrowPreview(state, velocity);
    expect(preview.willHitTower).toBe(true);

    const launchEvents = launchThrowBall(state, velocity);
    expect(launchEvents.some((e) => e.type === 'throw-launched')).toBe(true);
    expect(state.phase).toBe('smash-flight');

    const simEvents = stepFor(state, 1.2);
    const shatterEv = simEvents.find((e) => e.type === 'tower-shattered');
    expect(shatterEv).toBeDefined();
    expect(simEvents.some((e) => e.type === 'restack-started')).toBe(true);
    expect(state.phase).toBe('restack');
    expect(state.towerIntact).toBe(false);
    expect(state.score).toBe(150);

    // All 7 stones are scattered inside playfield bounds and clear of center ring
    for (const stone of state.stones) {
      expect(stone.state).toBe('scattered');
      expect(stone.pos.x).toBeGreaterThanOrEqual(PLAYFIELD_BOUNDS.minX);
      expect(stone.pos.x).toBeLessThanOrEqual(PLAYFIELD_BOUNDS.maxX);
      expect(stone.pos.y).toBeGreaterThanOrEqual(PLAYFIELD_BOUNDS.minY);
      expect(stone.pos.y).toBeLessThanOrEqual(PLAYFIELD_BOUNDS.maxY);
      expect(dist(stone.pos, TOWER_CENTER)).toBeGreaterThanOrEqual(CENTER_RING_RADIUS + 10);
    }
  });

  it('deducts 1 heart after 3 misses, resets throws to 3, and ends run at 0 hearts', () => {
    const state = createLagoriState(42);
    expect(state.hearts).toBe(MAX_HEARTS);
    expect(state.throwsLeft).toBe(MAX_THROWS_PER_WAVE);

    const wideMissVel = vec2(320, -420);

    // Miss #1 & #2 keep 3 hearts
    launchThrowBall(state, wideMissVel);
    let events = stepFor(state, 1.8);
    expect(events.some((e) => e.type === 'throw-missed' && !e.heartLost)).toBe(true);
    expect(state.throwsLeft).toBe(2);
    expect(state.hearts).toBe(3);
    expect(state.phase).toBe('smash-aim');

    launchThrowBall(state, wideMissVel);
    events = stepFor(state, 1.8);
    expect(state.throwsLeft).toBe(1);
    expect(state.hearts).toBe(3);

    // Miss #3 costs 1 heart and resets throwsLeft back to 3 for that wave
    launchThrowBall(state, wideMissVel);
    events = stepFor(state, 1.8);
    expect(events.some((e) => e.type === 'throw-missed' && e.heartLost)).toBe(true);
    expect(state.hearts).toBe(2);
    expect(state.throwsLeft).toBe(3);
    expect(state.phase).toBe('smash-aim');

    // Lose remaining 2 hearts across 6 more misses -> game-over
    for (let m = 0; m < 6; m++) {
      launchThrowBall(state, wideMissVel);
      events = stepFor(state, 1.8);
    }
    expect(state.hearts).toBe(0);
    expect(state.phase).toBe('game-over');
    expect(events.some((e) => e.type === 'game-over')).toBe(true);
  });
});

describe('Phase 2: Stone pickup, 1..7 restack win progression, and wave escalation', () => {
  it('picks up 1 stone at a time, stacks 1/7..7/7 with ascending stepIndex, awards coins, and advances wave', () => {
    const state = createLagoriState(99);
    shatterTower(state, vec2(0, -500));
    stepFor(state, 0.7); // finish shatter-pause & enter restack
    expect(state.phase).toBe('restack');

    // Disable defenders briefly by setting high cooldown so we can isolate 1..7 restack progression
    for (const def of state.defenders) {
      def.cooldownTimer = 999;
    }

    // Place stones on clear distinct spokes so runner paths never cross another stone
    const spokePositions: Vec2[] = [
      vec2(124, 420),
      vec2(86, 420),
      vec2(72, 270),
      vec2(105, 165),
      vec2(180, 145),
      vec2(262, 165),
      vec2(288, 270),
    ];
    for (let i = 0; i < TOTAL_STONES; i++) {
      state.stones[i].state = 'scattered';
      state.stones[i].pos = vec2(spokePositions[i].x, spokePositions[i].y);
      state.stones[i].vel = vec2(0, 0);
      state.stones[i].z = 0;
    }
    state.heldStoneId = null;

    setRunnerMoveTarget(state, spokePositions[0]);
    stepFor(state, 0.8);
    expect(state.heldStoneId).toBe(state.stones[0].id);

    // Walk across stone 1 while already holding stone 0 -> must still hold only 1
    setRunnerMoveTarget(state, spokePositions[1]);
    stepFor(state, 0.4);
    expect(state.heldStoneId).toBe(state.stones[0].id);
    expect(state.stones[1].state).toBe('scattered');

    // Now return stone 0 to TOWER_CENTER, then pick up and stack all remaining 6 stones
    const stackedEvents: Array<Extract<LagoriSimEvent, { type: 'stone-stacked' }>> = [];
    let waveClearEv: Extract<LagoriSimEvent, { type: 'wave-clear' }> | undefined;

    for (let i = 0; i < TOTAL_STONES; i++) {
      const stone = state.stones[i];
      if (stone.state === 'scattered') {
        stone.vel = vec2(0, 0);
        stone.z = 0;
        setRunnerMoveTarget(state, stone.pos);
        const pickEvents = stepUntil(state, (s) => s.heldStoneId !== null);
        for (const ev of pickEvents) {
          if (ev.type === 'stone-stacked') stackedEvents.push(ev);
          if (ev.type === 'wave-clear') waveClearEv = ev;
        }
        expect(state.heldStoneId).toBe(stone.id);
      }

      setRunnerMoveTarget(state, TOWER_CENTER);
      const stackEvents = stepUntil(state, (s) => s.heldStoneId === null);
      for (const ev of stackEvents) {
        if (ev.type === 'stone-stacked') stackedEvents.push(ev);
        if (ev.type === 'wave-clear') waveClearEv = ev;
      }
    }

    expect(stackedEvents.map((e) => e.stepIndex)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(stackedEvents.map((e) => e.stackedCount)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(waveClearEv).toBeDefined();
    expect(waveClearEv?.clearedWave).toBe(1);
    expect(waveClearEv?.nextWave).toBe(2);
    expect(waveClearEv?.waveCoins).toBe(computeWaveCoins(1)); // 25 + 1*15 = 40

    expect(state.phase).toBe('wave-clear');
    expect(state.wave).toBe(2);
    expect(state.bestWaveReached).toBe(2);
    expect(state.coinsEarned).toBe(40);
    expect(state.score).toBeGreaterThan(150);

    // Advance past wave-clear celebration -> Wave 2 starts cleanly in smash-aim
    stepFor(state, 1.5);
    expect(state.phase).toBe('smash-aim');
    expect(state.wave).toBe(2);
    expect(state.stonesStacked).toBe(0);
    expect(state.throwsLeft).toBe(3);
    expect(state.towerIntact).toBe(true);
    expect(state.defenders).toHaveLength(3); // Wave 2 escalates from 2 to 3 defenders

    // Explicit startLagoriWave resets cleanly to any target wave
    startLagoriWave(state, 4);
    expect(state.wave).toBe(4);
    expect(state.bestWaveReached).toBe(4);
    expect(state.defenders).toHaveLength(3);
  });

  it('escalates defender count, throw speed, cooldown, lead factor, and coin formula across waves', () => {
    expect(getDefenderCountForWave(1)).toBe(2);
    expect(getDefenderCountForWave(2)).toBe(3);
    expect(getDefenderCountForWave(4)).toBe(3);

    expect(getDefenderBallSpeed(2)).toBeGreaterThan(getDefenderBallSpeed(1));
    expect(getDefenderBallSpeed(4)).toBeGreaterThan(getDefenderBallSpeed(2));

    expect(getDefenderLeadFactor(3)).toBeGreaterThan(getDefenderLeadFactor(1));
    expect(getDefenderCooldownSec(3)).toBeLessThan(getDefenderCooldownSec(1));

    expect(computeWaveCoins(1)).toBe(40);
    expect(computeWaveCoins(2)).toBe(55);
    expect(computeWaveCoins(3)).toBe(70);
  });
});

describe('Phase 2: Defender telegraph, lead-aim, hit deduction & near-miss Close Call', () => {
  it('shows a 0.45s telegraph before throwing and computes lead-aim ahead of moving runner', () => {
    const state = createLagoriState(77);
    shatterTower(state);
    stepFor(state, 0.7);
    expect(state.phase).toBe('restack');

    const def = state.defenders[0];
    state.defenders = [def]; // isolate defender 0
    def.cooldownTimer = 0.05;
    state.runner.pos = vec2(180, 360);
    state.runner.vel = vec2(200, 0);

    const leadAim = computeDefenderAimTarget(def, state.runner, 3);
    expect(leadAim.x).toBeGreaterThan(state.runner.pos.x);

    // Step 0.10s -> enters 0.45s telegraph state without throwing yet
    let events = stepFor(state, 0.1);
    expect(events.some((e) => e.type === 'defender-telegraph')).toBe(true);
    expect(def.state).toBe('telegraph');
    expect(def.telegraphTimer).toBeLessThanOrEqual(DEFENDER_TELEGRAPH_SEC);
    expect(state.defenderBalls).toHaveLength(0);

    // Step 0.25s -> still telegraphing (total < 0.45s)
    events = stepFor(state, 0.25);
    expect(def.state).toBe('telegraph');
    expect(state.defenderBalls).toHaveLength(0);

    // Step another 0.25s -> telegraph expires and throws dodgeball
    events = stepFor(state, 0.25);
    expect(events.some((e) => e.type === 'defender-throw')).toBe(true);
    expect(state.defenderBalls).toHaveLength(1);
    expect(state.defenderBalls[0].active).toBe(true);
  });

  it('deducts 1 heart on defender ball hit, drops held stone safely, preserves stacked stones, and ends at 0 hearts', () => {
    const state = createLagoriState(303);
    shatterTower(state);
    stepFor(state, 0.7);

    for (const d of state.defenders) {
      d.cooldownTimer = 999;
    }

    // Stack 2 stones cleanly first
    state.stones[0].state = 'stacked';
    state.stones[1].state = 'stacked';
    state.stonesStacked = 2;

    // Hold stone 2 inside runner hands
    state.stones[2].state = 'held';
    state.heldStoneId = state.stones[2].id;
    state.runner.pos = vec2(180, 360);

    // Spawn a dodgeball flying directly into runner
    state.defenderBalls.push({
      id: 'test-hit-ball',
      throwerId: 'defender-0',
      pos: vec2(150, 360),
      vel: vec2(260, 0),
      radius: DODGE_BALL_RADIUS,
      active: true,
      closestDist: Infinity,
      wasInNearMissZone: false,
      nearMissAwarded: false,
      trail: [],
    });

    const events = stepFor(state, 0.25);
    const hitEv = events.find((e) => e.type === 'runner-hit');
    expect(hitEv).toBeDefined();
    expect(hitEv?.heartsLeft).toBe(2);
    expect(hitEv?.droppedStoneId).toBe(state.stones[2].id);

    expect(state.hearts).toBe(2);
    expect(state.heldStoneId).toBeNull();
    expect(state.runner.pickupCooldown).toBeGreaterThan(0);
    expect(state.stones[2].state).toBe('scattered');
    expect(state.stonesStacked).toBe(2); // Stacked progress >0 preserved untouched!
    expect(state.runner.invulnTimer).toBeGreaterThan(0);

    // Hit during invulnerability should be ignored
    state.defenderBalls.push({
      id: 'invuln-ball',
      throwerId: 'defender-0',
      pos: vec2(172, 360),
      vel: vec2(240, 0),
      radius: DODGE_BALL_RADIUS,
      active: true,
      closestDist: Infinity,
      wasInNearMissZone: false,
      nearMissAwarded: false,
      trail: [],
    });
    stepFor(state, 0.1);
    expect(state.hearts).toBe(2);

    // Expire invulnerability and take 2 more hits -> game-over
    for (let h = 0; h < 2; h++) {
      state.runner.invulnTimer = 0;
      state.defenderBalls.push({
        id: `fatal-ball-${h}`,
        throwerId: 'defender-0',
        pos: vec2(162, 360),
        vel: vec2(280, 0),
        radius: DODGE_BALL_RADIUS,
        active: true,
        closestDist: Infinity,
        wasInNearMissZone: false,
        nearMissAwarded: false,
        trail: [],
      });
      const stepEvs = stepFor(state, 0.15);
      if (h === 1) {
        expect(stepEvs.some((e) => e.type === 'game-over')).toBe(true);
      }
    }
    expect(state.hearts).toBe(0);
    expect(state.phase).toBe('game-over');
  });

  it('awards +25 CLOSE CALL! popup trigger and speed burst when a ball passes closely without hitting', () => {
    const state = createLagoriState(505);
    shatterTower(state);
    stepFor(state, 0.7);
    for (const d of state.defenders) {
      d.cooldownTimer = 999;
    }

    state.runner.pos = vec2(180, 360);
    const startScore = state.score;

    // Pass 25px below runner center (hitRadius is ~17.5, nearRadius is ~37)
    state.defenderBalls.push({
      id: 'near-miss-ball',
      throwerId: 'defender-0',
      pos: vec2(120, 360 + RUNNER_RADIUS + DODGE_BALL_RADIUS + 6),
      vel: vec2(260, 0),
      radius: DODGE_BALL_RADIUS,
      active: true,
      closestDist: Infinity,
      wasInNearMissZone: false,
      nearMissAwarded: false,
      trail: [],
    });

    const events = stepFor(state, 0.55);
    const closeCallEv = events.find((e) => e.type === 'close-call');
    expect(closeCallEv).toBeDefined();
    expect(closeCallEv?.bonus).toBe(NEAR_MISS_BONUS);
    expect(state.hearts).toBe(MAX_HEARTS);
    expect(state.closeCalls).toBe(1);
    expect(state.score).toBe(startScore + NEAR_MISS_BONUS);
    expect(state.runner.speedBurstTimer).toBeGreaterThan(0);
  });
});

describe('Persistence & LagoriGame lifecycle', () => {
  it('persists lagoriBestWave, lagoriBestScore, and coinsEarned via StorageService.recordLagoriRun', () => {
    const storage = new StorageService('test_lagori_storage', null);
    const initial = storage.load();
    expect(initial.lagoriBestWave).toBe(0);
    expect(initial.lagoriBestScore).toBe(0);
    expect(initial.coins).toBe(60);

    const run1 = storage.recordLagoriRun(2, 875, 40);
    expect(run1.lagoriBestWave).toBe(2);
    expect(run1.lagoriBestScore).toBe(875);
    expect(run1.coins).toBe(100);

    // Lower wave/score should not overwrite bests, while newly earned coins accumulate
    const run2 = storage.recordLagoriRun(1, 320, 0);
    expect(run2.lagoriBestWave).toBe(2);
    expect(run2.lagoriBestScore).toBe(875);
    expect(run2.coins).toBe(100);

    // Higher wave/score updates bests & adds coins
    const run3 = storage.recordLagoriRun(3, 1650, 95);
    expect(run3.lagoriBestWave).toBe(3);
    expect(run3.lagoriBestScore).toBe(1650);
    expect(run3.coins).toBe(195);
  });

  it('runs full LagoriGame canvas lifecycle: emits game_started, shatters via slingshot, triggers audio/juice, and records run on game-over', () => {
    const scope = globalThis as unknown as {
      document?: unknown;
      requestAnimationFrame?: (cb: FrameRequestCallback) => number;
      cancelAnimationFrame?: (id: number) => void;
      __GULLY_ANALYTICS__?: RecordedAnalyticsEvent[];
    };
    const hadDocument = 'document' in scope;
    const prevDocument = scope.document;
    const hadRaf = 'requestAnimationFrame' in scope;
    const prevRaf = scope.requestAnimationFrame;
    const hadCancelRaf = 'cancelAnimationFrame' in scope;
    const prevCancelRaf = scope.cancelAnimationFrame;
    const hadGlobalAnalytics = '__GULLY_ANALYTICS__' in scope;
    const prevGlobalAnalytics = scope.__GULLY_ANALYTICS__;

    let game: MountedGameSession | null = null;

    try {
      type PointerListener = (e: PointerEvent) => void;
      const listeners = new Map<string, Set<PointerListener>>();
      const attrs = new Map<string, string>();
      let rafCallbacks = new Map<number, FrameRequestCallback>();
      let nextRafId = 1;
      let canvasRemoved = false;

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
      scope.requestAnimationFrame = (cb: FrameRequestCallback) => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
      };
      scope.cancelAnimationFrame = (id: number) => {
        rafCallbacks.delete(id);
      };

      const audioCalls: string[] = [];
      const stubAudio: IAudioEngine = {
        unlock() {},
        setMuted() {},
        isMuted: () => false,
        playMarbleClack() {},
        playObstacleHit() {},
        playChalkScrape() {},
        playFlickLaunch() {
          audioCalls.push('flick');
        },
        playRingExit() {},
        playScratchFoul() {
          audioCalls.push('foul');
        },
        playSuddenDeathHeartbeat() {},
        playVictoryFanfare() {
          audioCalls.push('victory');
        },
        playDefeatTone() {
          audioCalls.push('defeat');
        },
        playUiTap() {
          audioCalls.push('tap');
        },
        playStoneShatter() {
          audioCalls.push('shatter');
        },
        playStoneStack(stepIndex: number) {
          audioCalls.push(`stack:${stepIndex}`);
        },
        playWoodCrack() {},
        playTopSpinHum() {},
        playMetalClash() {},
        playWhoosh() {
          audioCalls.push('whoosh');
        },
      };

      const testStorage = new StorageService('test_lagori_game_lifecycle', null);
      const testJuice = new JuiceManager();
      let postMatchShown: LagoriSnapshot | null = null;
      const stubOverlay: ILagoriOverlay = {
        updateHud() {},
        showPostMatch(snapshot) {
          postMatchShown = snapshot;
        },
        hidePostMatch() {},
        destroy() {},
      };

      analytics.clear();

      const lagoriGame = new LagoriGame(
        {
          container: stubContainer,
          audio: stubAudio,
          storage: testStorage,
          juice: testJuice,
          analytics,
          mode: 'rival',
          onExitToHub: () => {},
          onOpenLocker: () => {},
        },
        {
          overlayFactory: () => stubOverlay,
        },
      );
      game = lagoriGame;

      expect(attrs.get('data-testid')).toBe('game-canvas');
      expect(stubCanvas.className).toBe('goli-canvas');
      expect(stubCanvas.style.touchAction).toBe('none');

      const started = analytics
        .getRecentEvents()
        .find((e) => e.name === 'game_started');
      expect(started?.props).toEqual({ gameId: 'lagori', mode: 'arcade' });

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

      // Pull straight down from throw spot and release -> shatters tower!
      dispatchPointer('pointerdown', THROWER_ORIGIN.x, THROWER_ORIGIN.y);
      dispatchPointer('pointermove', THROWER_ORIGIN.x, THROWER_ORIGIN.y + 72);
      dispatchPointer('pointerup', THROWER_ORIGIN.x, THROWER_ORIGIN.y + 72);

      // Step enough real time (past 55ms hitstop + flight + shatter-pause)
      let simTimeMs = performance.now();
      for (let i = 0; i < 80; i++) {
        simTimeMs += 16.7;
        const pending = Array.from(rafCallbacks.values());
        rafCallbacks.clear();
        for (const cb of pending) {
          cb(simTimeMs);
        }
      }

      expect(audioCalls).toContain('flick');
      expect(audioCalls).toContain('shatter');
      const snapAfterShatter = lagoriGame.getSnapshot();
      expect(snapAfterShatter.phase).toBe('restack');
      expect(snapAfterShatter.score).toBeGreaterThanOrEqual(150);

      // Clean unmount
      lagoriGame.destroy();
      game = null;
      expect(canvasRemoved).toBe(true);
      expect(postMatchShown).toBeNull();

      // Verify game-over via 9 wide misses calls recordLagoriRun, emits game_run_ended, and opens post-match
      const game2 = new LagoriGame(
        {
          container: stubContainer,
          audio: stubAudio,
          storage: testStorage,
          juice: testJuice,
          analytics,
          mode: 'rival',
          onExitToHub: () => {},
          onOpenLocker: () => {},
        },
        {
          overlayFactory: () => stubOverlay,
        },
      );
      game = game2;

      for (let m = 0; m < 9; m++) {
        // Pull down-left slightly so throw misses unobstructed to top-right
        dispatchPointer('pointerdown', 180, 480);
        dispatchPointer('pointermove', 160, 540);
        dispatchPointer('pointerup', 160, 540);

        for (let f = 0; f < 100; f++) {
          simTimeMs += 16.7;
          const pending = Array.from(rafCallbacks.values());
          rafCallbacks.clear();
          for (const cb of pending) {
            cb(simTimeMs);
          }
          if (game2.getSnapshot().phase === 'smash-aim' || game2.getSnapshot().phase === 'game-over') {
            break;
          }
        }
      }

      expect(game2.getSnapshot().phase).toBe('game-over');
      expect(game2.getSnapshot().hearts).toBe(0);
      expect(postMatchShown).not.toBeNull();
      expect(audioCalls).toContain('defeat');
      expect(testStorage.load().lagoriBestWave).toBe(1);

      const endedEv = analytics
        .getRecentEvents()
        .find((e) => e.name === 'game_run_ended');
      expect(endedEv?.props).toEqual({
        gameId: 'lagori',
        score: 0,
        wave: 1,
        bestScore: 0,
        won: false,
      });

      game2.destroy();
      game = null;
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

  it('shows first-launch hint via seenGameHints, marks seen on first throw, renders ◀ HOME / HOME / PLAY AGAIN copy, and cleans up on destroy()', () => {
    const scope = globalThis as unknown as {
      document?: unknown;
      requestAnimationFrame?: (cb: FrameRequestCallback) => number;
      cancelAnimationFrame?: (id: number) => void;
    };
    const hadDocument = 'document' in scope;
    const prevDocument = scope.document;
    const hadRaf = 'requestAnimationFrame' in scope;
    const prevRaf = scope.requestAnimationFrame;
    const hadCancelRaf = 'cancelAnimationFrame' in scope;
    const prevCancelRaf = scope.cancelAnimationFrame;

    let game: LagoriGame | null = null;
    let overlay: LagoriOverlay | null = null;

    try {
      type PointerListener = (e: PointerEvent) => void;
      const listeners = new Map<string, Set<PointerListener>>();
      const activeRafs = new Map<number, FrameRequestCallback>();
      const cancelledRafIds: number[] = [];
      let nextRafId = 1;
      let canvasRemoved = false;

      const makeStubElement = () => {
        const el: Record<string, unknown> = {
          className: '',
          innerHTML: '',
          textContent: '',
          disabled: false,
          value: '',
          style: {},
          setAttribute() {},
          addEventListener() {},
          remove() {},
          querySelector: () => makeStubElement(),
        };
        return el;
      };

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
          const set = listeners.get(type) ?? new Set<PointerListener>();
          set.add(fn);
          listeners.set(type, set);
        },
        removeEventListener(type: string, fn: PointerListener) {
          listeners.get(type)?.delete(fn);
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
      scope.requestAnimationFrame = (cb: FrameRequestCallback) => {
        const id = nextRafId++;
        activeRafs.set(id, cb);
        return id;
      };
      scope.cancelAnimationFrame = (id: number) => {
        cancelledRafIds.push(id);
        activeRafs.delete(id);
      };

      const stubAudio: IAudioEngine = {
        unlock() {},
        setMuted() {},
        isMuted: () => true,
        playMarbleClack() {},
        playObstacleHit() {},
        playChalkScrape() {},
        playFlickLaunch() {},
        playRingExit() {},
        playScratchFoul() {},
        playSuddenDeathHeartbeat() {},
        playVictoryFanfare() {},
        playDefeatTone() {},
        playUiTap() {},
        playStoneShatter() {},
        playStoneStack() {},
        playWoodCrack() {},
        playTopSpinHum() {},
        playMetalClash() {},
        playWhoosh() {},
      };

      const testStorage = new StorageService('test_lagori_hints_copy', null);
      expect(testStorage.load().seenGameHints).toEqual([]);

      // Verify LagoriOverlay renders ◀ HOME, PLAY AGAIN, and HOME preserving testids
      overlay = new LagoriOverlay(
        stubContainer,
        { onBackToMap() {}, onRestart() {}, onToggleMute() {} },
        stubAudio,
        testStorage,
        analytics,
      );
      const hudHtml = String(appended[0]?.innerHTML ?? '');
      expect(hudHtml).toContain('data-testid="hud-back-btn"');
      expect(hudHtml).toContain('◀ HOME');
      expect(hudHtml).not.toContain('◀ MAP');

      overlay.showPostMatch({
        phase: 'game-over',
        wave: 2,
        bestWaveReached: 2,
        wavesCleared: 1,
        score: 700,
        coinsEarned: 40,
        hearts: 0,
        maxHearts: 3,
        throwsLeft: 3,
        maxThrows: 3,
        stonesStacked: 0,
        holdingStone: false,
        closeCalls: 1,
      });
      const modalHtml = String(appended[1]?.innerHTML ?? '');
      expect(modalHtml).toContain('data-testid="postmatch-rematch-btn"');
      expect(modalHtml).toContain('PLAY AGAIN');
      expect(modalHtml).toContain('data-testid="postmatch-map-btn"');
      expect(modalHtml).toContain('HOME');
      expect(modalHtml).not.toMatch(/>\s*MAP\s*</);
      overlay.destroy();
      overlay = null;

      // Verify first-launch control hint + markGameHintSeen('lagori') + clean destroy()
      const juice = new JuiceManager();
      game = new LagoriGame({
        container: stubContainer,
        audio: stubAudio,
        storage: testStorage,
        juice,
        analytics,
        mode: 'rival',
        onExitToHub: () => {},
        onOpenLocker: () => {},
      });

      expect(game.shouldShowControlHint()).toBe(true);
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
        for (const fn of listeners.get(type) ?? []) {
          fn(event);
        }
      };

      dispatchPointer('pointerdown', THROWER_ORIGIN.x, THROWER_ORIGIN.y);
      dispatchPointer('pointermove', THROWER_ORIGIN.x, THROWER_ORIGIN.y + 72);
      dispatchPointer('pointerup', THROWER_ORIGIN.x, THROWER_ORIGIN.y + 72);

      expect(testStorage.load().seenGameHints).toContain('lagori');
      expect(game.shouldShowControlHint()).toBe(false);

      game.destroy();
      game = null;
      expect(cancelledRafIds.length).toBeGreaterThanOrEqual(1);
      expect(activeRafs.size).toBe(0);
      expect(canvasRemoved).toBe(true);
      for (const evType of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
        expect(listeners.get(evType)?.size ?? 0).toBe(0);
      }

      // Second launch skips onboarding hint immediately
      const game2 = new LagoriGame({
        container: stubContainer,
        audio: stubAudio,
        storage: testStorage,
        juice,
        analytics,
        mode: 'rival',
        onExitToHub: () => {},
        onOpenLocker: () => {},
      });
      game = game2;
      expect(game2.shouldShowControlHint()).toBe(false);
      game2.destroy();
      game = null;
    } finally {
      overlay?.destroy();
      game?.destroy();
      if (hadDocument) scope.document = prevDocument;
      else delete scope.document;
      if (hadRaf) scope.requestAnimationFrame = prevRaf;
      else delete scope.requestAnimationFrame;
      if (hadCancelRaf) scope.cancelAnimationFrame = prevCancelRaf;
      else delete scope.cancelAnimationFrame;
    }
  });

  it('calls onRoundComplete("lagori") once on wave-clear and once on Wave-1 game-over, never on restartRun/exit/destroy, and renders zero-text hints', () => {
    const scope = globalThis as unknown as {
      document?: unknown;
      requestAnimationFrame?: (cb: FrameRequestCallback) => number;
      cancelAnimationFrame?: (id: number) => void;
    };
    const hadDocument = 'document' in scope;
    const prevDocument = scope.document;
    const hadRaf = 'requestAnimationFrame' in scope;
    const prevRaf = scope.requestAnimationFrame;
    const hadCancelRaf = 'cancelAnimationFrame' in scope;
    const prevCancelRaf = scope.cancelAnimationFrame;

    let game: LagoriGame | null = null;

    try {
      type PointerListener = (e: PointerEvent) => void;
      const listeners = new Map<string, Set<PointerListener>>();
      const rafCallbacks = new Map<number, FrameRequestCallback>();
      let nextRafId = 1;
      const textDrawCalls: string[] = [];

      const makeMock2dCtx = () =>
        ({
          imageSmoothingEnabled: false,
          fillStyle: '#000',
          strokeStyle: '#000',
          lineWidth: 1,
          globalAlpha: 1,
          save() {},
          restore() {},
          translate() {},
          rotate() {},
          fillRect() {},
          strokeRect() {},
          drawImage() {},
          beginPath() {},
          closePath() {},
          moveTo() {},
          lineTo() {},
          arc() {},
          ellipse() {},
          fill() {},
          stroke() {},
          setLineDash() {},
          createLinearGradient() {
            return { addColorStop() {} };
          },
          fillText(text: string) {
            textDrawCalls.push(`fillText:${text}`);
          },
          strokeText(text: string) {
            textDrawCalls.push(`strokeText:${text}`);
          },
        }) as unknown as CanvasRenderingContext2D;

      const makeStubCanvas = (with2dCtx: boolean) =>
        ({
          className: '',
          width: 0,
          height: 0,
          style: {} as Record<string, string>,
          setAttribute() {},
          getAttribute: () => null,
          getContext: () => (with2dCtx ? makeMock2dCtx() : null),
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
            const set = listeners.get(type) ?? new Set<PointerListener>();
            set.add(fn);
            listeners.set(type, set);
          },
          removeEventListener(type: string, fn: PointerListener) {
            listeners.get(type)?.delete(fn);
          },
          setPointerCapture() {},
          hasPointerCapture: () => false,
          releasePointerCapture() {},
          remove() {},
        }) as unknown as HTMLCanvasElement;

      const stubContainer = {
        appendChild(child: unknown) {
          return child;
        },
      } as unknown as HTMLElement;

      scope.document = {
        createElement: (tag: string) =>
          tag === 'canvas' ? makeStubCanvas(false) : {},
      };
      scope.requestAnimationFrame = (cb: FrameRequestCallback) => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
      };
      scope.cancelAnimationFrame = (id: number) => {
        rafCallbacks.delete(id);
      };

      const stubAudio: IAudioEngine = {
        unlock() {},
        setMuted() {},
        isMuted: () => true,
        playMarbleClack() {},
        playObstacleHit() {},
        playChalkScrape() {},
        playFlickLaunch() {},
        playRingExit() {},
        playScratchFoul() {},
        playSuddenDeathHeartbeat() {},
        playVictoryFanfare() {},
        playDefeatTone() {},
        playUiTap() {},
        playStoneShatter() {},
        playStoneStack() {},
        playWoodCrack() {},
        playTopSpinHum() {},
        playMetalClash() {},
        playWhoosh() {},
      };

      // Verify LagoriRenderer onboarding hints draw zero text
      const renderCanvas = makeStubCanvas(true);
      const renderer = new LagoriRenderer(renderCanvas);
      const hintJuice = new JuiceManager();
      const hintState = createLagoriState(12345);
      renderer.render({
        state: hintState,
        aim: null,
        dragOrigin: null,
        dragCurrent: null,
        juice: hintJuice,
        shakeOffset: { x: 0, y: 0 },
        elapsedSec: 0.4,
        showSmashHint: true,
        showRestackHint: false,
      });
      shatterTower(hintState);
      hintState.phase = 'restack';
      renderer.render({
        state: hintState,
        aim: null,
        dragOrigin: null,
        dragCurrent: null,
        juice: hintJuice,
        shakeOffset: { x: 0, y: 0 },
        elapsedSec: 0.4,
        showSmashHint: false,
        showRestackHint: true,
      });
      expect(textDrawCalls).toEqual([]);
      renderer.destroy();

      const testStorage = new StorageService('test_lagori_round_complete', null);
      const juice = new JuiceManager();
      const roundCompletions: string[] = [];
      let capturedCallbacks: LagoriOverlayCallbacks | null = null;
      let exitCalled = 0;

      const stubOverlay: ILagoriOverlay = {
        updateHud() {},
        showPostMatch() {},
        hidePostMatch() {},
        destroy() {},
      };

      game = new LagoriGame(
        {
          container: stubContainer,
          audio: stubAudio,
          storage: testStorage,
          juice,
          analytics,
          mode: 'rival',
          onExitToHub: () => {
            exitCalled += 1;
          },
          onOpenLocker: () => {},
          onRoundComplete: (gameId) => {
            roundCompletions.push(gameId);
          },
        },
        {
          seed: 12345,
          overlayFactory: (_root, callbacks) => {
            capturedCallbacks = callbacks;
            return stubOverlay;
          },
        },
      );

      expect(roundCompletions).toEqual([]);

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

      let simTimeMs = performance.now();
      const stepRafUntil = (predicate: () => boolean, maxFrames = 300) => {
        for (let f = 0; f < maxFrames; f++) {
          if (predicate()) break;
          simTimeMs += 16.7;
          const pending = Array.from(rafCallbacks.values());
          rafCallbacks.clear();
          for (const cb of pending) {
            cb(simTimeMs);
          }
        }
      };

      // Phase 1: Slingshot shatter
      dispatchPointer('pointerdown', THROWER_ORIGIN.x, THROWER_ORIGIN.y);
      dispatchPointer('pointermove', THROWER_ORIGIN.x, THROWER_ORIGIN.y + 72);
      dispatchPointer('pointerup', THROWER_ORIGIN.x, THROWER_ORIGIN.y + 72);
      stepRafUntil(() => game!.getSnapshot().phase === 'restack', 120);
      expect(game.getSnapshot().phase).toBe('restack');
      expect(roundCompletions).toEqual([]);

      // Phase 2: Isolate restack and tap-steer through all 7 stones -> wave-clear
      const simState = game.getState();
      for (const def of simState.defenders) {
        def.cooldownTimer = 999;
      }

      for (let i = 0; i < TOTAL_STONES; i++) {
        const targetStone = simState.stones.find((s) => s.state === 'scattered');
        expect(targetStone).toBeDefined();
        if (!targetStone) break;
        targetStone.vel = { x: 0, y: 0 };
        targetStone.z = 0;

        dispatchPointer('pointerdown', targetStone.pos.x, targetStone.pos.y);
        dispatchPointer('pointerup', targetStone.pos.x, targetStone.pos.y);
        stepRafUntil(() => simState.heldStoneId !== null, 240);
        expect(simState.heldStoneId).not.toBeNull();

        dispatchPointer('pointerdown', TOWER_CENTER.x, TOWER_CENTER.y);
        dispatchPointer('pointerup', TOWER_CENTER.x, TOWER_CENTER.y);
        stepRafUntil(
          () => simState.heldStoneId === null || game!.getSnapshot().phase === 'wave-clear',
          240,
        );
      }

      expect(game.getSnapshot().phase).toBe('wave-clear');
      expect(game.getSnapshot().wavesCleared).toBe(1);
      expect(game.getSnapshot().wave).toBe(2);
      expect(roundCompletions).toEqual(['lagori']);

      // Advancing through wave-clear celebration into Wave 2 does NOT double-fire Wave 1
      stepRafUntil(() => game!.getSnapshot().phase === 'smash-aim', 150);
      expect(game.getSnapshot().phase).toBe('smash-aim');
      expect(game.getSnapshot().wave).toBe(2);
      expect(roundCompletions).toEqual(['lagori']);

      // Restarting mid-run does NOT fire onRoundComplete and resets guard cleanly
      expect(capturedCallbacks).not.toBeNull();
      capturedCallbacks!.onRestart();
      expect(game.getSnapshot().wave).toBe(1);
      expect(game.getSnapshot().wavesCleared).toBe(0);
      expect(game.getSnapshot().hearts).toBe(MAX_HEARTS);
      expect(roundCompletions).toEqual(['lagori']);

      // Wave-1 game-over (9 wide misses -> finishRun()) fires onRoundComplete once
      for (let m = 0; m < 9; m++) {
        dispatchPointer('pointerdown', 180, 480);
        dispatchPointer('pointermove', 160, 540);
        dispatchPointer('pointerup', 160, 540);
        stepRafUntil(
          () =>
            game!.getSnapshot().phase === 'smash-aim' ||
            game!.getSnapshot().phase === 'game-over',
          120,
        );
      }

      expect(game.getSnapshot().phase).toBe('game-over');
      expect(roundCompletions).toEqual(['lagori', 'lagori']);

      // Restart, exit to map, and destroy() after game-over do NOT trigger extra round completions
      capturedCallbacks!.onRestart();
      capturedCallbacks!.onBackToMap();
      expect(exitCalled).toBe(1);
      game.destroy();
      game = null;
      expect(roundCompletions).toEqual(['lagori', 'lagori']);
    } finally {
      game?.destroy();
      if (hadDocument) scope.document = prevDocument;
      else delete scope.document;
      if (hadRaf) scope.requestAnimationFrame = prevRaf;
      else delete scope.requestAnimationFrame;
      if (hadCancelRaf) scope.cancelAnimationFrame = prevCancelRaf;
      else delete scope.cancelAnimationFrame;
    }
  });
});
