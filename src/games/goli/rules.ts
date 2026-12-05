import { clamp, dist, vec2 } from '../../engine/math';
import { createPhysicsWorld } from '../../engine/physics';
import type {
  BoardZones,
  MarbleBody,
  MarbleVisualStyle,
  PhysicsEvent,
  PhysicsWorld,
  StaticObstacle,
  Vec2,
} from '../../engine/types';
import { getStrikerById } from './strikers';
import type {
  DailyPuzzleSpec,
  EndlessRoundSpec,
  GoliBoardTemplate,
  RivalSpec,
  StrikerSpec,
} from './types';

export const TARGET_MARBLE_RADIUS = 10.5;
export const RAJA_MARBLE_RADIUS = 11.5;

const TARGET_VISUALS: MarbleVisualStyle[] = [
  {
    baseColor: '#48c774',
    secondaryColor: '#145a32',
    swirlColor: '#d9ffe6',
    sheenColor: '#fff9df',
    pattern: 'catseye',
  },
  {
    baseColor: '#f15b5b',
    secondaryColor: '#7a1924',
    swirlColor: '#ffd4c7',
    sheenColor: '#ffffff',
    pattern: 'swirl',
  },
  {
    baseColor: '#4fa3f7',
    secondaryColor: '#1a4380',
    swirlColor: '#d6f0ff',
    sheenColor: '#ffffff',
    pattern: 'soda',
  },
  {
    baseColor: '#f5b971',
    secondaryColor: '#8d4c17',
    swirlColor: '#fff3d6',
    sheenColor: '#ffffff',
    pattern: 'solid',
  },
];

export const RAJA_VISUAL: MarbleVisualStyle = {
  baseColor: '#ffd447',
  secondaryColor: '#9c5600',
  swirlColor: '#fff9cc',
  sheenColor: '#ffffff',
  pattern: 'gold',
};

function cloneObstacleList(obstacles: StaticObstacle[]): StaticObstacle[] {
  return obstacles.map((obs) => ({
    ...obs,
    pos: { x: obs.pos.x, y: obs.pos.y },
    size: obs.size ? { x: obs.size.x, y: obs.size.y } : undefined,
  }));
}

function cloneBoardZones(board: GoliBoardTemplate): BoardZones {
  return {
    targetRing: {
      center: { x: board.targetRing.center.x, y: board.targetRing.center.y },
      radius: board.targetRing.radius,
    },
    launchArc: {
      y: board.launchArc.y,
      minX: board.launchArc.minX,
      maxX: board.launchArc.maxX,
    },
    foulGaps: board.foulGaps.map((gap) => ({
      id: gap.id,
      pos: { x: gap.pos.x, y: gap.pos.y },
      size: { x: gap.size.x, y: gap.size.y },
      label: gap.label,
    })),
    heroForgiveness: {
      ringExitBonusPx: 2,
      hazardGracePx: 2,
    },
  };
}

function createTargetMarble(id: string, pos: Vec2, index: number): MarbleBody {
  const visual = TARGET_VISUALS[index % TARGET_VISUALS.length];
  return {
    id,
    kind: 'target',
    pos: { x: pos.x, y: pos.y },
    vel: { x: 0, y: 0 },
    radius: TARGET_MARBLE_RADIUS,
    mass: 1.0,
    restitution: 0.89,
    glide: 0.94,
    spinFactor: 0,
    rollAngle: (index * Math.PI) / 4,
    rollDist: 0,
    inTrench: false,
    removed: false,
    hitBankBeforeTarget: false,
    visual: { ...visual },
  };
}

function createStrikerMarble(
  id: string,
  kind: 'striker' | 'rivalStriker',
  spec: StrikerSpec,
  pos: Vec2,
  removed: boolean,
): MarbleBody {
  return {
    id,
    kind,
    pos: { x: pos.x, y: pos.y },
    vel: { x: 0, y: 0 },
    radius: spec.radius,
    mass: spec.mass,
    restitution: spec.restitution,
    glide: spec.glide,
    spinFactor: spec.spinFactor,
    rollAngle: -Math.PI / 2,
    rollDist: 0,
    inTrench: false,
    removed,
    hitBankBeforeTarget: false,
    visual: { ...spec.visual },
  };
}

export function getRivalStrikerSpec(rival: RivalSpec): StrikerSpec {
  const archetypeByOrder = [
    'classic-kanche',
    'tiger-eye',
    'heavy-glass',
    'neon-swirl',
    'soda-banta',
  ];
  const baseId = archetypeByOrder[Math.max(0, Math.min(4, rival.order - 1))];
  const base = getStrikerById(baseId);
  return {
    ...base,
    id: `rival-${rival.id}-striker`,
    name: `${rival.name}'s Striker`,
    visual: {
      baseColor: rival.avatarPalette.shirt,
      secondaryColor: '#2a1b2e',
      swirlColor: rival.avatarPalette.accent,
      sheenColor: '#fff9df',
      pattern: base.visual.pattern,
    },
  };
}

export function createRivalWorld(
  rival: RivalSpec,
  playerStrikerId: string,
): PhysicsWorld {
  const playerSpec = getStrikerById(playerStrikerId);
  const rivalSpec = getRivalStrikerSpec(rival);
  const arc = rival.board.launchArc;
  const centerX = (arc.minX + arc.maxX) * 0.5;

  const marbles: MarbleBody[] = [
    ...rival.board.targetPositions.map((p, idx) =>
      createTargetMarble(`target-${idx + 1}`, p, idx),
    ),
    createStrikerMarble(
      'player-striker',
      'striker',
      playerSpec,
      { x: centerX, y: arc.y },
      false,
    ),
    createStrikerMarble(
      'rival-striker',
      'rivalStriker',
      rivalSpec,
      { x: centerX, y: arc.y },
      true,
    ),
  ];

  return createPhysicsWorld({
    marbles,
    obstacles: cloneObstacleList(rival.board.obstacles),
    zones: cloneBoardZones(rival.board),
    activeStrikerId: 'player-striker',
  });
}

export function createDailyWorld(
  puzzle: DailyPuzzleSpec,
  playerStrikerId: string,
): PhysicsWorld {
  const playerSpec = getStrikerById(playerStrikerId);
  const arc = puzzle.board.launchArc;
  const centerX = (arc.minX + arc.maxX) * 0.5;

  const marbles: MarbleBody[] = [
    ...puzzle.board.targetPositions.map((p, idx) =>
      createTargetMarble(`target-${idx + 1}`, p, idx),
    ),
    createStrikerMarble(
      'player-striker',
      'striker',
      playerSpec,
      { x: centerX, y: arc.y },
      false,
    ),
  ];

  return createPhysicsWorld({
    marbles,
    obstacles: cloneObstacleList(puzzle.board.obstacles),
    zones: cloneBoardZones(puzzle.board),
    activeStrikerId: 'player-striker',
  });
}

export function createEndlessWorld(
  roundSpec: EndlessRoundSpec,
  playerStrikerId: string,
): PhysicsWorld {
  const playerSpec = getStrikerById(playerStrikerId);
  const arc = roundSpec.board.launchArc;
  const centerX = (arc.minX + arc.maxX) * 0.5;

  const marbles: MarbleBody[] = [
    ...roundSpec.board.targetPositions.map((p, idx) =>
      createTargetMarble(`target-${idx + 1}`, p, idx),
    ),
    createStrikerMarble(
      'player-striker',
      'striker',
      playerSpec,
      { x: centerX, y: arc.y },
      false,
    ),
  ];

  return createPhysicsWorld({
    marbles,
    obstacles: cloneObstacleList(roundSpec.board.obstacles),
    zones: cloneBoardZones(roundSpec.board),
    activeStrikerId: 'player-striker',
  });
}

function isSpotClear(
  world: PhysicsWorld,
  pos: Vec2,
  radius: number,
  ignoreId?: string,
): boolean {
  for (const m of world.marbles) {
    if (m.removed || m.id === ignoreId) continue;
    if (dist(pos, m.pos) < radius + m.radius + 3) {
      return false;
    }
  }
  for (const obs of world.obstacles) {
    if (obs.kind === 'trench') continue;
    if (obs.shape === 'circle') {
      const obsR = obs.radius ?? 14;
      if (dist(pos, obs.pos) < radius + obsR + 3) {
        return false;
      }
    } else {
      const size = obs.size ?? { x: 32, y: 16 };
      const halfDiag = Math.hypot(size.x * 0.5, size.y * 0.5);
      if (dist(pos, obs.pos) < radius + halfDiag + 2) {
        const angle = obs.angle ?? 0;
        const dx = pos.x - obs.pos.x;
        const dy = pos.y - obs.pos.y;
        const cos = Math.cos(-angle);
        const sin = Math.sin(-angle);
        const lx = dx * cos - dy * sin;
        const ly = dx * sin + dy * cos;
        if (
          Math.abs(lx) <= size.x * 0.5 + radius + 2 &&
          Math.abs(ly) <= size.y * 0.5 + radius + 2
        ) {
          return false;
        }
      }
    }
  }
  return true;
}

function findSafeSpotInRing(
  world: PhysicsWorld,
  radius: number,
  ignoreId?: string,
): Vec2 {
  const center = world.zones.targetRing.center;
  const maxOffset = Math.max(8, world.zones.targetRing.radius - radius - 14);
  if (isSpotClear(world, center, radius, ignoreId)) {
    return { x: center.x, y: center.y };
  }

  const rings = [18, 32, 46, 60, 72];
  for (const ringDist of rings) {
    if (ringDist > maxOffset) break;
    for (let k = 0; k < 12; k++) {
      const theta = (Math.PI * 2 * k) / 12;
      const candidate = vec2(
        center.x + Math.cos(theta) * ringDist,
        center.y + Math.sin(theta) * ringDist,
      );
      if (isSpotClear(world, candidate, radius, ignoreId)) {
        return candidate;
      }
    }
  }
  return { x: center.x, y: center.y };
}

function findSafeLaunchX(
  world: PhysicsWorld,
  preferredX: number,
  radius: number,
  ignoreId: string,
): number {
  const arc = world.zones.launchArc;
  const clamped = clamp(preferredX, arc.minX, arc.maxX);
  if (isSpotClear(world, { x: clamped, y: arc.y }, radius, ignoreId)) {
    return clamped;
  }
  for (let offset = 16; offset <= arc.maxX - arc.minX; offset += 16) {
    const right = clamp(clamped + offset, arc.minX, arc.maxX);
    if (isSpotClear(world, { x: right, y: arc.y }, radius, ignoreId)) {
      return right;
    }
    const left = clamp(clamped - offset, arc.minX, arc.maxX);
    if (isSpotClear(world, { x: left, y: arc.y }, radius, ignoreId)) {
      return left;
    }
  }
  return clamped;
}

export function syncPlayerStrikerSpec(
  world: PhysicsWorld,
  playerStrikerId: string,
): void {
  const striker = world.marbles.find((m) => m.id === 'player-striker');
  if (!striker) return;
  const spec = getStrikerById(playerStrikerId);
  striker.radius = spec.radius;
  striker.mass = spec.mass;
  striker.restitution = spec.restitution;
  striker.glide = spec.glide;
  striker.spinFactor = spec.spinFactor;
  striker.visual = { ...spec.visual };
}

export function prepareTurnStriker(
  world: PhysicsWorld,
  shooter: 'player' | 'ai',
  playerStrikerId: string,
  rival?: RivalSpec,
  launchX?: number,
  preserveSpot = false,
): void {
  const arc = world.zones.launchArc;
  const defaultX = (arc.minX + arc.maxX) * 0.5;
  const targetId = shooter === 'player' ? 'player-striker' : 'rival-striker';
  const otherId = shooter === 'player' ? 'rival-striker' : 'player-striker';

  if (shooter === 'player') {
    syncPlayerStrikerSpec(world, playerStrikerId);
  } else if (rival) {
    const rStriker = world.marbles.find((m) => m.id === 'rival-striker');
    if (rStriker) {
      const rSpec = getRivalStrikerSpec(rival);
      rStriker.radius = rSpec.radius;
      rStriker.mass = rSpec.mass;
      rStriker.restitution = rSpec.restitution;
      rStriker.glide = rSpec.glide;
      rStriker.spinFactor = rSpec.spinFactor;
      rStriker.visual = { ...rSpec.visual };
    }
  }

  const other = world.marbles.find((m) => m.id === otherId);
  if (other) {
    other.removed = true;
    other.vel = { x: 0, y: 0 };
    other.inTrench = false;
    other.hitBankBeforeTarget = false;
  }

  const active = world.marbles.find((m) => m.id === targetId);
  if (active) {
    const keepPos =
      preserveSpot &&
      !active.removed &&
      !active.inTrench &&
      active.pos.x >= 18 &&
      active.pos.x <= 342 &&
      active.pos.y >= 56 &&
      active.pos.y <= 584;
    if (!keepPos) {
      const safeX = findSafeLaunchX(
        world,
        launchX ?? defaultX,
        active.radius,
        targetId,
      );
      active.pos = { x: safeX, y: arc.y };
    }
    active.vel = { x: 0, y: 0 };
    active.removed = false;
    active.inTrench = false;
    active.hitBankBeforeTarget = false;
    active.rollAngle = -Math.PI / 2;
  }

  world.activeStrikerId = targetId;
  world.shotActive = false;
  world.elapsedShotTime = 0;
}

export function reSpotOneTarget(
  world: PhysicsWorld,
  preferredTargetId?: string,
): MarbleBody | null {
  const target =
    (preferredTargetId
      ? world.marbles.find(
          (m) => m.id === preferredTargetId && m.kind === 'target' && m.removed,
        )
      : undefined) ??
    world.marbles.find((m) => m.kind === 'target' && m.removed);

  if (!target) return null;

  const spot = findSafeSpotInRing(world, target.radius, target.id);
  target.pos = spot;
  target.vel = { x: 0, y: 0 };
  target.removed = false;
  target.inTrench = false;
  target.hitBankBeforeTarget = false;
  return target;
}

export function spawnRajaGoli(world: PhysicsWorld): MarbleBody {
  const existing = world.marbles.find(
    (m) => m.kind === 'raja' || m.id === 'raja-goli',
  );
  const spot = findSafeSpotInRing(world, RAJA_MARBLE_RADIUS, 'raja-goli');

  if (existing) {
    existing.pos = spot;
    existing.vel = { x: 0, y: 0 };
    existing.removed = false;
    existing.inTrench = false;
    existing.hitBankBeforeTarget = false;
    existing.visual = { ...RAJA_VISUAL };
    return existing;
  }

  const raja: MarbleBody = {
    id: 'raja-goli',
    kind: 'raja',
    pos: spot,
    vel: { x: 0, y: 0 },
    radius: RAJA_MARBLE_RADIUS,
    mass: 1.2,
    restitution: 0.92,
    glide: 0.955,
    spinFactor: 0,
    rollAngle: 0,
    rollDist: 0,
    inTrench: false,
    removed: false,
    hitBankBeforeTarget: false,
    visual: { ...RAJA_VISUAL },
  };
  world.marbles.push(raja);
  return raja;
}

export function getRemainingTargets(world: PhysicsWorld): MarbleBody[] {
  return world.marbles.filter(
    (m) => !m.removed && (m.kind === 'target' || m.kind === 'raja'),
  );
}

export function getRemainingTargetCount(world: PhysicsWorld): number {
  return getRemainingTargets(world).length;
}

export function computeMatchStars(params: {
  won: boolean;
  playerShots: number;
  parShots: number;
  playerScore?: number;
  aiScore?: number;
  scratches?: number;
}): number {
  if (!params.won) return 0;
  const scratches = params.scratches ?? 0;
  if (params.playerShots <= params.parShots && scratches === 0) {
    return 3;
  }
  if (params.playerShots <= params.parShots + 2) {
    return 2;
  }
  return 1;
}

export function computeCoinReward(params: {
  mode: 'rival' | 'daily';
  won: boolean;
  baseReward: number;
  stars: number;
  bankShots: number;
  maxCombo: number;
  streak?: number;
}): number {
  if (!params.won) {
    return params.mode === 'rival' ? 10 : 0;
  }
  if (params.mode === 'daily') {
    const streakBonus = Math.min(50, Math.max(0, (params.streak ?? 1) - 1) * 10);
    const trickBonus = Math.min(30, params.bankShots * 15);
    return params.baseReward + streakBonus + trickBonus;
  }
  const starBonus = params.stars * 10;
  const styleBonus =
    Math.min(30, params.bankShots * 10) +
    (params.maxCombo >= 2 ? params.maxCombo * 5 : 0);
  return params.baseReward + starBonus + styleBonus;
}

export interface TurnOutcomeInput {
  mode: 'rival' | 'daily' | 'endless';
  world: PhysicsWorld;
  shooter: 'player' | 'ai';
  events: PhysicsEvent[];
  playerScore: number;
  aiScore: number;
  isSuddenDeath: boolean;
  rival?: RivalSpec;
  dailyShotsLeft?: number;
}

export interface TurnOutcomeResult {
  playerScore: number;
  aiScore: number;
  pointsScoredByShooter: number;
  regularExitCount: number;
  rajaExitCount: number;
  bankShotCount: number;
  scratched: boolean;
  reSpottedCount: number;
  nextTurn: 'player' | 'ai';
  triggerSuddenDeath: boolean;
  rajaRespawnedForTie: boolean;
  isSuddenDeath: boolean;
  remainingTargets: number;
  winner: 'player' | 'ai' | null;
}

export function evaluateTurnOutcome(
  input: TurnOutcomeInput,
): TurnOutcomeResult {
  const { mode, world, shooter, events, rival } = input;
  let playerScore = input.playerScore;
  let aiScore = input.aiScore;
  let isSuddenDeath = input.isSuddenDeath;

  let scratched = false;
  const exitedRegularIds: string[] = [];
  let rajaExitCount = 0;
  let bankShotCount = 0;

  for (const ev of events) {
    if (ev.type === 'scratch') {
      scratched = true;
    } else if (ev.type === 'ring-exit') {
      if (ev.kind === 'raja') {
        rajaExitCount += 1;
      } else if (ev.kind === 'target') {
        exitedRegularIds.push(ev.marbleId);
      }
      if (ev.bankShot) {
        bankShotCount += 1;
      }
    }
  }

  const regularExitCount = exitedRegularIds.length;
  let reSpottedCount = 0;

  if (mode === 'endless') {
    if (scratched) {
      for (const id of exitedRegularIds) {
        if (reSpotOneTarget(world, id)) {
          reSpottedCount += 1;
        }
      }
      if (rajaExitCount > 0) {
        spawnRajaGoli(world);
        reSpottedCount += 1;
      }
      return {
        playerScore,
        aiScore,
        pointsScoredByShooter: 0,
        regularExitCount: 0,
        rajaExitCount: 0,
        bankShotCount: 0,
        scratched: true,
        reSpottedCount,
        nextTurn: 'player',
        triggerSuddenDeath: false,
        rajaRespawnedForTie: false,
        isSuddenDeath: false,
        remainingTargets: getRemainingTargetCount(world),
        winner: null,
      };
    }

    const pts = regularExitCount + rajaExitCount * 2;
    playerScore += pts;
    const remainingTargets = getRemainingTargetCount(world);
    return {
      playerScore,
      aiScore,
      pointsScoredByShooter: pts,
      regularExitCount,
      rajaExitCount,
      bankShotCount,
      scratched: false,
      reSpottedCount: 0,
      nextTurn: 'player',
      triggerSuddenDeath: false,
      rajaRespawnedForTie: false,
      isSuddenDeath: false,
      remainingTargets,
      winner: remainingTargets === 0 ? 'player' : null,
    };
  }

  if (mode === 'daily') {
    if (scratched) {
      for (const id of exitedRegularIds) {
        if (reSpotOneTarget(world, id)) {
          reSpottedCount += 1;
        }
      }
      if (rajaExitCount > 0) {
        spawnRajaGoli(world);
        reSpottedCount += 1;
      }
      const remainingTargets = getRemainingTargetCount(world);
      const shotsRemainingAfter = (input.dailyShotsLeft ?? 1) - 1;
      return {
        playerScore,
        aiScore,
        pointsScoredByShooter: 0,
        regularExitCount: 0,
        rajaExitCount: 0,
        bankShotCount: 0,
        scratched: true,
        reSpottedCount,
        nextTurn: 'player',
        triggerSuddenDeath: false,
        rajaRespawnedForTie: false,
        isSuddenDeath: false,
        remainingTargets,
        winner: shotsRemainingAfter <= 0 ? 'ai' : null,
      };
    }

    const pts = regularExitCount + rajaExitCount * 2;
    playerScore += pts;
    const remainingTargets = getRemainingTargetCount(world);
    const shotsRemainingAfter = (input.dailyShotsLeft ?? 1) - 1;
    let winner: 'player' | 'ai' | null = null;
    if (remainingTargets === 0) {
      winner = 'player';
    } else if (shotsRemainingAfter <= 0) {
      winner = 'ai';
    }

    return {
      playerScore,
      aiScore,
      pointsScoredByShooter: pts,
      regularExitCount,
      rajaExitCount,
      bankShotCount,
      scratched: false,
      reSpottedCount: 0,
      nextTurn: 'player',
      triggerSuddenDeath: false,
      rajaRespawnedForTie: false,
      isSuddenDeath: false,
      remainingTargets,
      winner,
    };
  }

  // Rival mode scoring & scratch rules
  let pointsScoredByShooter = 0;

  if (scratched) {
    // Targets exited on a fouled shot do not score and are returned to play.
    for (const id of exitedRegularIds) {
      if (reSpotOneTarget(world, id)) {
        reSpottedCount += 1;
      }
    }
    if (rajaExitCount > 0 && isSuddenDeath) {
      spawnRajaGoli(world);
      reSpottedCount += 1;
    }

    // Scratch penalty: re-spot 1 previously scored marble (if shooter has any).
    if (shooter === 'player' && playerScore > 0) {
      playerScore -= 1;
      if (!isSuddenDeath && reSpotOneTarget(world)) {
        reSpottedCount += 1;
      }
    } else if (shooter === 'ai' && aiScore > 0) {
      aiScore -= 1;
      if (!isSuddenDeath && reSpotOneTarget(world)) {
        reSpottedCount += 1;
      }
    }
  } else {
    pointsScoredByShooter = regularExitCount + rajaExitCount * 2;
    if (shooter === 'player') {
      playerScore += pointsScoredByShooter;
    } else {
      aiScore += pointsScoredByShooter;
    }
  }

  let remainingTargets = getRemainingTargetCount(world);
  let triggerSuddenDeath = false;
  let rajaRespawnedForTie = false;
  let winner: 'player' | 'ai' | null = null;
  let nextTurn: 'player' | 'ai' = shooter === 'player' ? 'ai' : 'player';

  if (!isSuddenDeath) {
    if (remainingTargets === 0) {
      const forceRaja = Boolean(rival?.forceRajaShowdown);
      const scoreDiff = Math.abs(playerScore - aiScore);
      const isCleanSweep = !forceRaja && scoreDiff > 2;

      if (isCleanSweep) {
        winner = playerScore > aiScore ? 'player' : 'ai';
      } else {
        spawnRajaGoli(world);
        isSuddenDeath = true;
        triggerSuddenDeath = true;
        remainingTargets = getRemainingTargetCount(world);
        nextTurn = shooter === 'player' ? 'ai' : 'player';
      }
    } else if (!scratched && pointsScoredByShooter > 0) {
      // Regular play: clean score keeps turn (allows 4-0 clean sweeps!).
      nextTurn = shooter;
    }
  } else {
    // Sudden Death: strict 1-shot-per-turn pressure until Golden Raja decides winner.
    if (remainingTargets === 0) {
      if (playerScore !== aiScore) {
        winner = playerScore > aiScore ? 'player' : 'ai';
      } else {
        spawnRajaGoli(world);
        rajaRespawnedForTie = true;
        remainingTargets = getRemainingTargetCount(world);
        nextTurn = shooter === 'player' ? 'ai' : 'player';
      }
    } else {
      nextTurn = shooter === 'player' ? 'ai' : 'player';
    }
  }

  return {
    playerScore,
    aiScore,
    pointsScoredByShooter,
    regularExitCount: scratched ? 0 : regularExitCount,
    rajaExitCount: scratched ? 0 : rajaExitCount,
    bankShotCount: scratched ? 0 : bankShotCount,
    scratched,
    reSpottedCount,
    nextTurn,
    triggerSuddenDeath,
    rajaRespawnedForTie,
    isSuddenDeath,
    remainingTargets,
    winner,
  };
}
