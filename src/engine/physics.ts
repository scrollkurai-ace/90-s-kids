import {
  add,
  clamp,
  dist,
  dot,
  len,
  lenSq,
  pointInOrientedRect,
  scale,
  sub,
} from './math';
import type {
  AimState,
  BoardZones,
  MarbleBody,
  ObstacleKind,
  PhysicsEvent,
  PhysicsWorld,
  StaticObstacle,
  Vec2,
} from './types';
import { FIXED_DT, MAX_SHOT_SPEED } from './types';

export interface CreatePhysicsWorldOptions {
  marbles?: MarbleBody[];
  obstacles?: StaticObstacle[];
  zones?: BoardZones;
  activeStrikerId?: string | null;
}

export type TrajectoryPreview = Pick<
  AimState,
  'previewPoints' | 'impactPoint' | 'impactNormal' | 'firstHitKind'
>;

interface ShotTrackerState {
  strikerHitTarget: boolean;
}

interface FirstImpactCapture {
  impactPoint: Vec2;
  impactNormal: Vec2;
  firstHitKind: 'marble' | 'obstacle';
  strikerCenterAtImpact: Vec2;
}

const DEFAULT_ZONES: BoardZones = {
  targetRing: {
    center: { x: 180, y: 260 },
    radius: 98,
  },
  launchArc: {
    y: 515,
    minX: 54,
    maxX: 306,
  },
  foulGaps: [],
};

const BANK_OBSTACLE_KINDS = new Set<ObstacleKind>([
  'wall',
  'brick',
  'curb',
  'bottlecap',
]);

const FALLBACK_MIN_X = 10;
const FALLBACK_MAX_X = 350;
const FALLBACK_MIN_Y = 48;
const FALLBACK_MAX_Y = 592;
const STOP_SPEED_THRESHOLD = 8;
const FAST_SETTLE_SPEED = 45;
export const MAX_SHOT_TIMER_SEC = 5.5;
const HARD_SETTLE_TIMER_SEC = 6.0;
const BASE_DRAG_RATE = 1.05;
const BASE_COULOMB_DECEL = 38;
const TRENCH_DRAG_MULTIPLIER = 4.6;
const TRENCH_COULOMB_MULTIPLIER = 4.2;
const SPIN_CURVE_RATE = 1.15;
const MAX_MICROSTEP_DISP = 2.0;
const MAX_MICROSTEPS = 8;
const SUBSTEPS_PER_PREVIEW_STEP = 2;

const worldShotTrackers = new WeakMap<PhysicsWorld, ShotTrackerState>();

function getOrCreateShotTracker(world: PhysicsWorld): ShotTrackerState {
  let tracker = worldShotTrackers.get(world);
  if (!tracker) {
    tracker = { strikerHitTarget: false };
    worldShotTrackers.set(world, tracker);
  }
  return tracker;
}

function cloneMarble(m: MarbleBody): MarbleBody {
  return {
    id: m.id,
    kind: m.kind,
    pos: { x: m.pos.x, y: m.pos.y },
    vel: { x: m.vel.x, y: m.vel.y },
    radius: m.radius,
    mass: m.mass,
    restitution: m.restitution,
    glide: m.glide,
    spinFactor: m.spinFactor,
    rollAngle: m.rollAngle,
    rollDist: m.rollDist,
    inTrench: m.inTrench,
    removed: m.removed,
    hitBankBeforeTarget: m.hitBankBeforeTarget,
    visual: {
      baseColor: m.visual.baseColor,
      secondaryColor: m.visual.secondaryColor,
      swirlColor: m.visual.swirlColor,
      sheenColor: m.visual.sheenColor,
      pattern: m.visual.pattern,
    },
  };
}

function cloneObstacle(obs: StaticObstacle): StaticObstacle {
  return {
    id: obs.id,
    kind: obs.kind,
    shape: obs.shape,
    pos: { x: obs.pos.x, y: obs.pos.y },
    size: obs.size ? { x: obs.size.x, y: obs.size.y } : undefined,
    angle: obs.angle,
    radius: obs.radius,
    restitution: obs.restitution,
    color: obs.color,
  };
}

function cloneZones(zones: BoardZones): BoardZones {
  return {
    targetRing: {
      center: { x: zones.targetRing.center.x, y: zones.targetRing.center.y },
      radius: zones.targetRing.radius,
    },
    launchArc: {
      y: zones.launchArc.y,
      minX: zones.launchArc.minX,
      maxX: zones.launchArc.maxX,
    },
    foulGaps: zones.foulGaps.map((gap) => ({
      id: gap.id,
      pos: { x: gap.pos.x, y: gap.pos.y },
      size: { x: gap.size.x, y: gap.size.y },
      label: gap.label,
    })),
    heroForgiveness: zones.heroForgiveness
      ? {
          ringExitBonusPx: zones.heroForgiveness.ringExitBonusPx,
          hazardGracePx: zones.heroForgiveness.hazardGracePx,
        }
      : undefined,
  };
}

export function createPhysicsWorld(
  options: CreatePhysicsWorldOptions = {},
): PhysicsWorld {
  const zones = options.zones ? cloneZones(options.zones) : cloneZones(DEFAULT_ZONES);
  const world: PhysicsWorld = {
    marbles: (options.marbles ?? []).map(cloneMarble),
    obstacles: (options.obstacles ?? []).map(cloneObstacle),
    zones,
    activeStrikerId: options.activeStrikerId ?? null,
    shotActive: false,
    elapsedShotTime: 0,
  };
  worldShotTrackers.set(world, { strikerHitTarget: false });
  return world;
}

export function clonePhysicsWorld(world: PhysicsWorld): PhysicsWorld {
  const cloned: PhysicsWorld = {
    marbles: world.marbles.map(cloneMarble),
    obstacles: world.obstacles.map(cloneObstacle),
    zones: cloneZones(world.zones),
    activeStrikerId: world.activeStrikerId,
    shotActive: world.shotActive,
    elapsedShotTime: world.elapsedShotTime,
  };
  const tracker = worldShotTrackers.get(world);
  worldShotTrackers.set(
    cloned,
    tracker ? { strikerHitTarget: tracker.strikerHitTarget } : { strikerHitTarget: false },
  );
  return cloned;
}

export function launchStriker(
  world: PhysicsWorld,
  strikerId: string,
  velocity: Vec2,
): void {
  const striker = world.marbles.find((m) => m.id === strikerId && !m.removed);
  if (!striker) return;

  const vx = Number.isFinite(velocity.x) ? velocity.x : 0;
  const vy = Number.isFinite(velocity.y) ? velocity.y : 0;
  const speed = Math.hypot(vx, vy);

  if (speed > MAX_SHOT_SPEED && speed > 1e-9) {
    const scaleFactor = MAX_SHOT_SPEED / speed;
    striker.vel = { x: vx * scaleFactor, y: vy * scaleFactor };
  } else {
    striker.vel = { x: vx, y: vy };
  }

  for (const marble of world.marbles) {
    marble.hitBankBeforeTarget = false;
  }

  world.activeStrikerId = strikerId;
  world.shotActive = true;
  world.elapsedShotTime = 0;
  worldShotTrackers.set(world, { strikerHitTarget: false });
}

export function isWorldSettled(world: PhysicsWorld): boolean {
  for (const marble of world.marbles) {
    if (marble.removed) continue;
    if (lenSq(marble.vel) > 1e-6) {
      return false;
    }
  }
  return true;
}

function isPointInsideTrench(pos: Vec2, trench: StaticObstacle): boolean {
  if (trench.shape === 'circle') {
    const r = trench.radius ?? 20;
    return dist(pos, trench.pos) <= r;
  }
  const size = trench.size ?? { x: 40, y: 18 };
  return pointInOrientedRect(pos, trench.pos, size, trench.angle ?? 0);
}

function isPointInsideTrenchCore(
  pos: Vec2,
  trench: StaticObstacle,
  gracePx = 0,
): boolean {
  if (trench.shape === 'circle') {
    const coreRadius = Math.max(2, (trench.radius ?? 20) * 0.55 - gracePx);
    return dist(pos, trench.pos) <= coreRadius;
  }
  const size = trench.size ?? { x: 40, y: 18 };
  const coreSize: Vec2 = {
    x: Math.min(size.x, Math.max(2, size.x * 0.65 - gracePx * 2)),
    y: Math.min(size.y, Math.max(2, size.y * 0.55 - gracePx * 2)),
  };
  return pointInOrientedRect(pos, trench.pos, coreSize, trench.angle ?? 0);
}

function updateInTrenchFlags(world: PhysicsWorld): void {
  for (const marble of world.marbles) {
    if (marble.removed) {
      marble.inTrench = false;
      continue;
    }
    let inside = false;
    for (const obs of world.obstacles) {
      if (obs.kind !== 'trench') continue;
      if (isPointInsideTrench(marble.pos, obs)) {
        inside = true;
        break;
      }
    }
    marble.inTrench = inside;
  }
}

function capVelocitySpeed(vel: Vec2, maxSpeed: number): void {
  const spdSq = lenSq(vel);
  if (spdSq > maxSpeed * maxSpeed && spdSq > 1e-9) {
    const s = maxSpeed / Math.sqrt(spdSq);
    vel.x *= s;
    vel.y *= s;
  }
}

function applyMotionAndFriction(
  marble: MarbleBody,
  subDt: number,
  timerBraking: boolean,
): void {
  const speed = len(marble.vel);
  if (speed <= 1e-9) {
    marble.vel.x = 0;
    marble.vel.y = 0;
    return;
  }

  // Subtle perpendicular spin curve (energy-preserving velocity rotation)
  if (marble.spinFactor !== 0 && speed > STOP_SPEED_THRESHOLD && !timerBraking) {
    const dTheta = marble.spinFactor * SPIN_CURVE_RATE * subDt;
    const c = Math.cos(dTheta);
    const s = Math.sin(dTheta);
    const rx = marble.vel.x * c - marble.vel.y * s;
    const ry = marble.vel.x * s + marble.vel.y * c;
    marble.vel.x = rx;
    marble.vel.y = ry;
  }

  // Glide scaling: higher glide -> lower drag (glide in ~0.89..0.975 range)
  const clampedGlide = clamp(marble.glide || 0.94, 0.5, 2.0);
  const glideDragScale = 1 / Math.pow(clampedGlide, 6);
  const trenchDragMult = marble.inTrench ? TRENCH_DRAG_MULTIPLIER : 1;
  const trenchCoulombMult = marble.inTrench ? TRENCH_COULOMB_MULTIPLIER : 1;

  // Fast-settle progressive damping below 45 px/s so marbles stop crisply instead of crawling
  const lowSpeedT =
    speed < FAST_SETTLE_SPEED ? clamp((FAST_SETTLE_SPEED - speed) / FAST_SETTLE_SPEED, 0, 1) : 0;
  const lowSpeedViscousMult = 1 + lowSpeedT * 3.8;
  const lowSpeedCoulombMult = 1 + lowSpeedT * 2.6;

  const dragRate =
    BASE_DRAG_RATE * glideDragScale * trenchDragMult * lowSpeedViscousMult +
    (timerBraking ? 14 : 0);
  const viscousFactor = Math.exp(-dragRate * subDt);
  marble.vel.x *= viscousFactor;
  marble.vel.y *= viscousFactor;

  const postViscousSpeed = len(marble.vel);
  const coulombDecel =
    BASE_COULOMB_DECEL * glideDragScale * trenchCoulombMult * lowSpeedCoulombMult +
    (timerBraking ? 180 : 0);
  const newSpeed = postViscousSpeed - coulombDecel * subDt;

  if (newSpeed < STOP_SPEED_THRESHOLD) {
    marble.vel.x = 0;
    marble.vel.y = 0;
    return;
  }

  const ratio = newSpeed / postViscousSpeed;
  marble.vel.x *= ratio;
  marble.vel.y *= ratio;

  const stepDisp = newSpeed * subDt;
  marble.pos.x += marble.vel.x * subDt;
  marble.pos.y += marble.vel.y * subDt;
  marble.rollDist += stepDisp;
  marble.rollAngle = Math.atan2(marble.vel.y, marble.vel.x);
}

function clampMarbleToFallbackBounds(marble: MarbleBody): void {
  if (marble.pos.x < FALLBACK_MIN_X) {
    marble.pos.x = FALLBACK_MIN_X;
    if (marble.vel.x < 0) marble.vel.x = -marble.vel.x * 0.75;
  } else if (marble.pos.x > FALLBACK_MAX_X) {
    marble.pos.x = FALLBACK_MAX_X;
    if (marble.vel.x > 0) marble.vel.x = -marble.vel.x * 0.75;
  }

  if (marble.pos.y < FALLBACK_MIN_Y) {
    marble.pos.y = FALLBACK_MIN_Y;
    if (marble.vel.y < 0) marble.vel.y = -marble.vel.y * 0.75;
  } else if (marble.pos.y > FALLBACK_MAX_Y) {
    marble.pos.y = FALLBACK_MAX_Y;
    if (marble.vel.y > 0) marble.vel.y = -marble.vel.y * 0.75;
  }
}

interface ObstacleContact {
  normal: Vec2;
  penetration: number;
  point: Vec2;
}

function computeCircleObstacleContact(
  marble: MarbleBody,
  obs: StaticObstacle,
): ObstacleContact | null {
  if (obs.shape === 'circle') {
    const obsRadius = obs.radius ?? 14;
    const diff = sub(marble.pos, obs.pos);
    const rSum = marble.radius + obsRadius;
    const dSq = lenSq(diff);
    if (dSq >= rSum * rSum) return null;

    const d = Math.sqrt(dSq);
    const normal = d > 1e-9 ? scale(diff, 1 / d) : { x: 0, y: -1 };
    return {
      normal,
      penetration: rSum - d,
      point: add(obs.pos, scale(normal, obsRadius)),
    };
  }

  const size = obs.size ?? { x: 32, y: 16 };
  const angle = obs.angle ?? 0;
  const dx = marble.pos.x - obs.pos.x;
  const dy = marble.pos.y - obs.pos.y;
  const cosNeg = Math.cos(-angle);
  const sinNeg = Math.sin(-angle);
  const localX = dx * cosNeg - dy * sinNeg;
  const localY = dx * sinNeg + dy * cosNeg;

  const hx = size.x * 0.5;
  const hy = size.y * 0.5;
  const clampedX = clamp(localX, -hx, hx);
  const clampedY = clamp(localY, -hy, hy);

  const dlx = localX - clampedX;
  const dly = localY - clampedY;
  const distSq = dlx * dlx + dly * dly;

  if (distSq >= marble.radius * marble.radius) {
    return null;
  }

  let localNormal: Vec2;
  let penetration: number;

  if (distSq > 1e-12) {
    const d = Math.sqrt(distSq);
    localNormal = { x: dlx / d, y: dly / d };
    penetration = marble.radius - d;
  } else {
    const overlapX = hx - Math.abs(localX);
    const overlapY = hy - Math.abs(localY);
    if (overlapX < overlapY) {
      localNormal = { x: localX >= 0 ? 1 : -1, y: 0 };
      penetration = overlapX + marble.radius;
    } else {
      localNormal = { x: 0, y: localY >= 0 ? 1 : -1 };
      penetration = overlapY + marble.radius;
    }
  }

  const cosPos = Math.cos(angle);
  const sinPos = Math.sin(angle);
  const normal: Vec2 = {
    x: localNormal.x * cosPos - localNormal.y * sinPos,
    y: localNormal.x * sinPos + localNormal.y * cosPos,
  };
  const worldClosestOffset: Vec2 = {
    x: clampedX * cosPos - clampedY * sinPos,
    y: clampedX * sinPos + clampedY * cosPos,
  };

  return {
    normal,
    penetration,
    point: add(obs.pos, worldClosestOffset),
  };
}

function stepPhysicsSubstepInternal(
  world: PhysicsWorld,
  captureTracker?: {
    strikerId: string;
    firstImpact: FirstImpactCapture | null;
  },
): PhysicsEvent[] {
  const events: PhysicsEvent[] = [];
  const tracker = getOrCreateShotTracker(world);

  if (world.shotActive) {
    world.elapsedShotTime += FIXED_DT;
  }

  let maxSpeed = 0;
  for (const m of world.marbles) {
    if (m.removed) continue;
    const spd = len(m.vel);
    if (spd > maxSpeed) maxSpeed = spd;
  }

  const microSteps = clamp(
    Math.ceil((maxSpeed * FIXED_DT) / MAX_MICROSTEP_DISP),
    1,
    MAX_MICROSTEPS,
  );
  const subDt = FIXED_DT / microSteps;

  const emittedMarblePairs = new Set<string>();
  const emittedObstaclePairs = new Set<string>();
  const timerBraking = world.shotActive && world.elapsedShotTime >= MAX_SHOT_TIMER_SEC;
  const isHeroShot = world.activeStrikerId === 'player-striker';
  const heroRingBonus = isHeroShot ? (world.zones.heroForgiveness?.ringExitBonusPx ?? 0) : 0;
  const heroHazardGrace = isHeroShot ? (world.zones.heroForgiveness?.hazardGracePx ?? 0) : 0;

  for (let ms = 0; ms < microSteps; ms++) {
    updateInTrenchFlags(world);

    for (const marble of world.marbles) {
      if (marble.removed) continue;
      applyMotionAndFriction(marble, subDt, timerBraking);
    }

    // Check active striker scratches (foulGaps + trench core with hero grace buffer)
    if (world.activeStrikerId) {
      const striker = world.marbles.find(
        (m) => m.id === world.activeStrikerId && !m.removed,
      );
      if (striker) {
        let scratched = false;
        for (const gap of world.zones.foulGaps) {
          const effectiveSize =
            heroHazardGrace > 0
              ? {
                  x: Math.max(4, gap.size.x - heroHazardGrace * 2),
                  y: Math.max(4, gap.size.y - heroHazardGrace * 2),
                }
              : gap.size;
          if (pointInOrientedRect(striker.pos, gap.pos, effectiveSize, 0)) {
            striker.removed = true;
            striker.vel.x = 0;
            striker.vel.y = 0;
            events.push({
              type: 'scratch',
              marbleId: striker.id,
              reason: 'foul-gap',
              pos: { x: striker.pos.x, y: striker.pos.y },
            });
            scratched = true;
            break;
          }
        }

        if (!scratched) {
          for (const obs of world.obstacles) {
            if (obs.kind !== 'trench') continue;
            if (isPointInsideTrenchCore(striker.pos, obs, heroHazardGrace)) {
              striker.removed = true;
              striker.vel.x = 0;
              striker.vel.y = 0;
              events.push({
                type: 'scratch',
                marbleId: striker.id,
                reason: 'trench',
                pos: { x: striker.pos.x, y: striker.pos.y },
              });
              break;
            }
          }
        }
      }
    }

    // Circle-circle marble collisions
    const count = world.marbles.length;
    for (let i = 0; i < count; i++) {
      const a = world.marbles[i];
      if (a.removed) continue;

      for (let j = i + 1; j < count; j++) {
        const b = world.marbles[j];
        if (b.removed) continue;

        const diff = sub(b.pos, a.pos);
        const rSum = a.radius + b.radius;
        const dSq = lenSq(diff);
        if (dSq >= rSum * rSum) continue;

        const d = Math.sqrt(dSq);
        const n = d > 1e-9 ? scale(diff, 1 / d) : { x: 0, y: -1 };
        const penetration = rSum - d;

        const invMassA = 1 / Math.max(0.05, a.mass);
        const invMassB = 1 / Math.max(0.05, b.mass);
        const invMassSum = invMassA + invMassB;

        // Positional separation
        a.pos.x -= n.x * penetration * (invMassA / invMassSum);
        a.pos.y -= n.y * penetration * (invMassA / invMassSum);
        b.pos.x += n.x * penetration * (invMassB / invMassSum);
        b.pos.y += n.y * penetration * (invMassB / invMassSum);

        const relVel = sub(b.vel, a.vel);
        const velAlongNormal = dot(relVel, n);

        if (velAlongNormal < 0) {
          const restitution = clamp((a.restitution + b.restitution) * 0.5, 0.1, 0.99);
          const jImpulse = (-(1 + restitution) * velAlongNormal) / invMassSum;

          a.vel.x -= n.x * jImpulse * invMassA;
          a.vel.y -= n.y * jImpulse * invMassA;
          b.vel.x += n.x * jImpulse * invMassB;
          b.vel.y += n.y * jImpulse * invMassB;

          const impactSpeed = -velAlongNormal;
          const contactPoint = add(a.pos, scale(n, a.radius));

          if (
            world.activeStrikerId &&
            ((a.id === world.activeStrikerId &&
              (b.kind === 'target' || b.kind === 'raja')) ||
              (b.id === world.activeStrikerId &&
                (a.kind === 'target' || a.kind === 'raja')))
          ) {
            tracker.strikerHitTarget = true;
          }

          if (
            captureTracker &&
            !captureTracker.firstImpact &&
            (a.id === captureTracker.strikerId || b.id === captureTracker.strikerId)
          ) {
            const striker = a.id === captureTracker.strikerId ? a : b;
            const strikerNormal =
              a.id === captureTracker.strikerId ? scale(n, -1) : { x: n.x, y: n.y };
            captureTracker.firstImpact = {
              impactPoint: { x: contactPoint.x, y: contactPoint.y },
              impactNormal: strikerNormal,
              firstHitKind: 'marble',
              strikerCenterAtImpact: { x: striker.pos.x, y: striker.pos.y },
            };
          }

          const pairKey = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
          if (impactSpeed > 1 && !emittedMarblePairs.has(pairKey)) {
            emittedMarblePairs.add(pairKey);
            const isTargetHit =
              a.kind === 'target' ||
              a.kind === 'raja' ||
              b.kind === 'target' ||
              b.kind === 'raja';
            events.push({
              type: 'marble-hit',
              aId: a.id,
              bId: b.id,
              speed: impactSpeed,
              pos: contactPoint,
              isTargetHit,
            });
          }
        }
      }
    }

    // Static obstacle collisions (skip trenches, which are non-bouncing zones)
    for (const marble of world.marbles) {
      if (marble.removed) continue;

      for (const obs of world.obstacles) {
        if (obs.kind === 'trench') continue;
        const contact = computeCircleObstacleContact(marble, obs);
        if (!contact) continue;

        marble.pos.x += contact.normal.x * contact.penetration;
        marble.pos.y += contact.normal.y * contact.penetration;

        const vn = dot(marble.vel, contact.normal);
        if (vn < 0) {
          const maxRest = obs.kind === 'bottlecap' ? 1.05 : 0.99;
          const restitution = clamp(
            (marble.restitution + obs.restitution) * 0.5,
            0.1,
            maxRest,
          );
          const impulseScale = (1 + restitution) * vn;
          marble.vel.x -= contact.normal.x * impulseScale;
          marble.vel.y -= contact.normal.y * impulseScale;
          capVelocitySpeed(marble.vel, MAX_SHOT_SPEED);

          const impactSpeed = -vn;

          if (
            marble.id === world.activeStrikerId &&
            BANK_OBSTACLE_KINDS.has(obs.kind) &&
            !tracker.strikerHitTarget
          ) {
            marble.hitBankBeforeTarget = true;
          }

          if (
            captureTracker &&
            !captureTracker.firstImpact &&
            marble.id === captureTracker.strikerId
          ) {
            captureTracker.firstImpact = {
              impactPoint: { x: contact.point.x, y: contact.point.y },
              impactNormal: { x: contact.normal.x, y: contact.normal.y },
              firstHitKind: 'obstacle',
              strikerCenterAtImpact: { x: marble.pos.x, y: marble.pos.y },
            };
          }

          const obsPairKey = `${marble.id}|${obs.id}`;
          if (impactSpeed > 1 && !emittedObstaclePairs.has(obsPairKey)) {
            emittedObstaclePairs.add(obsPairKey);
            events.push({
              type: 'obstacle-hit',
              marbleId: marble.id,
              obstacleId: obs.id,
              obstacleKind: obs.kind,
              speed: impactSpeed,
              pos: contact.point,
            });
          }
        }
      }

      clampMarbleToFallbackBounds(marble);
    }

    // Target / Raja ring-exit check
    const activeStriker = world.activeStrikerId
      ? world.marbles.find((m) => m.id === world.activeStrikerId)
      : undefined;
    const isBankShot = Boolean(activeStriker?.hitBankBeforeTarget);
    const ringCenter = world.zones.targetRing.center;
    const ringRadius = world.zones.targetRing.radius;

    for (const marble of world.marbles) {
      if (marble.removed) continue;
      if (marble.kind !== 'target' && marble.kind !== 'raja') continue;

      const dFromCenter = dist(marble.pos, ringCenter);
      if (dFromCenter > ringRadius - heroRingBonus + marble.radius * 0.25) {
        marble.removed = true;
        const exitVel = { x: marble.vel.x, y: marble.vel.y };
        marble.vel.x = 0;
        marble.vel.y = 0;
        events.push({
          type: 'ring-exit',
          marbleId: marble.id,
          kind: marble.kind,
          pos: { x: marble.pos.x, y: marble.pos.y },
          vel: exitVel,
          bankShot: isBankShot,
        });
      }
    }
  }

  updateInTrenchFlags(world);

  if (world.shotActive && world.elapsedShotTime >= HARD_SETTLE_TIMER_SEC) {
    for (const marble of world.marbles) {
      marble.vel.x = 0;
      marble.vel.y = 0;
    }
  }

  if (world.shotActive && isWorldSettled(world)) {
    world.shotActive = false;
    events.push({ type: 'settled' });
  }

  return events;
}

export function stepPhysicsSubstep(world: PhysicsWorld): PhysicsEvent[] {
  return stepPhysicsSubstepInternal(world);
}

export function stepPhysics(
  world: PhysicsWorld,
  dt: number,
  state: { accumulator: number },
): PhysicsEvent[] {
  const safeDt = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
  state.accumulator += safeDt;

  const events: PhysicsEvent[] = [];
  let steps = 0;
  while (state.accumulator >= FIXED_DT - 1e-12 && steps < 24) {
    events.push(...stepPhysicsSubstepInternal(world));
    state.accumulator = Math.max(0, state.accumulator - FIXED_DT);
    steps++;
  }
  return events;
}

export function predictTrajectory(
  world: PhysicsWorld,
  strikerId: string,
  velocity: Vec2,
  maxSteps = 34,
): TrajectoryPreview {
  const sim = clonePhysicsWorld(world);
  const striker = sim.marbles.find((m) => m.id === strikerId && !m.removed);
  if (!striker) {
    return {
      previewPoints: [],
      impactPoint: null,
      impactNormal: null,
      firstHitKind: null,
    };
  }

  const previewPoints: Vec2[] = [{ x: striker.pos.x, y: striker.pos.y }];
  launchStriker(sim, strikerId, velocity);

  if (lenSq(striker.vel) <= 1e-6) {
    return {
      previewPoints,
      impactPoint: null,
      impactNormal: null,
      firstHitKind: null,
    };
  }

  const captureTracker: {
    strikerId: string;
    firstImpact: FirstImpactCapture | null;
  } = {
    strikerId,
    firstImpact: null,
  };

  for (let step = 0; step < maxSteps; step++) {
    for (let sub = 0; sub < SUBSTEPS_PER_PREVIEW_STEP; sub++) {
      stepPhysicsSubstepInternal(sim, captureTracker);
      if (captureTracker.firstImpact) {
        previewPoints.push({
          x: captureTracker.firstImpact.strikerCenterAtImpact.x,
          y: captureTracker.firstImpact.strikerCenterAtImpact.y,
        });
        return {
          previewPoints,
          impactPoint: captureTracker.firstImpact.impactPoint,
          impactNormal: captureTracker.firstImpact.impactNormal,
          firstHitKind: captureTracker.firstImpact.firstHitKind,
        };
      }
      if (striker.removed || lenSq(striker.vel) <= 1e-6) {
        const last = previewPoints[previewPoints.length - 1];
        if (!last || dist(last, striker.pos) > 0.5) {
          previewPoints.push({ x: striker.pos.x, y: striker.pos.y });
        }
        return {
          previewPoints,
          impactPoint: null,
          impactNormal: null,
          firstHitKind: null,
        };
      }
    }

    previewPoints.push({ x: striker.pos.x, y: striker.pos.y });
  }

  return {
    previewPoints,
    impactPoint: null,
    impactNormal: null,
    firstHitKind: null,
  };
}
