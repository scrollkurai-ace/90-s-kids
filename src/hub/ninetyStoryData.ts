import type { StreetGameId } from '../engine/types';

export type StoryMoodId = '4:15' | '4:45' | '5:15' | '5:45' | '6:15';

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

export interface LifestyleCardSpec {
  id: string;
  kicker: string;
  title: string;
  description: string;
}

export const NINETY_STORY_KICKER = '90s Street Chronicle';
export const NINETY_STORY_HEADING = '4:30 PM: Life Before Wi-Fi';
export const NINETY_STORY_SUBHEAD =
  'Before group chats and push alerts, the whole lane gathered on warm asphalt until the streetlights flickered amber.';

export const NINETY_GOLDEN_DAYS_QUOTES: readonly string[] = [
  'No group chat needed — wherever five Hero cycles stood leaned by the wall, the gang was already there.',
  'No battery percentage to watch, only how much daylight remained before the sodium streetlamp hummed awake.',
  'A bruised shin from Lagori and chalk dust on school shorts meant it was a proper Tuesday evening.',
  'Whoever brought the sponge ball or the sharpest wooden Gilli got automatic captain rights in the lane.',
  'Mother’s balcony whistle at 6:30 PM was the only push notification that could end sudden death.',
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
    title: 'Play Instant · Zero Login',
    description:
      'Zero accounts or installs. Open any classic in one tap and keep progress right on this device.',
  },
];

export const NINETY_SHARE_TEMPLATES: readonly ((url: string, statsSummary: string) => string)[] = [
  (url, statsSummary) =>
    `Remember 5:30 PM in the lane before Wi-Fi? Chalk circles, 7 stacked stones & streetlamp curfews — come settle old scores in GULLY LEGENDS (${statsSummary}): ${url}`,
  (url, statsSummary) =>
    `Calling the 90s gully gang! Goli, Lagori, Gilli Danda & Bambaram playable right in the browser with zero login (${statsSummary}). Step up before dinner call: ${url}`,
  (url, statsSummary) =>
    `Who still holds the longest Gilli hit and cleanest Lagori restack in our batch? Jump onto GULLY LEGENDS (${statsSummary}) and post your score: ${url}`,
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
