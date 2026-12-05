import type { StreetGameId } from '../engine/types';
import { VILLAGE_ARTWORK_PATHS } from './villageArtwork';

export type StoryMoodId = '4:15' | '4:30' | '4:45' | '5:15' | '5:30' | '5:45' | '6:15';

export interface StoryMoodSpec {
  moodId: StoryMoodId;
  duskHue: string;
  lampIntensity: number;
  moodLabel: string;
}

export interface StoryChapterSpec {
  id: string;
  time: string;
  title: string;
  headline: string;
  description: string;
  gameId: StreetGameId;
  ctaLabel: string;
  mood: StoryMoodSpec;
}

export interface ProtocolEpisodeSpec {
  id: string;
  stage: 1 | 2 | 3;
  episodeNumber: '01' | '02' | '03';
  timeLabel: string;
  venueLabel: string;
  title: string;
  highlightSubject: string;
  description: string;
  memoryTip: string;
  ctaLabel: string;
  accentColor: string;
  mood: StoryMoodSpec;
}

export interface LifestyleCardSpec {
  id: string;
  kicker: string;
  title: string;
  description: string;
}

export interface OpeningStoryBeat {
  beatNumber: 1 | 2 | 3;
  id: string;
  timeLabel: string;
  kicker: string;
  title: string;
  headline: string;
  narrative: string;
  artworkPath: string;
  artworkAlt: string;
  mood: StoryMoodSpec;
}

export const NINETY_STORY_KICKER = '4:30 PM: Life Before Wi-Fi · 1998 Story';
export const NINETY_STORY_HEADING = 'GULLY PROTOCOL: 1998';
export const NINETY_STORY_LEAD =
  '1998, 5:30 PM. No Wi-Fi, no battery warnings—just chalk on the road until the streetlights came on.';
export const NINETY_STORY_SUBHEAD =
  'Rogue Scroll Bots are erasing Summer Vacation. Grab your wooden Danda, snag a ₹1 Orange Ice-Stick, and take back the street across 3 punchy 16-bit episodes.';
export const NINETY_STORY_CTA_LABEL = 'PLAY THE 2-MIN STORY ▶';

export const PROTOCOL_HERO_SPEC = {
  kicker: NINETY_STORY_KICKER,
  heading: NINETY_STORY_HEADING,
  lead: NINETY_STORY_LEAD,
  subhead: NINETY_STORY_SUBHEAD,
  ctaLabel: NINETY_STORY_CTA_LABEL,
} as const;

export const OPENING_STORY_BEATS: readonly OpeningStoryBeat[] = [
  {
    beatNumber: 1,
    id: 'beat-1',
    timeLabel: '4:05 PM',
    kicker: 'Memory 1 of 3 · 4:05 PM',
    title: 'The School Bell & The Thinnai',
    headline: '4:05 PM · The School Bell & The Thinnai',
    narrative:
      'Canvas school bags hit the front veranda. No phones to charge—just the clink of glass marbles in your pocket and bare feet hitting warm red mud.',
    artworkPath: VILLAGE_ARTWORK_PATHS.villageBg,
    artworkAlt:
      'A golden-hour 1990s village street with terracotta-roofed houses, front verandas, a parked bicycle, and kids gathering to play',
    mood: {
      moodId: '4:30',
      duskHue: 'rgba(245, 158, 11, 0.16)',
      lampIntensity: 0.72,
      moodLabel: '4:05 PM Golden Afternoon Thinnai',
    },
  },
  {
    beatNumber: 2,
    id: 'beat-2',
    timeLabel: '5:15 PM',
    kicker: 'Memory 2 of 3 · 5:15 PM',
    title: 'Under the Neem Tree',
    headline: '5:15 PM · Under the Neem Tree',
    narrative:
      'Seven flat stones stacked in the middle of the lane. One piece of stolen chalk. Everybody on the street—from 8 to 16—playing together till sunset.',
    artworkPath: VILLAGE_ARTWORK_PATHS.lagori,
    artworkAlt:
      'Seven flat terracotta and slate Lagori stones stacked inside a white chalk ring beside a stitched red rubber ball',
    mood: {
      moodId: '5:15',
      duskHue: 'rgba(217, 119, 6, 0.16)',
      lampIntensity: 0.96,
      moodLabel: '5:15 PM Under the Neem Tree',
    },
  },
  {
    beatNumber: 3,
    id: 'beat-3',
    timeLabel: '6:15 PM',
    kicker: 'Memory 3 of 3 · 6:15 PM',
    title: 'Before the Streetlights Hum',
    headline: '6:15 PM · Before the Streetlights Hum',
    narrative:
      "The yellow lamp flickers on. Mom's voice echoes from the gate: 'Come inside!' And every kid begs for the same thing—just one last round.",
    artworkPath: VILLAGE_ARTWORK_PATHS.heroStory,
    artworkAlt:
      'Barefoot kids smiling and running down a glowing 1990s village lane as warm tungsten streetlights flicker on',
    mood: {
      moodId: '6:15',
      duskHue: 'rgba(250, 204, 21, 0.14)',
      lampIntensity: 1.24,
      moodLabel: '6:15 PM Before the Streetlights Hum',
    },
  },
];

export const NINETY_GOLDEN_DAYS_QUOTES: readonly string[] = [
  'No group chat needed — wherever five Hero cycles stood leaned by the wall, the gang was already there.',
  'No battery percentage to watch, only how much daylight remained before the sodium streetlamp hummed awake.',
  'A bruised shin from Lagori and chalk dust on school shorts meant it was a proper Tuesday evening.',
  'Whoever brought the sponge ball or the sharpest wooden Gilli got automatic captain rights in the lane.',
  'Mother’s balcony whistle at 6:30 PM was the only push notification that could end sudden death.',
];

export const PROTOCOL_EPISODES: readonly ProtocolEpisodeSpec[] = [
  {
    id: 'episode-1',
    stage: 1,
    episodeNumber: '01',
    timeLabel: '4:30 PM',
    venueLabel: '4:30 PM Back Lane',
    title: 'Every Game Needs a Hero',
    highlightSubject: "Gully Kid '98",
    description:
      "School bags tossed indoors, handkerchief tied tight, wooden Danda in hand — Gully Kid '98 charges down the warm back lane.",
    memoryTip:
      'Memory Tip: Double-jump street puddles and Danda-smash hovering Scroll Bots before reaching the lane bell.',
    ctaLabel: 'Jump In →',
    accentColor: '#fb923c',
    mood: {
      moodId: '4:30',
      duskHue: 'rgba(245, 158, 11, 0.16)',
      lampIntensity: 0.72,
      moodLabel: '4:30 PM Back Lane Golden Hour',
    },
  },
  {
    id: 'episode-2',
    stage: 2,
    episodeNumber: '02',
    timeLabel: '5:30 PM',
    venueLabel: '5:30 PM Bazaar',
    title: 'Every Hero Needs a Powerup',
    highlightSubject: '₹1 Orange Ice-Stick',
    description:
      'Swaying kites and chai stalls down Bazaar Street — snap a ₹1 Orange Ice-Stick for 6 seconds of unstoppable Sugar Rush.',
    memoryTip:
      'Memory Tip: Sugar Rush turns the lane gold, pulls nearby marbles in, and smashes bots on contact.',
    ctaLabel: 'Jump In →',
    accentColor: '#facc15',
    mood: {
      moodId: '5:30',
      duskHue: 'rgba(251, 146, 60, 0.20)',
      lampIntensity: 0.98,
      moodLabel: '5:30 PM Bazaar Sunset Rush',
    },
  },
  {
    id: 'episode-3',
    stage: 3,
    episodeNumber: '03',
    timeLabel: '6:15 PM',
    venueLabel: '6:15 PM Curfew',
    title: 'Every Hero Needs a Theme',
    highlightSubject: 'Giant Notification Bell Boss',
    description:
      'Sodium streetlamps buzz awake over #121214 asphalt — unplug the Giant Notification Bell before the 6:30 PM dinner call.',
    memoryTip:
      'Memory Tip: Hop sweeping red ping-waves and whack 5 golden counter-orbs back at the Bell Boss!',
    ctaLabel: 'Jump In →',
    accentColor: '#4ade80',
    mood: {
      moodId: '6:15',
      duskHue: 'rgba(250, 204, 21, 0.14)',
      lampIntensity: 1.24,
      moodLabel: '6:15 PM Streetlight Curfew Showdown',
    },
  },
];

export const NINETY_STORY_CHAPTERS: readonly StoryChapterSpec[] = [
  {
    id: 'chapter-goli',
    time: '4:15 PM',
    title: 'Pocket Glass & Chalk Dust',
    headline: '4:15 PM · Pocket Glass & Chalk Dust',
    description:
      "School bags dropped at the door, trouser pockets rattling with cat's-eye marbles, chalk circles drawn on warm asphalt.",
    gameId: 'goli',
    ctaLabel: 'Play Goli →',
    mood: {
      moodId: '4:15',
      duskHue: 'rgba(245, 158, 11, 0.14)',
      lampIntensity: 0.72,
      moodLabel: '4:15 PM Warm Sunlit Asphalt',
    },
  },
  {
    id: 'chapter-lagori',
    time: '4:45 PM',
    title: 'Seven Flat Stones & Barefoot Sprints',
    headline: '4:45 PM · Seven Flat Stones & Barefoot Sprints',
    description:
      'Stacking broken tiles mid-lane, shouting "LAGORI!" while dodging a wet rubber ball at full speed.',
    gameId: 'lagori',
    ctaLabel: 'Play Lagori →',
    mood: {
      moodId: '4:45',
      duskHue: 'rgba(234, 88, 12, 0.13)',
      lampIntensity: 0.85,
      moodLabel: '4:45 PM Terracotta Evening Breeze',
    },
  },
  {
    id: 'chapter-gilli-danda',
    time: '5:15 PM',
    title: 'Two Sticks, One Empty Street',
    headline: '5:15 PM · Two Sticks, One Empty Street',
    description:
      'A tapered wooden peg over a dirt pit—one flip, one mid-air smash, and bragging rights measured in stick lengths.',
    gameId: 'gilli-danda',
    ctaLabel: 'Play Gilli Danda →',
    mood: {
      moodId: '5:15',
      duskHue: 'rgba(217, 119, 6, 0.16)',
      lampIntensity: 0.96,
      moodLabel: '5:15 PM Golden Rooftop Shadows',
    },
  },
  {
    id: 'chapter-bambaram',
    time: '5:45 PM',
    title: 'String-Wound Fury Before Streetlights',
    headline: '5:45 PM · String-Wound Fury Before Streetlights',
    description:
      'Coiling cotton rope tight around a wooden top, snapping the wrist, and clashing iron nails until dusk.',
    gameId: 'bambaram',
    ctaLabel: 'Play Bambaram →',
    mood: {
      moodId: '5:45',
      duskHue: 'rgba(250, 204, 21, 0.19)',
      lampIntensity: 1.18,
      moodLabel: '5:45 PM Streetlamp Glow Awakening',
    },
  },
];

export const NINETY_LIFESTYLE_CARDS: readonly LifestyleCardSpec[] = [
  {
    id: 'streetlight-curfew',
    kicker: '6:30 PM',
    title: '6:30 PM Streetlight Curfew',
    description:
      'Amber streetlights meant one final sudden-death shot before somebody called down for dinner.',
  },
  {
    id: 'zero-pay-to-win',
    kicker: 'Pure Skill',
    title: 'Zero Pay-to-Win',
    description:
      'No energy timers, gems, or paid boosters—every striker unlock and lane streak is earned.',
  },
  {
    id: 'play-instant',
    kicker: 'Zero Login',
    title: 'Zero Login',
    description:
      'Zero accounts or installs. Open Gully Protocol: 1998 or any classic in one tap on this device.',
  },
];

export const NINETY_SHARE_TEMPLATES: readonly ((url: string, statsSummary: string) => string)[] = [
  (url, statsSummary) =>
    `1998, 5:30 PM before Wi-Fi: play GULLY PROTOCOL: 1998 + Goli, Lagori, Gilli Danda & Bambaram right in your browser (${statsSummary}): ${url}`,
  (url, statsSummary) =>
    `Calling the 90s gully gang! Unplug the Giant Notification Bell in GULLY PROTOCOL: 1998 & settle old scores with zero login (${statsSummary}): ${url}`,
  (url, statsSummary) =>
    `Who still holds the fastest 1998 curfew clear and cleanest Lagori restack in our batch? Jump onto GULLY LEGENDS (${statsSummary}): ${url}`,
];

export function buildNinetyGangShareText(
  url: string,
  options?: { gamesTried?: number; coins?: number; rank?: string; templateIndex?: number },
): string {
  const gamesTried = options?.gamesTried ?? 0;
  const coins = options?.coins ?? 0;
  const rank = options?.rank ?? 'Rookie';
  const statsSummary = `${rank} · ${gamesTried}/4 classics · ${coins} coins`;
  const idx = Math.abs(options?.templateIndex ?? 0) % NINETY_SHARE_TEMPLATES.length;
  return NINETY_SHARE_TEMPLATES[idx](url, statsSummary);
}
