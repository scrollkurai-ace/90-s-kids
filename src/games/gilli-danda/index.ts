import type { StreetGameModule } from '../gameRegistry';
import { GilliDandaGame } from './GilliDandaGame';

export const GILLI_DANDA_GAME_MODULE: StreetGameModule = {
  id: 'gilli-danda',
  title: 'GILLI DANDA',
  subtitle: 'Peg-Flick Slugger',
  badge: 'PLAY',
  status: 'playable',
  accentColor: '#f5b971',
  mount: (context) => new GilliDandaGame(context),
};

export * from './types';
export * from './rules';
export { GilliDandaGame } from './GilliDandaGame';
