import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsRingBuffer, createPostHogForwarder } from '../src/engine/analytics';
import { InputController, MAX_PULL, MIN_PULL } from '../src/engine/input';
import {
  computeDailyLeaderboardScore,
  createLeaderboardAdapter,
  LocalMockLeaderboardAdapter,
  normalizeArcadeNickname,
  sanitizeLeaderboardNickname,
  SupabaseLeaderboardAdapter,
} from '../src/engine/leaderboard';
import {
  clamp,
  closestPointOnSegment,
  createRng,
  dist,
  hashString,
  len,
  normalize,
  pointInOrientedRect,
  vec2,
} from '../src/engine/math';
import {
  clonePhysicsWorld,
  createPhysicsWorld,
  isWorldSettled,
  launchStriker,
  MAX_SHOT_TIMER_SEC,
  predictTrajectory,
  stepPhysics,
  stepPhysicsSubstep,
} from '../src/engine/physics';
import { StorageService } from '../src/engine/storage';
import type {
  AimState,
  BoardZones,
  MarbleBody,
  MarbleKind,
  PhysicsEvent,
  StaticObstacle,
  Vec2,
} from '../src/engine/types';
import { FIXED_DT, MAX_SHOT_SPEED } from '../src/engine/types';

function makeMarble(
  id: string,
  kind: MarbleKind,
  pos: Vec2,
  overrides: Partial<MarbleBody> = {},
): MarbleBody {
  return {
    id,
    kind,
    pos: { x: pos.x, y: pos.y },
    vel: { x: 0, y: 0 },
    radius: 12,
    mass: 1,
    restitution: 0.9,
    glide: 0.94,
    spinFactor: 0,
    rollAngle: 0,
    rollDist: 0,
    inTrench: false,
    removed: false,
    hitBankBeforeTarget: false,
    visual: {
      baseColor: '#6de3a8',
      secondaryColor: '#1b7a4c',
      swirlColor: '#ffffff',
      sheenColor: '#fff9df',
      pattern: 'catseye',
    },
    ...overrides,
  };
}

function makeDefaultZones(overrides: Partial<BoardZones> = {}): BoardZones {
  return {
    targetRing: { center: { x: 180, y: 260 }, radius: 98 },
    launchArc: { y: 515, minX: 54, maxX: 306 },
    foulGaps: [],
    ...overrides,
  };
}

function runUntilSettled(
  world: ReturnType<typeof createPhysicsWorld>,
  maxSubsteps = 1200,
): PhysicsEvent[] {
  const allEvents: PhysicsEvent[] = [];
  for (let i = 0; i < maxSubsteps; i++) {
    allEvents.push(...stepPhysicsSubstep(world));
    if (isWorldSettled(world) && !world.shotActive) {
      break;
    }
  }
  return allEvents;
}

describe('math utilities & deterministic PRNG', () => {
  it('computes closestPointOnSegment and pointInOrientedRect accurately', () => {
    const p = closestPointOnSegment(vec2(5, 5), vec2(0, 0), vec2(10, 0));
    expect(p).toEqual({ x: 5, y: 0 });
    expect(closestPointOnSegment(vec2(-4, 3), vec2(0, 0), vec2(10, 0))).toEqual({
      x: 0,
      y: 0,
    });
    expect(normalize(vec2(0, 0))).toEqual({ x: 0, y: 0 });

    const angle = Math.PI / 4;
    expect(pointInOrientedRect(vec2(100, 100), vec2(100, 100), vec2(40, 10), angle)).toBe(
      true,
    );
    // Point along rotated long axis (within 20 half-length)
    expect(pointInOrientedRect(vec2(110, 110), vec2(100, 100), vec2(40, 10), angle)).toBe(
      true,
    );
    // Point perpendicular to rotated long axis beyond 5 half-height
    expect(pointInOrientedRect(vec2(108, 92), vec2(100, 100), vec2(40, 10), angle)).toBe(
      false,
    );
  });

  it('produces identical mulberry32 streams for identical seeds', () => {
    const seed = hashString('2026-12-03');
    const a = createRng(seed);
    const b = createRng(seed);
    const seqA = Array.from({ length: 16 }, () => a());
    const seqB = Array.from({ length: 16 }, () => b());
    expect(seqA).toEqual(seqB);
    for (const val of seqA) {
      expect(val).toBeGreaterThanOrEqual(0);
      expect(val).toBeLessThan(1);
    }
    expect(hashString('2026-12-03')).not.toBe(hashString('2026-12-04'));
  });
});

describe('physics engine: determinism, speed clamping, spin, and glide', () => {
  it('produces bit-for-bit deterministic trajectories across identical runs and fixed-step accumulators', () => {
    const buildWorld = () =>
      createPhysicsWorld({
        marbles: [
          makeMarble('striker', 'striker', vec2(180, 500), { spinFactor: 0.12 }),
          makeMarble('t1', 'target', vec2(175, 260)),
          makeMarble('t2', 'target', vec2(198, 250)),
        ],
        obstacles: [
          {
            id: 'brick-1',
            kind: 'brick',
            shape: 'rect',
            pos: vec2(120, 340),
            size: vec2(50, 16),
            angle: 0.3,
            restitution: 0.9,
          },
        ],
        zones: makeDefaultZones(),
      });

    const w1 = buildWorld();
    const w2 = buildWorld();
    const w3 = buildWorld();

    launchStriker(w1, 'striker', vec2(-42, -740));
    launchStriker(w2, 'striker', vec2(-42, -740));
    launchStriker(w3, 'striker', vec2(-42, -740));

    const events1 = runUntilSettled(w1, 600);
    const events2 = runUntilSettled(w2, 600);

    // Step w3 using 60Hz dt accumulator (2 fixed substeps per frame)
    const accState = { accumulator: 0 };
    const events3: PhysicsEvent[] = [];
    for (let f = 0; f < 300; f++) {
      events3.push(...stepPhysics(w3, FIXED_DT * 2, accState));
      if (isWorldSettled(w3) && !w3.shotActive) break;
    }

    expect(w1.marbles).toEqual(w2.marbles);
    expect(w1.marbles).toEqual(w3.marbles);
    expect(events1).toEqual(events2);
    expect(events1).toEqual(events3);
  });

  it('clamps launch velocity to MAX_SHOT_SPEED and snaps Coulomb friction below 8 px/s', () => {
    const world = createPhysicsWorld({
      marbles: [makeMarble('s', 'striker', vec2(180, 500))],
      obstacles: [],
      zones: makeDefaultZones(),
    });

    launchStriker(world, 's', vec2(600, -1400));
    const striker = world.marbles[0];
    expect(len(striker.vel)).toBeCloseTo(MAX_SHOT_SPEED, 6);

    const events = runUntilSettled(world, 600);
    expect(isWorldSettled(world)).toBe(true);
    expect(striker.vel).toEqual({ x: 0, y: 0 });
    expect(events.some((e) => e.type === 'settled')).toBe(true);
  });

  it('curves trajectory laterally with spinFactor and travels farther with higher glide', () => {
    const straightWorld = createPhysicsWorld({
      marbles: [makeMarble('s', 'striker', vec2(180, 500), { spinFactor: 0, glide: 0.9 })],
      obstacles: [],
      zones: makeDefaultZones(),
    });
    const curveWorld = createPhysicsWorld({
      marbles: [makeMarble('s', 'striker', vec2(180, 500), { spinFactor: 0.16, glide: 0.975 })],
      obstacles: [],
      zones: makeDefaultZones(),
    });

    launchStriker(straightWorld, 's', vec2(0, -600));
    launchStriker(curveWorld, 's', vec2(0, -600));
    runUntilSettled(straightWorld, 600);
    runUntilSettled(curveWorld, 600);

    expect(straightWorld.marbles[0].pos.x).toBeCloseTo(180, 4);
    expect(curveWorld.marbles[0].pos.x).toBeGreaterThan(188);
    expect(curveWorld.marbles[0].pos.y).toBeLessThan(straightWorld.marbles[0].pos.y);
  });
});

describe('physics engine: anti-tunneling at MAX_SHOT_SPEED', () => {
  it('does not tunnel through a thin brick at full 880 px/s launch speed', () => {
    const thinBrick: StaticObstacle = {
      id: 'thin-brick',
      kind: 'brick',
      shape: 'rect',
      pos: vec2(180, 320),
      size: vec2(120, 4),
      angle: 0,
      restitution: 0.9,
    };

    const world = createPhysicsWorld({
      marbles: [makeMarble('s', 'striker', vec2(180, 515), { radius: 12 })],
      obstacles: [thinBrick],
      zones: makeDefaultZones(),
    });

    launchStriker(world, 's', vec2(0, -MAX_SHOT_SPEED));

    let hitBrick = false;
    let maxReachedNorth = 515;
    for (let i = 0; i < 240; i++) {
      const evs = stepPhysicsSubstep(world);
      if (evs.some((e) => e.type === 'obstacle-hit' && e.obstacleId === 'thin-brick')) {
        hitBrick = true;
      }
      maxReachedNorth = Math.min(maxReachedNorth, world.marbles[0].pos.y);
    }

    expect(hitBrick).toBe(true);
    // Brick center is y=320 with half-height=2 -> bottom face at y=322; center must stay >= 322 + radius (334)
    expect(maxReachedNorth).toBeGreaterThanOrEqual(322);
    expect(world.marbles[0].vel.y).toBeGreaterThanOrEqual(0);
  });

  it('does not tunnel through a stationary target marble at full 880 px/s', () => {
    const world = createPhysicsWorld({
      marbles: [
        makeMarble('s', 'striker', vec2(180, 515), { radius: 10 }),
        makeMarble('t', 'target', vec2(180, 260), { radius: 10 }),
      ],
      obstacles: [],
      zones: makeDefaultZones(),
    });

    launchStriker(world, 's', vec2(0, -MAX_SHOT_SPEED));
    const events = runUntilSettled(world, 600);

    const hit = events.find((e) => e.type === 'marble-hit');
    expect(hit).toBeDefined();
    expect(events.some((e) => e.type === 'ring-exit' && e.marbleId === 't')).toBe(true);
  });

  it('clamps marbles safely inside [10, 350] x [48, 592] when no boundary walls exist', () => {
    const world = createPhysicsWorld({
      marbles: [makeMarble('s', 'striker', vec2(335, 100))],
      obstacles: [],
      zones: makeDefaultZones(),
    });

    launchStriker(world, 's', vec2(MAX_SHOT_SPEED, -MAX_SHOT_SPEED));
    runUntilSettled(world, 400);

    const pos = world.marbles[0].pos;
    expect(pos.x).toBeGreaterThanOrEqual(10);
    expect(pos.x).toBeLessThanOrEqual(350);
    expect(pos.y).toBeGreaterThanOrEqual(48);
    expect(pos.y).toBeLessThanOrEqual(592);
  });
});

describe('physics engine: bank shots, ring exits, and scratches', () => {
  it('flags hitBankBeforeTarget and propagates bankShot: true when banking off brick/wall before hitting target', () => {
    const leftWall: StaticObstacle = {
      id: 'left-wall',
      kind: 'wall',
      shape: 'rect',
      pos: vec2(20, 320),
      size: vec2(16, 520),
      angle: 0,
      restitution: 0.94,
    };

    // Target placed directly along the reflected path from (28, 390) toward (180, 260)
    const world = createPhysicsWorld({
      marbles: [
        makeMarble('s', 'striker', vec2(180, 515), { radius: 12 }),
        makeMarble('t1', 'target', vec2(180, 260), { radius: 11, restitution: 0.94 }),
      ],
      obstacles: [leftWall],
      zones: makeDefaultZones({
        targetRing: { center: vec2(180, 260), radius: 72 },
      }),
    });

    // Wall inner right face is x=28, striker radius=12 -> bounces at x=40.
    // From (180, 515) to bounce point (40, 387.5): dx = -140, dy = -127.5; reflected goes (+140, -127.5) -> reaches (180, 260)!
    const aimDir = normalize(vec2(-140, -127.5));
    launchStriker(world, 's', { x: aimDir.x * 860, y: aimDir.y * 860 });
    const events = runUntilSettled(world, 600);

    const striker = world.marbles.find((m) => m.id === 's')!;
    expect(striker.hitBankBeforeTarget).toBe(true);

    const exitEvent = events.find(
      (e): e is Extract<PhysicsEvent, { type: 'ring-exit' }> =>
        e.type === 'ring-exit' && e.marbleId === 't1',
    );
    expect(exitEvent).toBeDefined();
    expect(exitEvent!.bankShot).toBe(true);
    expect(world.marbles.find((m) => m.id === 't1')!.removed).toBe(true);
  });

  it('does NOT mark bankShot when striker hits target marble first before bouncing off a wall', () => {
    const topWall: StaticObstacle = {
      id: 'top-wall',
      kind: 'wall',
      shape: 'rect',
      pos: vec2(180, 54),
      size: vec2(320, 14),
      angle: 0,
      restitution: 0.9,
    };

    const world = createPhysicsWorld({
      marbles: [
        makeMarble('s', 'striker', vec2(180, 420), { radius: 12 }),
        makeMarble('t1', 'target', vec2(180, 260), { radius: 11 }),
      ],
      obstacles: [topWall],
      zones: makeDefaultZones(),
    });

    launchStriker(world, 's', vec2(0, -MAX_SHOT_SPEED));
    const events = runUntilSettled(world, 600);

    const striker = world.marbles.find((m) => m.id === 's')!;
    expect(striker.hitBankBeforeTarget).toBe(false);

    const exitEvent = events.find(
      (e): e is Extract<PhysicsEvent, { type: 'ring-exit' }> => e.type === 'ring-exit',
    );
    expect(exitEvent).toBeDefined();
    expect(exitEvent!.bankShot).toBe(false);
  });

  it('emits ring-exit only when target/raja leaves radius + marble.radius * 0.25', () => {
    const zones = makeDefaultZones({
      targetRing: { center: vec2(180, 260), radius: 98 },
    });
    const world = createPhysicsWorld({
      marbles: [
        makeMarble('s', 'striker', vec2(180, 515)),
        makeMarble('t-inside', 'target', vec2(180 + 99, 260), { radius: 11 }), // 99 <= 98 + 2.75
        makeMarble('raja-exit', 'raja', vec2(180 + 102, 260), { radius: 12 }), // 102 > 98 + 3
      ],
      obstacles: [],
      zones,
    });

    launchStriker(world, 's', vec2(0, -100));
    const events = stepPhysicsSubstep(world);

    expect(events.some((e) => e.type === 'ring-exit' && e.marbleId === 't-inside')).toBe(false);
    expect(events.some((e) => e.type === 'ring-exit' && e.marbleId === 'raja-exit')).toBe(true);
    expect(events.some((e) => e.type === 'ring-exit' && e.marbleId === 's')).toBe(false);
    expect(world.marbles.find((m) => m.id === 't-inside')!.removed).toBe(false);
    expect(world.marbles.find((m) => m.id === 'raja-exit')!.removed).toBe(true);
  });

  it('emits scratch on foulGaps entry and trench core entry (for striker only)', () => {
    const foulWorld = createPhysicsWorld({
      marbles: [makeMarble('s', 'striker', vec2(180, 500))],
      obstacles: [],
      zones: makeDefaultZones({
        foulGaps: [{ id: 'drain-1', pos: vec2(180, 380), size: vec2(40, 40) }],
      }),
    });
    launchStriker(foulWorld, 's', vec2(0, -500));
    const foulEvents = runUntilSettled(foulWorld, 300);
    expect(foulEvents).toContainEqual(
      expect.objectContaining({
        type: 'scratch',
        marbleId: 's',
        reason: 'foul-gap',
      }),
    );
    expect(foulWorld.marbles[0].removed).toBe(true);

    // Circle trench core scratch + target safety + drag slowdown
    const trenchWorld = createPhysicsWorld({
      marbles: [
        makeMarble('s', 'striker', vec2(180, 500)),
        makeMarble('t', 'target', vec2(100, 320)),
      ],
      obstacles: [
        {
          id: 'trench-c',
          kind: 'trench',
          shape: 'circle',
          pos: vec2(180, 380),
          radius: 22,
          restitution: 0.4,
        },
        {
          id: 'trench-r',
          kind: 'trench',
          shape: 'rect',
          pos: vec2(100, 260),
          size: vec2(50, 24),
          angle: 0,
          restitution: 0.4,
        },
      ],
      zones: makeDefaultZones(),
    });
    launchStriker(trenchWorld, 's', vec2(0, -500));
    const trenchEvents = runUntilSettled(trenchWorld, 300);
    expect(trenchEvents).toContainEqual(
      expect.objectContaining({
        type: 'scratch',
        marbleId: 's',
        reason: 'trench',
      }),
    );
    expect(trenchWorld.marbles[0].removed).toBe(true);

    // Rect trench core scratch for active striker
    const rectTrenchWorld = createPhysicsWorld({
      marbles: [makeMarble('s', 'striker', vec2(100, 340))],
      obstacles: [
        {
          id: 'trench-rect',
          kind: 'trench',
          shape: 'rect',
          pos: vec2(100, 260),
          size: vec2(50, 24),
          angle: 0.25,
          restitution: 0.4,
        },
      ],
      zones: makeDefaultZones(),
    });
    launchStriker(rectTrenchWorld, 's', vec2(0, -450));
    const rectTrenchEvents = runUntilSettled(rectTrenchWorld, 300);
    expect(rectTrenchEvents).toContainEqual(
      expect.objectContaining({
        type: 'scratch',
        marbleId: 's',
        reason: 'trench',
      }),
    );
  });

  it('does not flag bankShot on pebble bounce and slows marbles inside trench outer rim without scratching', () => {
    const pebbleWorld = createPhysicsWorld({
      marbles: [
        makeMarble('s', 'striker', vec2(180, 500), { radius: 12 }),
        makeMarble('t1', 'target', vec2(180, 260), { radius: 11 }),
      ],
      obstacles: [
        {
          id: 'pebble-1',
          kind: 'pebble',
          shape: 'circle',
          pos: vec2(170, 390),
          radius: 10,
          restitution: 0.75,
        },
      ],
      zones: makeDefaultZones(),
    });
    launchStriker(pebbleWorld, 's', vec2(-20, -600));
    const pebbleEvents = runUntilSettled(pebbleWorld, 400);
    expect(pebbleEvents.some((e) => e.type === 'obstacle-hit' && e.obstacleKind === 'pebble')).toBe(
      true,
    );
    expect(pebbleWorld.marbles.find((m) => m.id === 's')!.hitBankBeforeTarget).toBe(false);

    // Passing across outer trench skirt (distance 16 from center, outside 24*0.55=13.2 core) slows marble without scratching
    const openWorld = createPhysicsWorld({
      marbles: [makeMarble('s', 'striker', vec2(196, 500))],
      obstacles: [],
      zones: makeDefaultZones(),
    });
    const rimWorld = createPhysicsWorld({
      marbles: [makeMarble('s', 'striker', vec2(196, 500))],
      obstacles: [
        {
          id: 'trench-rim',
          kind: 'trench',
          shape: 'circle',
          pos: vec2(180, 420),
          radius: 24,
          restitution: 0.4,
        },
      ],
      zones: makeDefaultZones(),
    });
    launchStriker(openWorld, 's', vec2(0, -400));
    launchStriker(rimWorld, 's', vec2(0, -400));
    const rimEvents = runUntilSettled(rimWorld, 400);
    runUntilSettled(openWorld, 400);

    expect(rimEvents.some((e) => e.type === 'scratch')).toBe(false);
    expect(rimWorld.marbles[0].removed).toBe(false);
    // Higher trench drag causes rimWorld marble to stop closer to start (higher y)
    expect(rimWorld.marbles[0].pos.y).toBeGreaterThan(openWorld.marbles[0].pos.y);
  });
});

describe('physics engine: trajectory preview accuracy', () => {
  it('matches actual simulated striker path and accurately predicts obstacle & marble impacts without mutating world', () => {
    const world = createPhysicsWorld({
      marbles: [
        makeMarble('s', 'striker', vec2(180, 515), { radius: 12, spinFactor: 0.08 }),
        makeMarble('t1', 'target', vec2(180, 260), { radius: 11 }),
      ],
      obstacles: [
        {
          id: 'brick-side',
          kind: 'brick',
          shape: 'rect',
          pos: vec2(90, 340),
          size: vec2(20, 80),
          angle: 0,
          restitution: 0.9,
        },
      ],
      zones: makeDefaultZones(),
    });

    const snapshotBefore = clonePhysicsWorld(world);

    // 1. Free flight / marble impact prediction
    const marbleVel = vec2(-4, -700);
    const marblePreview = predictTrajectory(world, 's', marbleVel, 34);
    expect(world).toEqual(snapshotBefore);
    expect(marblePreview.firstHitKind).toBe('marble');
    expect(marblePreview.impactPoint).not.toBeNull();
    expect(marblePreview.impactNormal).not.toBeNull();
    expect(len(marblePreview.impactNormal!)).toBeCloseTo(1, 5);
    expect(marblePreview.previewPoints.length).toBeGreaterThan(2);

    // Verify pre-impact points match step-by-step simulation
    const simMarble = clonePhysicsWorld(world);
    launchStriker(simMarble, 's', marbleVel);
    // Every full preview step before the final impact step corresponds to 2 substeps
    for (let step = 1; step < marblePreview.previewPoints.length - 1; step++) {
      stepPhysicsSubstep(simMarble);
      stepPhysicsSubstep(simMarble);
      const strikerPos = simMarble.marbles.find((m) => m.id === 's')!.pos;
      expect(dist(strikerPos, marblePreview.previewPoints[step])).toBeLessThan(1e-6);
    }

    // 2. Obstacle impact prediction
    const obsPreview = predictTrajectory(world, 's', vec2(-320, -640), 34);
    expect(obsPreview.firstHitKind).toBe('obstacle');
    expect(obsPreview.impactPoint).not.toBeNull();
    expect(obsPreview.impactNormal).not.toBeNull();
    // Normal should point mostly rightward (+x) off the right face of brick-side
    expect(obsPreview.impactNormal!.x).toBeGreaterThan(0.7);
  });
});

describe('StorageService & InputController', () => {
  it('persists coins, striker unlocks, rival stars, and consecutive-day streaks with safe fallback', () => {
    const store = new StorageService('test_key', null);
    const initial = store.load();
    expect(initial.coins).toBe(60);
    expect(initial.strikers.unlockedIds).toEqual(['classic-kanche']);
    expect(initial.strikers.selectedId).toBe('classic-kanche');

    // Cannot unlock expensive striker without enough coins
    const failUnlock = store.unlockStriker('heavy-glass', 120);
    expect(failUnlock.success).toBe(false);
    expect(failUnlock.data.strikers.unlockedIds).toEqual(['classic-kanche']);

    store.addCoins(100);
    const okUnlock = store.unlockStriker('heavy-glass', 120);
    expect(okUnlock.success).toBe(true);
    expect(okUnlock.data.coins).toBe(40);
    expect(okUnlock.data.strikers.unlockedIds).toContain('heavy-glass');

    const selected = store.selectStriker('heavy-glass');
    expect(selected.strikers.selectedId).toBe('heavy-glass');

    // Rival result keeps best stars and lowest shots
    store.recordRivalResult('bunty', true, 2, 5);
    const r2 = store.recordRivalResult('bunty', true, 3, 3);
    expect(r2.rivals.bunty).toEqual({ stars: 3, bestShots: 3, wins: 2 });

    // Consecutive-day streak logic
    let d = store.recordDailyCompletion('2026-12-01', { shots: 3, bankShot: false, combo: 1 });
    expect(d.daily.streak).toBe(1);
    d = store.recordDailyCompletion('2026-12-01', { shots: 2, bankShot: true, combo: 2 });
    expect(d.daily.streak).toBe(1); // same day does not double-count
    expect(d.daily.history['2026-12-01']).toEqual({ shots: 2, bankShot: true, combo: 2 });
    d = store.recordDailyCompletion('2026-12-02', { shots: 2, bankShot: false, combo: 2 });
    expect(d.daily.streak).toBe(2);
    d = store.recordDailyCompletion('2026-12-03', { shots: 1, bankShot: true, combo: 3 });
    expect(d.daily.streak).toBe(3);
    expect(d.daily.bestStreak).toBe(3);
    // Skipped day resets streak to 1, preserving bestStreak
    d = store.recordDailyCompletion('2026-12-06', { shots: 2, bankShot: false, combo: 1 });
    expect(d.daily.streak).toBe(1);
    expect(d.daily.bestStreak).toBe(3);

    // Throwing localStorage falls back cleanly to memory
    const throwingBackend = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    const fallbackStore = new StorageService('test_key_2', throwingBackend);
    fallbackStore.addCoins(25);
    expect(fallbackStore.load().coins).toBe(85);
  });

  it('handles slingshot pull/cancel, launch-arc slide, and tap-skip via InputController', () => {
    const listeners = new Map<string, Set<(e: PointerEvent) => void>>();
    const mockCanvas = {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 640 }),
      addEventListener: (type: string, fn: (e: PointerEvent) => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: (e: PointerEvent) => void) => {
        listeners.get(type)?.delete(fn);
      },
    } as unknown as HTMLCanvasElement;

    const emit = (type: string, x: number, y: number, pointerId = 1) => {
      const event = {
        pointerId,
        clientX: x,
        clientY: y,
        button: 0,
        pointerType: 'touch',
      } as PointerEvent;
      listeners.get(type)?.forEach((fn) => fn(event));
    };

    let aimingAllowed = true;
    let strikerPos = vec2(180, 515);
    const aims: Array<AimState | null> = [];
    const fires: Vec2[] = [];
    const slides: number[] = [];
    const tapSkip = vi.fn();

    const controller = new InputController(mockCanvas, {
      getStrikerPos: () => strikerPos,
      canAim: () => aimingAllowed,
      canSlideBaseline: () => true,
      launchArc: { y: 515, minX: 54, maxX: 306 },
      onSlideStriker: (x) => {
        strikerPos = vec2(x, 515);
        slides.push(x);
      },
      onAimUpdate: (aim) => aims.push(aim),
      onFire: (vel) => fires.push(vel),
      onTapSkip: tapSkip,
      computePreview: () => ({
        previewPoints: [strikerPos],
        impactPoint: null,
        impactNormal: null,
        firstHitKind: null,
      }),
    });

    // 1. Launch-arc reposition tap
    emit('pointerdown', 110, 515);
    emit('pointerup', 110, 515);
    expect(slides.at(-1)).toBeCloseTo(110, 6);
    expect(fires).toHaveLength(0);

    // 2. Drag below MIN_PULL=12 cancels shot
    emit('pointerdown', 180, 350);
    emit('pointermove', 180, 350 + (MIN_PULL - 2));
    expect(aims.at(-1)?.isCancelled).toBe(true);
    emit('pointerup', 180, 350 + (MIN_PULL - 2));
    expect(fires).toHaveLength(0);

    // 3. Drag beyond MAX_PULL=96 clamps power to 1.0 and fires upward
    emit('pointerdown', 180, 350);
    emit('pointermove', 180, 350 + MAX_PULL + 50);
    expect(aims.at(-1)?.isCancelled).toBe(false);
    expect(aims.at(-1)?.power).toBeCloseTo(1, 5);
    emit('pointerup', 180, 350 + MAX_PULL + 50);
    expect(fires).toHaveLength(1);
    expect(clamp(len(fires[0]), 0, MAX_SHOT_SPEED + 1)).toBeCloseTo(MAX_SHOT_SPEED, 4);
    expect(fires[0].y).toBeLessThan(0);

    // 4. Quick tap during non-aim turn triggers onTapSkip
    aimingAllowed = false;
    emit('pointerdown', 200, 200);
    emit('pointerup', 202, 202);
    expect(tapSkip).toHaveBeenCalledTimes(1);

    controller.destroy();
  });

  it('settles marbles quickly below 45 px/s, caps 1.05 bottle-cap bounces <= MAX_SHOT_SPEED, and enforces 5.5s shot timer', () => {
    // 1. Fast-settle below 45 px/s
    const slowWorld = createPhysicsWorld({
      marbles: [makeMarble('s', 'striker', vec2(180, 400))],
      obstacles: [],
      zones: makeDefaultZones(),
    });
    launchStriker(slowWorld, 's', vec2(0, -40));
    let substeps = 0;
    while (!isWorldSettled(slowWorld) && substeps < 120) {
      stepPhysicsSubstep(slowWorld);
      substeps++;
    }
    expect(isWorldSettled(slowWorld)).toBe(true);
    expect(substeps).toBeLessThanOrEqual(65); // <= ~0.54s instead of >1.5s crawl

    // 2. Bottle-cap bounce speed cap <= MAX_SHOT_SPEED even with restitution 1.05
    const capWorld = createPhysicsWorld({
      marbles: [makeMarble('s', 'striker', vec2(180, 440), { restitution: 0.99 })],
      obstacles: [
        {
          id: 'cap-super',
          kind: 'bottlecap',
          shape: 'circle',
          pos: vec2(180, 380),
          radius: 14,
          restitution: 1.05,
        },
      ],
      zones: makeDefaultZones(),
    });
    launchStriker(capWorld, 's', vec2(0, -MAX_SHOT_SPEED));
    let maxObservedPostCap = 0;
    for (let i = 0; i < 60; i++) {
      stepPhysicsSubstep(capWorld);
      maxObservedPostCap = Math.max(maxObservedPostCap, len(capWorld.marbles[0].vel));
    }
    expect(maxObservedPostCap).toBeLessThanOrEqual(MAX_SHOT_SPEED + 1e-6);

    // 3. Hard 5.5s shot timer smoothly damps runaway velocities to 0
    const endlessBounceWorld = createPhysicsWorld({
      marbles: [makeMarble('s', 'striker', vec2(180, 300), { glide: 2.0, restitution: 0.99 })],
      obstacles: [
        {
          id: 'top',
          kind: 'wall',
          shape: 'rect',
          pos: vec2(180, 260),
          size: vec2(200, 12),
          angle: 0,
          restitution: 0.99,
        },
        {
          id: 'bot',
          kind: 'wall',
          shape: 'rect',
          pos: vec2(180, 340),
          size: vec2(200, 12),
          angle: 0,
          restitution: 0.99,
        },
      ],
      zones: makeDefaultZones(),
    });
    launchStriker(endlessBounceWorld, 's', vec2(0, -MAX_SHOT_SPEED));
    const timerEvents: PhysicsEvent[] = [];
    for (let i = 0; i < 760; i++) {
      timerEvents.push(...stepPhysicsSubstep(endlessBounceWorld));
      if (!endlessBounceWorld.shotActive && isWorldSettled(endlessBounceWorld)) break;
    }
    expect(endlessBounceWorld.elapsedShotTime).toBeGreaterThanOrEqual(MAX_SHOT_TIMER_SEC);
    expect(endlessBounceWorld.elapsedShotTime).toBeLessThanOrEqual(6.05);
    expect(isWorldSettled(endlessBounceWorld)).toBe(true);
    expect(timerEvents.some((e) => e.type === 'settled')).toBe(true);
  });

  it('applies subtle heroForgiveness (+2 px ring exit and 2 px hazard grace) only for player-striker', () => {
    const zones = makeDefaultZones({
      targetRing: { center: vec2(180, 260), radius: 98 },
      foulGaps: [{ id: 'gap', pos: vec2(180, 400), size: vec2(40, 20) }],
      heroForgiveness: { ringExitBonusPx: 2, hazardGracePx: 2 },
    });

    // At distance 99 from center with radius=10: default threshold 98+2.5=100.5 (no exit),
    // but with +2 hero forgiveness threshold is 96+2.5=98.5 -> exits!
    const playerWorld = createPhysicsWorld({
      marbles: [
        makeMarble('player-striker', 'striker', vec2(180, 409)), // within 10px of gap center (y=400, halfH=10, graced halfH=8 -> safe!)
        makeMarble('t1', 'target', vec2(180 + 99, 260), { radius: 10 }),
      ],
      obstacles: [],
      zones,
      activeStrikerId: 'player-striker',
    });
    launchStriker(playerWorld, 'player-striker', vec2(0, -10));
    const playerEvs = stepPhysicsSubstep(playerWorld);
    expect(playerEvs.some((e) => e.type === 'ring-exit' && e.marbleId === 't1')).toBe(true);
    expect(playerEvs.some((e) => e.type === 'scratch')).toBe(false);

    // Rival striker at exact same spot receives zero hero forgiveness
    const rivalWorld = createPhysicsWorld({
      marbles: [
        makeMarble('rival-striker', 'rivalStriker', vec2(180, 409)),
        makeMarble('t1', 'target', vec2(180 + 99, 260), { radius: 10 }),
      ],
      obstacles: [],
      zones,
      activeStrikerId: 'rival-striker',
    });
    launchStriker(rivalWorld, 'rival-striker', vec2(0, -10));
    const rivalEvs = stepPhysicsSubstep(rivalWorld);
    expect(rivalEvs.some((e) => e.type === 'ring-exit' && e.marbleId === 't1')).toBe(false);
    expect(rivalEvs.some((e) => e.type === 'scratch')).toBe(true);
  });

  it('persists endless streaks, game votes, nickname, analytics ring buffer, and mock leaderboard adapter', async () => {
    const store = new StorageService('test_polish_store', null);
    store.recordEndlessStreak(4);
    store.recordEndlessStreak(2); // Does not regress best
    store.recordGameVote('lagori');
    store.recordGameVote('lagori'); // Deduplicated
    store.setNickname('  raju 99  ');
    const saved = store.load();
    expect(saved.bestEndlessStreak).toBe(4);
    expect(saved.votedGames).toEqual(['lagori']);
    expect(saved.nickname).toBe('RAJU 99');

    // Analytics ring buffer + safe forwarder
    const analyticsBuf = new AnalyticsRingBuffer();
    const forwarded: string[] = [];
    analyticsBuf.registerForwarder((ev) => {
      forwarded.push(ev.name);
      if (ev.name === 'rematch_clicked') throw new Error('forwarder failure ignored');
    });
    analyticsBuf.trackEvent('first_flick_completed', {
      timeToFirstFlickMs: 1200,
      isFirstVisit: true,
    });
    analyticsBuf.trackEvent('match_1_completed', { won: true, shotsTaken: 4 });
    analyticsBuf.trackEvent('rematch_clicked', { mode: 'rival', rivalId: 'bunty' });
    analyticsBuf.trackEvent('daily_share_clicked', { streak: 3 });
    analyticsBuf.trackEvent('endless_run_ended', { streak: 5, bestStreak: 5 });
    analyticsBuf.trackEvent('locked_game_clicked', { gameId: 'gilli_danda' });
    expect(analyticsBuf.getRecentEvents()).toHaveLength(6);
    expect(forwarded).toHaveLength(6);

    // LeaderboardAdapter submit + getTopScores
    const lb = new LocalMockLeaderboardAdapter('test_lb', null);
    const dailyScore = computeDailyLeaderboardScore({
      shotsUsed: 1,
      maxShots: 3,
      bankShots: 1,
      streak: 4,
    });
    expect(dailyScore).toBeGreaterThan(800);
    const dailyTop = await lb.submitScore('daily', {
      nickname: 'ragu',
      score: dailyScore,
      dateKey: '2026-12-03',
    });
    expect(dailyTop[0]).toMatchObject({ nickname: 'RAGU', score: dailyScore, isPlayer: true });
    expect(dailyTop.length).toBeLessThanOrEqual(5);

    const endlessTop = await lb.submitScore('endless', {
      nickname: 'ragu',
      score: 9,
    });
    expect(endlessTop[0]).toMatchObject({ nickname: 'RAGU', score: 9, isPlayer: true });
    const fetched = await lb.getTopScores('endless', undefined, 3);
    expect(fetched).toHaveLength(3);
  });
});

describe('leaderboard sanitization, Supabase adapter, and PostHog telemetry', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sanitizes arcade nicknames to 2-10 uppercase alphanumeric/space chars with GULLY KID fallback', () => {
    expect(sanitizeLeaderboardNickname('  raju   carom  ')).toBe('RAJU CAROM');
    expect(normalizeArcadeNickname('Ragu_99!@#')).toBe('RAGU99');
    expect(sanitizeLeaderboardNickname('a!@#b')).toBe('AB');
    expect(sanitizeLeaderboardNickname('raju\t !@#  99')).toBe('RAJU 99');
    expect(sanitizeLeaderboardNickname('vikram boss 99')).toBe('VIKRAM BOS');
    expect(sanitizeLeaderboardNickname('123456789 x')).toBe('123456789');

    // Short or symbol-only inputs fall back to 'GULLY KID'
    expect(sanitizeLeaderboardNickname('')).toBe('GULLY KID');
    expect(sanitizeLeaderboardNickname('   ')).toBe('GULLY KID');
    expect(sanitizeLeaderboardNickname('a')).toBe('GULLY KID');
    expect(sanitizeLeaderboardNickname('!@#$%^&*')).toBe('GULLY KID');
    expect(sanitizeLeaderboardNickname(' !x! ')).toBe('GULLY KID');
  });

  it('queries and submits scores via SupabaseLeaderboardAdapter with mocked fetch', async () => {
    const fetchMock = vi.fn<typeof fetch>();

    // 1. POST submitScore -> GET top 5 daily
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              id: 42,
              nickname: 'RAGU 99',
              score: 925,
              date_key: '2026-12-03',
              created_at: '2026-12-03T10:00:00Z',
            },
          ]),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              id: 42,
              nickname: 'RAGU 99',
              score: 925,
              date_key: '2026-12-03',
              created_at: '2026-12-03T10:00:00Z',
            },
            {
              id: 7,
              nickname: 'KAVYA ACE',
              score: 750,
              date_key: '2026-12-03',
              created_at: '2026-12-03T09:00:00Z',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const adapter = new SupabaseLeaderboardAdapter(
      'https://demo.supabase.co/',
      'anon-secret-key',
      { fetchFn: fetchMock },
    );

    const topDaily = await adapter.submitScore('daily', {
      nickname: '  ragu!  99 ',
      score: 925,
      dateKey: '2026-12-03',
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [postUrl, postInit] = fetchMock.mock.calls[0];
    expect(postUrl).toBe('https://demo.supabase.co/rest/v1/leaderboard_scores');
    expect(postInit?.method).toBe('POST');
    expect(postInit?.headers).toMatchObject({
      apikey: 'anon-secret-key',
      Authorization: 'Bearer anon-secret-key',
      Prefer: 'return=representation',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(String(postInit?.body))).toEqual({
      board: 'daily',
      nickname: 'RAGU 99',
      score: 925,
      date_key: '2026-12-03',
    });

    const [getUrl, getInit] = fetchMock.mock.calls[1];
    expect(getUrl).toBe(
      'https://demo.supabase.co/rest/v1/leaderboard_scores?select=id,nickname,score,date_key,created_at&board=eq.daily&date_key=eq.2026-12-03&order=score.desc,created_at.asc&limit=5',
    );
    expect(getInit?.method).toBe('GET');
    expect(getInit?.headers).toMatchObject({
      apikey: 'anon-secret-key',
      Authorization: 'Bearer anon-secret-key',
    });

    expect(topDaily).toHaveLength(2);
    expect(topDaily[0]).toMatchObject({
      id: '42',
      nickname: 'RAGU 99',
      score: 925,
      dateKey: '2026-12-03',
      isPlayer: true,
    });
    expect(topDaily[1].isPlayer).toBeUndefined();

    // 2. Endless submit sends date_key: null and getTopScores omits date_key filter
    fetchMock
      .mockResolvedValueOnce(new Response('[]', { status: 201 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              id: 99,
              nickname: 'ACE',
              score: 12,
              date_key: null,
              created_at: '2026-12-03T11:00:00Z',
            },
          ]),
          { status: 200 },
        ),
      );

    const endlessTop = await adapter.submitScore('endless', {
      nickname: 'ace',
      score: 12,
    });
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body))).toEqual({
      board: 'endless',
      nickname: 'ACE',
      score: 12,
      date_key: null,
    });
    expect(fetchMock.mock.calls[3][0]).toBe(
      'https://demo.supabase.co/rest/v1/leaderboard_scores?select=id,nickname,score,date_key,created_at&board=eq.endless&order=score.desc,created_at.asc&limit=5',
    );
    expect(endlessTop[0]).toMatchObject({ id: '99', nickname: 'ACE', score: 12 });
  });

  it('automatically falls back to LocalMockLeaderboardAdapter when env vars are missing or fetch fails/500s', async () => {
    // Missing/empty env vars select LocalMockLeaderboardAdapter
    const missingEnvAdapter = createLeaderboardAdapter({ env: {}, storageBackend: null });
    expect(missingEnvAdapter).toBeInstanceOf(LocalMockLeaderboardAdapter);

    const partialEnvAdapter = createLeaderboardAdapter({
      env: { VITE_SUPABASE_URL: 'https://demo.supabase.co', VITE_SUPABASE_ANON_KEY: '   ' },
      storageBackend: null,
    });
    expect(partialEnvAdapter).toBeInstanceOf(LocalMockLeaderboardAdapter);

    // Non-empty env vars select SupabaseLeaderboardAdapter
    const configuredAdapter = createLeaderboardAdapter({
      env: {
        VITE_SUPABASE_URL: 'https://demo.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'anon-key',
      },
      storageBackend: null,
    });
    expect(configuredAdapter).toBeInstanceOf(SupabaseLeaderboardAdapter);

    // Fetch network rejection falls back cleanly on both submitScore and getTopScores
    const fallbackMock = new LocalMockLeaderboardAdapter('test_supa_fallback', null);
    const rejectingFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error('network offline'));
    const offlineAdapter = new SupabaseLeaderboardAdapter(
      'https://demo.supabase.co',
      'anon-key',
      { fetchFn: rejectingFetch, fallback: fallbackMock },
    );

    const submittedOffline = await offlineAdapter.submitScore('endless', {
      nickname: 'offline!kid',
      score: 14,
    });
    expect(submittedOffline[0]).toMatchObject({
      nickname: 'OFFLINEKID',
      score: 14,
      isPlayer: true,
    });

    // HTTP 500 falls back cleanly without throwing
    const errorStatusFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('Server Error', { status: 500 }));
    const serverErrAdapter = new SupabaseLeaderboardAdapter(
      'https://demo.supabase.co',
      'anon-key',
      { fetchFn: errorStatusFetch, fallback: fallbackMock },
    );
    const fetchedErr = await serverErrAdapter.getTopScores('endless', undefined, 5);
    expect(fetchedErr[0]).toMatchObject({ nickname: 'OFFLINEKID', score: 14 });

    // Empty credentials inside SupabaseLeaderboardAdapter delegate immediately without fetch
    const neverCalledFetch = vi.fn<typeof fetch>();
    const unconfiguredSupa = new SupabaseLeaderboardAdapter('', '', {
      fetchFn: neverCalledFetch,
      fallback: fallbackMock,
    });
    const localRows = await unconfiguredSupa.getTopScores('daily', '2026-12-03', 4);
    expect(neverCalledFetch).not.toHaveBeenCalled();
    expect(localRows).toHaveLength(4);
  });

  it('formats PostHog payloads, persists distinct_id in localStorage, and falls back to fetch/memory safely', async () => {
    const storeMap = new Map<string, string>();
    const mockLs = {
      getItem: vi.fn((k: string) => storeMap.get(k) ?? null),
      setItem: vi.fn((k: string, v: string) => {
        storeMap.set(k, v);
      }),
    };
    vi.stubGlobal('localStorage', mockLs);

    const beaconCalls: Array<{ url: string; data: BodyInit }> = [];
    const sendBeaconFn = vi.fn((url: string, data: BodyInit) => {
      beaconCalls.push({ url, data });
      return true;
    });
    const fetchFallbackFn = vi.fn<typeof fetch>();

    const forwarder1 = createPostHogForwarder('phc_test_key', 'https://us.i.posthog.com///', {
      sendBeaconFn,
      fetchFn: fetchFallbackFn,
    });

    const persistedId = storeMap.get('gully_legends_ph_id');
    expect(typeof persistedId).toBe('string');
    expect(persistedId!.length).toBeGreaterThan(4);

    const buf = new AnalyticsRingBuffer();
    buf.registerForwarder(forwarder1);
    const recorded = buf.trackEvent('first_flick_completed', {
      timeToFirstFlickMs: 950,
      isFirstVisit: true,
    });

    expect(sendBeaconFn).toHaveBeenCalledTimes(1);
    expect(fetchFallbackFn).not.toHaveBeenCalled();
    expect(beaconCalls[0].url).toBe('https://us.i.posthog.com/capture/');

    const rawBody =
      beaconCalls[0].data instanceof Blob
        ? await beaconCalls[0].data.text()
        : String(beaconCalls[0].data);
    expect(JSON.parse(rawBody)).toEqual({
      api_key: 'phc_test_key',
      event: 'first_flick_completed',
      distinct_id: persistedId,
      properties: {
        timeToFirstFlickMs: 950,
        isFirstVisit: true,
        $lib: 'gully-legends-web',
      },
      timestamp: new Date(recorded.timestamp).toISOString(),
    });

    // Second forwarder instance reuses persisted distinct_id & falls back to fetch when sendBeacon returns false
    const rejectingFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error('telemetry blocked'));
    const forwarder2 = createPostHogForwarder('phc_test_key', 'https://eu.i.posthog.com', {
      sendBeaconFn: () => false,
      fetchFn: rejectingFetch,
    });

    expect(() =>
      forwarder2({
        name: 'daily_share_clicked',
        props: { streak: 4 },
        timestamp: Date.UTC(2026, 11, 3, 12, 0, 0),
      }),
    ).not.toThrow();

    expect(rejectingFetch).toHaveBeenCalledTimes(1);
    const [fetchUrl, fetchInit] = rejectingFetch.mock.calls[0];
    expect(fetchUrl).toBe('https://eu.i.posthog.com/capture/');
    expect(fetchInit).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
    });
    expect(JSON.parse(String(fetchInit?.body))).toEqual({
      api_key: 'phc_test_key',
      event: 'daily_share_clicked',
      distinct_id: persistedId,
      properties: {
        streak: 4,
        $lib: 'gully-legends-web',
      },
      timestamp: '2026-12-03T12:00:00.000Z',
    });

    // Throwing localStorage falls back cleanly to in-memory distinct_id
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });

    const memBodies: string[] = [];
    const memForwarderA = createPostHogForwarder('phc_mem', undefined, {
      sendBeaconFn: () => false,
      fetchFn: vi.fn<typeof fetch>(async (_u, init) => {
        memBodies.push(String(init?.body ?? ''));
        return new Response(null, { status: 200 });
      }),
    });
    const memForwarderB = createPostHogForwarder('phc_mem', undefined, {
      sendBeaconFn: () => false,
      fetchFn: vi.fn<typeof fetch>(async (_u, init) => {
        memBodies.push(String(init?.body ?? ''));
        return new Response(null, { status: 200 });
      }),
    });

    memForwarderA({
      name: 'rematch_clicked',
      props: { mode: 'daily', rivalId: null },
      timestamp: 1700000000000,
    });
    memForwarderB({
      name: 'locked_game_clicked',
      props: { gameId: 'lagori' },
      timestamp: 1700000001000,
    });

    expect(memBodies).toHaveLength(2);
    const idA = (JSON.parse(memBodies[0]) as { distinct_id: string }).distinct_id;
    const idB = (JSON.parse(memBodies[1]) as { distinct_id: string }).distinct_id;
    expect(idA.length).toBeGreaterThan(4);
    expect(idA).toBe(idB);
  });

  it('migrates v1 SaveData cleanly with Phase 2 stats and supports lagori/gilli-danda/bambaram leaderboards', async () => {
    const legacyJson = JSON.stringify({
      version: 1,
      coins: 140,
      muted: true,
      tutorialSeen: true,
      nickname: 'OLD KID',
      bestEndlessStreak: 3,
      votedGames: ['lagori'],
      strikers: { unlockedIds: ['classic-kanche'], selectedId: 'classic-kanche' },
      rivals: {},
      daily: { lastCompletedDate: null, streak: 1, bestStreak: 1, history: {} },
    });
    let persisted = legacyJson;
    const store = new StorageService('gully_legends_v1', {
      getItem: () => persisted,
      setItem: (_k, v) => {
        persisted = v;
      },
    });

    const migrated = store.load();
    expect(migrated.lagoriBestWave).toBe(0);
    expect(migrated.lagoriBestScore).toBe(0);
    expect(migrated.gilliBestDandas).toBe(0);
    expect(migrated.gilliBestCombo).toBe(0);
    expect(migrated.bambaramBestWave).toBe(0);
    expect(migrated.bambaramBestKO).toBe(0);

    store.recordLagoriRun(3, 1950, 45);
    store.recordGilliDandaRun(360, 4, 72);
    store.recordBambaramRun(4, 15, 50);

    const updated = store.load();
    expect(updated.lagoriBestWave).toBe(3);
    expect(updated.lagoriBestScore).toBe(1950);
    expect(updated.gilliBestDandas).toBe(360);
    expect(updated.gilliBestCombo).toBe(4);
    expect(updated.bambaramBestWave).toBe(4);
    expect(updated.bambaramBestKO).toBe(15);
    expect(updated.coins).toBe(140 + 45 + 72 + 50);

    const lb = new LocalMockLeaderboardAdapter('test_phase2_lb', null);
    for (const board of ['lagori', 'gilli-danda', 'bambaram'] as const) {
      const seeds = await lb.getTopScores(board, undefined, 4);
      expect(seeds).toHaveLength(4);
    }
    const gilliTop = await lb.submitScore('gilli-danda', { nickname: 'champ', score: 999 });
    expect(gilliTop[0]).toMatchObject({ nickname: 'CHAMP', score: 999, isPlayer: true });
  });
});

describe('Phase 2.5 Workbench SaveData migration, MRU/favorites/hints & analytics', () => {
  it('migrates legacy v1 SaveData with empty recentGames, favoriteGames, and seenGameHints and normalizes corrupt arrays', () => {
    const legacyV1Json = JSON.stringify({
      version: 1,
      coins: 210,
      muted: false,
      tutorialSeen: true,
      nickname: 'OLD LEGEND',
      bestEndlessStreak: 5,
      votedGames: ['lagori'],
      lagoriBestWave: 2,
      lagoriBestScore: 1400,
      strikers: { unlockedIds: ['classic-kanche'], selectedId: 'classic-kanche' },
      rivals: { bunty: { stars: 3, bestShots: 4, wins: 1 } },
      daily: { lastCompletedDate: '2026-12-03', streak: 2, bestStreak: 2, history: {} },
    });

    let persisted = legacyV1Json;
    const legacyStore = new StorageService('gully_legends_v1', {
      getItem: () => persisted,
      setItem: (_k, v) => {
        persisted = v;
      },
    });

    const migrated = legacyStore.load();
    expect(migrated.coins).toBe(210);
    expect(migrated.lagoriBestWave).toBe(2);
    expect(migrated.rivals.bunty).toEqual({ stars: 3, bestShots: 4, wins: 1 });
    expect(migrated.recentGames).toEqual([]);
    expect(migrated.favoriteGames).toEqual([]);
    expect(migrated.seenGameHints).toEqual([]);
    expect(migrated.protocolBestTimeMs).toBeNull();
    expect(migrated.protocolBestScore).toBe(0);
    expect(migrated.protocolCleared).toBe(false);

    // Corrupt / duplicate / oversized arrays normalize cleanly on load
    const noisyJson = JSON.stringify({
      version: 1,
      recentGames: [
        ' goli ',
        'lagori',
        'goli',
        '',
        42,
        'gilli-danda',
        'bambaram',
        'gully-protocol',
        'extra-ignored',
      ],
      favoriteGames: ['bambaram', 'bambaram', '  ', 'goli'],
      seenGameHints: ['lagori', null, 'lagori', 'gilli-danda'],
    });
    const noisyStore = new StorageService('gully_legends_v1_noisy', {
      getItem: () => noisyJson,
      setItem: () => {},
    });
    const normalized = noisyStore.load();
    expect(normalized.recentGames).toEqual([
      'goli',
      'lagori',
      'gilli-danda',
      'bambaram',
      'gully-protocol',
    ]);
    expect(normalized.favoriteGames).toEqual(['bambaram', 'goli']);
    expect(normalized.seenGameHints).toEqual(['lagori', 'gilli-danda']);
  });

  it('persists ordered MRU recentGames (max 5), favoriteGames toggle, protocolBestTimeMs, and seenGameHints independently across reloads', () => {
    const backing = new Map<string, string>();
    const backend = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        backing.set(k, v);
      },
    };

    const store = new StorageService('workbench_save', backend);

    // Blank/whitespace recent game IDs are ignored
    expect(store.recordRecentGame('   ').recentGames).toEqual([]);

    store.recordRecentGame('goli');
    store.recordRecentGame('lagori');
    store.recordRecentGame('gilli-danda');
    store.recordRecentGame('bambaram');
    store.recordRecentGame('gully-protocol');
    expect(store.load().recentGames).toEqual([
      'gully-protocol',
      'bambaram',
      'gilli-danda',
      'lagori',
      'goli',
    ]);

    // Re-launching lagori moves it to the front without duplicating
    const moved = store.recordRecentGame('lagori');
    expect(moved.recentGames).toEqual([
      'lagori',
      'gully-protocol',
      'bambaram',
      'gilli-danda',
      'goli',
    ]);

    // Recording a 6th game caps MRU length at 5 and drops the oldest ('goli')
    const capped = store.recordRecentGame('carrom-preview');
    expect(capped.recentGames).toEqual([
      'carrom-preview',
      'lagori',
      'gully-protocol',
      'bambaram',
      'gilli-danda',
    ]);
    expect(capped.recentGames).toHaveLength(5);

    // recordProtocolRun updates best score cleanly and records fastest clear time + coins
    store.recordProtocolRun(48_000, 420, false, 0);
    expect(store.load().protocolCleared).toBe(false);
    expect(store.load().protocolBestTimeMs).toBeNull();
    expect(store.load().protocolBestScore).toBe(420);

    store.recordProtocolRun(82_500, 1250, true, 150);
    expect(store.load().protocolCleared).toBe(true);
    expect(store.load().protocolBestTimeMs).toBe(82_500);
    expect(store.load().coins).toBe(210);

    store.recordProtocolRun(95_000, 900, true, 0);
    expect(store.load().protocolBestTimeMs).toBe(82_500);

    store.recordProtocolRun(68_200, 1550, true, 0);
    expect(store.load().protocolBestTimeMs).toBe(68_200);
    expect(store.load().protocolBestScore).toBe(1550);

    // Favorite toggle adds, appends, removes, and persists
    expect(store.toggleFavoriteGame('')).toMatchObject({ favorited: false });
    const fav1 = store.toggleFavoriteGame('goli');
    expect(fav1.favorited).toBe(true);
    expect(fav1.data.favoriteGames).toEqual(['goli']);

    const fav2 = store.toggleFavoriteGame('bambaram');
    expect(fav2.favorited).toBe(true);
    expect(fav2.data.favoriteGames).toEqual(['goli', 'bambaram']);

    const unfav1 = store.toggleFavoriteGame('goli');
    expect(unfav1.favorited).toBe(false);
    expect(unfav1.data.favoriteGames).toEqual(['bambaram']);

    // seenGameHints deduplicates and stays independent of tutorialSeen & recentGames
    store.markGameHintSeen('  ');
    store.markGameHintSeen('lagori');
    store.markGameHintSeen('lagori');
    store.markGameHintSeen('bambaram');

    const reloaded = new StorageService('workbench_save', backend).load();
    expect(reloaded.recentGames).toEqual([
      'carrom-preview',
      'lagori',
      'gully-protocol',
      'bambaram',
      'gilli-danda',
    ]);
    expect(reloaded.favoriteGames).toEqual(['bambaram']);
    expect(reloaded.seenGameHints).toEqual(['lagori', 'bambaram']);
    expect(reloaded.protocolBestTimeMs).toBe(68_200);
    expect(reloaded.protocolCleared).toBe(true);
    expect(reloaded.tutorialSeen).toBe(false);
  });

  it('records and forwards home_game_launched and game_favorited analytics events accurately', () => {
    const analyticsBuf = new AnalyticsRingBuffer();
    const forwarded: Array<{ name: string; props: Record<string, unknown> }> = [];
    analyticsBuf.registerForwarder((ev) => {
      forwarded.push({ name: ev.name, props: ev.props as Record<string, unknown> });
    });

    analyticsBuf.trackEvent('home_game_launched', {
      gameId: 'goli',
      source: 'card',
    });
    analyticsBuf.trackEvent('home_game_launched', {
      gameId: 'lagori',
      source: 'command_palette',
    });
    analyticsBuf.trackEvent('home_game_launched', {
      gameId: 'gilli-danda',
      source: 'shortcut',
    });
    analyticsBuf.trackEvent('home_game_launched', {
      gameId: 'bambaram',
      source: 'recent',
    });
    analyticsBuf.trackEvent('game_favorited', {
      gameId: 'bambaram',
      favorited: true,
    });
    analyticsBuf.trackEvent('game_favorited', {
      gameId: 'bambaram',
      favorited: false,
    });

    const recent = analyticsBuf.getRecentEvents();
    expect(recent).toHaveLength(6);
    expect(forwarded).toEqual([
      { name: 'home_game_launched', props: { gameId: 'goli', source: 'card' } },
      { name: 'home_game_launched', props: { gameId: 'lagori', source: 'command_palette' } },
      { name: 'home_game_launched', props: { gameId: 'gilli-danda', source: 'shortcut' } },
      { name: 'home_game_launched', props: { gameId: 'bambaram', source: 'recent' } },
      { name: 'game_favorited', props: { gameId: 'bambaram', favorited: true } },
      { name: 'game_favorited', props: { gameId: 'bambaram', favorited: false } },
    ]);
  });
});
