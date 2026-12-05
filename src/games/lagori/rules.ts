import { clamp, dist, dot, normalize, scale, sub, vec2 } from '../../engine/math';
import type { Vec2 } from '../../engine/types';
import {
  CENTER_RING_RADIUS,
  CLOSE_CALL_EXTRA_RADIUS,
  DEFENDER_LOCK_FREEZE_SEC,
  DEFENDER_TELEGRAPH_SEC,
  DODGE_BALL_RADIUS,
  MAX_HEARTS,
  MAX_SLING_PULL,
  MAX_THROW_SPEED,
  MAX_THROWS_PER_WAVE,
  MIN_SLING_PULL,
  NEAR_MISS_BONUS,
  PLAYFIELD_BOUNDS,
  RUNNER_RADIUS,
  THROW_BALL_RADIUS,
  THROWER_ORIGIN,
  TOTAL_STONES,
  TOWER_CENTER,
  TOWER_HIT_RADIUS,
  type DefenderBall,
  type LagoriDefender,
  type LagoriSimEvent,
  type LagoriSnapshot,
  type LagoriState,
  type LagoriStone,
} from './types';

const STONE_PALETTE: ReadonlyArray<{
  width: number;
  height: number;
  color: string;
  rimColor: string;
}> = [
  { width: 28, height: 10, color: '#9c7864', rimColor: '#6d4e3f' },
  { width: 26, height: 9, color: '#b88c68', rimColor: '#7d5b42' },
  { width: 24, height: 9, color: '#8f989e', rimColor: '#5c6369' },
  { width: 22, height: 8, color: '#c47c5a', rimColor: '#884d35' },
  { width: 19, height: 8, color: '#a89274', rimColor: '#73604a' },
  { width: 17, height: 7, color: '#d49d6a', rimColor: '#91663e' },
  { width: 14, height: 7, color: '#e6be82', rimColor: '#a67d46' },
];

const RUNNER_START_POS: Vec2 = { x: 180, y: 472 };
const RUNNER_BASE_SPEED = 248;
const RUNNER_BURST_SPEED = 338;
const SHATTER_PAUSE_SEC = 0.52;
const WAVE_CLEAR_SEC = 1.25;
const ONBOARDING_HINT_SEC = 3.0;

function nextRand(state: LagoriState): number {
  let x = state.rngState | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  state.rngState = x >>> 0 || 0x6d2b79f5;
  return state.rngState / 4294967296;
}

export function clampToPlayfield(pos: Vec2, pad = 0): Vec2 {
  return {
    x: clamp(pos.x, PLAYFIELD_BOUNDS.minX + pad, PLAYFIELD_BOUNDS.maxX - pad),
    y: clamp(pos.y, PLAYFIELD_BOUNDS.minY + pad, PLAYFIELD_BOUNDS.maxY - pad),
  };
}

export function computeWaveCoins(wave: number): number {
  const safeWave = Math.max(1, Math.floor(wave));
  return 25 + safeWave * 15;
}

export function getDefenderCountForWave(wave: number): number {
  return wave >= 2 ? 3 : 2;
}

export function getDefenderBallSpeed(wave: number): number {
  return 235 + Math.min(230, Math.max(0, wave - 1) * 35);
}

export function getDefenderLeadFactor(wave: number): number {
  return clamp(0.25 + Math.max(0, wave - 1) * 0.16, 0.25, 0.92);
}

export function getDefenderCooldownSec(wave: number): number {
  return Math.max(0.55, 1.35 - Math.max(0, wave - 1) * 0.12);
}

export function createTowerStones(): LagoriStone[] {
  const stones: LagoriStone[] = [];
  for (let i = 0; i < TOTAL_STONES; i++) {
    const spec = STONE_PALETTE[i];
    stones.push({
      id: `stone-${i}`,
      index: i,
      width: spec.width,
      height: spec.height,
      color: spec.color,
      rimColor: spec.rimColor,
      pos: { x: TOWER_CENTER.x, y: TOWER_CENTER.y },
      vel: { x: 0, y: 0 },
      z: i * 5.2,
      vz: 0,
      angle: 0,
      vAngle: 0,
      state: 'tower',
    });
  }
  return stones;
}

export function createDefendersForWave(wave: number): LagoriDefender[] {
  const count = getDefenderCountForWave(wave);
  const patrolSpeed = 48 + Math.max(0, wave - 1) * 9;
  const baseCd = getDefenderCooldownSec(wave);

  const specs: Array<{
    pos: Vec2;
    min: Vec2;
    max: Vec2;
    dir: Vec2;
    cdOffset: number;
    shirtColor: string;
    accentColor: string;
  }> = [
    {
      pos: { x: 56, y: 108 },
      min: { x: 34, y: 94 },
      max: { x: 146, y: 132 },
      dir: { x: 1, y: 0.25 },
      cdOffset: 0.25,
      shirtColor: '#d96b43',
      accentColor: '#ffd447',
    },
    {
      pos: { x: 304, y: 108 },
      min: { x: 214, y: 94 },
      max: { x: 326, y: 132 },
      dir: { x: -1, y: 0.25 },
      cdOffset: 0.78,
      shirtColor: '#e04f5f',
      accentColor: '#fff3d6',
    },
    {
      pos: { x: 314, y: 454 },
      min: { x: 228, y: 430 },
      max: { x: 326, y: 544 },
      dir: { x: -0.45, y: 1 },
      cdOffset: 0.52,
      shirtColor: '#9b4dca',
      accentColor: '#f5b971',
    },
  ];

  const defenders: LagoriDefender[] = [];
  for (let i = 0; i < count; i++) {
    const s = specs[i];
    const normDir = normalize(s.dir);
    defenders.push({
      id: `defender-${i}`,
      cornerIndex: i,
      pos: { x: s.pos.x, y: s.pos.y },
      anchor: { x: s.pos.x, y: s.pos.y },
      patrolMin: { x: s.min.x, y: s.min.y },
      patrolMax: { x: s.max.x, y: s.max.y },
      patrolDir: normDir,
      patrolSpeed,
      state: 'patrol',
      cooldownTimer: baseCd + s.cdOffset,
      telegraphTimer: 0,
      recoverTimer: 0,
      aimTarget: { x: RUNNER_START_POS.x, y: RUNNER_START_POS.y },
      shirtColor: s.shirtColor,
      accentColor: s.accentColor,
    });
  }
  return defenders;
}

export function createLagoriState(seed = 0x71a60f): LagoriState {
  const safeSeed = seed >>> 0 || 0x71a60f;
  return {
    phase: 'smash-aim',
    wave: 1,
    bestWaveReached: 1,
    wavesCleared: 0,
    score: 0,
    coinsEarned: 0,
    hearts: MAX_HEARTS,
    throwsLeft: MAX_THROWS_PER_WAVE,
    towerIntact: true,
    stonesStacked: 0,
    heldStoneId: null,
    totalHits: 0,
    closeCalls: 0,
    elapsedSec: 0,
    phaseTimer: 0,
    smashHintTimer: ONBOARDING_HINT_SEC,
    restackHintTimer: ONBOARDING_HINT_SEC,
    nextBallSeq: 1,
    rngState: safeSeed,
    stones: createTowerStones(),
    throwBall: {
      pos: { x: THROWER_ORIGIN.x, y: THROWER_ORIGIN.y },
      vel: { x: 0, y: 0 },
      z: 0,
      vz: 0,
      radius: THROW_BALL_RADIUS,
      active: false,
      flightSec: 0,
      spin: 0,
    },
    runner: {
      pos: { x: RUNNER_START_POS.x, y: RUNNER_START_POS.y },
      vel: { x: 0, y: 0 },
      targetPos: null,
      radius: RUNNER_RADIUS,
      facingAngle: -Math.PI * 0.5,
      invulnTimer: 0,
      pickupCooldown: 0,
      speedBurstTimer: 0,
      hurtFlashTimer: 0,
      walkCycle: 0,
    },
    defenders: createDefendersForWave(1),
    defenderBalls: [],
  };
}

export function startLagoriWave(state: LagoriState, wave: number): void {
  state.wave = Math.max(1, Math.floor(wave));
  state.bestWaveReached = Math.max(state.bestWaveReached, state.wave);
  state.phase = 'smash-aim';
  state.throwsLeft = MAX_THROWS_PER_WAVE;
  state.towerIntact = true;
  state.stonesStacked = 0;
  state.heldStoneId = null;
  state.phaseTimer = 0;
  state.stones = createTowerStones();
  state.defenderBalls = [];
  state.defenders = createDefendersForWave(state.wave);

  state.throwBall.pos = { x: THROWER_ORIGIN.x, y: THROWER_ORIGIN.y };
  state.throwBall.vel = { x: 0, y: 0 };
  state.throwBall.z = 0;
  state.throwBall.vz = 0;
  state.throwBall.active = false;
  state.throwBall.flightSec = 0;

  state.runner.pos = { x: RUNNER_START_POS.x, y: RUNNER_START_POS.y };
  state.runner.vel = { x: 0, y: 0 };
  state.runner.targetPos = null;
  state.runner.invulnTimer = 0;
  state.runner.pickupCooldown = 0;
  state.runner.speedBurstTimer = 0;
  state.runner.hurtFlashTimer = 0;
}

export function computeThrowVelocity(pullVec: Vec2): {
  velocity: Vec2;
  power: number;
  isCancelled: boolean;
} {
  const pullDist = Math.hypot(pullVec.x, pullVec.y);
  if (pullDist < MIN_SLING_PULL) {
    return {
      velocity: { x: 0, y: 0 },
      power: 0,
      isCancelled: true,
    };
  }

  const clampedPull = clamp(pullDist, MIN_SLING_PULL, MAX_SLING_PULL);
  const power = clamp(clampedPull / MAX_SLING_PULL, 0, 1);
  const speed = 220 + power * (MAX_THROW_SPEED - 220);
  const dir = normalize(pullVec);
  return {
    velocity: scale(dir, speed),
    power,
    isCancelled: false,
  };
}

export function predictThrowPreview(
  _state: LagoriState,
  velocity: Vec2,
): { previewPoints: Vec2[]; willHitTower: boolean } {
  const points: Vec2[] = [];
  let pos = { x: THROWER_ORIGIN.x, y: THROWER_ORIGIN.y };
  let vel = { x: velocity.x, y: velocity.y };
  const dt = 0.024;
  let willHitTower = false;

  for (let i = 0; i < 24; i++) {
    pos = { x: pos.x + vel.x * dt, y: pos.y + vel.y * dt };
    if (pos.x <= PLAYFIELD_BOUNDS.minX + THROW_BALL_RADIUS) {
      pos.x = PLAYFIELD_BOUNDS.minX + THROW_BALL_RADIUS;
      vel.x = Math.abs(vel.x) * 0.85;
    } else if (pos.x >= PLAYFIELD_BOUNDS.maxX - THROW_BALL_RADIUS) {
      pos.x = PLAYFIELD_BOUNDS.maxX - THROW_BALL_RADIUS;
      vel.x = -Math.abs(vel.x) * 0.85;
    }
    points.push(pos);
    if (dist(pos, TOWER_CENTER) <= TOWER_HIT_RADIUS + THROW_BALL_RADIUS) {
      willHitTower = true;
      break;
    }
    if (pos.y <= 56 || pos.y >= 590) {
      break;
    }
  }

  return { previewPoints: points, willHitTower };
}

export function launchThrowBall(
  state: LagoriState,
  velocity: Vec2,
): LagoriSimEvent[] {
  if (state.phase !== 'smash-aim' || state.throwsLeft <= 0) {
    return [];
  }

  const speed = Math.hypot(velocity.x, velocity.y);
  if (speed < 40) return [];

  const cappedSpeed = Math.min(speed, MAX_THROW_SPEED);
  const dir = normalize(velocity);
  state.throwBall.pos = { x: THROWER_ORIGIN.x, y: THROWER_ORIGIN.y };
  state.throwBall.vel = scale(dir, cappedSpeed);
  state.throwBall.z = 3;
  state.throwBall.vz = 105;
  state.throwBall.active = true;
  state.throwBall.flightSec = 0;
  state.phase = 'smash-flight';
  state.smashHintTimer = 0;

  const power = clamp(cappedSpeed / MAX_THROW_SPEED, 0.1, 1);
  return [
    {
      type: 'throw-launched',
      power,
      pos: { x: THROWER_ORIGIN.x, y: THROWER_ORIGIN.y },
    },
  ];
}

export function shatterTower(
  state: LagoriState,
  impactVel: Vec2 = { x: 0, y: -480 },
): LagoriSimEvent {
  state.towerIntact = false;
  state.stonesStacked = 0;
  state.heldStoneId = null;
  state.totalHits += 1;
  state.score += 150;
  state.throwBall.active = false;
  state.phase = 'shatter-pause';
  state.phaseTimer = SHATTER_PAUSE_SEC;

  const impactSpeed = Math.hypot(impactVel.x, impactVel.y);
  const impactDir = impactSpeed > 1 ? normalize(impactVel) : vec2(0, -1);

  for (let i = 0; i < state.stones.length; i++) {
    const stone = state.stones[i];
    const sectorAngle = (Math.PI * 2 * i) / state.stones.length + (nextRand(state) - 0.5) * 0.42;
    const radialSpeed = 165 + nextRand(state) * 105;
    const carryX = impactDir.x * 75;
    const carryY = impactDir.y * 75;

    stone.state = 'scattered';
    stone.pos = {
      x: TOWER_CENTER.x + Math.cos(sectorAngle) * (8 + i * 1.5),
      y: TOWER_CENTER.y + Math.sin(sectorAngle) * (8 + i * 1.5),
    };
    stone.vel = {
      x: Math.cos(sectorAngle) * radialSpeed + carryX,
      y: Math.sin(sectorAngle) * radialSpeed + carryY,
    };
    stone.z = 4 + i * 3;
    stone.vz = 85 + nextRand(state) * 75;
    stone.angle = (nextRand(state) - 0.5) * 0.8;
    stone.vAngle = (nextRand(state) - 0.5) * 14;
  }

  return {
    type: 'tower-shattered',
    pos: { x: TOWER_CENTER.x, y: TOWER_CENTER.y },
    speed: impactSpeed,
    dir: impactDir,
  };
}

export function setRunnerMoveTarget(state: LagoriState, target: Vec2): void {
  if (state.phase !== 'restack') return;
  state.runner.targetPos = clampToPlayfield(target, RUNNER_RADIUS);
}

export function nudgeRunnerTarget(state: LagoriState, delta: Vec2): void {
  if (state.phase !== 'restack') return;
  const origin = state.runner.targetPos ?? state.runner.pos;
  state.runner.targetPos = clampToPlayfield(
    { x: origin.x + delta.x, y: origin.y + delta.y },
    RUNNER_RADIUS,
  );
}

export function clearRunnerTarget(state: LagoriState): void {
  state.runner.targetPos = null;
}

export function computeDefenderAimTarget(
  defender: LagoriDefender,
  runner: LagoriState['runner'],
  wave: number,
): Vec2 {
  const ballSpeed = getDefenderBallSpeed(wave);
  const d = dist(defender.pos, runner.pos);
  const tFlight = d / Math.max(120, ballSpeed);
  const leadFactor = getDefenderLeadFactor(wave);
  const predicted = {
    x: runner.pos.x + runner.vel.x * tFlight * leadFactor,
    y: runner.pos.y + runner.vel.y * tFlight * leadFactor,
  };
  return clampToPlayfield(predicted, DODGE_BALL_RADIUS);
}

function ensureScatteredStonesClearOfCenter(state: LagoriState): void {
  const minCenterDist = CENTER_RING_RADIUS + 20;
  for (let i = 0; i < state.stones.length; i++) {
    const stone = state.stones[i];
    if (stone.state !== 'scattered') continue;
    const offset = sub(stone.pos, TOWER_CENTER);
    const d = Math.hypot(offset.x, offset.y);
    if (d < minCenterDist) {
      const angle =
        d > 1
          ? Math.atan2(offset.y, offset.x)
          : (Math.PI * 2 * i) / state.stones.length;
      stone.pos = clampToPlayfield(
        {
          x: TOWER_CENTER.x + Math.cos(angle) * (minCenterDist + 8),
          y: TOWER_CENTER.y + Math.sin(angle) * (minCenterDist + 8),
        },
        18,
      );
    }
  }
}

function stepScatteredStones(state: LagoriState, dt: number): void {
  const padX = 24;
  const minY = 92;
  const maxY = 538;

  for (let i = 0; i < state.stones.length; i++) {
    const s = state.stones[i];
    if (s.state !== 'scattered') continue;

    if (Math.abs(s.vel.x) > 1 || Math.abs(s.vel.y) > 1 || s.z > 0 || s.vz !== 0) {
      s.pos.x += s.vel.x * dt;
      s.pos.y += s.vel.y * dt;
      s.angle += s.vAngle * dt;

      if (s.pos.x < PLAYFIELD_BOUNDS.minX + padX) {
        s.pos.x = PLAYFIELD_BOUNDS.minX + padX;
        s.vel.x = Math.abs(s.vel.x) * 0.65;
      } else if (s.pos.x > PLAYFIELD_BOUNDS.maxX - padX) {
        s.pos.x = PLAYFIELD_BOUNDS.maxX - padX;
        s.vel.x = -Math.abs(s.vel.x) * 0.65;
      }

      if (s.pos.y < minY) {
        s.pos.y = minY;
        s.vel.y = Math.abs(s.vel.y) * 0.65;
      } else if (s.pos.y > maxY) {
        s.pos.y = maxY;
        s.vel.y = -Math.abs(s.vel.y) * 0.65;
      }

      s.z += s.vz * dt;
      s.vz -= 420 * dt;
      if (s.z <= 0) {
        s.z = 0;
        if (Math.abs(s.vz) > 36) {
          s.vz = Math.abs(s.vz) * 0.35;
        } else {
          s.vz = 0;
        }
      }

      const drag = Math.exp((s.z > 0 ? -1.4 : -5.8) * dt);
      s.vel.x *= drag;
      s.vel.y *= drag;
      s.vAngle *= Math.exp(-5.5 * dt);

      if (Math.hypot(s.vel.x, s.vel.y) < 5 && s.z === 0) {
        s.vel.x = 0;
        s.vel.y = 0;
        s.vAngle = 0;
      }
    }
  }
}

function stepThrowFlight(
  state: LagoriState,
  dt: number,
  events: LagoriSimEvent[],
): void {
  const ball = state.throwBall;
  if (!ball.active) return;

  ball.flightSec += dt;
  ball.pos.x += ball.vel.x * dt;
  ball.pos.y += ball.vel.y * dt;
  ball.spin += Math.hypot(ball.vel.x, ball.vel.y) * dt * 0.04;

  // Gentle 2.5D lob hop
  ball.z += ball.vz * dt;
  ball.vz -= 340 * dt;
  if (ball.z < 0) {
    ball.z = 0;
    ball.vz = Math.abs(ball.vz) * 0.45;
  }

  // Bank off compound side walls
  if (ball.pos.x <= PLAYFIELD_BOUNDS.minX + ball.radius) {
    ball.pos.x = PLAYFIELD_BOUNDS.minX + ball.radius;
    ball.vel.x = Math.abs(ball.vel.x) * 0.84;
  } else if (ball.pos.x >= PLAYFIELD_BOUNDS.maxX - ball.radius) {
    ball.pos.x = PLAYFIELD_BOUNDS.maxX - ball.radius;
    ball.vel.x = -Math.abs(ball.vel.x) * 0.84;
  }

  // Slight court friction
  const drag = Math.exp(-0.22 * dt);
  ball.vel.x *= drag;
  ball.vel.y *= drag;

  // Check tower shatter collision
  if (
    state.towerIntact &&
    dist(ball.pos, TOWER_CENTER) <= TOWER_HIT_RADIUS + ball.radius &&
    ball.z <= 42
  ) {
    events.push(shatterTower(state, ball.vel));
    return;
  }

  const speed = Math.hypot(ball.vel.x, ball.vel.y);
  const outOfBounds = ball.pos.y <= 54 || ball.pos.y >= 596;
  const timedOut = ball.flightSec >= 1.6 || (ball.flightSec > 0.24 && speed < 55);

  if (outOfBounds || timedOut) {
    const missPos = { x: ball.pos.x, y: clamp(ball.pos.y, 64, 584) };
    ball.active = false;
    state.throwsLeft = Math.max(0, state.throwsLeft - 1);

    if (state.throwsLeft <= 0) {
      state.hearts = Math.max(0, state.hearts - 1);
      events.push({
        type: 'throw-missed',
        throwsLeft: 0,
        heartLost: true,
        pos: missPos,
      });

      if (state.hearts <= 0) {
        state.phase = 'game-over';
        events.push({
          type: 'game-over',
          bestWaveReached: state.bestWaveReached,
          score: state.score,
          coinsEarned: state.coinsEarned,
        });
        return;
      }

      // Reset throws for this wave and keep playing
      state.throwsLeft = MAX_THROWS_PER_WAVE;
    } else {
      events.push({
        type: 'throw-missed',
        throwsLeft: state.throwsLeft,
        heartLost: false,
        pos: missPos,
      });
    }

    // Reset throw ball back to launch spot
    ball.pos = { x: THROWER_ORIGIN.x, y: THROWER_ORIGIN.y };
    ball.vel = { x: 0, y: 0 };
    ball.z = 0;
    ball.vz = 0;
    ball.flightSec = 0;
    state.phase = 'smash-aim';
  }
}

function stepRunnerAndStones(
  state: LagoriState,
  dt: number,
  events: LagoriSimEvent[],
): void {
  const runner = state.runner;
  runner.invulnTimer = Math.max(0, runner.invulnTimer - dt);
  runner.pickupCooldown = Math.max(0, runner.pickupCooldown - dt);
  runner.speedBurstTimer = Math.max(0, runner.speedBurstTimer - dt);
  runner.hurtFlashTimer = Math.max(0, runner.hurtFlashTimer - dt);

  if (runner.targetPos) {
    const toTarget = sub(runner.targetPos, runner.pos);
    const remaining = Math.hypot(toTarget.x, toTarget.y);
    const speed =
      runner.speedBurstTimer > 0 ? RUNNER_BURST_SPEED : RUNNER_BASE_SPEED;
    const maxStep = speed * dt;

    if (remaining <= 0.5) {
      runner.vel = { x: 0, y: 0 };
    } else if (remaining <= maxStep) {
      runner.vel = scale(toTarget, 1 / Math.max(dt, 1e-4));
      runner.pos = clampToPlayfield(runner.targetPos, runner.radius);
      runner.facingAngle = Math.atan2(toTarget.y, toTarget.x);
      runner.walkCycle += remaining * 0.14;
    } else {
      const dir = normalize(toTarget);
      runner.vel = scale(dir, speed);
      runner.pos = clampToPlayfield(
        {
          x: runner.pos.x + runner.vel.x * dt,
          y: runner.pos.y + runner.vel.y * dt,
        },
        runner.radius,
      );
      runner.facingAngle = Math.atan2(dir.y, dir.x);
      runner.walkCycle += maxStep * 0.14;
    }
  } else {
    runner.vel = { x: 0, y: 0 };
  }

  // Pick up scattered stone (1 at a time)
  if (state.heldStoneId === null && runner.pickupCooldown <= 0) {
    let bestStone: LagoriStone | null = null;
    let bestDist = runner.radius + 16;
    for (let i = 0; i < state.stones.length; i++) {
      const stone = state.stones[i];
      if (stone.state !== 'scattered') continue;
      const d = dist(runner.pos, stone.pos);
      if (d <= bestDist) {
        bestDist = d;
        bestStone = stone;
      }
    }
    if (bestStone) {
      bestStone.state = 'held';
      bestStone.vel = { x: 0, y: 0 };
      bestStone.z = 12;
      bestStone.vz = 0;
      bestStone.angle = 0;
      state.heldStoneId = bestStone.id;
      events.push({
        type: 'stone-picked',
        stoneId: bestStone.id,
        pos: { x: runner.pos.x, y: runner.pos.y },
      });
    }
  }

  // Carry held stone and check center-ring restack
  if (state.heldStoneId !== null) {
    const held = state.stones.find((s) => s.id === state.heldStoneId);
    if (!held) {
      state.heldStoneId = null;
      return;
    }

    held.pos = { x: runner.pos.x, y: runner.pos.y - 4 };

    if (dist(runner.pos, TOWER_CENTER) <= CENTER_RING_RADIUS * 0.8) {
      const stepIndex = state.stonesStacked;
      held.state = 'stacked';
      held.pos = { x: TOWER_CENTER.x, y: TOWER_CENTER.y };
      held.z = stepIndex * 5.2;
      held.vz = 0;
      held.angle = 0;
      state.heldStoneId = null;
      state.stonesStacked += 1;

      const points = 50 + state.wave * 10;
      state.score += points;

      events.push({
        type: 'stone-stacked',
        stoneId: held.id,
        stackedCount: state.stonesStacked,
        stepIndex,
        pos: { x: TOWER_CENTER.x, y: TOWER_CENTER.y },
        points,
      });

      if (state.stonesStacked >= TOTAL_STONES) {
        const clearedWave = state.wave;
        const waveCoins = computeWaveCoins(clearedWave);
        state.wavesCleared += 1;
        state.coinsEarned += waveCoins;
        state.score += 150 + clearedWave * 50;
        state.wave += 1;
        state.bestWaveReached = Math.max(state.bestWaveReached, state.wave);
        state.phase = 'wave-clear';
        state.phaseTimer = WAVE_CLEAR_SEC;
        state.defenderBalls = [];
        events.push({
          type: 'wave-clear',
          clearedWave,
          nextWave: state.wave,
          waveCoins,
          score: state.score,
        });
      }
    }
  }
}

function stepDefenders(
  state: LagoriState,
  dt: number,
  events: LagoriSimEvent[],
): void {
  if (state.phase !== 'restack') return;

  for (let i = 0; i < state.defenders.length; i++) {
    const def = state.defenders[i];

    if (def.state === 'patrol') {
      def.pos.x += def.patrolDir.x * def.patrolSpeed * dt;
      def.pos.y += def.patrolDir.y * def.patrolSpeed * dt;

      if (def.pos.x <= def.patrolMin.x) {
        def.pos.x = def.patrolMin.x;
        def.patrolDir.x = Math.abs(def.patrolDir.x);
      } else if (def.pos.x >= def.patrolMax.x) {
        def.pos.x = def.patrolMax.x;
        def.patrolDir.x = -Math.abs(def.patrolDir.x);
      }

      if (def.pos.y <= def.patrolMin.y) {
        def.pos.y = def.patrolMin.y;
        def.patrolDir.y = Math.abs(def.patrolDir.y);
      } else if (def.pos.y >= def.patrolMax.y) {
        def.pos.y = def.patrolMax.y;
        def.patrolDir.y = -Math.abs(def.patrolDir.y);
      }

      def.cooldownTimer -= dt;
      if (def.cooldownTimer <= 0) {
        def.state = 'telegraph';
        def.telegraphTimer = DEFENDER_TELEGRAPH_SEC;
        def.aimTarget = computeDefenderAimTarget(def, state.runner, state.wave);
        events.push({
          type: 'defender-telegraph',
          defenderId: def.id,
          from: { x: def.pos.x, y: def.pos.y },
          to: { x: def.aimTarget.x, y: def.aimTarget.y },
        });
      }
    } else if (def.state === 'telegraph') {
      def.telegraphTimer -= dt;
      if (def.telegraphTimer > DEFENDER_LOCK_FREEZE_SEC) {
        def.aimTarget = computeDefenderAimTarget(def, state.runner, state.wave);
      }

      if (def.telegraphTimer <= 0) {
        const dir = normalize(sub(def.aimTarget, def.pos));
        const safeDir = Math.hypot(dir.x, dir.y) > 0.01 ? dir : vec2(0, 1);
        const speed = getDefenderBallSpeed(state.wave);
        const vel = scale(safeDir, speed);
        const ball: DefenderBall = {
          id: `dball-${state.nextBallSeq++}`,
          throwerId: def.id,
          pos: { x: def.pos.x + safeDir.x * 12, y: def.pos.y + safeDir.y * 12 },
          vel,
          radius: DODGE_BALL_RADIUS,
          active: true,
          closestDist: Infinity,
          wasInNearMissZone: false,
          nearMissAwarded: false,
          trail: [],
        };
        state.defenderBalls.push(ball);
        def.state = 'recover';
        def.recoverTimer = 0.24;
        events.push({
          type: 'defender-throw',
          defenderId: def.id,
          pos: { x: ball.pos.x, y: ball.pos.y },
          vel: { x: vel.x, y: vel.y },
        });
      }
    } else {
      def.recoverTimer -= dt;
      if (def.recoverTimer <= 0) {
        def.state = 'patrol';
        def.cooldownTimer = getDefenderCooldownSec(state.wave) * (0.85 + nextRand(state) * 0.35);
      }
    }
  }
}

function stepDefenderBalls(
  state: LagoriState,
  dt: number,
  events: LagoriSimEvent[],
): void {
  if (state.phase !== 'restack') return;

  const runner = state.runner;
  const hitRadius = runner.radius + DODGE_BALL_RADIUS - 1.5;
  const nearRadius = runner.radius + DODGE_BALL_RADIUS + CLOSE_CALL_EXTRA_RADIUS;

  for (let i = 0; i < state.defenderBalls.length; i++) {
    const ball = state.defenderBalls[i];
    if (!ball.active) continue;

    ball.trail.push({ x: ball.pos.x, y: ball.pos.y });
    if (ball.trail.length > 6) {
      ball.trail.shift();
    }

    ball.pos.x += ball.vel.x * dt;
    ball.pos.y += ball.vel.y * dt;

    // Hit check
    const d = dist(ball.pos, runner.pos);
    if (d < ball.closestDist) {
      ball.closestDist = d;
    }

    if (runner.invulnTimer <= 0 && d <= hitRadius) {
      ball.active = false;
      state.hearts = Math.max(0, state.hearts - 1);
      runner.invulnTimer = 1.65;
      runner.pickupCooldown = 0.65;
      runner.hurtFlashTimer = 0.35;

      let droppedStoneId: string | null = null;
      if (state.heldStoneId !== null) {
        const held = state.stones.find((s) => s.id === state.heldStoneId);
        droppedStoneId = state.heldStoneId;
        state.heldStoneId = null;
        if (held) {
          held.state = 'scattered';
          held.z = 6;
          held.vz = 55;
          const ballDir = normalize(ball.vel);
          const awayDir = Math.hypot(ballDir.x, ballDir.y) > 0.01 ? ballDir : vec2(0, 1);
          held.vel = scale(awayDir, 65);
          let dropPos = clampToPlayfield(
            {
              x: runner.pos.x + awayDir.x * (RUNNER_RADIUS + 34),
              y: runner.pos.y + awayDir.y * (RUNNER_RADIUS + 34),
            },
            24,
          );
          if (dist(dropPos, TOWER_CENTER) < CENTER_RING_RADIUS + 20) {
            const outDir = normalize(sub(dropPos, TOWER_CENTER));
            const fallbackDir = Math.hypot(outDir.x, outDir.y) > 0.01 ? outDir : vec2(0, 1);
            dropPos = clampToPlayfield(
              {
                x: TOWER_CENTER.x + fallbackDir.x * (CENTER_RING_RADIUS + 26),
                y: TOWER_CENTER.y + fallbackDir.y * (CENTER_RING_RADIUS + 26),
              },
              24,
            );
          }
          held.pos = dropPos;
        }
      }

      events.push({
        type: 'runner-hit',
        pos: { x: runner.pos.x, y: runner.pos.y },
        heartsLeft: state.hearts,
        droppedStoneId,
      });

      if (state.hearts <= 0) {
        state.phase = 'game-over';
        events.push({
          type: 'game-over',
          bestWaveReached: state.bestWaveReached,
          score: state.score,
          coinsEarned: state.coinsEarned,
        });
        return;
      }
      continue;
    }

    // Near-miss dodge detection
    if (runner.invulnTimer <= 0 && !ball.nearMissAwarded) {
      if (d <= nearRadius && d > hitRadius) {
        ball.wasInNearMissZone = true;
      }
      const movingAway = dot(ball.vel, sub(runner.pos, ball.pos)) < 0;
      if (
        ball.wasInNearMissZone &&
        (movingAway || d > ball.closestDist + 3) &&
        ball.closestDist > hitRadius
      ) {
        ball.nearMissAwarded = true;
        state.score += NEAR_MISS_BONUS;
        state.closeCalls += 1;
        runner.speedBurstTimer = 1.15;
        events.push({
          type: 'close-call',
          pos: { x: runner.pos.x, y: runner.pos.y },
          bonus: NEAR_MISS_BONUS,
        });
      }
    }

    // Despawn outside compound perimeter walls
    if (
      ball.pos.x < 10 ||
      ball.pos.x > 350 ||
      ball.pos.y < 48 ||
      ball.pos.y > 594
    ) {
      ball.active = false;
    }
  }

  // Prune inactive balls
  if (state.defenderBalls.length > 16) {
    state.defenderBalls = state.defenderBalls.filter((b) => b.active);
  }
}

export function stepLagoriSimulation(
  state: LagoriState,
  dtSec: number,
): LagoriSimEvent[] {
  const dt = clamp(Number.isFinite(dtSec) ? dtSec : 0, 0, 0.05);
  if (dt <= 0 || state.phase === 'game-over') {
    return [];
  }

  state.elapsedSec += dt;
  const events: LagoriSimEvent[] = [];

  if (state.wave === 1) {
    if (state.phase === 'smash-aim' && state.smashHintTimer > 0) {
      state.smashHintTimer = Math.max(0, state.smashHintTimer - dt);
    } else if (state.phase === 'restack' && state.restackHintTimer > 0) {
      state.restackHintTimer = Math.max(0, state.restackHintTimer - dt);
    }
  }

  stepScatteredStones(state, dt);

  if (state.phase === 'smash-flight') {
    stepThrowFlight(state, dt, events);
  } else if (state.phase === 'shatter-pause') {
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) {
      ensureScatteredStonesClearOfCenter(state);
      state.phase = 'restack';
      state.phaseTimer = 0;
      state.runner.pos = { x: RUNNER_START_POS.x, y: RUNNER_START_POS.y };
      state.runner.vel = { x: 0, y: 0 };
      state.runner.targetPos = null;
      events.push({ type: 'restack-started' });
    }
  } else if (state.phase === 'restack') {
    stepRunnerAndStones(state, dt, events);
    if (state.phase === 'restack') {
      stepDefenders(state, dt, events);
      stepDefenderBalls(state, dt, events);
    }
  } else if (state.phase === 'wave-clear') {
    state.phaseTimer -= dt;
    if (state.phaseTimer <= 0) {
      startLagoriWave(state, state.wave);
    }
  }

  return events;
}

export function buildLagoriSnapshot(state: LagoriState): LagoriSnapshot {
  return {
    phase: state.phase,
    wave: state.wave,
    bestWaveReached: state.bestWaveReached,
    wavesCleared: state.wavesCleared,
    score: state.score,
    coinsEarned: state.coinsEarned,
    hearts: state.hearts,
    maxHearts: MAX_HEARTS,
    throwsLeft: state.throwsLeft,
    maxThrows: MAX_THROWS_PER_WAVE,
    stonesStacked: state.stonesStacked,
    holdingStone: state.heldStoneId !== null,
    closeCalls: state.closeCalls,
  };
}

export function buildLagoriShareText(snapshot: LagoriSnapshot): string {
  const stackedRow = '🪨'.repeat(snapshot.stonesStacked) + '▫️'.repeat(Math.max(0, TOTAL_STONES - snapshot.stonesStacked));
  const heartsRow = '❤️'.repeat(snapshot.hearts) + '🖤'.repeat(Math.max(0, snapshot.maxHearts - snapshot.hearts));
  return [
    `🪨 GULLY LEGENDS: SEVEN STONES (LAGORI)`,
    `🏆 Wave ${snapshot.bestWaveReached} • Score ${snapshot.score}`,
    `🧱 Waves Cleared: ${snapshot.wavesCleared} • Close Calls: ${snapshot.closeCalls}`,
    `${stackedRow}  ${heartsRow}`,
    `🪙 +${snapshot.coinsEarned} Street Coins`,
  ].join('\n');
}
