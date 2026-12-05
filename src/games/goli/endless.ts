import { clamp, createRng, dist, hashString, vec2 } from '../../engine/math';
import type { FoulGapZone, StaticObstacle, Vec2 } from '../../engine/types';
import { TARGET_MARBLE_RADIUS } from './rules';
import type { CourtyardStyle, EndlessRoundSpec, GoliBoardTemplate } from './types';

export const MAX_ENDLESS_HEARTS = 3;

const COURTYARD_CYCLE: CourtyardStyle[] = [
  'sunny-asphalt',
  'red-earth',
  'mango-shade',
  'drain-alley',
  'boss-compound',
];

const RING_CENTER = { x: 180, y: 260 };
const RING_RADIUS = 98;
const LAUNCH_ARC = { y: 515, minX: 54, maxX: 306 };

function createEndlessWalls(round: number, color = '#9c4630'): StaticObstacle[] {
  const prefix = `endless-r${round}`;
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

function overlapsTargetsOrObstacles(
  pos: Vec2,
  radius: number,
  targets: Vec2[],
  obstacles: StaticObstacle[],
): boolean {
  for (const t of targets) {
    if (dist(pos, t) < radius + TARGET_MARBLE_RADIUS + 14) {
      return true;
    }
  }
  for (const obs of obstacles) {
    if (obs.kind === 'wall') continue;
    const obsR = obs.shape === 'circle' ? (obs.radius ?? 14) : Math.max(obs.size?.x ?? 40, obs.size?.y ?? 18) * 0.5;
    if (dist(pos, obs.pos) < radius + obsR + 12) {
      return true;
    }
  }
  return false;
}

export function createEndlessRoundSpec(roundInput: number): EndlessRoundSpec {
  const round = Math.max(1, Math.round(roundInput));
  const rng = createRng(hashString(`endless:round:${round}`));
  const courtyardStyle = COURTYARD_CYCLE[(round - 1) % COURTYARD_CYCLE.length];

  const targetCount = round === 1 ? 3 : round <= 4 ? 4 : 5;
  const targetPositions: Vec2[] = [];

  for (let i = 0; i < targetCount; i++) {
    let placed: Vec2 | null = null;
    for (let attempt = 0; attempt < 40; attempt++) {
      const angle = (Math.PI * 2 * i) / targetCount + (rng() - 0.5) * 0.55;
      const radial = 18 + rng() * 52;
      const cand = vec2(
        Math.round(RING_CENTER.x + Math.cos(angle) * radial),
        Math.round(RING_CENTER.y + Math.sin(angle) * radial),
      );
      const tooClose = targetPositions.some(
        (existing) => dist(existing, cand) < TARGET_MARBLE_RADIUS * 2 + 6,
      );
      if (!tooClose && dist(cand, RING_CENTER) <= RING_RADIUS - TARGET_MARBLE_RADIUS - 8) {
        placed = cand;
        break;
      }
    }
    if (!placed) {
      const fallbackAngle = (Math.PI * 2 * i) / targetCount;
      placed = vec2(
        Math.round(RING_CENTER.x + Math.cos(fallbackAngle) * 34),
        Math.round(RING_CENTER.y + Math.sin(fallbackAngle) * 34),
      );
    }
    targetPositions.push(placed);
  }

  const obstacles: StaticObstacle[] = [...createEndlessWalls(round)];

  // Round 1+: starter pebbles outside ring
  const pebbleCount = round === 1 ? 1 : Math.min(2, 1 + Math.floor(round / 4));
  for (let p = 0; p < pebbleCount; p++) {
    const px = p === 0 ? 74 + Math.round(rng() * 34) : 252 + Math.round(rng() * 34);
    const py = 124 + Math.round(rng() * 40);
    const pos = vec2(px, py);
    if (!overlapsTargetsOrObstacles(pos, 12, targetPositions, obstacles)) {
      obstacles.push({
        id: `endless-r${round}-pebble-${p}`,
        kind: 'pebble',
        shape: 'circle',
        pos,
        radius: 10,
        restitution: 0.76,
      });
    }
  }

  // Round 2+: lively bottle caps (capped post-bounce inside physics.ts)
  if (round >= 2) {
    const capCount = Math.min(3, round - 1);
    const capZones: Vec2[] = [
      vec2(96 + Math.round(rng() * 30), 384 + Math.round(rng() * 20)),
      vec2(234 + Math.round(rng() * 30), 384 + Math.round(rng() * 20)),
      vec2(180 + Math.round((rng() - 0.5) * 44), 118 + Math.round(rng() * 14)),
    ];
    for (let c = 0; c < capCount; c++) {
      const pos = capZones[c % capZones.length];
      if (!overlapsTargetsOrObstacles(pos, 14, targetPositions, obstacles)) {
        obstacles.push({
          id: `endless-r${round}-cap-${c}`,
          kind: 'bottlecap',
          shape: 'circle',
          pos,
          radius: 13,
          restitution: 1.05,
        });
      }
    }
  }

  // Round 3+: bankable bricks / angled curbs
  if (round >= 3) {
    const brickCount = Math.min(2, Math.floor((round - 1) / 2));
    for (let b = 0; b < brickCount; b++) {
      const isCenter = b === 0 && round % 2 === 1;
      const pos = isCenter
        ? vec2(180 + Math.round((rng() - 0.5) * 32), 382)
        : vec2(b === 0 ? 58 : 302, 224 + Math.round(rng() * 44));
      const size = isCenter ? vec2(58, 16) : vec2(18, 62);
      const angle = isCenter ? (rng() - 0.5) * 0.25 : b === 0 ? 0.26 : -0.26;
      if (!overlapsTargetsOrObstacles(pos, 32, targetPositions, obstacles)) {
        obstacles.push({
          id: `endless-r${round}-brick-${b}`,
          kind: isCenter ? 'brick' : 'curb',
          shape: 'rect',
          pos,
          size,
          angle,
          restitution: 0.91,
        });
      }
    }
  }

  // Round 4+: flanking chalk trenches
  if (round >= 4) {
    const trenchCount = Math.min(2, Math.floor((round - 2) / 2));
    for (let t = 0; t < trenchCount; t++) {
      const pos = vec2(t === 0 ? 58 : 302, 322 + Math.round(rng() * 34));
      if (!overlapsTargetsOrObstacles(pos, 22, targetPositions, obstacles)) {
        obstacles.push({
          id: `endless-r${round}-trench-${t}`,
          kind: 'trench',
          shape: 'circle',
          pos,
          radius: 20,
          restitution: 0.4,
        });
      }
    }
  }

  // Round 6+: side foul drain gaps well clear of launchArc
  const foulGaps: FoulGapZone[] = [];
  if (round >= 6) {
    foulGaps.push(
      {
        id: `endless-r${round}-gap-l`,
        pos: { x: 34, y: 422 },
        size: { x: 24, y: 50 },
        label: 'NALI',
      },
      {
        id: `endless-r${round}-gap-r`,
        pos: { x: 326, y: 422 },
        size: { x: 24, y: 50 },
        label: 'NALI',
      },
    );
  }

  const board: GoliBoardTemplate = {
    id: `endless-round-${round}`,
    courtyardStyle,
    targetPositions,
    obstacles,
    foulGaps,
    targetRing: {
      center: { ...RING_CENTER },
      radius: RING_RADIUS,
    },
    launchArc: { ...LAUNCH_ARC },
  };

  const titles = [
    'Warm-Up Chowk',
    'Soda Cap Alley',
    'Brickyard Bounce',
    'Trench Edge Run',
    'Boss Compound Chaos',
  ];
  const title = `ROUND ${round}: ${titles[(round - 1) % titles.length]}`;

  return {
    round,
    title,
    board,
  };
}

export function computeEndlessRoundCoins(params: {
  roundCleared: number;
  bankShots: number;
  maxCombo: number;
}): number {
  const safeRound = clamp(Math.round(params.roundCleared), 1, 99);
  const bankBonus = Math.min(20, params.bankShots * 10);
  const comboBonus = params.maxCombo >= 2 ? Math.min(25, params.maxCombo * 5) : 0;
  return 20 + safeRound * 10 + bankBonus + comboBonus;
}

export function buildEndlessShareText(params: {
  streak: number;
  bestStreak: number;
  coinsEarned: number;
  bankShots: number;
  maxCombo: number;
}): string {
  const fireTrack =
    params.streak > 0 ? '🔥'.repeat(Math.min(8, params.streak)) : '⚪';
  return [
    `GULLY LEGENDS — ENDLESS GULLY STREAK`,
    `Streak: ${params.streak} Boards | Best: ${params.bestStreak} 🏆`,
    `Coins: +${params.coinsEarned}🪙 | Banks: ${params.bankShots} | Max Combo: x${Math.max(1, params.maxCombo)}`,
    fireTrack,
  ].join('\n');
}
