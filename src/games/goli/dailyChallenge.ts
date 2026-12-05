import {
  clamp,
  createRng,
  hashString,
  normalize,
  scale,
  sub,
  vec2,
} from '../../engine/math';
import {
  clonePhysicsWorld,
  isWorldSettled,
  launchStriker,
  stepPhysicsSubstep,
} from '../../engine/physics';
import type {
  FoulGapZone,
  PhysicsWorld,
  StaticObstacle,
  Vec2,
} from '../../engine/types';
import { MAX_SHOT_SPEED } from '../../engine/types';
import { createDailyWorld, getRemainingTargetCount, prepareTurnStriker } from './rules';
import type { CourtyardStyle, DailyPuzzleSpec, GoliBoardTemplate } from './types';

export const DAILY_ARCHETYPE_COUNT = 12;

const RING_CENTER = { x: 180, y: 260 };
const RING_RADIUS = 98;
const LAUNCH_ARC = { y: 515, minX: 54, maxX: 306 };

function createDailyPerimeterWalls(prefix: string, color = '#a84f34'): StaticObstacle[] {
  return [
    {
      id: `${prefix}-wall-top`,
      kind: 'wall',
      shape: 'rect',
      pos: { x: 180, y: 40 },
      size: { x: 340, y: 16 },
      angle: 0,
      restitution: 0.9,
      color,
    },
    {
      id: `${prefix}-wall-left`,
      kind: 'wall',
      shape: 'rect',
      pos: { x: 2, y: 320 },
      size: { x: 16, y: 544 },
      angle: 0,
      restitution: 0.9,
      color,
    },
    {
      id: `${prefix}-wall-right`,
      kind: 'wall',
      shape: 'rect',
      pos: { x: 358, y: 320 },
      size: { x: 16, y: 544 },
      angle: 0,
      restitution: 0.9,
      color,
    },
    {
      id: `${prefix}-wall-bottom`,
      kind: 'wall',
      shape: 'rect',
      pos: { x: 180, y: 600 },
      size: { x: 340, y: 16 },
      angle: 0,
      restitution: 0.85,
      color,
    },
  ];
}

interface DailyArchetypeBlueprint {
  id: string;
  title: string;
  subtitle: string;
  courtyardStyle: CourtyardStyle;
  maxShots: number;
  targetPositions: Vec2[];
  obstacles: StaticObstacle[];
  foulGaps: FoulGapZone[];
}

const DAILY_ARCHETYPES: DailyArchetypeBlueprint[] = [
  {
    id: 'brick-carom-split',
    title: 'Brick Carom Split',
    subtitle: 'Slide past the guard brick to split the twin kanches',
    courtyardStyle: 'sunny-asphalt',
    maxShots: 3,
    targetPositions: [
      { x: 148, y: 242 },
      { x: 212, y: 242 },
    ],
    obstacles: [
      {
        id: 'd1-guard',
        kind: 'brick',
        shape: 'rect',
        pos: { x: 180, y: 382 },
        size: { x: 64, y: 16 },
        angle: 0,
        restitution: 0.91,
      },
    ],
    foulGaps: [],
  },
  {
    id: 'alley-bank-kiss',
    title: 'Alley Bank Kiss',
    subtitle: 'Bank off the tilted curb or side brick',
    courtyardStyle: 'red-earth',
    maxShots: 3,
    targetPositions: [
      { x: 160, y: 230 },
      { x: 210, y: 266 },
    ],
    obstacles: [
      {
        id: 'd2-curb-l',
        kind: 'curb',
        shape: 'rect',
        pos: { x: 62, y: 196 },
        size: { x: 18, y: 74 },
        angle: 0.34,
        restitution: 0.92,
      },
      {
        id: 'd2-brick-mid',
        kind: 'brick',
        shape: 'rect',
        pos: { x: 198, y: 382 },
        size: { x: 56, y: 16 },
        angle: -0.15,
        restitution: 0.9,
      },
    ],
    foulGaps: [],
  },
  {
    id: 'banta-cap-pinball',
    title: 'Banta Cap Pinball',
    subtitle: 'Rattle the bottle-cap bumpers to clear the trio',
    courtyardStyle: 'mango-shade',
    maxShots: 3,
    targetPositions: [
      { x: 180, y: 224 },
      { x: 152, y: 268 },
      { x: 208, y: 268 },
    ],
    obstacles: [
      {
        id: 'd3-cap-l',
        kind: 'bottlecap',
        shape: 'circle',
        pos: { x: 118, y: 378 },
        radius: 13,
        restitution: 0.96,
      },
      {
        id: 'd3-cap-r',
        kind: 'bottlecap',
        shape: 'circle',
        pos: { x: 242, y: 378 },
        radius: 13,
        restitution: 0.96,
      },
    ],
    foulGaps: [],
  },
  {
    id: 'nali-squeeze',
    title: 'Nali Squeeze',
    subtitle: 'Thread between twin trenches without fouling',
    courtyardStyle: 'drain-alley',
    maxShots: 3,
    targetPositions: [
      { x: 160, y: 236 },
      { x: 202, y: 278 },
    ],
    obstacles: [
      {
        id: 'd4-trench-l',
        kind: 'trench',
        shape: 'circle',
        pos: { x: 76, y: 372 },
        radius: 20,
        restitution: 0.4,
      },
      {
        id: 'd4-trench-r',
        kind: 'trench',
        shape: 'circle',
        pos: { x: 284, y: 372 },
        radius: 20,
        restitution: 0.4,
      },
    ],
    foulGaps: [
      {
        id: 'd4-gap-l',
        pos: { x: 34, y: 422 },
        size: { x: 24, y: 50 },
        label: 'NALI',
      },
      {
        id: 'd4-gap-r',
        pos: { x: 326, y: 422 },
        size: { x: 24, y: 50 },
        label: 'NALI',
      },
    ],
  },
  {
    id: 'compound-wall-ricochet',
    title: 'Compound Wall Ricochet',
    subtitle: 'Ricochet around the front bunker off the gully wall',
    courtyardStyle: 'boss-compound',
    maxShots: 3,
    targetPositions: [
      { x: 180, y: 222 },
      { x: 180, y: 274 },
    ],
    obstacles: [
      {
        id: 'd5-bunker',
        kind: 'brick',
        shape: 'rect',
        pos: { x: 180, y: 382 },
        size: { x: 96, y: 18 },
        angle: 0,
        restitution: 0.92,
      },
      {
        id: 'd5-top-cap',
        kind: 'bottlecap',
        shape: 'circle',
        pos: { x: 180, y: 122 },
        radius: 13,
        restitution: 0.96,
      },
    ],
    foulGaps: [],
  },
  {
    id: 'double-curb-funnel',
    title: 'Double Curb Funnel',
    subtitle: 'Use the angled stone curbs to smash all three marbles',
    courtyardStyle: 'sunny-asphalt',
    maxShots: 3,
    targetPositions: [
      { x: 180, y: 230 },
      { x: 156, y: 270 },
      { x: 204, y: 270 },
    ],
    obstacles: [
      {
        id: 'd6-curb-l',
        kind: 'curb',
        shape: 'rect',
        pos: { x: 88, y: 384 },
        size: { x: 56, y: 16 },
        angle: 0.42,
        restitution: 0.91,
      },
      {
        id: 'd6-curb-r',
        kind: 'curb',
        shape: 'rect',
        pos: { x: 272, y: 384 },
        size: { x: 56, y: 16 },
        angle: -0.42,
        restitution: 0.91,
      },
    ],
    foulGaps: [],
  },
  {
    id: 'gutter-edge-sniper',
    title: 'Gutter Edge Sniper',
    subtitle: 'Clear the rim targets while avoiding the corner gutters',
    courtyardStyle: 'drain-alley',
    maxShots: 3,
    targetPositions: [
      { x: 134, y: 256 },
      { x: 226, y: 256 },
    ],
    obstacles: [
      {
        id: 'd7-pebble',
        kind: 'pebble',
        shape: 'circle',
        pos: { x: 180, y: 392 },
        radius: 13,
        restitution: 0.78,
      },
    ],
    foulGaps: [
      {
        id: 'd7-gutter-l',
        pos: { x: 40, y: 120 },
        size: { x: 30, y: 42 },
        label: 'DRAIN',
      },
      {
        id: 'd7-gutter-r',
        pos: { x: 320, y: 120 },
        size: { x: 30, y: 42 },
        label: 'DRAIN',
      },
    ],
  },
  {
    id: 'trench-vault',
    title: 'Trench Vault',
    subtitle: 'Carve the center channel clean past chalk trenches',
    courtyardStyle: 'red-earth',
    maxShots: 3,
    targetPositions: [
      { x: 180, y: 218 },
      { x: 158, y: 258 },
      { x: 202, y: 258 },
    ],
    obstacles: [
      {
        id: 'd8-trench-l',
        kind: 'trench',
        shape: 'circle',
        pos: { x: 58, y: 294 },
        radius: 20,
        restitution: 0.4,
      },
      {
        id: 'd8-trench-r',
        kind: 'trench',
        shape: 'circle',
        pos: { x: 302, y: 294 },
        radius: 20,
        restitution: 0.4,
      },
      {
        id: 'd8-top-brick',
        kind: 'brick',
        shape: 'rect',
        pos: { x: 180, y: 118 },
        size: { x: 82, y: 16 },
        angle: 0,
        restitution: 0.92,
      },
    ],
    foulGaps: [],
  },
  {
    id: 'mango-shade-keyhole',
    title: 'Mango Shade Keyhole',
    subtitle: 'Thread the narrow brick keyhole or bank around it',
    courtyardStyle: 'mango-shade',
    maxShots: 3,
    targetPositions: [
      { x: 164, y: 236 },
      { x: 196, y: 274 },
    ],
    obstacles: [
      {
        id: 'd9-gate-l',
        kind: 'brick',
        shape: 'rect',
        pos: { x: 124, y: 384 },
        size: { x: 56, y: 16 },
        angle: -0.18,
        restitution: 0.91,
      },
      {
        id: 'd9-gate-r',
        kind: 'brick',
        shape: 'rect',
        pos: { x: 236, y: 384 },
        size: { x: 56, y: 16 },
        angle: 0.18,
        restitution: 0.91,
      },
    ],
    foulGaps: [],
  },
  {
    id: 'soda-cap-chain',
    title: 'Soda Cap Chain',
    subtitle: 'Bounce off metal soda crowns for a chain reaction',
    courtyardStyle: 'sunny-asphalt',
    maxShots: 3,
    targetPositions: [
      { x: 150, y: 234 },
      { x: 210, y: 234 },
      { x: 180, y: 282 },
    ],
    obstacles: [
      {
        id: 'd10-cap-1',
        kind: 'bottlecap',
        shape: 'circle',
        pos: { x: 180, y: 386 },
        radius: 13,
        restitution: 0.97,
      },
      {
        id: 'd10-cap-2',
        kind: 'bottlecap',
        shape: 'circle',
        pos: { x: 74, y: 204 },
        radius: 13,
        restitution: 0.97,
      },
      {
        id: 'd10-cap-3',
        kind: 'bottlecap',
        shape: 'circle',
        pos: { x: 286, y: 204 },
        radius: 13,
        restitution: 0.97,
      },
    ],
    foulGaps: [],
  },
  {
    id: 'chowk-corner-bank',
    title: 'Chowk Corner Bank',
    subtitle: 'Kiss the upper corner curb to drop targets cleanly',
    courtyardStyle: 'red-earth',
    maxShots: 3,
    targetPositions: [
      { x: 150, y: 248 },
      { x: 208, y: 248 },
    ],
    obstacles: [
      {
        id: 'd11-curb-l',
        kind: 'curb',
        shape: 'rect',
        pos: { x: 56, y: 168 },
        size: { x: 20, y: 72 },
        angle: 0.55,
        restitution: 0.92,
      },
      {
        id: 'd11-curb-r',
        kind: 'curb',
        shape: 'rect',
        pos: { x: 304, y: 168 },
        size: { x: 20, y: 72 },
        angle: -0.55,
        restitution: 0.92,
      },
      {
        id: 'd11-pebble-c',
        kind: 'pebble',
        shape: 'circle',
        pos: { x: 180, y: 388 },
        radius: 14,
        restitution: 0.8,
      },
    ],
    foulGaps: [],
  },
  {
    id: 'raja-alley-gauntlet',
    title: "Raja's Alley Gauntlet",
    subtitle: 'Boss courtyard puzzle: outsmart bricks, trenches & drains',
    courtyardStyle: 'boss-compound',
    maxShots: 3,
    targetPositions: [
      { x: 180, y: 222 },
      { x: 150, y: 266 },
      { x: 210, y: 266 },
    ],
    obstacles: [
      {
        id: 'd12-brick-l',
        kind: 'brick',
        shape: 'rect',
        pos: { x: 118, y: 380 },
        size: { x: 52, y: 16 },
        angle: -0.22,
        restitution: 0.91,
      },
      {
        id: 'd12-brick-r',
        kind: 'brick',
        shape: 'rect',
        pos: { x: 242, y: 380 },
        size: { x: 52, y: 16 },
        angle: 0.22,
        restitution: 0.91,
      },
      {
        id: 'd12-trench-l',
        kind: 'trench',
        shape: 'circle',
        pos: { x: 56, y: 294 },
        radius: 18,
        restitution: 0.4,
      },
      {
        id: 'd12-trench-r',
        kind: 'trench',
        shape: 'circle',
        pos: { x: 304, y: 294 },
        radius: 18,
        restitution: 0.4,
      },
    ],
    foulGaps: [
      {
        id: 'd12-pit-l',
        pos: { x: 35, y: 422 },
        size: { x: 24, y: 50 },
        label: 'PIT',
      },
      {
        id: 'd12-pit-r',
        pos: { x: 325, y: 422 },
        size: { x: 24, y: 50 },
        label: 'PIT',
      },
    ],
  },
];

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getPuzzleNumberFromDateKey(dateKey: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    return (hashString(dateKey) % 900) + 1;
  }
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const epochDays = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  const anchorDays = Math.floor(Date.UTC(2026, 0, 1) / 86400000);
  const offset = epochDays - anchorDays;
  return offset >= 0 ? offset + 1 : Math.abs(offset) + 1;
}

function cloneBoardWithPerturbation(
  blueprint: DailyArchetypeBlueprint,
  dateKey: string,
  applyPerturbation: boolean,
): GoliBoardTemplate {
  const seed = hashString(`${dateKey}|${blueprint.id}`);
  const rng = createRng(seed);
  const mirrorX = applyPerturbation && rng() > 0.5;

  const mapX = (x: number) => (mirrorX ? 360 - x : x);

  const targetPositions: Vec2[] = blueprint.targetPositions.map((p) => {
    const jx = applyPerturbation ? Math.round((rng() - 0.5) * 18) : 0;
    const jy = applyPerturbation ? Math.round((rng() - 0.5) * 18) : 0;
    const candidate = vec2(mapX(p.x) + jx, p.y + jy);
    const offset = sub(candidate, RING_CENTER);
    const d = Math.hypot(offset.x, offset.y);
    const maxAllowed = RING_RADIUS - 22;
    if (d > maxAllowed && d > 1e-6) {
      const clampedOffset = scale(normalize(offset), maxAllowed);
      return vec2(
        Math.round(RING_CENTER.x + clampedOffset.x),
        Math.round(RING_CENTER.y + clampedOffset.y),
      );
    }
    return candidate;
  });

  const obstacles: StaticObstacle[] = [
    ...createDailyPerimeterWalls(blueprint.id),
    ...blueprint.obstacles.map((obs) => ({
      ...obs,
      pos: vec2(mapX(obs.pos.x), obs.pos.y),
      size: obs.size ? vec2(obs.size.x, obs.size.y) : undefined,
      angle: obs.angle !== undefined ? (mirrorX ? -obs.angle : obs.angle) : undefined,
    })),
  ];

  const foulGaps: FoulGapZone[] = blueprint.foulGaps.map((gap) => ({
    ...gap,
    pos: vec2(mapX(gap.pos.x), gap.pos.y),
    size: vec2(gap.size.x, gap.size.y),
  }));

  return {
    id: `${blueprint.id}-${dateKey}`,
    courtyardStyle: blueprint.courtyardStyle,
    targetPositions,
    obstacles,
    foulGaps,
    targetRing: {
      center: { ...RING_CENTER },
      radius: RING_RADIUS,
    },
    launchArc: { ...LAUNCH_ARC },
  };
}

interface SweepNode {
  world: PhysicsWorld;
  firstAngle: number;
  firstPower: number;
  remaining: number;
}

function generateSweepShotsForWorld(world: PhysicsWorld): Array<{
  launchX: number;
  angle: number;
  power: number;
  velocity: Vec2;
}> {
  const targets = world.marbles.filter(
    (m) => !m.removed && (m.kind === 'target' || m.kind === 'raja'),
  );
  const arc = world.zones.launchArc;
  const xSpots = [
    (arc.minX + arc.maxX) * 0.5,
    125,
    235,
    arc.minX + 36,
    arc.maxX - 36,
  ];
  const shots: Array<{ launchX: number; angle: number; power: number; velocity: Vec2 }> = [];

  for (const power of [1.0, 0.85]) {
    const speed = power * MAX_SHOT_SPEED;
    for (const launchX of xSpots) {
      const startPos = vec2(launchX, arc.y);
      const angles = new Set<number>();

      for (const target of targets) {
        const baseAngle = Math.atan2(target.pos.y - startPos.y, target.pos.x - startPos.x);
        angles.add(baseAngle);
        angles.add(baseAngle - 0.055);
        angles.add(baseAngle + 0.055);

        // Left / right compound wall bank shots
        const mirrorL = vec2(2 * 22.5 - target.pos.x, target.pos.y);
        const mirrorR = vec2(2 * 337.5 - target.pos.x, target.pos.y);
        angles.add(Math.atan2(mirrorL.y - startPos.y, mirrorL.x - startPos.x));
        angles.add(Math.atan2(mirrorR.y - startPos.y, mirrorR.x - startPos.x));
      }

      if (targets.length >= 2) {
        const cx = targets.reduce((s, m) => s + m.pos.x, 0) / targets.length;
        const cy = targets.reduce((s, m) => s + m.pos.y, 0) / targets.length;
        angles.add(Math.atan2(cy - startPos.y, cx - startPos.x));
      }

      for (const angle of angles) {
        shots.push({
          launchX,
          angle,
          power,
          velocity: vec2(Math.cos(angle) * speed, Math.sin(angle) * speed),
        });
      }
    }
  }

  return shots;
}

function simulateCandidateShot(
  baseWorld: PhysicsWorld,
  launchX: number,
  velocity: Vec2,
): { sim: PhysicsWorld; scratched: boolean; remaining: number } {
  const sim = clonePhysicsWorld(baseWorld);
  prepareTurnStriker(sim, 'player', 'classic-kanche', undefined, launchX);
  launchStriker(sim, 'player-striker', velocity);

  let scratched = false;
  for (let step = 0; step < 200; step++) {
    const events = stepPhysicsSubstep(sim);
    for (const ev of events) {
      if (ev.type === 'scratch') {
        scratched = true;
      }
    }
    if (scratched || isWorldSettled(sim) || !sim.shotActive) {
      break;
    }
  }

  return {
    sim,
    scratched,
    remaining: getRemainingTargetCount(sim),
  };
}

function findVerifiedSolution(
  puzzle: DailyPuzzleSpec,
): { hintAngle: number; hintPower: number } | null {
  const initialWorld = createDailyWorld(puzzle, 'classic-kanche');
  const initialRemaining = getRemainingTargetCount(initialWorld);
  if (initialRemaining === 0) {
    return { hintAngle: -Math.PI / 2, hintPower: 0.85 };
  }

  let beam: SweepNode[] = [
    {
      world: initialWorld,
      firstAngle: -Math.PI / 2,
      firstPower: 0.9,
      remaining: initialRemaining,
    },
  ];

  for (let shotDepth = 0; shotDepth < puzzle.maxShots; shotDepth++) {
    const nextNodes: SweepNode[] = [];
    for (const node of beam) {
      const candidates = generateSweepShotsForWorld(node.world);
      for (const cand of candidates) {
        const res = simulateCandidateShot(node.world, cand.launchX, cand.velocity);
        if (res.scratched) continue;

        const firstAngle = shotDepth === 0 ? cand.angle : node.firstAngle;
        const firstPower = shotDepth === 0 ? cand.power : node.firstPower;

        if (res.remaining === 0) {
          return { hintAngle: firstAngle, hintPower: firstPower };
        }

        if (res.remaining < node.remaining) {
          nextNodes.push({
            world: res.sim,
            firstAngle,
            firstPower,
            remaining: res.remaining,
          });
        }
      }
    }

    if (nextNodes.length === 0) {
      return null;
    }

    nextNodes.sort((a, b) => a.remaining - b.remaining);
    beam = nextNodes.slice(0, 2);
  }

  return null;
}

const dailyCache = new Map<string, DailyPuzzleSpec>();

function cloneDailyPuzzle(puzzle: DailyPuzzleSpec): DailyPuzzleSpec {
  return {
    ...puzzle,
    board: {
      ...puzzle.board,
      targetPositions: puzzle.board.targetPositions.map((p) => ({ ...p })),
      obstacles: puzzle.board.obstacles.map((o) => ({
        ...o,
        pos: { ...o.pos },
        size: o.size ? { ...o.size } : undefined,
      })),
      foulGaps: puzzle.board.foulGaps.map((g) => ({
        ...g,
        pos: { ...g.pos },
        size: { ...g.size },
      })),
      targetRing: {
        center: { ...puzzle.board.targetRing.center },
        radius: puzzle.board.targetRing.radius,
      },
      launchArc: { ...puzzle.board.launchArc },
    },
  };
}

export function getDailyPuzzleByArchetype(
  archetypeIndex: number,
  dateKey: string = getLocalDateKey(),
): DailyPuzzleSpec {
  const idx =
    ((archetypeIndex % DAILY_ARCHETYPE_COUNT) + DAILY_ARCHETYPE_COUNT) %
    DAILY_ARCHETYPE_COUNT;
  const cacheKey = `${idx}|${dateKey}`;
  const cached = dailyCache.get(cacheKey);
  if (cached) {
    return cloneDailyPuzzle(cached);
  }

  const blueprint = DAILY_ARCHETYPES[idx];
  const puzzleNumber = getPuzzleNumberFromDateKey(dateKey);

  // First try deterministically perturbed board; fall back to canonical layout if needed.
  for (const perturb of [true, false]) {
    const board = cloneBoardWithPerturbation(blueprint, dateKey, perturb);
    const puzzle: DailyPuzzleSpec = {
      dateKey,
      puzzleNumber,
      title: blueprint.title,
      subtitle: blueprint.subtitle,
      maxShots: blueprint.maxShots,
      board,
    };

    const solution = findVerifiedSolution(puzzle);
    if (solution) {
      puzzle.verifiedHintAngle = solution.hintAngle;
      puzzle.verifiedHintPower = solution.hintPower;
      dailyCache.set(cacheKey, cloneDailyPuzzle(puzzle));
      return puzzle;
    }
  }

  // Final deterministic safe fallback (open central ring) guaranteeing solvability
  const safeBoard = cloneBoardWithPerturbation(blueprint, dateKey, false);
  safeBoard.obstacles = createDailyPerimeterWalls(blueprint.id);
  safeBoard.foulGaps = [];
  const safePuzzle: DailyPuzzleSpec = {
    dateKey,
    puzzleNumber,
    title: blueprint.title,
    subtitle: blueprint.subtitle,
    maxShots: blueprint.maxShots,
    board: safeBoard,
  };
  const fallbackSolution = findVerifiedSolution(safePuzzle);
  safePuzzle.verifiedHintAngle = fallbackSolution?.hintAngle ?? -Math.PI / 2;
  safePuzzle.verifiedHintPower = fallbackSolution?.hintPower ?? 0.9;
  dailyCache.set(cacheKey, cloneDailyPuzzle(safePuzzle));
  return safePuzzle;
}

export function getDailyPuzzle(dateKey: string = getLocalDateKey()): DailyPuzzleSpec {
  const puzzleNumber = getPuzzleNumberFromDateKey(dateKey);
  const archetypeIdx = (puzzleNumber - 1) % DAILY_ARCHETYPE_COUNT;
  return getDailyPuzzleByArchetype(archetypeIdx, dateKey);
}

export interface DailyShareTextParams {
  dateKey: string;
  puzzleNumber: number;
  title: string;
  shotsUsed: number;
  maxShots: number;
  bankShots: number;
  maxCombo: number;
  streak: number;
  won: boolean;
  shotLog?: Array<'hit' | 'bank' | 'miss' | 'scratch'>;
}

export function buildDailyShareText(params: DailyShareTextParams): string {
  const safeShots = clamp(params.shotsUsed, 0, Math.max(1, params.maxShots));
  let grid = '';
  if (params.shotLog && params.shotLog.length > 0) {
    grid = params.shotLog
      .map((kind) => {
        if (kind === 'bank') return '🏦';
        if (kind === 'hit') return '🎯';
        if (kind === 'scratch') return '💦';
        return '⚪';
      })
      .join(' ');
  } else {
    const icons: string[] = [];
    for (let i = 0; i < safeShots; i++) {
      if (i === safeShots - 1 && params.won) {
        icons.push(params.bankShots > 0 ? '🏦' : '🎯');
      } else {
        icons.push('⚪');
      }
    }
    grid = icons.join(' ') || '⚪';
  }

  const outcomeLine = params.won
    ? `Cleared in ${safeShots}/${params.maxShots} shots`
    : `Out of shots (${safeShots}/${params.maxShots})`;

  const extras: string[] = [`Streak: ${params.streak}🔥`];
  if (params.bankShots > 0) {
    extras.push(`Banks: ${params.bankShots}`);
  }
  if (params.maxCombo >= 2) {
    extras.push(`Combo: x${params.maxCombo}`);
  }

  return [
    `GULLY LEGENDS #${params.puzzleNumber} (${params.dateKey})`,
    `"${params.title}"`,
    `${outcomeLine} | ${extras.join(' | ')}`,
    grid,
  ].join('\n');
}
