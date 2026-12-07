export const VIRTUAL_WIDTH = 360;
export const VIRTUAL_HEIGHT = 640;
export const FIXED_DT = 1 / 120;
export const MAX_SHOT_SPEED = 880;

export interface Vec2 {
  x: number;
  y: number;
}

export type MarbleKind = 'striker' | 'rivalStriker' | 'target' | 'raja';

export type MarblePattern = 'catseye' | 'solid' | 'swirl' | 'metallic' | 'gold' | 'soda';

export interface MarbleVisualStyle {
  baseColor: string;
  secondaryColor: string;
  swirlColor: string;
  sheenColor: string;
  pattern: MarblePattern;
}

export interface MarbleBody {
  id: string;
  kind: MarbleKind;
  pos: Vec2;
  vel: Vec2;
  radius: number;
  mass: number;
  restitution: number;
  glide: number;
  spinFactor: number;
  rollAngle: number;
  rollDist: number;
  inTrench: boolean;
  removed: boolean;
  hitBankBeforeTarget: boolean;
  visual: MarbleVisualStyle;
}

export type ObstacleKind = 'wall' | 'brick' | 'curb' | 'bottlecap' | 'pebble' | 'trench';

export interface StaticObstacle {
  id: string;
  kind: ObstacleKind;
  shape: 'rect' | 'circle';
  pos: Vec2;
  size?: Vec2;
  angle?: number;
  radius?: number;
  restitution: number;
  color?: string;
}

export interface FoulGapZone {
  id: string;
  pos: Vec2;
  size: Vec2;
  label?: string;
}

export interface BoardZones {
  targetRing: {
    center: Vec2;
    radius: number;
  };
  launchArc: {
    y: number;
    minX: number;
    maxX: number;
  };
  foulGaps: FoulGapZone[];
  heroForgiveness?: {
    ringExitBonusPx: number;
    hazardGracePx: number;
  };
}

export interface PhysicsWorld {
  marbles: MarbleBody[];
  obstacles: StaticObstacle[];
  zones: BoardZones;
  activeStrikerId: string | null;
  shotActive: boolean;
  elapsedShotTime: number;
}

export type PhysicsEvent =
  | {
      type: 'marble-hit';
      aId: string;
      bId: string;
      speed: number;
      pos: Vec2;
      isTargetHit: boolean;
    }
  | {
      type: 'obstacle-hit';
      marbleId: string;
      obstacleId: string;
      obstacleKind: ObstacleKind;
      speed: number;
      pos: Vec2;
    }
  | {
      type: 'ring-exit';
      marbleId: string;
      kind: MarbleKind;
      pos: Vec2;
      vel: Vec2;
      bankShot: boolean;
    }
  | {
      type: 'scratch';
      marbleId: string;
      reason: 'trench' | 'foul-gap';
      pos: Vec2;
    }
  | {
      type: 'settled';
    };

export interface AimState {
  isDragging: boolean;
  isCancelled: boolean;
  launchAngle: number;
  power: number;
  velocity: Vec2;
  previewPoints: Vec2[];
  impactPoint: Vec2 | null;
  impactNormal: Vec2 | null;
  firstHitKind: 'marble' | 'obstacle' | null;
}

export interface StrikerSaveState {
  unlockedIds: string[];
  selectedId: string;
}

export interface RivalProgress {
  stars: number;
  bestShots: number | null;
  wins: number;
}

export interface DailyCompletionEntry {
  shots: number;
  bankShot: boolean;
  combo: number;
}

export interface DailySaveState {
  lastCompletedDate: string | null;
  streak: number;
  bestStreak: number;
  history: Record<string, DailyCompletionEntry>;
}

export type ThemePreference = 'system' | 'day' | 'night';
export type EffectiveTheme = 'day' | 'night';

export type StreetGameId =
  | 'goli'
  | 'lagori'
  | 'gilli-danda'
  | 'bambaram'
  | 'gully-protocol';

export interface LivePulseStats {
  totalVisitors: number;
  onlineNow: number;
  totalRounds: number;
  minutesSaved: number;
  trendingGame: StreetGameId;
  perGame: Record<string, number>;
  source: 'live' | 'local';
}

export interface SaveData {
  version: 1;
  coins: number;
  muted: boolean;
  tutorialSeen: boolean;
  introStorySeen: boolean;
  nickname: string;
  bestEndlessStreak: number;
  votedGames: string[];
  recentGames: string[];
  favoriteGames: string[];
  seenGameHints: string[];
  lagoriBestWave: number;
  lagoriBestScore: number;
  gilliBestDandas: number;
  gilliBestCombo: number;
  bambaramBestWave: number;
  bambaramBestKO: number;
  protocolBestTimeMs: number | null;
  protocolBestScore: number;
  protocolCleared: boolean;
  strikers: StrikerSaveState;
  rivals: Record<string, RivalProgress>;
  daily: DailySaveState;
}

export interface IAudioEngine {
  unlock(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  playMarbleClack(speed: number, mass?: number): void;
  playObstacleHit(kind: ObstacleKind, speed: number): void;
  playChalkScrape(intensity?: number): void;
  playFlickLaunch(power: number): void;
  playRingExit(combo: number, isRaja?: boolean, isBank?: boolean): void;
  playScratchFoul(): void;
  playSuddenDeathHeartbeat(): void;
  playVictoryFanfare(): void;
  playDefeatTone(): void;
  playUiTap(): void;
  playComboChime?(combo?: number): void;
  playStoneShatter(): void;
  playStoneStack(stepIndex: number): void;
  playWoodCrack(power: number): void;
  playTopSpinHum(rpmRatio: number): void;
  playMetalClash(intensity: number): void;
  playWhoosh(): void;
  playJump?(): void;
  playDandaWhack?(): void;
  playIceStickPowerup?(): void;
  playBellCheckpoint?(): void;
  playTvStaticHit?(): void;
  playBossDefeat?(): void;
  startProtocolTheme?(sugarRush?: boolean): void;
  setProtocolThemeTempo?(sugarRush: boolean): void;
  stopProtocolTheme?(): void;
  toggleEveningAmbience?(): boolean;
  isEveningAmbienceOn?(): boolean;
  setEveningAmbiencePaused?(paused: boolean): void;
  stopEveningAmbience?(): void;
}

export interface IStorageService {
  load(): SaveData;
  save(data: SaveData): void;
  addCoins(amount: number): SaveData;
  unlockStriker(id: string, cost: number): { success: boolean; data: SaveData };
  selectStriker(id: string): SaveData;
  recordRivalResult(rivalId: string, won: boolean, stars: number, shots: number): SaveData;
  recordDailyCompletion(dateKey: string, result: DailyCompletionEntry): SaveData;
  setMuted(muted: boolean): SaveData;
  markTutorialSeen(): SaveData;
  markIntroStorySeen(): SaveData;
  recordEndlessStreak(streak: number): SaveData;
  recordGameVote(gameId: string): SaveData;
  setNickname(nickname: string): SaveData;
  recordLagoriRun(wave: number, score: number, coinsEarned?: number): SaveData;
  recordGilliDandaRun(bestDandas: number, bestCombo: number, coinsEarned?: number): SaveData;
  recordBambaramRun(wave: number, koCount: number, coinsEarned?: number): SaveData;
  recordProtocolRun(
    timeMs: number,
    score: number,
    cleared: boolean,
    coinsEarned?: number,
  ): SaveData;
  recordRecentGame(gameId: string): SaveData;
  toggleFavoriteGame(gameId: string): { favorited: boolean; data: SaveData };
  markGameHintSeen(gameId: string): SaveData;
}
