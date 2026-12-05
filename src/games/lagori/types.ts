import type { Vec2 } from '../../engine/types';

export const LAGORI_WIDTH = 360;
export const LAGORI_HEIGHT = 640;

export const PLAYFIELD_BOUNDS = {
  minX: 20,
  maxX: 340,
  minY: 78,
  maxY: 576,
} as const;

export const TOWER_CENTER: Vec2 = { x: 180, y: 270 };
export const CENTER_RING_RADIUS = 44;
export const TOWER_HIT_RADIUS = 22;
export const THROWER_ORIGIN: Vec2 = { x: 180, y: 500 };

export const MAX_THROWS_PER_WAVE = 3;
export const MAX_HEARTS = 3;
export const TOTAL_STONES = 7;

export const MIN_SLING_PULL = 12;
export const MAX_SLING_PULL = 96;
export const MAX_THROW_SPEED = 780;

export const DEFENDER_TELEGRAPH_SEC = 0.45;
export const DEFENDER_LOCK_FREEZE_SEC = 0.14;
export const RUNNER_RADIUS = 12;
export const THROW_BALL_RADIUS = 10;
export const DODGE_BALL_RADIUS = 7;
export const CLOSE_CALL_EXTRA_RADIUS = 18;
export const NEAR_MISS_BONUS = 25;

export type LagoriPhase =
  | 'smash-aim'
  | 'smash-flight'
  | 'shatter-pause'
  | 'restack'
  | 'wave-clear'
  | 'game-over';

export type StoneState = 'tower' | 'scattered' | 'held' | 'stacked';

export interface LagoriStone {
  id: string;
  index: number;
  width: number;
  height: number;
  color: string;
  rimColor: string;
  pos: Vec2;
  vel: Vec2;
  z: number;
  vz: number;
  angle: number;
  vAngle: number;
  state: StoneState;
}

export interface ThrowBall {
  pos: Vec2;
  vel: Vec2;
  z: number;
  vz: number;
  radius: number;
  active: boolean;
  flightSec: number;
  spin: number;
}

export interface LagoriRunner {
  pos: Vec2;
  vel: Vec2;
  targetPos: Vec2 | null;
  radius: number;
  facingAngle: number;
  invulnTimer: number;
  pickupCooldown: number;
  speedBurstTimer: number;
  hurtFlashTimer: number;
  walkCycle: number;
}

export type DefenderState = 'patrol' | 'telegraph' | 'recover';

export interface LagoriDefender {
  id: string;
  cornerIndex: number;
  pos: Vec2;
  anchor: Vec2;
  patrolMin: Vec2;
  patrolMax: Vec2;
  patrolDir: Vec2;
  patrolSpeed: number;
  state: DefenderState;
  cooldownTimer: number;
  telegraphTimer: number;
  recoverTimer: number;
  aimTarget: Vec2;
  shirtColor: string;
  accentColor: string;
}

export interface DefenderBall {
  id: string;
  throwerId: string;
  pos: Vec2;
  vel: Vec2;
  radius: number;
  active: boolean;
  closestDist: number;
  wasInNearMissZone: boolean;
  nearMissAwarded: boolean;
  trail: Vec2[];
}

export interface LagoriAimState {
  isDragging: boolean;
  isCancelled: boolean;
  power: number;
  velocity: Vec2;
  previewPoints: Vec2[];
  willHitTower: boolean;
}

export type LagoriSimEvent =
  | { type: 'throw-launched'; power: number; pos: Vec2 }
  | { type: 'tower-shattered'; pos: Vec2; speed: number; dir: Vec2 }
  | { type: 'throw-missed'; throwsLeft: number; heartLost: boolean; pos: Vec2 }
  | { type: 'restack-started' }
  | { type: 'stone-picked'; stoneId: string; pos: Vec2 }
  | { type: 'stone-stacked'; stoneId: string; stackedCount: number; stepIndex: number; pos: Vec2; points: number }
  | { type: 'defender-telegraph'; defenderId: string; from: Vec2; to: Vec2 }
  | { type: 'defender-throw'; defenderId: string; pos: Vec2; vel: Vec2 }
  | { type: 'close-call'; pos: Vec2; bonus: number }
  | { type: 'runner-hit'; pos: Vec2; heartsLeft: number; droppedStoneId: string | null }
  | { type: 'wave-clear'; clearedWave: number; nextWave: number; waveCoins: number; score: number }
  | { type: 'game-over'; bestWaveReached: number; score: number; coinsEarned: number };

export interface LagoriState {
  phase: LagoriPhase;
  wave: number;
  bestWaveReached: number;
  wavesCleared: number;
  score: number;
  coinsEarned: number;
  hearts: number;
  throwsLeft: number;
  towerIntact: boolean;
  stonesStacked: number;
  heldStoneId: string | null;
  totalHits: number;
  closeCalls: number;
  elapsedSec: number;
  phaseTimer: number;
  smashHintTimer: number;
  restackHintTimer: number;
  nextBallSeq: number;
  rngState: number;
  stones: LagoriStone[];
  throwBall: ThrowBall;
  runner: LagoriRunner;
  defenders: LagoriDefender[];
  defenderBalls: DefenderBall[];
}

export interface LagoriSnapshot {
  phase: LagoriPhase;
  wave: number;
  bestWaveReached: number;
  wavesCleared: number;
  score: number;
  coinsEarned: number;
  hearts: number;
  maxHearts: number;
  throwsLeft: number;
  maxThrows: number;
  stonesStacked: number;
  holdingStone: boolean;
  closeCalls: number;
}
