import type { StreetGameModule } from '../gameRegistry';
import { LagoriGame } from './LagoriGame';

export { LagoriGame } from './LagoriGame';
export type { ILagoriOverlay, LagoriOverlayCallbacks } from './LagoriOverlay';
export * from './rules';
export * from './types';

export const LAGORI_GAME_MODULE: StreetGameModule = {
  id: 'lagori',
  title: 'SEVEN STONES',
  subtitle: 'Lagori Street Stack',
  badge: 'PLAY',
  status: 'playable',
  accentColor: '#d96b43',
  mount: (context) => new LagoriGame(context),
};
