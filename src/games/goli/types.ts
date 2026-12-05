import type {
  FoulGapZone,
  MarbleVisualStyle,
  StaticObstacle,
  Vec2,
} from '../../engine/types';

export interface StrikerSpec {
  id: string;
  name: string;
  subtitle: string;
  cost: number;
  radius: number;
  mass: number;
  restitution: number;
  glide: number;
  spinFactor: number;
  visual: MarbleVisualStyle;
  stats: {
    mass: number;
    bounce: number;
    glide: number;
  };
}

export type CourtyardStyle =
  | 'sunny-asphalt'
  | 'red-earth'
  | 'mango-shade'
  | 'drain-alley'
  | 'boss-compound';

export interface GoliBoardTemplate {
  id: string;
  courtyardStyle: CourtyardStyle;
  targetPositions: Vec2[];
  obstacles: StaticObstacle[];
  foulGaps: FoulGapZone[];
  targetRing: {
    center: Vec2;
    radius: number;
  };
  launchArc: {
    y: number;
    minX: number;
    maxX: number;
  };
}

export interface RivalAiProfile {
  aimJitterRad: number;
  powerJitter: number;
  bankPreference: number;
  candidateCount: number;
}

export interface RivalAvatarPalette {
  skin: string;
  hair: string;
  shirt: string;
  accent: string;
}

export interface RivalSpec {
  id: string;
  order: number;
  name: string;
  nickname: string;
  title: string;
  difficultyLabel: string;
  avatarPalette: RivalAvatarPalette;
  introQuip: string;
  bankQuip: string;
  scratchQuip: string;
  winQuip: string;
  loseQuip: string;
  parShots: number;
  coinReward: number;
  forceRajaShowdown: boolean;
  aiProfile: RivalAiProfile;
  board: GoliBoardTemplate;
}

export type MatchPhase =
  | 'intro'
  | 'player-aim'
  | 'simulating'
  | 'ai-telegraph'
  | 'sudden-death-banner'
  | 'match-end';

export interface MatchSnapshot {
  mode: 'rival' | 'daily' | 'endless';
  phase: MatchPhase;
  turn: 'player' | 'ai';
  playerScore: number;
  aiScore: number;
  playerShots: number;
  combo: number;
  maxComboThisMatch: number;
  bankShotsThisMatch: number;
  scratchesThisMatch: number;
  remainingTargets: number;
  isSuddenDeath: boolean;
  parShots: number;
  winner: 'player' | 'ai' | null;
  starsEarned: number;
  coinsEarned: number;
  dailyDateKey?: string;
  dailyTitle?: string;
  dailyShotsLeft?: number;
  dailyMaxShots?: number;
  dailyShareText?: string;
  endlessStreak?: number;
  endlessHearts?: number;
  endlessMaxHearts?: number;
  bestEndlessStreak?: number;
  endlessShareText?: string;
  rival?: RivalSpec;
  activeQuip: {
    speaker: 'rival' | 'announcer';
    text: string;
  } | null;
}

export interface EndlessRoundSpec {
  round: number;
  title: string;
  board: GoliBoardTemplate;
}

export interface DailyPuzzleSpec {
  dateKey: string;
  puzzleNumber: number;
  title: string;
  subtitle: string;
  maxShots: number;
  board: GoliBoardTemplate;
  verifiedHintAngle?: number;
  verifiedHintPower?: number;
}
