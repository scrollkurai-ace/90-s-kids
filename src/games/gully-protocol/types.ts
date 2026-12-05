export const GP_WIDTH = 640;
export const GP_HEIGHT = 360;
export const GROUND_Y = 302;

export const MAX_HEARTS = 3;
export const COYOTE_TIME_SEC = 0.1;
export const JUMP_BUFFER_SEC = 0.12;
export const SUGAR_RUSH_DURATION_SEC = 6.0;
export const INVULN_DURATION_SEC = 1.3;
export const TV_STATIC_DURATION_SEC = 0.3;

export const PLAYER_DEFAULT_X = 156;
export const PLAYER_MIN_X = 92;
export const PLAYER_MAX_X = 248;
export const PLAYER_NUDGE_SPEED = 155;
export const PLAYER_WIDTH = 22;
export const PLAYER_HEIGHT = 34;

export const GRAVITY = 1280;
export const JUMP_VELOCITY = -455;
export const DOUBLE_JUMP_VELOCITY = -410;

export const SMASH_DURATION_SEC = 0.22;
export const SMASH_COOLDOWN_SEC = 0.28;

export const MARBLE_MAGNET_RADIUS = 190;
export const MARBLE_MAGNET_SPEED = 580;

export const BOSS_MAX_HITS = 5;
export const BOSS_X = 532;
export const BOSS_Y = 226;

export const CLEAR_COINS_REWARD = 150;
export const STAGE_HINT_DURATION_SEC = 4.0;

export type StageNumber = 1 | 2 | 3;
export type ProtocolPhase = 'playing' | 'game-over' | 'victory';

export interface StageDescriptor {
  stage: StageNumber;
  timeLabel: string;
  title: string;
  episodeTitle: string;
  scrollSpeed: number;
  length: number;
}

export const STAGE_DESCRIPTORS: Record<StageNumber, StageDescriptor> = {
  1: {
    stage: 1,
    timeLabel: '4:30 PM',
    title: 'Back Lane',
    episodeTitle: 'Every Game Needs a Hero',
    scrollSpeed: 175,
    length: 5200,
  },
  2: {
    stage: 2,
    timeLabel: '5:30 PM',
    title: 'Bazaar Street',
    episodeTitle: 'Every Hero Needs a Powerup',
    scrollSpeed: 192,
    length: 5900,
  },
  3: {
    stage: 3,
    timeLabel: '6:15 PM',
    title: 'Streetlight Curfew',
    episodeTitle: 'Every Hero Needs a Theme',
    scrollSpeed: 168,
    length: 1450,
  },
};

export interface PlayerState {
  x: number;
  y: number;
  vy: number;
  onGround: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  airJumpsRemaining: number;
  smashTimer: number;
  smashCooldown: number;
  invulnTimer: number;
  sugarRushTimer: number;
  runCycle: number;
  squashTimer: number;
  facing: 1 | -1;
}

export interface PlatformLedge {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: 'brick' | 'scooter' | 'chai-awning';
}

export interface PuddleHazard {
  id: string;
  x: number;
  width: number;
}

export interface ScrollBot {
  id: string;
  x: number;
  baseY: number;
  y: number;
  bobPhase: number;
  bobAmp: number;
  speedOffset: number;
  variant: 'scroll' | 'ping' | 'spam';
  smashed: boolean;
}

export interface MarblePickup {
  id: string;
  x: number;
  y: number;
  colorIndex: number;
  collected: boolean;
}

export interface IceStickPickup {
  id: string;
  x: number;
  y: number;
  collected: boolean;
}

export interface PingWave {
  id: string;
  x: number;
  y: number;
  vx: number;
  radius: number;
  hitPlayer: boolean;
  removed: boolean;
}

export interface CounterOrb {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  reflected: boolean;
  consumed: boolean;
}

export interface BossState {
  active: boolean;
  x: number;
  y: number;
  hits: number;
  maxHits: number;
  attackTimer: number;
  attackIndex: number;
  hitFlashTimer: number;
  ringBellTimer: number;
  defeated: boolean;
}

export interface WorldPopup {
  id: string;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  age: number;
  life: number;
}

export interface ProtocolInputState {
  moveX?: number;
}

export interface ProtocolState {
  stage: StageNumber;
  phase: ProtocolPhase;
  cleared: boolean;
  hearts: number;
  maxHearts: number;
  score: number;
  stageStartScore: number;
  runTimeMs: number;
  stageElapsedSec: number;
  scrollX: number;
  stageLength: number;
  scrollSpeed: number;
  scrollBotsSmashed: number;
  iceSticksGrabbed: number;
  marblesCollected: number;
  stageBannerTimer: number;
  tvStaticTimer: number;
  hintTimer: number;
  player: PlayerState;
  platforms: PlatformLedge[];
  puddles: PuddleHazard[];
  bots: ScrollBot[];
  marbles: MarblePickup[];
  iceSticks: IceStickPickup[];
  pingWaves: PingWave[];
  counterOrbs: CounterOrb[];
  boss: BossState;
  popups: WorldPopup[];
  nextPopupId: number;
  nextProjectileId: number;
}

export interface ProtocolHudSnapshot {
  stage: StageNumber;
  timeLabel: string;
  stageTitle: string;
  episodeTitle: string;
  phase: ProtocolPhase;
  hearts: number;
  maxHearts: number;
  score: number;
  runTimeMs: number;
  progressRatio: number;
  sugarRushTimer: number;
  bossActive: boolean;
  bossHits: number;
  bossMaxHits: number;
  scrollBotsSmashed: number;
  iceSticksGrabbed: number;
}

export type ProtocolEvent =
  | { type: 'jumped'; isDoubleJump: boolean; pos: { x: number; y: number } }
  | { type: 'smashed'; pos: { x: number; y: number } }
  | { type: 'marble-collected'; pos: { x: number; y: number }; points: number }
  | {
      type: 'bot-smashed';
      pos: { x: number; y: number };
      viaSugarRush: boolean;
      points: number;
    }
  | { type: 'sugar-rush-start'; pos: { x: number; y: number } }
  | { type: 'sugar-rush-end' }
  | {
      type: 'player-hit';
      pos: { x: number; y: number };
      heartsRemaining: number;
      source: 'bot' | 'puddle' | 'ping-wave';
    }
  | { type: 'stage-clear'; fromStage: StageNumber; toStage: StageNumber }
  | { type: 'orb-reflected'; pos: { x: number; y: number } }
  | {
      type: 'boss-hit';
      hits: number;
      maxHits: number;
      pos: { x: number; y: number };
    }
  | {
      type: 'victory';
      timeMs: number;
      score: number;
      scrollBotsSmashed: number;
      iceSticksGrabbed: number;
    }
  | {
      type: 'game-over';
      stage: StageNumber;
      timeMs: number;
      score: number;
    };
