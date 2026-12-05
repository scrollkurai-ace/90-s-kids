export type GilliPhase =
  | 'flip-aim'
  | 'air-strike'
  | 'flight'
  | 'attempt-result'
  | 'round-end';

export type FlipQuality = 'sweet' | 'good' | 'edge';

export type AirStrikeGesture = 'tap' | 'swipe-smash';

export type SmashType = 'dead-center' | 'swipe' | 'none';

export type AttemptOutcomeKind = 'scored' | 'caught-out' | 'dropped' | 'whiff';

export type BatterPose =
  | 'ready'
  | 'flip'
  | 'windup'
  | 'juggle'
  | 'smash'
  | 'miss';

export interface RoofLedge {
  id: string;
  xStart: number;
  xEnd: number;
  z: number;
  label: string;
  kind: 'chai-awning' | 'compound-wall' | 'balcony';
}

export interface StreetProp {
  id: string;
  x: number;
  kind: 'scooter' | 'chai-stall' | 'tree' | 'bicycle';
  variant: number;
}

export interface FielderState {
  id: string;
  index: number;
  x: number;
  homeX: number;
  minX: number;
  maxX: number;
  speed: number;
  catchRadius: number;
  shirtColor: string;
  pantsColor: string;
  skinColor: string;
  facing: -1 | 1;
  animPhase: number;
  diving: boolean;
  caughtCelebrationTimer: number;
}

export interface GilliBody {
  x: number;
  z: number;
  vx: number;
  vz: number;
  spinAngle: number;
  spinRate: number;
  bounces: number;
  roofBounces: number;
  peakZ: number;
  launchedFromSmash: boolean;
}

export interface AttemptSummary {
  attemptNumber: number;
  flipQuality: FlipQuality | null;
  flipAccuracy: number;
  juggleCount: number;
  juggleMultiplier: number;
  smashType: SmashType;
  baseDistance: number;
  shotDandas: number;
  outcome: AttemptOutcomeKind;
  caughtByFielderId: string | null;
  roofBounces: number;
}

export type GilliEvent =
  | {
      type: 'flipped';
      quality: FlipQuality;
      accuracy: number;
      peakZ: number;
    }
  | {
      type: 'juggled';
      combo: number;
      power: number;
      gilliX: number;
      gilliZ: number;
    }
  | {
      type: 'smashed';
      smashKind: 'dead-center' | 'swipe';
      multiplier: number;
      power: number;
      gilliX: number;
      gilliZ: number;
    }
  | {
      type: 'whiffed';
      gilliX: number;
      gilliZ: number;
    }
  | {
      type: 'roof-bounce';
      ledge: RoofLedge;
      x: number;
      z: number;
    }
  | {
      type: 'ground-bounce';
      x: number;
      speed: number;
      bounceIndex: number;
    }
  | {
      type: 'caught-out';
      fielderId: string;
      x: number;
      z: number;
    }
  | {
      type: 'dropped-dead';
      x: number;
      reason: 'dropped' | 'whiff';
    }
  | {
      type: 'attempt-complete';
      summary: AttemptSummary;
    }
  | {
      type: 'round-complete';
      totalDandas: number;
      bestShotDandas: number;
      bestCombo: number;
      coinsEarned: number;
    };

export interface GilliDandaState {
  phase: GilliPhase;
  attemptIndex: number;
  maxAttempts: number;
  totalDandas: number;
  bestShotDandas: number;
  bestCombo: number;
  currentJuggleCount: number;
  currentMultiplier: number;
  currentFlipQuality: FlipQuality | null;
  currentFlipAccuracy: number;
  currentSmashType: SmashType;
  flipCursor: number;
  flipCursorDir: 1 | -1;
  flipCursorSpeed: number;
  airGravity: number;
  airElapsed: number;
  flightElapsed: number;
  whiffedThisAttempt: boolean;
  gilli: GilliBody;
  fielders: FielderState[];
  roofLedges: RoofLedge[];
  streetProps: StreetProp[];
  cameraX: number;
  batterSwingTimer: number;
  batterPose: BatterPose;
  attemptBannerTimer: number;
  lastAttemptSummary: AttemptSummary | null;
  attempts: AttemptSummary[];
  coinsEarned: number;
}

export interface FlipEvaluation {
  quality: FlipQuality;
  accuracy: number;
  flipVz: number;
  airGravity: number;
  expectedPeakZ: number;
}

export interface GilliHudSnapshot {
  phase: GilliPhase;
  attemptIndex: number;
  maxAttempts: number;
  totalDandas: number;
  bestShotDandas: number;
  bestCombo: number;
  currentMultiplier: number;
  liveDandas: number;
  coinsEarned: number;
  attempts: AttemptSummary[];
  lastAttemptSummary: AttemptSummary | null;
}
