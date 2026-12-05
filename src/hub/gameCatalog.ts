import type { SaveData, StreetGameId } from '../engine/types';
import {
  GAME_REGISTRY,
  getRegisteredGameModule,
  type StreetGameModule,
} from '../games/gameRegistry';
import { RIVALS } from '../games/goli/rivals';
import { getCardArtworkPath } from './villageArtwork';

export const PHASE2_GAMES: StreetGameModule[] = [
  {
    ...GAME_REGISTRY.lagori,
    status: 'playable',
    badge: 'PLAY',
  },
  {
    ...GAME_REGISTRY['gilli-danda'],
    status: 'playable',
    badge: 'PLAY',
  },
  {
    ...GAME_REGISTRY.bambaram,
    status: 'playable',
    badge: 'PLAY',
  },
];

export const STREET_GAMES: Record<StreetGameId, StreetGameModule> = GAME_REGISTRY;

export function getGameModuleById(id: StreetGameId): StreetGameModule {
  return getRegisteredGameModule(id);
}

export type WorkbenchCategoryId =
  | 'all'
  | 'aim-flick'
  | 'action-dodge'
  | 'timing-rhythm'
  | 'arena-clash';

export type WorkbenchQuickFilterId =
  | 'all'
  | 'most-played'
  | 'quick-rounds'
  | 'favorites';

export interface WorkbenchGameStep {
  step: string;
  title: string;
  detail: string;
}

export interface WorkbenchGameSpec {
  id: StreetGameId;
  title: string;
  localAlias: string;
  categoryId: Exclude<WorkbenchCategoryId, 'all'>;
  categoryLabel: string;
  shortcutKey: '0' | '1' | '2' | '3' | '4';
  accentColor: string;
  artworkPath: string;
  artworkAlt: string;
  artworkCaption: string;
  memoryLine: string;
  howItWorks: [WorkbenchGameStep, WorkbenchGameStep, WorkbenchGameStep];
  controlPills: string[];
  filters: Array<Exclude<WorkbenchQuickFilterId, 'all' | 'most-played' | 'favorites'>>;
  rulesSummary: string[];
}

export const PROTOCOL_WORKBENCH_GAME: WorkbenchGameSpec = {
  id: 'gully-protocol',
  title: 'GULLY PROTOCOL: 1998',
  localAlias: '3-Stage Story Arc',
  categoryId: 'action-dodge',
  categoryLabel: 'Story Side-Scroller',
  shortcutKey: '0',
  accentColor: '#facc15',
  artworkPath: getCardArtworkPath('gully-protocol'),
  artworkAlt: '90s kids running down a golden-hour village street',
  artworkCaption: '5:30 PM · Streetlight Run',
  memoryLine:
    '1998, 5:30 PM — no Wi-Fi, no battery warnings, just Gully Kid ’98 vs Rogue Scroll Bots until the 6:30 PM streetlights glowed.',
  howItWorks: [
    {
      step: '1',
      title: 'Back Lane Sprint',
      detail: 'Jump puddles & Danda-smash Scroll Bots across 4:30 PM back lanes',
    },
    {
      step: '2',
      title: '₹1 Ice-Stick Rush',
      detail: 'Snag Orange Ice-Sticks for 6s Sugar Rush invincibility & marble magnetism',
    },
    {
      step: '3',
      title: 'Unplug Bell Boss',
      detail: 'Whack 5 golden counter-orbs back at the Giant Notification Bell',
    },
  ],
  controlPills: ['Space / Jump', 'X / Danda Smash', '~2 Min Story'],
  filters: ['quick-rounds'],
  rulesSummary: [
    'Space / ArrowUp / W jumps and double-jumps with 100ms coyote time and 120ms buffer.',
    'X / ArrowRight / Tap swings your wooden Danda to shatter Scroll Bots & deflect boss orbs.',
    'Clear all 3 episodes under the 6:15 PM sodium lamps to earn +150 Street Coins.',
  ],
};

export const WORKBENCH_GAMES: WorkbenchGameSpec[] = [
  {
    id: 'goli',
    title: 'Goli',
    localAlias: 'Marbles / Kanche',
    categoryId: 'aim-flick',
    categoryLabel: 'Aim & Flick',
    shortcutKey: '1',
    accentColor: '#facc15',
    artworkPath: getCardArtworkPath('goli'),
    artworkAlt: '90s kids aiming glass Goli marbles inside a golden-hour chalk circle',
    artworkCaption: '4:15 PM · Chalk Ring',
    memoryLine:
      "4 PM chalk circles on warm asphalt — thumb-cocking glass kanches to knock your friend's Raja out of the ring.",
    howItWorks: [
      {
        step: '1',
        title: 'Slide & Aim',
        detail: 'Tap the launch arc to reposition, then pull back to aim your shot',
      },
      {
        step: '2',
        title: 'Bank & Knock',
        detail: 'Carom off bricks & bottle caps to blast targets out of the chalk ring',
      },
      {
        step: '3',
        title: 'Rule the Chowk',
        detail: 'Beat 5 rivals, Golden Raja Sudden Death (+2), Daily & Endless',
      },
    ],
    controlPills: ['Touch / Mouse', '~60s Round', '5 Rivals + Daily'],
    filters: ['quick-rounds'],
    rulesSummary: [
      'Knock 4 target marbles outside the chalk circle before your rival clears them.',
      'Landing in a trench or drain gap counts as a foul and re-spots one scored marble.',
      'Tied boards & Boss #5 spawn the Golden Raja Goli (+2 pts) in Sudden Death.',
    ],
  },
  {
    id: 'lagori',
    title: 'Seven Stones',
    localAlias: 'Lagori / Ezhu Kallu',
    categoryId: 'action-dodge',
    categoryLabel: 'Action & Dodge',
    shortcutKey: '2',
    accentColor: '#fb923c',
    artworkPath: getCardArtworkPath('lagori'),
    artworkAlt: '90s kids stacking Seven Stones river slates in a sunlit village lane',
    artworkCaption: '4:45 PM · River Slates',
    memoryLine:
      'Seven flat river slates stacked in the lane — one sharp throw to scatter them, then sprint and rebuild before getting pegged.',
    howItWorks: [
      {
        step: '1',
        title: 'Shatter Stack',
        detail: 'Flick the rubber ball in 3 throws to scatter all 7 stacked stones',
      },
      {
        step: '2',
        title: 'Scoop & Dodge',
        detail: 'Drag to weave around defending fielders and pick up fallen slates',
      },
      {
        step: '3',
        title: 'Restack 7/7',
        detail: 'Carry each stone back onto the center chalk ring to clear the wave',
      },
    ],
    controlPills: ['Touch / Mouse', '~60s Round', '3 Hearts'],
    filters: ['quick-rounds'],
    rulesSummary: [
      'Watch for the 0.45s red defender throw telegraph line before dodging clear.',
      'Barely evading a fast throw scores a +25 CLOSE CALL! bonus.',
      'Re-stacking all 7 stones restores +1 heart and ramps up defender speed.',
    ],
  },
  {
    id: 'gilli-danda',
    title: 'Gilli Danda',
    localAlias: 'Tip-Cat',
    categoryId: 'timing-rhythm',
    categoryLabel: 'Timing & Rhythm',
    shortcutKey: '3',
    accentColor: '#eab308',
    artworkPath: getCardArtworkPath('gilli-danda'),
    artworkAlt: '90s kids flipping and whacking a wooden Gilli Danda peg down a village lane',
    artworkCaption: '5:15 PM · Dirt Pit',
    memoryLine:
      'Popping the tapered wooden peg out of a brick pit, juggling it mid-air, and whacking it past the compound gate.',
    howItWorks: [
      {
        step: '1',
        title: 'Flip the Gilli',
        detail: 'Tap or press Space inside the meter zone to pop the peg skyward',
      },
      {
        step: '2',
        title: 'Juggle or Smash',
        detail: 'Outer gold zone chains Tip-Juggles (up to x4); green bullseye triggers Full Smash',
      },
      {
        step: '3',
        title: 'Tally Dandas',
        detail: 'Beat roving fielders across 3 attempts to set a compound distance record',
      },
    ],
    controlPills: ['Tap / Space', '~45s Round', '3 Attempts'],
    filters: ['quick-rounds'],
    rulesSummary: [
      'Chain up to 3 Tip-Juggles (x2, x3, x4) before timing your Full Danda Smash.',
      'If an outfielder catches your gilli on the full before it bounces, you are out!',
      'Final distance is scored in traditional stick lengths (Dandas) across 3 tries.',
    ],
  },
  {
    id: 'bambaram',
    title: 'Bambaram',
    localAlias: 'Spinning Top',
    categoryId: 'arena-clash',
    categoryLabel: 'Arena Clash',
    shortcutKey: '4',
    accentColor: '#4ade80',
    artworkPath: getCardArtworkPath('bambaram'),
    artworkAlt: '90s kids spinning wooden Bambaram tops on packed village earth at dusk',
    artworkCaption: '5:45 PM · Packed Earth',
    memoryLine:
      'Coiling cotton twine tight around a tamarind wood top, snapping it onto packed earth, and chipping rival tops out of the ring.',
    howItWorks: [
      {
        step: '1',
        title: 'Whip Launch',
        detail: 'Pull cord tension into the 82–96% gold zone for an instant Turbo Spin',
      },
      {
        step: '2',
        title: 'Steer & Nail Bash',
        detail: 'Drag to carve the arena; tap or press Space for a +35% knockback lunge',
      },
      {
        step: '3',
        title: 'Hold RPM',
        detail: 'Grab Spin Sparks (+22% RPM) and bash rival tops over the chalk line',
      },
    ],
    controlPills: ['Drag + Bash', '~60s Round', 'Wave Survival'],
    filters: [],
    rulesSummary: [
      'Nail Bash unleashes a directional lunge with metal-clash sparks and heavy knockback.',
      'Keep your top spinning above 0% RPM and stay inside the lime-chalk ring.',
      'Clearing each wave boosts your top by +20% RPM before heavier bosses enter.',
    ],
  },
];

export const WORKBENCH_CATEGORIES: ReadonlyArray<{
  id: WorkbenchCategoryId;
  label: string;
  count: number;
}> = [
  { id: 'all', label: 'All Street Games', count: WORKBENCH_GAMES.length },
  {
    id: 'aim-flick',
    label: 'Aim & Flick',
    count: WORKBENCH_GAMES.filter((g) => g.categoryId === 'aim-flick').length,
  },
  {
    id: 'action-dodge',
    label: 'Action & Dodge',
    count: WORKBENCH_GAMES.filter((g) => g.categoryId === 'action-dodge').length,
  },
  {
    id: 'timing-rhythm',
    label: 'Timing & Rhythm',
    count: WORKBENCH_GAMES.filter((g) => g.categoryId === 'timing-rhythm').length,
  },
  {
    id: 'arena-clash',
    label: 'Arena Clash',
    count: WORKBENCH_GAMES.filter((g) => g.categoryId === 'arena-clash').length,
  },
];

export const WORKBENCH_QUICK_FILTERS: ReadonlyArray<{
  id: WorkbenchQuickFilterId;
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'most-played', label: 'Most Played' },
  { id: 'quick-rounds', label: '1-Min Rounds' },
  { id: 'favorites', label: 'Favorites' },
];

export const GULLY_90S_FACTS: readonly string[] = [
  'Before pocket screens, chalk circles drawn with stolen classroom chalk turned any dead-end lane into a Goli championship.',
  'In real Seven Stones (Lagori), shouting "Lagori!" after re-stacking the seventh slate froze the fielding squad on the spot.',
  'A well-timed Gilli Danda flip followed by two mid-air tip-juggles earned double street bragging rights — measured strictly by stick length.',
  'Kids wrapped cotton twine around tamarind-wood Bambarams and soaked the steel nail in wax so it would bite clean into packed earth.',
  'A prized soda-bottle Banta marble ("Banta Goli") was the undisputed boss striker of 90s schoolbags.',
  'Every evening ended only when the streetlights flickered amber or someone’s mother leaned over the balcony yelling dinner was ready.',
];

export function getWorkbenchGameById(id: StreetGameId): WorkbenchGameSpec {
  if (id === 'gully-protocol') {
    return PROTOCOL_WORKBENCH_GAME;
  }
  return WORKBENCH_GAMES.find((g) => g.id === id) ?? WORKBENCH_GAMES[0];
}

export function getTrendingGameLabel(id: StreetGameId | string): string {
  switch (id) {
    case 'goli':
      return 'Goli';
    case 'lagori':
      return 'Seven Stones (Lagori)';
    case 'gilli-danda':
      return 'Gilli Danda';
    case 'bambaram':
      return 'Bambaram';
    case 'gully-protocol':
      return 'Gully Protocol: 1998';
    default:
      return 'Goli';
  }
}

export function getNextUnlockedRivalId(save: SaveData): string {
  const sorted = [...RIVALS].sort((a, b) => a.order - b.order);
  for (let i = 0; i < sorted.length; i += 1) {
    const rival = sorted[i];
    const prev = i > 0 ? sorted[i - 1] : null;
    const prevProg = prev ? save.rivals[prev.id] : null;
    const unlocked =
      rival.order === 1 || Boolean(prevProg && (prevProg.wins > 0 || prevProg.stars > 0));
    const won = (save.rivals[rival.id]?.wins ?? 0) > 0;
    if (unlocked && !won) {
      return rival.id;
    }
  }
  return sorted[0].id;
}

export function formatGamePersonalBest(gameId: StreetGameId, save: SaveData): string {
  switch (gameId) {
    case 'goli': {
      const sorted = [...RIVALS].sort((a, b) => a.order - b.order);
      const beaten = sorted.filter((r) => (save.rivals[r.id]?.wins ?? 0) > 0).length;
      const stars = sorted.reduce((sum, r) => sum + (save.rivals[r.id]?.stars ?? 0), 0);
      if (beaten === 0 && save.bestEndlessStreak > 0) {
        return `Endless ${save.bestEndlessStreak} · 0/5 Rivals`;
      }
      return `${beaten}/5 Rivals · ${stars}/15 ★`;
    }
    case 'lagori':
      return `Best W${save.lagoriBestWave} · ${save.lagoriBestScore} pts`;
    case 'gilli-danda':
      return `Best ${save.gilliBestDandas}D · x${save.gilliBestCombo}`;
    case 'bambaram':
      return `Best W${save.bambaramBestWave} · ${save.bambaramBestKO} KO`;
    case 'gully-protocol':
      return save.protocolCleared && save.protocolBestTimeMs !== null
        ? `Cleared · ${(save.protocolBestTimeMs / 1000).toFixed(1)}s`
        : `${save.protocolBestScore} pts`;
  }
}

export function computeGamesTriedCount(save: SaveData): number {
  const tried = new Set<string>(save.recentGames);
  if (
    save.tutorialSeen ||
    save.bestEndlessStreak > 0 ||
    Object.keys(save.daily.history).length > 0 ||
    Object.values(save.rivals).some((r) => r.wins > 0)
  ) {
    tried.add('goli');
  }
  if (save.lagoriBestWave > 0 || save.lagoriBestScore > 0) {
    tried.add('lagori');
  }
  if (save.gilliBestDandas > 0 || save.gilliBestCombo > 0) {
    tried.add('gilli-danda');
  }
  if (save.bambaramBestWave > 0 || save.bambaramBestKO > 0) {
    tried.add('bambaram');
  }
  return WORKBENCH_GAMES.filter((g) => tried.has(g.id)).length;
}

export function renderGameEmblemSvg(gameId: StreetGameId, size = 40): string {
  switch (gameId) {
    case 'goli':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
        <defs>
          <radialGradient id="wb-goli-grad" cx="35%" cy="30%" r="70%">
            <stop offset="0%" stop-color="#fef9c3"/>
            <stop offset="45%" stop-color="#facc15"/>
            <stop offset="100%" stop-color="#a16207"/>
          </radialGradient>
        </defs>
        <rect width="32" height="32" rx="8" fill="#18181b" stroke="#27272a" stroke-width="1.5"/>
        <circle cx="16" cy="16" r="10.5" fill="url(#wb-goli-grad)" stroke="#121214" stroke-width="1.4"/>
        <path d="M9 20 C13 10, 19 22, 23 12" stroke="#121214" stroke-width="2.4" stroke-linecap="round" fill="none" opacity="0.65"/>
        <ellipse cx="12" cy="11" rx="2.8" ry="1.7" transform="rotate(-30 12 11)" fill="#ffffff" opacity="0.9"/>
      </svg>`;
    case 'lagori':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#18181b" stroke="#27272a" stroke-width="1.5"/>
        <rect x="7" y="23" width="18" height="3.2" rx="1" fill="#ea580c" stroke="#121214" stroke-width="0.9"/>
        <rect x="8" y="19.5" width="16" height="3.2" rx="1" fill="#facc15" stroke="#121214" stroke-width="0.9"/>
        <rect x="9" y="16" width="14" height="3.2" rx="1" fill="#fb923c" stroke="#121214" stroke-width="0.9"/>
        <rect x="10" y="12.5" width="12" height="3.2" rx="1" fill="#fde047" stroke="#121214" stroke-width="0.9"/>
        <rect x="11.5" y="9" width="9" height="3.2" rx="1" fill="#ea580c" stroke="#121214" stroke-width="0.9"/>
        <rect x="12.5" y="5.8" width="7" height="2.8" rx="1" fill="#fef08a" stroke="#121214" stroke-width="0.9"/>
        <circle cx="24.5" cy="9" r="3.2" fill="#4ade80" stroke="#121214" stroke-width="1"/>
      </svg>`;
    case 'gilli-danda':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#18181b" stroke="#27272a" stroke-width="1.5"/>
        <line x1="7" y1="24" x2="25" y2="8" stroke="#121214" stroke-width="5.5" stroke-linecap="round"/>
        <line x1="7" y1="24" x2="25" y2="8" stroke="#facc15" stroke-width="3.2" stroke-linecap="round"/>
        <polygon points="8,8 17,10.5 15.5,13.5 6.5,11" fill="#fb923c" stroke="#121214" stroke-width="1"/>
        <rect x="17" y="21.5" width="9" height="3.5" rx="1" fill="#3f3f46" stroke="#121214" stroke-width="1"/>
      </svg>`;
    case 'bambaram':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#18181b" stroke="#27272a" stroke-width="1.5"/>
        <ellipse cx="16" cy="24.5" rx="9" ry="2.5" fill="none" stroke="#4ade80" stroke-width="1.4" stroke-dasharray="3 2"/>
        <polygon points="9,10 23,10 19,21 13,21" fill="#fb923c" stroke="#121214" stroke-width="1.2"/>
        <rect x="10.5" y="12.2" width="11" height="2.8" fill="#facc15"/>
        <rect x="15" y="5.5" width="2" height="4.5" rx="0.8" fill="#fafafa"/>
        <line x1="16" y1="21" x2="16" y2="25" stroke="#fde047" stroke-width="2" stroke-linecap="round"/>
      </svg>`;
    case 'gully-protocol':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" shape-rendering="crispEdges" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#121214" stroke="#facc15" stroke-width="1.5"/>
        <circle cx="24" cy="8" r="5" fill="#facc15" opacity="0.22"/>
        <rect x="23" y="6" width="3" height="2" fill="#fef08a"/>
        <rect x="25" y="8" width="2" height="19" fill="#3f3f46"/>
        <rect x="8" y="9" width="8" height="2" fill="#ef4444"/>
        <rect x="6" y="10" width="2" height="2" fill="#ef4444"/>
        <rect x="9" y="11" width="6" height="5" fill="#fde68a"/>
        <rect x="8" y="16" width="8" height="6" fill="#facc15"/>
        <rect x="16" y="15" width="7" height="2" fill="#fb923c"/>
        <rect x="9" y="22" width="2" height="5" fill="#3b82f6"/>
        <rect x="13" y="22" width="2" height="5" fill="#3b82f6"/>
        <rect x="5" y="27" width="22" height="1" fill="#3f3f46"/>
      </svg>`;
  }
}
