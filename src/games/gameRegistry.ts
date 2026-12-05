import type { AnalyticsRingBuffer } from '../engine/analytics';
import type { JuiceManager } from '../engine/juice';
import type { IAudioEngine, IStorageService, StreetGameId } from '../engine/types';

export type { StreetGameId };

export interface GameLaunchContext {
  container: HTMLElement;
  audio: IAudioEngine;
  storage: IStorageService;
  juice?: JuiceManager;
  analytics?: AnalyticsRingBuffer;
  mode: 'rival' | 'daily' | 'endless';
  rivalId?: string;
  onExitToMap?: () => void;
  onExitToHub: () => void;
  onOpenLocker: () => void;
  onStartEndless?: () => void;
  onRoundComplete?: (gameId: StreetGameId) => void;
}

export interface MountedGameSession {
  destroy: () => void;
}

export interface StreetGameModule {
  id: StreetGameId;
  title: string;
  subtitle: string;
  badge: string;
  status: 'playable' | 'coming_soon';
  accentColor: string;
  mount?: (ctx: GameLaunchContext) => MountedGameSession;
}
