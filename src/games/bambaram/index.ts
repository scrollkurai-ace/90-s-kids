import type { StreetGameModule } from '../gameRegistry';
import { BambaramGame } from './BambaramGame';

export const BAMBARAM_GAME_MODULE: StreetGameModule = {
  id: 'bambaram',
  title: 'BAMBARAM',
  subtitle: 'Spinning Top Battle',
  badge: 'PLAY',
  status: 'playable',
  accentColor: '#38b764',
  mount: (context) =>
    new BambaramGame({
      context,
    }),
};
