import type { AnalyticsRingBuffer } from '../engine/analytics';
import type { JuiceManager } from '../engine/juice';
import type { IAudioEngine, IStorageService, StreetGameId } from '../engine/types';
import { BAMBARAM_GAME_MODULE } from './bambaram/index';
import { GILLI_DANDA_GAME_MODULE } from './gilli-danda/index';
import { GOLI_GAME_MODULE } from './goli/index';
import { GULLY_PROTOCOL_MODULE } from './gully-protocol/index';
import { LAGORI_GAME_MODULE } from './lagori/index';

export type { StreetGameId };

export interface GameLaunchContext {
  container: HTMLElement;
  audio: IAudioEngine;
  storage: IStorageService;
  juice?: JuiceManager;
  analytics?: AnalyticsRingBuffer;
  mode: 'rival' | 'daily' | 'endless';
  rivalId?: string;
  startStage?: 1 | 2 | 3;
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

export const GAME_REGISTRY: Record<StreetGameId, StreetGameModule> = {
  'gully-protocol': GULLY_PROTOCOL_MODULE,
  goli: GOLI_GAME_MODULE,
  lagori: LAGORI_GAME_MODULE,
  'gilli-danda': GILLI_DANDA_GAME_MODULE,
  bambaram: BAMBARAM_GAME_MODULE,
};

export const ALL_REGISTERED_GAMES: readonly StreetGameModule[] = [
  GOLI_GAME_MODULE,
  LAGORI_GAME_MODULE,
  GILLI_DANDA_GAME_MODULE,
  BAMBARAM_GAME_MODULE,
  GULLY_PROTOCOL_MODULE,
];

export function getRegisteredGameModule(id: StreetGameId): StreetGameModule {
  return GAME_REGISTRY[id] ?? GOLI_GAME_MODULE;
}
