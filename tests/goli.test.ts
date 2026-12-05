import { describe, expect, it } from 'vitest';
import { analytics, type RecordedAnalyticsEvent } from '../src/engine/analytics';
import { JuiceManager } from '../src/engine/juice';
import { createRng, dist, vec2 } from '../src/engine/math';
import {
  clonePhysicsWorld,
  isWorldSettled,
  launchStriker,
  stepPhysicsSubstep,
} from '../src/engine/physics';
import { StorageService } from '../src/engine/storage';
import type { IAudioEngine, PhysicsEvent, PhysicsWorld, Vec2 } from '../src/engine/types';
import { MAX_SHOT_SPEED } from '../src/engine/types';
import { GoliGame } from '../src/games/goli/GoliGame';
import type { IGoliOverlays } from '../src/ui/contracts';
import { chooseRivalShot } from '../src/games/goli/ai';
import {
  buildDailyShareText,
  DAILY_ARCHETYPE_COUNT,
  getDailyPuzzle,
  getDailyPuzzleByArchetype,
  getLocalDateKey,
} from '../src/games/goli/dailyChallenge';
import {
  buildEndlessShareText,
  computeEndlessRoundCoins,
  createEndlessRoundSpec,
} from '../src/games/goli/endless';
import { getRivalById, RIVALS } from '../src/games/goli/rivals';
import {
  computeCoinReward,
  computeMatchStars,
  createDailyWorld,
  createEndlessWorld,
  createRivalWorld,
  evaluateTurnOutcome,
  getRemainingTargetCount,
  prepareTurnStriker,
  spawnRajaGoli,
  TARGET_MARBLE_RADIUS,
} from '../src/games/goli/rules';
import { getStrikerById, STRIKERS } from '../src/games/goli/strikers';
import type { DailyPuzzleSpec } from '../src/games/goli/types';

function runShotToSettle(
  world: PhysicsWorld,
  strikerId: string,
  velocity: Vec2,
  maxSteps = 320,
): PhysicsEvent[] {
  launchStriker(world, strikerId, velocity);
  const allEvents: PhysicsEvent[] = [];
  for (let i = 0; i < maxSteps; i++) {
    const events = stepPhysicsSubstep(world);
    allEvents.push(...events);
    if (isWorldSettled(world) || !world.shotActive) {
      break;
    }
  }
  return allEvents;
}

function verifyDailyPuzzleSolvable(puzzle: DailyPuzzleSpec): boolean {
  const initialWorld = createDailyWorld(puzzle, 'classic-kanche');
  const startRemaining = getRemainingTargetCount(initialWorld);
  if (startRemaining === 0) return true;

  interface Node {
    world: PhysicsWorld;
    remaining: number;
  }

  let beam: Node[] = [{ world: initialWorld, remaining: startRemaining }];

  for (let depth = 0; depth < puzzle.maxShots; depth++) {
    const nextNodes: Node[] = [];
    for (const node of beam) {
      const targets = node.world.marbles.filter(
        (m) => !m.removed && (m.kind === 'target' || m.kind === 'raja'),
      );
      const arc = node.world.zones.launchArc;
      const xSpots = [
        (arc.minX + arc.maxX) * 0.5,
        125,
        235,
        arc.minX + 36,
        arc.maxX - 36,
      ];

      for (const power of [1.0, 0.85]) {
        const speed = power * MAX_SHOT_SPEED;
        for (const launchX of xSpots) {
          const startPos = vec2(launchX, arc.y);
          const angles = new Set<number>();

          if (depth === 0 && puzzle.verifiedHintAngle !== undefined) {
            angles.add(puzzle.verifiedHintAngle);
          }

          for (const t of targets) {
            const base = Math.atan2(t.pos.y - startPos.y, t.pos.x - startPos.x);
            angles.add(base);
            angles.add(base - 0.055);
            angles.add(base + 0.055);

            const mL = vec2(2 * 22.5 - t.pos.x, t.pos.y);
            const mR = vec2(2 * 337.5 - t.pos.x, t.pos.y);
            angles.add(Math.atan2(mL.y - startPos.y, mL.x - startPos.x));
            angles.add(Math.atan2(mR.y - startPos.y, mR.x - startPos.x));
          }

          if (targets.length >= 2) {
            const cx = targets.reduce((s, m) => s + m.pos.x, 0) / targets.length;
            const cy = targets.reduce((s, m) => s + m.pos.y, 0) / targets.length;
            angles.add(Math.atan2(cy - startPos.y, cx - startPos.x));
          }

          for (const angle of angles) {
            const sim = clonePhysicsWorld(node.world);
            prepareTurnStriker(sim, 'player', 'classic-kanche', undefined, launchX);
            const events = runShotToSettle(
              sim,
              'player-striker',
              vec2(Math.cos(angle) * speed, Math.sin(angle) * speed),
              200,
            );
            const scratched = events.some((e) => e.type === 'scratch');
            if (scratched) continue;

            const rem = getRemainingTargetCount(sim);
            if (rem === 0) return true;
            if (rem < node.remaining) {
              nextNodes.push({ world: sim, remaining: rem });
            }
          }
        }
      }
    }

    if (nextNodes.length === 0) return false;
    nextNodes.sort((a, b) => a.remaining - b.remaining);
    beam = nextNodes.slice(0, 2);
  }

  return false;
}

describe('Goli Strikers', () => {
  it('defines 6 tactical strikers with expected IDs, costs, and distinct tradeoffs', () => {
    expect(STRIKERS).toHaveLength(6);
    expect(STRIKERS.map((s) => [s.id, s.cost])).toEqual([
      ['classic-kanche', 0],
      ['heavy-glass', 120],
      ['iron-ball', 250],
      ['tiger-eye', 320],
      ['neon-swirl', 420],
      ['soda-banta', 550],
    ]);

    for (const s of STRIKERS) {
      expect(s.radius).toBeGreaterThanOrEqual(10);
      expect(s.mass).toBeGreaterThan(0);
      expect(s.restitution).toBeGreaterThan(0.5);
      expect(s.restitution).toBeLessThanOrEqual(1);
      expect(s.glide).toBeGreaterThan(0.8);
      expect(s.stats.mass).toBeGreaterThanOrEqual(0);
      expect(s.stats.mass).toBeLessThanOrEqual(100);
      expect(s.stats.bounce).toBeGreaterThanOrEqual(0);
      expect(s.stats.bounce).toBeLessThanOrEqual(100);
      expect(s.stats.glide).toBeGreaterThanOrEqual(0);
      expect(s.stats.glide).toBeLessThanOrEqual(100);
    }

    const ironBall = getStrikerById('iron-ball');
    const neonSwirl = getStrikerById('neon-swirl');
    const sodaBanta = getStrikerById('soda-banta');
    expect(ironBall.mass).toBeGreaterThan(neonSwirl.mass);
    expect(ironBall.restitution).toBeLessThan(sodaBanta.restitution);
    expect(neonSwirl.spinFactor).toBeGreaterThan(ironBall.spinFactor);
    expect(getStrikerById('missing-id').id).toBe('classic-kanche');
  });
});

describe('Goli Rivals & Boards', () => {
  it('defines 5 escalating rivals with valid target rings, safe launch arcs, and boss showdown flag', () => {
    expect(RIVALS).toHaveLength(5);
    expect(RIVALS.map((r) => r.name)).toEqual([
      'Bunty',
      'Meenu',
      'Raju',
      'Kavya',
      'Vikram',
    ]);

    for (let i = 0; i < RIVALS.length; i++) {
      const rival = RIVALS[i];
      expect(rival.order).toBe(i + 1);
      expect(rival.forceRajaShowdown).toBe(rival.id === 'vikram');
      expect(rival.board.targetPositions).toHaveLength(4);
      expect(rival.board.launchArc.y).toBeCloseTo(515, 0);
      expect(rival.board.launchArc.minX).toBeLessThan(rival.board.launchArc.maxX);

      if (i > 0) {
        expect(rival.coinReward).toBeGreaterThan(RIVALS[i - 1].coinReward);
        expect(rival.aiProfile.aimJitterRad).toBeLessThan(
          RIVALS[i - 1].aiProfile.aimJitterRad,
        );
      }

      // Targets must stay well inside targetRing and separated from each other
      const ring = rival.board.targetRing;
      for (let a = 0; a < rival.board.targetPositions.length; a++) {
        const tp = rival.board.targetPositions[a];
        expect(dist(tp, ring.center)).toBeLessThanOrEqual(
          ring.radius - TARGET_MARBLE_RADIUS - 4,
        );
        for (let b = a + 1; b < rival.board.targetPositions.length; b++) {
          expect(dist(tp, rival.board.targetPositions[b])).toBeGreaterThanOrEqual(
            TARGET_MARBLE_RADIUS * 2 + 2,
          );
        }
      }

      // Launch arc must be clear of foul gaps and trenches
      for (const gap of rival.board.foulGaps) {
        const yOverlap =
          Math.abs(gap.pos.y - rival.board.launchArc.y) < gap.size.y * 0.5 + 16;
        expect(yOverlap).toBe(false);
      }
      for (const obs of rival.board.obstacles) {
        if (obs.kind === 'wall') continue;
        expect(Math.abs(obs.pos.y - rival.board.launchArc.y)).toBeGreaterThan(40);
      }

      const world = createRivalWorld(rival, 'classic-kanche');
      expect(getRemainingTargetCount(world)).toBe(4);
      expect(world.activeStrikerId).toBe('player-striker');
    }

    expect(getRivalById('vikram').order).toBe(5);
    expect(getRivalById('unknown').id).toBe('bunty');
  });

  it('AI chooses deterministic valid shots across all 5 rival boards', () => {
    for (const rival of RIVALS) {
      const world = createRivalWorld(rival, 'classic-kanche');
      prepareTurnStriker(world, 'ai', 'classic-kanche', rival, 180);

      const shotA = chooseRivalShot(
        world,
        'rival-striker',
        rival,
        createRng(12345 + rival.order),
      );
      const shotB = chooseRivalShot(
        world,
        'rival-striker',
        rival,
        createRng(12345 + rival.order),
      );

      expect(shotA).toEqual(shotB);
      const speed = Math.hypot(shotA.velocity.x, shotA.velocity.y);
      expect(speed).toBeGreaterThan(200);
      expect(speed).toBeLessThanOrEqual(MAX_SHOT_SPEED + 1e-6);
      expect(Number.isFinite(shotA.targetPreview.x)).toBe(true);
      expect(Number.isFinite(shotA.targetPreview.y)).toBe(true);
    }
  });
});

describe('Goli Match Rules, Scoring & Sudden Death', () => {
  it('supports 4-0 clean sweep on Rivals 1-4 without triggering Sudden Death', () => {
    const bunty = getRivalById('bunty');
    const world = createRivalWorld(bunty, 'classic-kanche');
    const exitEvents: PhysicsEvent[] = world.marbles
      .filter((m) => m.kind === 'target')
      .map((m) => {
        m.removed = true;
        return {
          type: 'ring-exit' as const,
          marbleId: m.id,
          kind: 'target' as const,
          pos: { ...m.pos },
          vel: vec2(0, -100),
          bankShot: false,
        };
      });

    const outcome = evaluateTurnOutcome({
      mode: 'rival',
      world,
      shooter: 'player',
      events: exitEvents,
      playerScore: 0,
      aiScore: 0,
      isSuddenDeath: false,
      rival: bunty,
    });

    expect(outcome.playerScore).toBe(4);
    expect(outcome.aiScore).toBe(0);
    expect(outcome.isSuddenDeath).toBe(false);
    expect(outcome.triggerSuddenDeath).toBe(false);
    expect(outcome.winner).toBe('player');

    expect(
      computeMatchStars({
        won: true,
        playerShots: 3,
        parShots: bunty.parShots,
        scratches: 0,
      }),
    ).toBe(3);
    expect(
      computeCoinReward({
        mode: 'rival',
        won: true,
        baseReward: bunty.coinReward,
        stars: 3,
        bankShots: 1,
        maxCombo: 2,
      }),
    ).toBe(bunty.coinReward + 30 + 10 + 10);
  });

  it('triggers Sudden Death Golden Raja Goli (+2 pts) on close 2-2 & 3-1 matches and enforces 1-shot-per-turn pressure', () => {
    const raju = getRivalById('raju');
    const world = createRivalWorld(raju, 'classic-kanche');

    // Simulate 3 targets already removed (2 player, 1 AI); AI sinks the 4th -> 2-2 tie
    const targets = world.marbles.filter((m) => m.kind === 'target');
    targets.forEach((m) => {
      m.removed = true;
    });

    const sdTrigger = evaluateTurnOutcome({
      mode: 'rival',
      world,
      shooter: 'ai',
      events: [
        {
          type: 'ring-exit',
          marbleId: targets[3].id,
          kind: 'target',
          pos: { ...targets[3].pos },
          vel: vec2(0, -90),
          bankShot: false,
        },
      ],
      playerScore: 2,
      aiScore: 1,
      isSuddenDeath: false,
      rival: raju,
    });

    expect(sdTrigger.playerScore).toBe(2);
    expect(sdTrigger.aiScore).toBe(2);
    expect(sdTrigger.triggerSuddenDeath).toBe(true);
    expect(sdTrigger.isSuddenDeath).toBe(true);
    expect(sdTrigger.winner).toBeNull();
    expect(sdTrigger.remainingTargets).toBe(1);
    const raja = world.marbles.find((m) => m.kind === 'raja');
    expect(raja).toBeDefined();
    expect(raja?.removed).toBe(false);

    // Missing Raja in Sudden Death flips turn (1-shot-per-turn pressure)
    const missOutcome = evaluateTurnOutcome({
      mode: 'rival',
      world,
      shooter: 'player',
      events: [{ type: 'settled' }],
      playerScore: 2,
      aiScore: 2,
      isSuddenDeath: true,
      rival: raju,
    });
    expect(missOutcome.nextTurn).toBe('ai');
    expect(missOutcome.winner).toBeNull();

    // Sinking Golden Raja gives +2 pts and wins 4-2
    if (raja) raja.removed = true;
    const winOutcome = evaluateTurnOutcome({
      mode: 'rival',
      world,
      shooter: 'player',
      events: [
        {
          type: 'ring-exit',
          marbleId: raja!.id,
          kind: 'raja',
          pos: { ...raja!.pos },
          vel: vec2(0, -140),
          bankShot: true,
        },
      ],
      playerScore: 2,
      aiScore: 2,
      isSuddenDeath: true,
      rival: raju,
    });

    expect(winOutcome.playerScore).toBe(4);
    expect(winOutcome.rajaExitCount).toBe(1);
    expect(winOutcome.bankShotCount).toBe(1);
    expect(winOutcome.winner).toBe('player');
  });

  it('re-spawns Golden Raja if a 3-1 comeback ties at 3-3, and always forces Raja Showdown on Boss #5 Vikram', () => {
    const vikram = getRivalById('vikram');
    const world = createRivalWorld(vikram, 'classic-kanche');
    const targets = world.marbles.filter((m) => m.kind === 'target');
    targets.forEach((m) => {
      m.removed = true;
    });

    // Even at 4-0, Vikram forces Golden Raja Showdown!
    const bossOutcome = evaluateTurnOutcome({
      mode: 'rival',
      world,
      shooter: 'player',
      events: [
        {
          type: 'ring-exit',
          marbleId: targets[3].id,
          kind: 'target',
          pos: { ...targets[3].pos },
          vel: vec2(0, -100),
          bankShot: false,
        },
      ],
      playerScore: 3,
      aiScore: 0,
      isSuddenDeath: false,
      rival: vikram,
    });

    expect(bossOutcome.playerScore).toBe(4);
    expect(bossOutcome.triggerSuddenDeath).toBe(true);
    expect(bossOutcome.isSuddenDeath).toBe(true);
    expect(bossOutcome.winner).toBeNull();

    // Check 3-1 -> 3-3 tie re-spawn
    const tieWorld = createRivalWorld(getRivalById('meenu'), 'classic-kanche');
    tieWorld.marbles.filter((m) => m.kind === 'target').forEach((m) => {
      m.removed = true;
    });
    const spawnedRaja = spawnRajaGoli(tieWorld);
    spawnedRaja.removed = true;
    const tieOutcome = evaluateTurnOutcome({
      mode: 'rival',
      world: tieWorld,
      shooter: 'ai',
      events: [
        {
          type: 'ring-exit',
          marbleId: spawnedRaja.id,
          kind: 'raja',
          pos: { ...spawnedRaja.pos },
          vel: vec2(0, -120),
          bankShot: false,
        },
      ],
      playerScore: 3,
      aiScore: 1,
      isSuddenDeath: true,
      rival: getRivalById('meenu'),
    });

    expect(tieOutcome.playerScore).toBe(3);
    expect(tieOutcome.aiScore).toBe(3);
    expect(tieOutcome.rajaRespawnedForTie).toBe(true);
    expect(tieOutcome.winner).toBeNull();
    expect(getRemainingTargetCount(tieWorld)).toBe(1);
  });

  it('enforces scratch penalty by re-spotting 1 scored marble back inside the ring', () => {
    const kavya = getRivalById('kavya');
    const world = createRivalWorld(kavya, 'classic-kanche');
    const targets = world.marbles.filter((m) => m.kind === 'target');
    targets[0].removed = true;
    targets[1].removed = true;
    expect(getRemainingTargetCount(world)).toBe(2);

    const scratchRes = evaluateTurnOutcome({
      mode: 'rival',
      world,
      shooter: 'player',
      events: [
        {
          type: 'scratch',
          marbleId: 'player-striker',
          reason: 'trench',
          pos: vec2(58, 326),
        },
      ],
      playerScore: 2,
      aiScore: 0,
      isSuddenDeath: false,
      rival: kavya,
    });

    expect(scratchRes.scratched).toBe(true);
    expect(scratchRes.playerScore).toBe(1);
    expect(scratchRes.reSpottedCount).toBe(1);
    expect(getRemainingTargetCount(world)).toBe(3);
    expect(scratchRes.nextTurn).toBe('ai');
  });

  it('keeps striker position on combo continuation and resets to launchArc on fresh turns', () => {
    const bunty = getRivalById('bunty');
    const world = createRivalWorld(bunty, 'classic-kanche');
    const player = world.marbles.find((m) => m.id === 'player-striker')!;
    player.pos = { x: 215, y: 310 };

    prepareTurnStriker(world, 'player', 'classic-kanche', bunty, undefined, true);
    expect(player.pos).toEqual({ x: 215, y: 310 });

    prepareTurnStriker(world, 'player', 'classic-kanche', bunty, undefined, false);
    expect(player.pos.y).toBe(bunty.board.launchArc.y);
  });
});

describe('Daily Street Challenge & Solvability', () => {
  it('formats local date keys and generates deterministic puzzles', () => {
    const d = new Date(2026, 11, 3, 14, 30, 0);
    expect(getLocalDateKey(d)).toBe('2026-12-03');

    const p1 = getDailyPuzzle('2026-12-03');
    const p2 = getDailyPuzzle('2026-12-03');
    expect(p1).toEqual(p2);
  });

  it('guarantees solvability across all 12 trick-shot archetypes within maxShots', () => {
    expect(DAILY_ARCHETYPE_COUNT).toBe(12);
    const titles = new Set<string>();

    for (let idx = 0; idx < DAILY_ARCHETYPE_COUNT; idx++) {
      const puzzle = getDailyPuzzleByArchetype(idx, '2026-12-03');
      titles.add(puzzle.title);
      expect(puzzle.verifiedHintAngle).toBeDefined();
      expect(puzzle.verifiedHintPower).toBeDefined();
      expect(puzzle.board.targetPositions.length).toBeGreaterThanOrEqual(2);

      for (const tp of puzzle.board.targetPositions) {
        expect(dist(tp, puzzle.board.targetRing.center)).toBeLessThanOrEqual(
          puzzle.board.targetRing.radius - TARGET_MARBLE_RADIUS,
        );
      }

      const solved = verifyDailyPuzzleSolvable(puzzle);
      expect(solved, `Archetype #${idx} (${puzzle.title}) must be solvable`).toBe(
        true,
      );
    }

    expect(titles.size).toBe(12);
  });

  it('guarantees solvability across sample dates including 12 consecutive days', () => {
    const sampleDates = [
      '2026-01-01',
      '2026-06-15',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2027-02-28',
    ];

    for (const dateKey of sampleDates) {
      const puzzle = getDailyPuzzle(dateKey);
      expect(puzzle.dateKey).toBe(dateKey);
      const solved = verifyDailyPuzzleSolvable(puzzle);
      expect(solved, `Date ${dateKey} (${puzzle.title}) must be solvable`).toBe(
        true,
      );
    }
  });

  it('builds shareable emoji recap text for Daily Challenge', () => {
    const text = buildDailyShareText({
      dateKey: '2026-12-03',
      puzzleNumber: 337,
      title: 'Alley Bank Kiss',
      shotsUsed: 2,
      maxShots: 3,
      bankShots: 1,
      maxCombo: 2,
      streak: 4,
      won: true,
      shotLog: ['miss', 'bank'],
    });

    expect(text).toContain('#337');
    expect(text).toContain('2026-12-03');
    expect(text).toContain('Alley Bank Kiss');
    expect(text).toContain('2/3');
    expect(text).toContain('Streak: 4');
    expect(text).toContain('🏦');
  });
});

describe('Endless Gully Streak Mode', () => {
  it('generates deterministic escalating rounds with valid targets, obstacles, and clear launch arcs', () => {
    const r1a = createEndlessRoundSpec(1);
    const r1b = createEndlessRoundSpec(1);
    expect(r1a).toEqual(r1b);
    expect(r1a.board.targetPositions).toHaveLength(3);

    const r6 = createEndlessRoundSpec(6);
    expect(r6.board.targetPositions).toHaveLength(5);
    expect(r6.board.obstacles.some((o) => o.kind === 'bottlecap')).toBe(true);
    expect(r6.board.obstacles.some((o) => o.kind === 'trench')).toBe(true);
    expect(r6.board.foulGaps.length).toBeGreaterThan(0);

    for (const roundNum of [1, 2, 3, 4, 6, 8]) {
      const spec = createEndlessRoundSpec(roundNum);
      const ring = spec.board.targetRing;
      for (let i = 0; i < spec.board.targetPositions.length; i++) {
        const tp = spec.board.targetPositions[i];
        expect(dist(tp, ring.center)).toBeLessThanOrEqual(
          ring.radius - TARGET_MARBLE_RADIUS,
        );
        for (let j = i + 1; j < spec.board.targetPositions.length; j++) {
          expect(dist(tp, spec.board.targetPositions[j])).toBeGreaterThanOrEqual(
            TARGET_MARBLE_RADIUS * 2 + 4,
          );
        }
      }

      const world = createEndlessWorld(spec, 'classic-kanche');
      expect(getRemainingTargetCount(world)).toBe(spec.board.targetPositions.length);
      expect(world.zones.heroForgiveness).toEqual({
        ringExitBonusPx: 2,
        hazardGracePx: 2,
      });
    }
  });

  it('computes escalating round coins, evaluates endless clearing/scratches, and formats streak share text', () => {
    expect(
      computeEndlessRoundCoins({ roundCleared: 3, bankShots: 1, maxCombo: 2 }),
    ).toBe(70);

    const spec = createEndlessRoundSpec(1);
    const world = createEndlessWorld(spec, 'classic-kanche');
    const targets = world.marbles.filter((m) => m.kind === 'target');

    // Scratch re-spots exited targets and returns winner: null
    targets[0].removed = true;
    const scratchOut = evaluateTurnOutcome({
      mode: 'endless',
      world,
      shooter: 'player',
      events: [
        {
          type: 'ring-exit',
          marbleId: targets[0].id,
          kind: 'target',
          pos: { ...targets[0].pos },
          vel: vec2(0, -100),
          bankShot: false,
        },
        {
          type: 'scratch',
          marbleId: 'player-striker',
          reason: 'trench',
          pos: vec2(60, 320),
        },
      ],
      playerScore: 0,
      aiScore: 0,
      isSuddenDeath: false,
    });
    expect(scratchOut.scratched).toBe(true);
    expect(scratchOut.reSpottedCount).toBe(1);
    expect(getRemainingTargetCount(world)).toBe(3);

    // Clearing all targets marks winner: 'player' for round advance
    const clearEvents: PhysicsEvent[] = targets.map((m) => {
      m.removed = true;
      return {
        type: 'ring-exit',
        marbleId: m.id,
        kind: 'target',
        pos: { ...m.pos },
        vel: vec2(0, -120),
        bankShot: true,
      };
    });
    const clearOut = evaluateTurnOutcome({
      mode: 'endless',
      world,
      shooter: 'player',
      events: clearEvents,
      playerScore: 0,
      aiScore: 0,
      isSuddenDeath: false,
    });
    expect(clearOut.winner).toBe('player');
    expect(clearOut.bankShotCount).toBe(3);

    const share = buildEndlessShareText({
      streak: 4,
      bestStreak: 6,
      coinsEarned: 160,
      bankShots: 2,
      maxCombo: 3,
    });
    expect(share).toContain('ENDLESS GULLY STREAK');
    expect(share).toContain('Streak: 4 Boards');
    expect(share).toContain('Best: 6');
  });
});

describe('GoliGame First-Visit Analytics Funnel', () => {
  it('logs isFirstVisit: true on first_flick_completed when tutorialSeen is false and marks tutorialSeen = true', () => {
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
    const hadGlobalAnalytics = Object.prototype.hasOwnProperty.call(
      scope,
      '__GULLY_ANALYTICS__',
    );
    const prevGlobalAnalytics = scope.__GULLY_ANALYTICS__;

    let game: GoliGame | null = null;
    try {
      type PointerListener = (event: PointerEvent) => void;
      const listeners = new Map<string, Set<PointerListener>>();
      const attrs = new Map<string, string>();
      let nextRafId = 1;
      let canvasRemoved = false;

      const stubCanvas = {
        className: '',
        width: 0,
        height: 0,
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
          if (tag === 'canvas') {
            return stubCanvas;
          }
          return {};
        },
      };
      scope.requestAnimationFrame = () => nextRafId++;
      scope.cancelAnimationFrame = () => {};

      const testStorage = new StorageService('test_goli_first_visit_funnel', null);
      expect(testStorage.load().tutorialSeen).toBe(false);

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

      const stubOverlays: IGoliOverlays = {
        updateSnapshot() {},
        showQuip() {},
        hideQuip() {},
        showMatchEnd() {},
        hideMatchEnd() {},
        openDailyShare() {},
        destroy() {},
      };

      analytics.clear();

      game = new GoliGame({
        context: {
          container: stubContainer,
          audio: stubAudio,
          storage: testStorage,
          mode: 'rival',
          rivalId: 'bunty',
          onExitToHub: () => {},
          onOpenLocker: () => {},
        },
        overlayFactory: () => stubOverlays,
      });

      expect(attrs.get('data-testid')).toBe('game-canvas');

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

      // Drag away from launchArc (y=515) to aim and pull past MIN_PULL=12
      dispatchPointer('pointerdown', 180, 260);
      dispatchPointer('pointermove', 180, 340);
      dispatchPointer('pointerup', 180, 340);

      const firstFlick = analytics
        .getRecentEvents()
        .find(
          (ev): ev is RecordedAnalyticsEvent<'first_flick_completed'> =>
            ev.name === 'first_flick_completed',
        );
      expect(firstFlick).toBeDefined();
      expect(firstFlick?.props.isFirstVisit).toBe(true);
      expect(typeof firstFlick?.props.timeToFirstFlickMs).toBe('number');
      expect(testStorage.load().tutorialSeen).toBe(true);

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
});

describe('GoliGame First-Launch Hint & Destroy Lifecycle', () => {
  it('shows ghost-hand hint only while !tutorialSeen and cleans up rAF, input listeners, overlays, and juice on destroy()', () => {
    const scope = globalThis as unknown as {
      document?: unknown;
      requestAnimationFrame?: (cb: FrameRequestCallback) => number;
      cancelAnimationFrame?: (id: number) => void;
    };
    const hadDocument = Object.prototype.hasOwnProperty.call(scope, 'document');
    const prevDocument = scope.document;
    const hadRaf = Object.prototype.hasOwnProperty.call(scope, 'requestAnimationFrame');
    const prevRaf = scope.requestAnimationFrame;
    const hadCancelRaf = Object.prototype.hasOwnProperty.call(scope, 'cancelAnimationFrame');
    const prevCancelRaf = scope.cancelAnimationFrame;

    let game: GoliGame | null = null;
    try {
      type PointerListener = (event: PointerEvent) => void;
      const listeners = new Map<string, Set<PointerListener>>();
      const cancelledIds: number[] = [];
      const activeRafs = new Map<number, FrameRequestCallback>();
      let nextRafId = 1;
      let canvasRemoved = false;
      let overlayDestroyed = false;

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
        appendChild: (child: unknown) => child,
      } as unknown as HTMLElement;

      scope.document = {
        createElement: (tag: string) => (tag === 'canvas' ? stubCanvas : {}),
      };
      scope.requestAnimationFrame = (cb: FrameRequestCallback) => {
        const id = nextRafId++;
        activeRafs.set(id, cb);
        return id;
      };
      scope.cancelAnimationFrame = (id: number) => {
        cancelledIds.push(id);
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

      const stubOverlays: IGoliOverlays = {
        updateSnapshot() {},
        showQuip() {},
        hideQuip() {},
        showMatchEnd() {},
        hideMatchEnd() {},
        openDailyShare() {},
        destroy() {
          overlayDestroyed = true;
        },
      };

      const storage = new StorageService('test_goli_hint_lifecycle', null);
      const juice = new JuiceManager();
      juice.triggerShake(6);

      game = new GoliGame({
        context: {
          container: stubContainer,
          audio: stubAudio,
          storage,
          juice,
          mode: 'rival',
          rivalId: 'bunty',
          onExitToHub: () => {},
          onOpenLocker: () => {},
        },
        overlayFactory: () => stubOverlays,
      });

      expect(stubCanvas.style.touchAction).toBe('none');
      expect(game.getSnapshot().phase).toBe('player-aim');
      expect(game.shouldShowTutorialHand()).toBe(true);
      expect(activeRafs.size).toBe(1);
      for (const evType of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
        expect(listeners.get(evType)?.size).toBe(1);
      }

      // Fire first shot -> marks tutorialSeen & seenGameHints and hides ghost hand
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
      dispatchPointer('pointerdown', 180, 260);
      dispatchPointer('pointermove', 180, 340);
      dispatchPointer('pointerup', 180, 340);

      expect(storage.load().tutorialSeen).toBe(true);
      expect(storage.load().seenGameHints).toContain('goli');
      expect(game.shouldShowTutorialHand()).toBe(false);

      // Destroy cancels rAF, removes all pointer listeners, destroys overlays, resets juice
      juice.spawnPopup({ x: 180, y: 200 }, 'TEST', '#ffd966');
      game.destroy();
      game.destroy(); // idempotent
      game = null;

      expect(cancelledIds.length).toBeGreaterThanOrEqual(1);
      expect(activeRafs.size).toBe(0);
      expect(overlayDestroyed).toBe(true);
      expect(canvasRemoved).toBe(true);
      for (const evType of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
        expect(listeners.get(evType)?.size ?? 0).toBe(0);
      }
      expect(juice.update(16).shakeOffset).toEqual({ x: 0, y: 0 });

      // Second launch with tutorialSeen = true skips ghost hand and shows rival intro quip
      overlayDestroyed = false;
      canvasRemoved = false;
      const game2 = new GoliGame({
        context: {
          container: stubContainer,
          audio: stubAudio,
          storage,
          juice,
          mode: 'rival',
          rivalId: 'bunty',
          onExitToHub: () => {},
          onOpenLocker: () => {},
        },
        overlayFactory: () => stubOverlays,
      });
      game = game2;
      expect(game2.getSnapshot().phase).toBe('intro');
      expect(game2.shouldShowTutorialHand()).toBe(false);
      game2.destroy();
      game = null;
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
