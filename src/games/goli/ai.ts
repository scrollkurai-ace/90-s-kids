import {
  add,
  clamp,
  dist,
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
import type { MarbleBody, PhysicsWorld, Vec2 } from '../../engine/types';
import { MAX_SHOT_SPEED } from '../../engine/types';
import type { RivalSpec } from './types';

export interface RivalShotChoice {
  velocity: Vec2;
  targetPreview: Vec2;
}

interface CandidateShot {
  velocity: Vec2;
  targetPreview: Vec2;
}

function rotateVec(v: Vec2, radians: number): Vec2 {
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  return {
    x: v.x * c - v.y * s,
    y: v.x * s + v.y * c,
  };
}

function buildCandidates(
  world: PhysicsWorld,
  striker: MarbleBody,
  targets: MarbleBody[],
  rival: RivalSpec,
): CandidateShot[] {
  const candidates: CandidateShot[] = [];
  const ringCenter = world.zones.targetRing.center;
  const maxCandidates = Math.max(12, rival.aiProfile.candidateCount);

  // Prioritize Raja first, then targets closer to the ring boundary
  const sortedTargets = [...targets].sort((a, b) => {
    if (a.kind === 'raja' && b.kind !== 'raja') return -1;
    if (b.kind === 'raja' && a.kind !== 'raja') return 1;
    return dist(b.pos, ringCenter) - dist(a.pos, ringCenter);
  });

  // 1. Direct & slight cut shots against targets
  for (const target of sortedTargets) {
    const toTarget = sub(target.pos, striker.pos);
    const dir = normalize(toTarget);
    const outDir = normalize(sub(target.pos, ringCenter));
    // Ghost-ball aim slightly behind target away from ring center
    const ghostPos = sub(target.pos, scale(outDir, target.radius * 0.7));
    const ghostDir = normalize(sub(ghostPos, striker.pos));

    candidates.push({
      velocity: scale(dir, 820),
      targetPreview: target.pos,
    });
    candidates.push({
      velocity: scale(ghostDir, 760),
      targetPreview: ghostPos,
    });
    candidates.push({
      velocity: scale(rotateVec(dir, 0.055), 720),
      targetPreview: target.pos,
    });
    candidates.push({
      velocity: scale(rotateVec(dir, -0.055), 720),
      targetPreview: target.pos,
    });
  }

  // 2. Cluster break shot through target centroid
  if (targets.length >= 2) {
    let sx = 0;
    let sy = 0;
    for (const t of targets) {
      sx += t.pos.x;
      sy += t.pos.y;
    }
    const centroid = vec2(sx / targets.length, sy / targets.length);
    const cDir = normalize(sub(centroid, striker.pos));
    candidates.push({
      velocity: scale(cDir, MAX_SHOT_SPEED),
      targetPreview: centroid,
    });
  }

  // 3. Wall bank shots (mirror primary target across left/right/top compound walls)
  const primary = sortedTargets[0];
  if (primary) {
    const leftWallX = 10 + striker.radius;
    const rightWallX = 350 - striker.radius;
    const topWallY = 48 + striker.radius;

    const mirroredLeft = vec2(2 * leftWallX - primary.pos.x, primary.pos.y);
    const mirroredRight = vec2(2 * rightWallX - primary.pos.x, primary.pos.y);
    const mirroredTop = vec2(primary.pos.x, 2 * topWallY - primary.pos.y);

    for (const mPos of [mirroredLeft, mirroredRight, mirroredTop]) {
      const bDir = normalize(sub(mPos, striker.pos));
      const previewLen = Math.min(260, dist(striker.pos, mPos) * 0.55);
      candidates.push({
        velocity: scale(bDir, 850),
        targetPreview: add(striker.pos, scale(bDir, previewLen)),
      });
    }

    // 4. Obstacle (brick/curb/bottlecap) deflection candidates
    for (const obs of world.obstacles) {
      if (obs.kind !== 'brick' && obs.kind !== 'curb' && obs.kind !== 'bottlecap') {
        continue;
      }
      if (obs.pos.y > striker.pos.y - 28) continue;
      const toObs = normalize(sub(obs.pos, striker.pos));
      for (const offset of [0, -0.08, 0.08]) {
        const d = rotateVec(toObs, offset);
        candidates.push({
          velocity: scale(d, 830),
          targetPreview: obs.pos,
        });
      }
    }
  }

  // 5. Fan sweep fallback if more candidates are desired
  let sweepIdx = 0;
  const sweepAngles = [-2.25, -2.0, -1.75, -1.57, -1.38, -1.14, -0.89];
  while (candidates.length < maxCandidates && sweepIdx < sweepAngles.length) {
    const a = sweepAngles[sweepIdx++];
    const d = vec2(Math.cos(a), Math.sin(a));
    candidates.push({
      velocity: scale(d, 800),
      targetPreview: add(striker.pos, scale(d, 220)),
    });
  }

  return candidates.slice(0, maxCandidates);
}

function evaluateRollout(
  world: PhysicsWorld,
  strikerId: string,
  candidate: CandidateShot,
  rival: RivalSpec,
): number {
  const sim = clonePhysicsWorld(world);
  const ringCenter = sim.zones.targetRing.center;
  const initialDistSum = sim.marbles
    .filter((m) => !m.removed && (m.kind === 'target' || m.kind === 'raja'))
    .reduce((acc, m) => acc + dist(m.pos, ringCenter), 0);

  launchStriker(sim, strikerId, candidate.velocity);

  let score = 0;
  let hitAnyTarget = false;
  let scratched = false;

  const maxSteps = 260;
  for (let step = 0; step < maxSteps; step++) {
    const events = stepPhysicsSubstep(sim);
    for (const ev of events) {
      if (ev.type === 'ring-exit') {
        score += ev.kind === 'raja' ? 46 : 25;
        if (ev.bankShot) {
          score += 7 * rival.aiProfile.bankPreference;
        }
      } else if (ev.type === 'scratch') {
        scratched = true;
        score -= 34;
      } else if (ev.type === 'marble-hit' && ev.isTargetHit) {
        hitAnyTarget = true;
      }
    }
    if (isWorldSettled(sim) || !sim.shotActive) {
      break;
    }
  }

  if (hitAnyTarget && !scratched) {
    score += 3;
  }

  const finalDistSum = sim.marbles
    .filter((m) => !m.removed && (m.kind === 'target' || m.kind === 'raja'))
    .reduce((acc, m) => acc + dist(m.pos, ringCenter), 0);
  const remainingInitialCount = sim.marbles.filter(
    (m) => !m.removed && (m.kind === 'target' || m.kind === 'raja'),
  ).length;
  // Reward pushing remaining targets outward toward the ring boundary
  if (remainingInitialCount > 0) {
    score += Math.max(-5, (finalDistSum - initialDistSum) * 0.08);
  }

  const simStriker = sim.marbles.find((m) => m.id === strikerId);
  if (simStriker && !simStriker.removed && simStriker.inTrench) {
    score -= 6;
  }

  return score;
}

export function chooseRivalShot(
  world: PhysicsWorld,
  strikerId: string,
  rival: RivalSpec,
  rng: () => number,
): RivalShotChoice {
  const striker = world.marbles.find((m) => m.id === strikerId && !m.removed);
  const targets = world.marbles.filter(
    (m) => !m.removed && (m.kind === 'target' || m.kind === 'raja'),
  );

  if (!striker || targets.length === 0) {
    const fallbackTarget = world.zones.targetRing.center;
    return {
      velocity: vec2(0, -480),
      targetPreview: { x: fallbackTarget.x, y: fallbackTarget.y },
    };
  }

  const candidates = buildCandidates(world, striker, targets, rival);
  let best = candidates[0];
  let bestScore = -Infinity;

  for (const cand of candidates) {
    const s = evaluateRollout(world, strikerId, cand, rival);
    if (s > bestScore) {
      bestScore = s;
      best = cand;
    }
  }

  // Apply rival imprecision using injected deterministic PRNG
  const angleNoise = (rng() + rng() - 1) * rival.aiProfile.aimJitterRad;
  const powerNoise =
    1 + (rng() + rng() - 1) * rival.aiProfile.powerJitter;

  const rotated = rotateVec(best.velocity, angleNoise);
  const rawSpeed = Math.hypot(rotated.x, rotated.y) * powerNoise;
  const clampedSpeed = clamp(rawSpeed, 260, MAX_SHOT_SPEED);
  const finalDir = normalize(rotated);
  const finalVel = scale(finalDir, clampedSpeed);

  const previewDist = clamp(
    dist(striker.pos, best.targetPreview),
    90,
    300,
  );
  const targetPreview = add(striker.pos, scale(finalDir, previewDist));

  return {
    velocity: finalVel,
    targetPreview,
  };
}
