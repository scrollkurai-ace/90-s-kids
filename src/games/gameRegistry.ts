import type { IAudioEngine, IStorageService } from '../engine/types';

export interface GameLaunchContext {
  container: HTMLElement;
  audio: IAudioEngine;
  storage: IStorageService;
  mode: 'rival' | 'daily';
  rivalId?: string;
  onExitToHub: () => void;
  onOpenLocker: () => void;
}

export interface MountedGameSession {
  destroy: () => void;
}

export interface StreetGameModule {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  status: 'playable' | 'coming_soon';
  accentColor: string;
  mount?: (ctx: GameLaunchContext) => MountedGameSession;
}
