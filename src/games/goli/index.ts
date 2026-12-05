import { createGoliOverlays } from '../../ui/goliOverlays';
import type { StreetGameModule } from '../gameRegistry';
import { GoliGame } from './GoliGame';

export const GOLI_GAME_MODULE: StreetGameModule = {
  id: 'goli',
  title: 'Goli (Kanche)',
  subtitle: '90s Street Marble Shootout',
  badge: 'PLAYABLE',
  status: 'playable',
  accentColor: '#f5b971',
  mount: (context) =>
    new GoliGame({
      context,
      overlayFactory: createGoliOverlays,
    }),
};
