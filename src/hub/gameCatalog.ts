import type { StreetGameModule } from '../games/gameRegistry';

export interface Phase2TeaserMeta {
  description: string;
  mechanicTag: string;
}

export const COMING_SOON_GAMES: StreetGameModule[] = [
  {
    id: 'lagori',
    title: 'SEVEN STONES',
    subtitle: 'Lagori Street Stack',
    badge: 'PHASE 2',
    status: 'coming_soon',
    accentColor: '#d96b43',
  },
  {
    id: 'gilli-danda',
    title: 'GILLI DANDA',
    subtitle: 'Peg-Flick Slugger',
    badge: 'PHASE 2',
    status: 'coming_soon',
    accentColor: '#f5b971',
  },
  {
    id: 'bambaram',
    title: 'BAMBARAM',
    subtitle: 'Spinning Top Battle',
    badge: 'PHASE 2',
    status: 'coming_soon',
    accentColor: '#38b764',
  },
];

export const PHASE2_TEASERS: Record<string, Phase2TeaserMeta> = {
  lagori: {
    description:
      'Smash the 7-stone river slate tower with a rubber ball, then dash and re-stack every stone before the gully squad tags you out!',
    mechanicTag: 'TOWER SMASH • DODGE & STACK',
  },
  'gilli-danda': {
    description:
      'Flip the tapered wooden gilli out of the brick pit and time a thunderous danda swing across the compound before dusk!',
    mechanicTag: 'TIMING SLUGGER • DISTANCE RECORD',
  },
  bambaram: {
    description:
      'Wind your cotton cord tight, whip-launch a heavy tamarind top, and chip rival tops clean out of the lime-chalk arena!',
    mechanicTag: 'CORD SNAP • ARENA KNOCKOUT',
  },
};
