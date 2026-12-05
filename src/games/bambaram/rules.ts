import { clamp, dist, hashString, lerp, normalize, sub } from '../../engine/math';
import { FIXED_DT, type Vec2 } from '../../engine/types';
import {
  ARENA_CENTER,
  ARENA_RADIUS,
  BOOST_LIFETIME_SEC,
  BOOST_PICKUP_RADIUS,
  BOOST_RPM_AMOUNT,
  BOOST_SPAWN_INTERVAL_SEC,
  MAX_ACTIVE_BOOSTS,
  NAIL_BASH_BURST_SPEED,
  NAIL_BASH_COOLDOWN_SEC,
  NAIL_BASH_DURATION_SEC,
  NAIL_BASH_KNOCKBACK_BONUS,
  NAIL_BASH_RPM_COST,
  PLAYER_TOP_RADIUS,
  RIVAL_TOP_RADIUS,
  SWEET_SPOT_MAX,
  SWEET_SPOT_MIN,
  WOBBLE_RPM_THRESHOLD,
  type BambaramEvent,
  type BambaramSnapshot,
  type BambaramState,
  type LossReason,
  type SpinBoostPickup,
  type TopEntity,
  type TopPalette,
} from './types';

const PLAYER_PALETTE: TopPalette = {
  woodBase: '#9c522b',
  woodShade: '#693218',
  stripeColor: '#38b764',
  trimColor: '#ffe2a6',
  tipColor: '#d9e2ec',
};

const RIVAL_PALETTES: readonly TopPalette[] = [
  {
    woodBase: '#87422a',
    woodShade: '#572617',
    stripeColor: '#ff5a5f',
    trimColor: '#ffd966',
    tipColor: '#f5b971',
  },
  {
    woodBase: '#7c4c2f',
    woodShade: '#4f2e1b',
    stripeColor: '#4da6ff',
    trimColor: '#ffd966',
    tipColor: '#f5b971',
  },
  {
    woodBase: '#8f5829',
    woodShade: '#5e3616',
    stripeColor: '#c962d6',
    trimColor: '#ffd966',
    tipColor: '#f5b971',
  },
  {
    woodBase: '#6f4a32',
    woodShade: '#462c1c',
    stripeColor: '#f5b971',
    trimColor: '#fff3d6',
    tipColor: '#ffd966',
  },
];

const PLAYER_STEER_ACCEL = 720;
const PLAYER_MAX_SPEED = 290;
const PLAYER_TURBO_MAX_SPEED = 338;
const TOP_COAST_DRAG = 1.18;
const TURBO_DURATION_SEC = 5.0;
const WAVE_CLEAR_DURATION_SEC = 1.25;

export function nextStateRng(state: { rngState: number }): number {
  let x = state.rngState | 0;
  if (x === 0) x = 0x6d2b79f5;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  state.rngState = x;
  return (x >>> 0) / 4294967296;
}

export function computeWaveCoinReward(wave: number): number {
  const safeWave = Math.max(1, Math.round(wave));
  return 15 + safeWave * 10;
}

export function computeWhipTension(
  pullDist: number,
  maxPull: number,
  quickSwipeSpeed = 0,
): number {
  const safePull = Number.isFinite(pullDist) ? Math.max(0, pullDist) : 0;
  const safeMax = Number.isFinite(maxPull) ? Math.max(1, maxPull) : 1;
  const safeSpeed = Number.isFinite(quickSwipeSpeed) ? quickSwipeSpeed : 0;
  const base = clamp(safePull / safeMax, 0, 1);
  const swipeBonus =
    safeSpeed > 460 && base < SWEET_SPOT_MIN
      ? clamp((safeSpeed - 460) / 1450, 0, 0.24)
      : 0;
  return clamp(base + swipeBonus, 0, 1);
}

export interface WhipLaunchOutcome {
  tension: number;
  startingRpm: number;
  isTurbo: boolean;
  knockbackMultiplier: number;
}

export function computeWhipLaunchResult(tension: number): WhipLaunchOutcome {
  const t = clamp(Number.isFinite(tension) ? tension : 0, 0, 1);
  const isTurbo = t >= SWEET_SPOT_MIN && t <= SWEET_SPOT_MAX;

  if (isTurbo) {
    return {
      tension: t,
      startingRpm: 100,
      isTurbo: true,
      knockbackMultiplier: 1.38,
    };
  }

  if (t < SWEET_SPOT_MIN) {
    const ratio = t / SWEET_SPOT_MIN;
    const startingRpm = Math.round(lerp(70, 94, ratio));
    return {
      tension: t,
      startingRpm: clamp(startingRpm, 70, 99),
      isTurbo: false,
      knockbackMultiplier: 1.0,
    };
  }

  // Over-pulled past 96%: slight cord-slip penalty compared to sweet spot
  const overRatio = (t - SWEET_SPOT_MAX) / Math.max(0.01, 1 - SWEET_SPOT_MAX);
  const startingRpm = Math.round(lerp(93, 85, overRatio));
  return {
    tension: t,
    startingRpm: clamp(startingRpm, 70, 99),
    isTurbo: false,
    knockbackMultiplier: 1.05,
  };
}

function createPlayerTop(): TopEntity {
  return {
    id: 'player-top',
    isPlayer: true,
    pos: { x: ARENA_CENTER.x, y: ARENA_CENTER.y + ARENA_RADIUS - 32 },
    vel: { x: 0, y: 0 },
    radius: PLAYER_TOP_RADIUS,
    mass: 1.06,
    rpm: 0,
    maxRpm: 100,
    spinAngle: 0,
    wobblePhase: 0,
    isWobbling: false,
    isTurbo: false,
    turboBoostTimer: 0,
    removed: false,
    palette: PLAYER_PALETTE,
    trail: [],
    aiOrbitDir: 1,
    aiLungeCooldown: 0,
    aiWindupTimer: 0,
    aiLungeTimer: 0,
    aiLungeDir: { x: 0, y: -1 },
    hitFlashTimer: 0,
    bashTimer: 0,
    bashCooldown: 0,
    bashDir: { x: 0, y: -1 },
  };
}

export function getWaveRivalCount(wave: number): number {
  if (wave <= 1) return 2;
  if (wave <= 3) return 3;
  return 4;
}

export function spawnWaveRivals(
  wave: number,
  rngStateHolder: { rngState: number },
): TopEntity[] {
  const count = getWaveRivalCount(wave);
  const rivals: TopEntity[] = [];
  const orbitRadius = count === 2 ? 70 : 78;
  const baseMass = clamp(0.9 + (wave - 1) * 0.08, 0.9, 1.32);
  const baseRpm = clamp(82 + (wave - 1) * 4, 82, 98);

  // Place rivals along upper & side arcs well away from player's southern entry point
  const startAngle = -Math.PI / 2 - ((count - 1) * Math.PI) / (count + 0.6);
  const arcStep = count > 1 ? ((count - 1) * 2 * Math.PI) / ((count + 0.6) * (count - 1)) : 0;

  for (let i = 0; i < count; i++) {
    const jitter = (nextStateRng(rngStateHolder) - 0.5) * 0.2;
    const angle =
      count === 2
        ? (i === 0 ? -Math.PI * 0.72 : -Math.PI * 0.28) + jitter
        : startAngle + i * arcStep + jitter;
    const r = orbitRadius + (nextStateRng(rngStateHolder) - 0.5) * 14;
    const x = ARENA_CENTER.x + Math.cos(angle) * r;
    const y = ARENA_CENTER.y + Math.sin(angle) * r;
    const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;

    rivals.push({
      id: `rival-w${wave}-${i + 1}`,
      isPlayer: false,
      pos: { x, y },
      vel: {
        x: -Math.sin(angle) * dir * 48,
        y: Math.cos(angle) * dir * 48,
      },
      radius: RIVAL_TOP_RADIUS,
      mass: baseMass + (i === 0 && wave >= 3 ? 0.08 : 0),
      rpm: baseRpm,
      maxRpm: 100,
      spinAngle: nextStateRng(rngStateHolder) * Math.PI * 2,
      wobblePhase: nextStateRng(rngStateHolder) * Math.PI * 2,
      isWobbling: false,
      isTurbo: false,
      turboBoostTimer: 0,
      removed: false,
      palette: RIVAL_PALETTES[i % RIVAL_PALETTES.length],
      trail: [],
      aiOrbitDir: dir,
      aiLungeCooldown: 1.4 + i * 0.65 + nextStateRng(rngStateHolder) * 0.7,
      aiWindupTimer: 0,
      aiLungeTimer: 0,
      aiLungeDir: { x: 0, y: 1 },
      hitFlashTimer: 0,
      bashTimer: 0,
      bashCooldown: 0,
      bashDir: { x: 0, y: 1 },
    });
  }

  return rivals;
}

export function createBambaramState(seed = 'bambaram-v1'): BambaramState {
  const rngHolder = { rngState: hashString(seed) || 0x13579bdf };
  const player = createPlayerTop();
  const rivals = spawnWaveRivals(1, rngHolder);

  return {
    wave: 1,
    phase: 'whip-launch',
    koCount: 0,
    coinsEarned: 0,
    lastWaveCoins: 0,
    lossReason: null,
    player,
    rivals,
    pickups: [],
    elapsedWaveSec: 0,
    elapsedTotalSec: 0,
    boostSpawnTimer: 2.9,
    waveClearTimer: 0,
    hasSteeredOnce: false,
    hasWhipLaunchedOnce: false,
    trailTick: 0,
    nextPickupId: 1,
    rngState: rngHolder.rngState,
  };
}

export function launchPlayerTop(
  state: BambaramState,
  tension: number,
  aimDir: Vec2 = { x: 0, y: -1 },
): WhipLaunchOutcome {
  const outcome = computeWhipLaunchResult(tension);
  const safeAim = normalize(
    Math.hypot(aimDir.x, aimDir.y) > 0.01 ? aimDir : { x: 0, y: -1 },
  );

  // Bias launch smoothly upward into the chalk ring so no whip launch immediately exits
  const horizAim = clamp(safeAim.x, -0.78, 0.78);
  const entryDir = normalize({ x: horizAim, y: -Math.max(0.62, Math.abs(safeAim.y)) });

  state.player.removed = false;
  state.player.pos = {
    x: ARENA_CENTER.x + horizAim * 24,
    y: ARENA_CENTER.y + ARENA_RADIUS - 34,
  };
  const launchSpeed = outcome.isTurbo ? 235 : lerp(170, 215, outcome.tension);
  state.player.vel = {
    x: entryDir.x * launchSpeed,
    y: entryDir.y * launchSpeed,
  };
  state.player.rpm = outcome.startingRpm;
  state.player.isTurbo = outcome.isTurbo;
  state.player.turboBoostTimer = outcome.isTurbo ? TURBO_DURATION_SEC : 0;
  state.player.isWobbling = state.player.rpm < WOBBLE_RPM_THRESHOLD;
  state.player.trail = [];
  state.player.hitFlashTimer = 0;
  state.player.bashTimer = 0;
  state.player.bashCooldown = 0;
  state.player.bashDir = entryDir;

  state.phase = 'wave-active';
  state.elapsedWaveSec = 0;
  state.boostSpawnTimer = 2.8;
  state.trailTick = 0;
  state.hasWhipLaunchedOnce = true;

  return outcome;
}

export interface NailBashOutcome {
  triggered: boolean;
  dir: Vec2;
  events: BambaramEvent[];
}

export function triggerNailBash(
  state: BambaramState,
  targetPos?: Vec2 | null,
): NailBashOutcome {
  const player = state.player;
  if (
    state.phase !== 'wave-active' ||
    player.removed ||
    player.bashCooldown > 0 ||
    player.rpm <= NAIL_BASH_RPM_COST
  ) {
    return {
      triggered: false,
      dir: { x: player.bashDir.x, y: player.bashDir.y },
      events: [],
    };
  }

  let dir: Vec2 | null = null;
  if (targetPos && dist(targetPos, player.pos) > 4) {
    dir = normalize(sub(targetPos, player.pos));
  } else if (Math.hypot(player.vel.x, player.vel.y) > 20) {
    dir = normalize(player.vel);
  } else {
    let nearestDist = Infinity;
    for (let i = 0; i < state.rivals.length; i++) {
      const r = state.rivals[i];
      if (r.removed) continue;
      const d = dist(r.pos, player.pos);
      if (d < nearestDist && d > 4) {
        nearestDist = d;
        dir = normalize(sub(r.pos, player.pos));
      }
    }
  }

  const safeDir =
    dir && Math.hypot(dir.x, dir.y) > 0.01 ? dir : { x: 0, y: -1 };

  player.bashTimer = NAIL_BASH_DURATION_SEC;
  player.bashCooldown = NAIL_BASH_COOLDOWN_SEC;
  player.bashDir = { x: safeDir.x, y: safeDir.y };
  player.rpm = Math.max(0, player.rpm - NAIL_BASH_RPM_COST);
  player.isWobbling =
    player.rpm > 0 && player.rpm < WOBBLE_RPM_THRESHOLD;

  const lungeSpeed = player.isTurbo
    ? Math.round(NAIL_BASH_BURST_SPEED * 1.08)
    : NAIL_BASH_BURST_SPEED;
  player.vel.x = safeDir.x * lungeSpeed;
  player.vel.y = safeDir.y * lungeSpeed;

  const event: BambaramEvent = {
    type: 'nail-bash',
    pos: { x: player.pos.x, y: player.pos.y },
    dir: { x: safeDir.x, y: safeDir.y },
    rpmRemaining: player.rpm,
  };

  return {
    triggered: true,
    dir: safeDir,
    events: [event],
  };
}

export function spawnSpinBoostPickup(state: BambaramState): SpinBoostPickup {
  let chosenPos: Vec2 = { x: ARENA_CENTER.x, y: ARENA_CENTER.y };

  for (let attempt = 0; attempt < 8; attempt++) {
    const angle = nextStateRng(state) * Math.PI * 2;
    const radius = 28 + nextStateRng(state) * (ARENA_RADIUS - 62);
    const candidate = {
      x: ARENA_CENTER.x + Math.cos(angle) * radius,
      y: ARENA_CENTER.y + Math.sin(angle) * radius,
    };
    if (dist(candidate, state.player.pos) >= 42) {
      chosenPos = candidate;
      break;
    }
  }

  const pickup: SpinBoostPickup = {
    id: `boost-${state.nextPickupId++}`,
    pos: chosenPos,
    radius: BOOST_PICKUP_RADIUS,
    ageSec: 0,
    lifeSec: BOOST_LIFETIME_SEC,
    pulsePhase: nextStateRng(state) * Math.PI * 2,
  };
  state.pickups.push(pickup);
  return pickup;
}

export function advanceNextWave(state: BambaramState): void {
  state.wave += 1;
  state.phase = 'whip-launch';
  state.waveClearTimer = 0;
  state.elapsedWaveSec = 0;
  state.trailTick = 0;
  state.pickups = [];

  const freshPlayer = createPlayerTop();
  state.player = freshPlayer;
  state.rivals = spawnWaveRivals(state.wave, state);
}

function recordTrailPoint(top: TopEntity): void {
  if (top.removed || top.rpm <= 1) return;
  const last = top.trail[top.trail.length - 1];
  if (!last || dist(last, top.pos) >= 5.5) {
    top.trail.push({
      x: top.pos.x,
      y: top.pos.y,
      rpm: top.rpm,
      turbo: top.isTurbo && top.turboBoostTimer > 0,
    });
    if (top.trail.length > 14) {
      top.trail.shift();
    }
  }
}

function stepSingleTopKinematics(
  top: TopEntity,
  dt: number,
): void {
  if (top.removed) return;

  const spinRate = 6 + (top.rpm / 100) * 34;
  top.spinAngle = (top.spinAngle + spinRate * dt) % (Math.PI * 2);
  top.wobblePhase =
    (top.wobblePhase + (top.isWobbling ? 17 : 7) * dt) % (Math.PI * 2);

  if (top.hitFlashTimer > 0) {
    top.hitFlashTimer = Math.max(0, top.hitFlashTimer - dt);
  }
  if (top.bashTimer > 0) {
    top.bashTimer = Math.max(0, top.bashTimer - dt);
  }
  if (top.bashCooldown > 0) {
    top.bashCooldown = Math.max(0, top.bashCooldown - dt);
  }
  if (top.turboBoostTimer > 0) {
    top.turboBoostTimer = Math.max(0, top.turboBoostTimer - dt);
    if (top.turboBoostTimer <= 0) {
      top.isTurbo = false;
    }
  }

  top.pos.x += top.vel.x * dt;
  top.pos.y += top.vel.y * dt;
}

function stepRivalBehavior(
  rival: TopEntity,
  player: TopEntity,
  wave: number,
  dt: number,
): void {
  if (rival.removed) return;

  const toCenter = sub(ARENA_CENTER, rival.pos);
  const centerDist = Math.hypot(toCenter.x, toCenter.y);
  const centerDir = centerDist > 0.001 ? normalize(toCenter) : { x: 0, y: 1 };

  const waveFactor = clamp(1 + (wave - 1) * 0.14, 1, 1.75);
  const maxAiSpeed = 128 * waveFactor;

  if (rival.aiWindupTimer > 0) {
    rival.aiWindupTimer = Math.max(0, rival.aiWindupTimer - dt);
    // Slow briefly to telegraph lunge
    rival.vel.x *= Math.exp(-5.5 * dt);
    rival.vel.y *= Math.exp(-5.5 * dt);

    if (rival.aiWindupTimer <= 0) {
      rival.aiLungeTimer = 0.34;
      const toPlayer = sub(player.pos, rival.pos);
      rival.aiLungeDir =
        Math.hypot(toPlayer.x, toPlayer.y) > 1
          ? normalize(toPlayer)
          : centerDir;
      const lungeSpeed = 210 * waveFactor;
      rival.vel.x += rival.aiLungeDir.x * lungeSpeed;
      rival.vel.y += rival.aiLungeDir.y * lungeSpeed;
    }
    return;
  }

  if (rival.aiLungeTimer > 0) {
    rival.aiLungeTimer = Math.max(0, rival.aiLungeTimer - dt);
    // Gentle inward guard if lunge carries near lip
    if (centerDist > ARENA_RADIUS - 22) {
      rival.vel.x += centerDir.x * 260 * dt;
      rival.vel.y += centerDir.y * 260 * dt;
    }
    return;
  }

  // Normal orbit + gradual pursuit
  rival.aiLungeCooldown -= dt;
  const tangent = { x: -centerDir.y * rival.aiOrbitDir, y: centerDir.x * rival.aiOrbitDir };
  const targetOrbitR = 68;
  const radialPull = clamp((centerDist - targetOrbitR) / 40, -1, 1);

  const toPlayer = sub(player.pos, rival.pos);
  const playerDir =
    Math.hypot(toPlayer.x, toPlayer.y) > 1 ? normalize(toPlayer) : tangent;

  let steerX = tangent.x * 165 + centerDir.x * radialPull * 125 + playerDir.x * 85;
  let steerY = tangent.y * 165 + centerDir.y * radialPull * 125 + playerDir.y * 85;

  // Ring-edge awareness when not launched rapidly outward by a player clash
  const speed = Math.hypot(rival.vel.x, rival.vel.y);
  if (centerDist > ARENA_RADIUS - 28 && speed < 210) {
    steerX += centerDir.x * 250;
    steerY += centerDir.y * 250;
  }

  const steerLen = Math.hypot(steerX, steerY);
  if (steerLen > 0.001) {
    const accel = 225 * waveFactor;
    rival.vel.x += (steerX / steerLen) * accel * dt;
    rival.vel.y += (steerY / steerLen) * accel * dt;
  }

  // Mild damping so AI stays controlled below maxAiSpeed unless knocked by player
  if (speed > maxAiSpeed && speed < 195) {
    const damp = Math.exp(-3.0 * dt);
    rival.vel.x *= damp;
    rival.vel.y *= damp;
  } else {
    const drag = Math.exp(-0.9 * dt);
    rival.vel.x *= drag;
    rival.vel.y *= drag;
  }

  if (
    rival.aiLungeCooldown <= 0 &&
    centerDist < ARENA_RADIUS - 32 &&
    !player.removed
  ) {
    rival.aiWindupTimer = 0.42;
    rival.aiLungeCooldown = 2.0 + clamp(1.2 - wave * 0.14, 0.4, 1.2);
    const aim = sub(player.pos, rival.pos);
    rival.aiLungeDir = Math.hypot(aim.x, aim.y) > 1 ? normalize(aim) : centerDir;
  }
}

function stepPlayerSteering(
  player: TopEntity,
  steerTarget: Vec2 | null,
  dt: number,
  state: BambaramState,
): void {
  if (player.removed) return;

  if (steerTarget) {
    state.hasSteeredOnce = true;
    const toPtr = sub(steerTarget, player.pos);
    const d = Math.hypot(toPtr.x, toPtr.y);
    if (d > 3) {
      const dir = { x: toPtr.x / d, y: toPtr.y / d };
      const ramp = clamp(d / 34, 0.25, 1.0);
      // Slight gyroscopic precession perpendicular curve
      const precessionSign = 1;
      const perp = { x: -dir.y * precessionSign, y: dir.x * precessionSign };
      const rpmRatio = clamp(player.rpm / 100, 0.15, 1);
      const accel = PLAYER_STEER_ACCEL * ramp * (player.isTurbo ? 1.12 : 1.0);

      player.vel.x += (dir.x * accel + perp.x * accel * 0.14 * rpmRatio) * dt;
      player.vel.y += (dir.y * accel + perp.y * accel * 0.14 * rpmRatio) * dt;
    } else {
      const settleDamp = Math.exp(-4.5 * dt);
      player.vel.x *= settleDamp;
      player.vel.y *= settleDamp;
    }
  } else {
    const damp = Math.exp(-(player.bashTimer > 0 ? 0.45 : TOP_COAST_DRAG) * dt);
    player.vel.x *= damp;
    player.vel.y *= damp;
  }

  // Wobble precession below 25% RPM introduces tactile destabilizing pull
  if (player.isWobbling) {
    const wobbleForce = 95;
    player.vel.x += Math.cos(player.wobblePhase * 1.4) * wobbleForce * dt;
    player.vel.y += Math.sin(player.wobblePhase * 1.4) * wobbleForce * dt;
  }

  const baseMaxSpeed = player.isTurbo ? PLAYER_TURBO_MAX_SPEED : PLAYER_MAX_SPEED;
  const maxSpeed =
    player.bashTimer > 0
      ? Math.max(
          baseMaxSpeed,
          player.isTurbo
            ? Math.round(NAIL_BASH_BURST_SPEED * 1.08)
            : NAIL_BASH_BURST_SPEED,
        )
      : baseMaxSpeed;
  const speed = Math.hypot(player.vel.x, player.vel.y);
  if (speed > maxSpeed) {
    // Softly clamp toward maxSpeed so huge impulse knockbacks still feel real briefly
    const excess = speed - maxSpeed;
    const nextSpeed = maxSpeed + excess * Math.exp(-5.0 * dt);
    player.vel.x = (player.vel.x / speed) * nextSpeed;
    player.vel.y = (player.vel.y / speed) * nextSpeed;
  }
}

function resolvePairwiseClashes(
  state: BambaramState,
  events: BambaramEvent[],
): void {
  const active: TopEntity[] = [];
  if (!state.player.removed) active.push(state.player);
  for (const r of state.rivals) {
    if (!r.removed) active.push(r);
  }

  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      const dx = b.pos.x - a.pos.x;
      const dy = b.pos.y - a.pos.y;
      const minDist = a.radius + b.radius;
      const dSq = dx * dx + dy * dy;

      if (dSq >= minDist * minDist) continue;

      const d = Math.sqrt(dSq);
      const nx = d > 1e-5 ? dx / d : 1;
      const ny = d > 1e-5 ? dy / d : 0;
      const overlap = minDist - d;

      const invMassA = 1 / a.mass;
      const invMassB = 1 / b.mass;
      const invMassSum = invMassA + invMassB;

      a.pos.x -= nx * overlap * (invMassA / invMassSum);
      a.pos.y -= ny * overlap * (invMassA / invMassSum);
      b.pos.x += nx * overlap * (invMassB / invMassSum);
      b.pos.y += ny * overlap * (invMassB / invMassSum);

      const rvx = b.vel.x - a.vel.x;
      const rvy = b.vel.y - a.vel.y;
      const velAlongNormal = rvx * nx + rvy * ny;

      // Spinning tops kick strongly even on gentle contact
      const effectiveClosing = Math.max(0, -velAlongNormal);
      const spinRimKick = 115 + (a.rpm + b.rpm) * 0.45;
      const impactSpeed = Math.max(spinRimKick, effectiveClosing + 85);

      const restitution = 0.92;
      const impulseMag = ((1 + restitution) * impactSpeed) / invMassSum;

      const rpmAdvA = clamp(1 + (a.rpm - b.rpm) / 115, 0.72, 1.48);
      const rpmAdvB = clamp(1 + (b.rpm - a.rpm) / 115, 0.72, 1.48);
      const turboMultA = a.isPlayer && a.isTurbo ? 1.38 : 1.0;
      const turboMultB = b.isPlayer && b.isTurbo ? 1.38 : 1.0;
      const aBashing = a.isPlayer && a.bashTimer > 0;
      const bBashing = b.isPlayer && b.bashTimer > 0;
      const bashMultA = aBashing ? NAIL_BASH_KNOCKBACK_BONUS : 1.0;
      const bashMultB = bBashing ? NAIL_BASH_KNOCKBACK_BONUS : 1.0;
      const recoilScaleA = a.isPlayer && (a.isTurbo || aBashing) ? 0.72 : 1.0;
      const recoilScaleB = b.isPlayer && (b.isTurbo || bBashing) ? 0.72 : 1.0;

      // Impulse applied to B from A's spin/speed, and to A from B's spin/speed
      const pushOnB = impulseMag * invMassB * rpmAdvA * turboMultA * bashMultA * recoilScaleB;
      const pushOnA = impulseMag * invMassA * rpmAdvB * turboMultB * bashMultB * recoilScaleA;

      a.vel.x -= nx * pushOnA;
      a.vel.y -= ny * pushOnA;
      b.vel.x += nx * pushOnB;
      b.vel.y += ny * pushOnB;

      // Cancel rival windup if struck hard
      if (!a.isPlayer && pushOnA > 120) a.aiWindupTimer = 0;
      if (!b.isPlayer && pushOnB > 120) b.aiWindupTimer = 0;

      const isBashHit = aBashing || bBashing;
      if (aBashing) a.bashTimer = 0;
      if (bBashing) b.bashTimer = 0;

      const intensity = isBashHit
        ? Math.max(0.95, clamp(impactSpeed / 360, 0.2, 1.2))
        : clamp(impactSpeed / 360, 0.2, 1.2);
      const baseWear = 1.2 + intensity * 2.4;
      a.rpm = Math.max(0, a.rpm - baseWear * (a.isPlayer && a.isTurbo ? 0.65 : 1.0));
      b.rpm = Math.max(0, b.rpm - baseWear * (b.isPlayer && b.isTurbo ? 0.65 : 1.0));

      a.hitFlashTimer = isBashHit ? 0.14 : 0.1;
      b.hitFlashTimer = isBashHit ? 0.14 : 0.1;

      events.push({
        type: 'clash',
        aId: a.id,
        bId: b.id,
        pos: {
          x: a.pos.x + nx * a.radius,
          y: a.pos.y + ny * a.radius,
        },
        normal: { x: nx, y: ny },
        intensity,
        isPlayerInvolved: a.isPlayer || b.isPlayer,
      });
    }
  }
}

export function stepBambaram(
  state: BambaramState,
  dtSec: number,
  steerTarget: Vec2 | null = null,
): { events: BambaramEvent[] } {
  const events: BambaramEvent[] = [];
  const clampedDt = clamp(Number.isFinite(dtSec) ? dtSec : 0, 0, 0.08);
  state.elapsedTotalSec += clampedDt;

  if (state.phase === 'whip-launch') {
    state.player.wobblePhase = (state.player.wobblePhase + 4 * clampedDt) % (Math.PI * 2);
    for (const r of state.rivals) {
      r.spinAngle = (r.spinAngle + 22 * clampedDt) % (Math.PI * 2);
    }
    return { events };
  }

  if (state.phase === 'wave-clear') {
    state.waveClearTimer = Math.max(0, state.waveClearTimer - clampedDt);
    state.player.spinAngle = (state.player.spinAngle + 28 * clampedDt) % (Math.PI * 2);
    const damp = Math.exp(-2.8 * clampedDt);
    state.player.vel.x *= damp;
    state.player.vel.y *= damp;
    state.player.pos.x += state.player.vel.x * clampedDt;
    state.player.pos.y += state.player.vel.y * clampedDt;
    if (state.waveClearTimer <= 0) {
      advanceNextWave(state);
    }
    return { events };
  }

  if (state.phase !== 'wave-active') {
    return { events };
  }

  state.elapsedWaveSec += clampedDt;

  // Periodic Spin Boost spawning
  state.boostSpawnTimer -= clampedDt;
  if (state.boostSpawnTimer <= 0) {
    state.boostSpawnTimer = BOOST_SPAWN_INTERVAL_SEC;
    if (state.pickups.length < MAX_ACTIVE_BOOSTS) {
      spawnSpinBoostPickup(state);
    }
  }

  // Age and expire pickups
  for (let i = state.pickups.length - 1; i >= 0; i--) {
    const p = state.pickups[i];
    p.ageSec += clampedDt;
    p.pulsePhase = (p.pulsePhase + 5 * clampedDt) % (Math.PI * 2);
    if (p.ageSec >= p.lifeSec) {
      state.pickups.splice(i, 1);
    }
  }

  const substeps = Math.max(1, Math.ceil(clampedDt / FIXED_DT));
  const subDt = clampedDt / substeps;

  for (let s = 0; s < substeps; s++) {
    if (state.phase !== 'wave-active') break;

    stepPlayerSteering(state.player, steerTarget, subDt, state);
    stepSingleTopKinematics(state.player, subDt);

    for (const rival of state.rivals) {
      if (rival.removed) continue;
      stepRivalBehavior(rival, state.player, state.wave, subDt);
      stepSingleTopKinematics(rival, subDt);
    }

    resolvePairwiseClashes(state, events);

    // RPM decay on player top (gentle decay on rivals too, though KO is ring-out)
    const decayRate = 3.3 + (state.wave - 1) * 0.25;
    const prevWobble = state.player.isWobbling;
    state.player.rpm = Math.max(0, state.player.rpm - decayRate * subDt);
    state.player.isWobbling =
      state.player.rpm > 0 && state.player.rpm < WOBBLE_RPM_THRESHOLD;

    if (!prevWobble && state.player.isWobbling) {
      events.push({
        type: 'wobble-start',
        pos: { x: state.player.pos.x, y: state.player.pos.y },
        rpm: state.player.rpm,
      });
    }

    for (const rival of state.rivals) {
      if (!rival.removed) {
        rival.rpm = Math.max(35, rival.rpm - 0.65 * subDt);
      }
    }

    // Spin Boost pickup collection
    for (let i = state.pickups.length - 1; i >= 0; i--) {
      const pickup = state.pickups[i];
      if (dist(state.player.pos, pickup.pos) <= state.player.radius + pickup.radius) {
        const prevRpm = state.player.rpm;
        state.player.rpm = Math.min(100, state.player.rpm + BOOST_RPM_AMOUNT);
        state.player.isWobbling =
          state.player.rpm > 0 && state.player.rpm < WOBBLE_RPM_THRESHOLD;
        const added = Math.round(state.player.rpm - prevRpm);
        const pos = { x: pickup.pos.x, y: pickup.pos.y };
        state.pickups.splice(i, 1);
        events.push({
          type: 'boost-pickup',
          pos,
          rpmAdded: added,
          newRpm: state.player.rpm,
        });
      }
    }

    // Ring-out checks for rivals
    for (const rival of state.rivals) {
      if (rival.removed) continue;
      if (dist(rival.pos, ARENA_CENTER) > ARENA_RADIUS + 2) {
        rival.removed = true;
        state.koCount += 1;
        events.push({
          type: 'ring-out',
          topId: rival.id,
          isPlayer: false,
          pos: { x: rival.pos.x, y: rival.pos.y },
          vel: { x: rival.vel.x, y: rival.vel.y },
          koCount: state.koCount,
        });
      }
    }

    // Loss check 1: Player ring-out
    if (dist(state.player.pos, ARENA_CENTER) > ARENA_RADIUS + 3) {
      state.player.removed = true;
      state.lossReason = 'ring-out';
      state.phase = 'game-over';
      events.push({
        type: 'ring-out',
        topId: state.player.id,
        isPlayer: true,
        pos: { x: state.player.pos.x, y: state.player.pos.y },
        vel: { x: state.player.vel.x, y: state.player.vel.y },
        koCount: state.koCount,
      });
      break;
    }

    // Loss check 2: Player spin-out (0% RPM)
    if (state.player.rpm <= 0) {
      state.player.rpm = 0;
      state.player.isWobbling = false;
      state.lossReason = 'spin-out';
      state.phase = 'game-over';
      events.push({
        type: 'spin-out',
        pos: { x: state.player.pos.x, y: state.player.pos.y },
      });
      break;
    }

    // Wave clear check
    if (state.rivals.every((r) => r.removed)) {
      const coinsAwarded = computeWaveCoinReward(state.wave);
      state.coinsEarned += coinsAwarded;
      state.lastWaveCoins = coinsAwarded;
      state.phase = 'wave-clear';
      state.waveClearTimer = WAVE_CLEAR_DURATION_SEC;
      events.push({
        type: 'wave-clear',
        wave: state.wave,
        coinsAwarded,
        totalCoins: state.coinsEarned,
      });
      break;
    }

    state.trailTick += 1;
    if (state.trailTick % 3 === 0) {
      recordTrailPoint(state.player);
      for (const rival of state.rivals) {
        recordTrailPoint(rival);
      }
    }
  }

  return { events };
}

export function getBambaramSnapshot(state: BambaramState): BambaramSnapshot {
  const rivalsRemaining = state.rivals.filter((r) => !r.removed).length;
  return {
    wave: state.wave,
    phase: state.phase,
    koCount: state.koCount,
    coinsEarned: state.coinsEarned,
    lastWaveCoins: state.lastWaveCoins,
    playerRpm: Math.round(clamp(state.player.rpm, 0, 100)),
    isTurbo: state.player.isTurbo,
    isWobbling: state.player.isWobbling,
    rivalsRemaining,
    totalRivalsInWave: state.rivals.length,
    lossReason: state.lossReason,
    isBashing: state.player.bashTimer > 0,
    bashReady:
      state.player.bashCooldown <= 0 &&
      state.player.rpm > NAIL_BASH_RPM_COST,
  };
}

export function buildBambaramShareText(params: {
  wave: number;
  koCount: number;
  bestKO: number;
  coinsEarned: number;
  lossReason: LossReason;
}): string {
  const statusTag = params.lossReason === 'spin-out' ? '🌀 SPIN OUT' : '💥 RING OUT';
  const wavesGlyph = '🪵'.repeat(clamp(params.wave, 1, 6));
  return [
    `GULLY LEGENDS — BAMBARAM 🌀`,
    `Wave ${params.wave} • ${params.koCount} KOs (Best ${params.bestKO})`,
    `${wavesGlyph} ${statusTag}`,
    `Earned ${params.coinsEarned} 🪙 Street Coins`,
    `Spin the cord & claim the chalk ring!`,
  ].join('\n');
}
