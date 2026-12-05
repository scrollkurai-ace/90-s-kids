import type { Vec2 } from '../../engine/types';

export const ARENA_CENTER: Vec2 = { x: 180, y: 330 };
export const ARENA_RADIUS = 134;

export const WHIP_METER_CENTER: Vec2 = { x: 180, y: 534 };
export const WHIP_METER_RADIUS = 42;
export const MIN_WHIP_PULL = 10;
export const MAX_WHIP_PULL = 90;

export const SWEET_SPOT_MIN = 0.82;
export const SWEET_SPOT_MAX = 0.96;

export const PLAYER_TOP_RADIUS = 15;
export const RIVAL_TOP_RADIUS = 14;
export const BOOST_PICKUP_RADIUS = 11;

export const WOBBLE_RPM_THRESHOLD = 25;
export const BOOST_RPM_AMOUNT = 22;
export const BOOST_SPAWN_INTERVAL_SEC = 5.4;
export const BOOST_LIFETIME_SEC = 9.5;
export const MAX_ACTIVE_BOOSTS = 2;

export const NAIL_BASH_COOLDOWN_SEC = 0.9;
export const NAIL_BASH_DURATION_SEC = 0.22;
export const NAIL_BASH_RPM_COST = 4;
export const NAIL_BASH_KNOCKBACK_BONUS = 1.35;
export const NAIL_BASH_BURST_SPEED = 415;

export type BambaramPhase =
  | 'whip-launch'
  | 'wave-active'
  | 'wave-clear'
  | 'game-over';

export type LossReason = 'ring-out' | 'spin-out' | null;

export interface TopTrailPoint {
  x: number;
  y: number;
  rpm: number;
  turbo: boolean;
}

export interface TopPalette {
  woodBase: string;
  woodShade: string;
  stripeColor: string;
  trimColor: string;
  tipColor: string;
}

export interface TopEntity {
  id: string;
  isPlayer: boolean;
  pos: Vec2;
  vel: Vec2;
  radius: number;
  mass: number;
  rpm: number;
  maxRpm: number;
  spinAngle: number;
  wobblePhase: number;
  isWobbling: boolean;
  isTurbo: boolean;
  turboBoostTimer: number;
  removed: boolean;
  palette: TopPalette;
  trail: TopTrailPoint[];
  aiOrbitDir: 1 | -1;
  aiLungeCooldown: number;
  aiWindupTimer: number;
  aiLungeTimer: number;
  aiLungeDir: Vec2;
  hitFlashTimer: number;
  bashTimer: number;
  bashCooldown: number;
  bashDir: Vec2;
}

export interface SpinBoostPickup {
  id: string;
  pos: Vec2;
  radius: number;
  ageSec: number;
  lifeSec: number;
  pulsePhase: number;
}

export interface WhipLaunchState {
  isDragging: boolean;
  isCancelled: boolean;
  tension: number;
  inSweetSpot: boolean;
  aimDir: Vec2;
  pullOffset: Vec2;
}

export type BambaramEvent =
  | {
      type: 'nail-bash';
      pos: Vec2;
      dir: Vec2;
      rpmRemaining: number;
    }
  | {
      type: 'clash';
      aId: string;
      bId: string;
      pos: Vec2;
      normal: Vec2;
      intensity: number;
      isPlayerInvolved: boolean;
    }
  | {
      type: 'wobble-start';
      pos: Vec2;
      rpm: number;
    }
  | {
      type: 'boost-pickup';
      pos: Vec2;
      rpmAdded: number;
      newRpm: number;
    }
  | {
      type: 'ring-out';
      topId: string;
      isPlayer: boolean;
      pos: Vec2;
      vel: Vec2;
      koCount: number;
    }
  | {
      type: 'spin-out';
      pos: Vec2;
    }
  | {
      type: 'wave-clear';
      wave: number;
      coinsAwarded: number;
      totalCoins: number;
    };

export interface BambaramState {
  wave: number;
  phase: BambaramPhase;
  koCount: number;
  coinsEarned: number;
  lastWaveCoins: number;
  lossReason: LossReason;
  player: TopEntity;
  rivals: TopEntity[];
  pickups: SpinBoostPickup[];
  elapsedWaveSec: number;
  elapsedTotalSec: number;
  boostSpawnTimer: number;
  waveClearTimer: number;
  hasSteeredOnce: boolean;
  hasWhipLaunchedOnce: boolean;
  trailTick: number;
  nextPickupId: number;
  rngState: number;
}

export interface BambaramSnapshot {
  wave: number;
  phase: BambaramPhase;
  koCount: number;
  coinsEarned: number;
  lastWaveCoins: number;
  playerRpm: number;
  isTurbo: boolean;
  isWobbling: boolean;
  rivalsRemaining: number;
  totalRivalsInWave: number;
  lossReason: LossReason;
  isBashing?: boolean;
  bashReady?: boolean;
}
