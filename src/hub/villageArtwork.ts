import type { StreetGameId } from '../engine/types';

export const VILLAGE_ARTWORK_PATHS = {
  villageBg: '/assets/village-street-bg.webp',
  heroStory: '/assets/hero-story-1998.webp',
  goli: '/assets/card-goli.webp',
  lagori: '/assets/card-lagori.webp',
  'gilli-danda': '/assets/card-gilli.webp',
  bambaram: '/assets/card-bambaram.webp',
  'gully-protocol': '/assets/hero-story-1998.webp',
} as const satisfies Record<'villageBg' | 'heroStory' | StreetGameId, string>;

export function getCardArtworkPath(gameId: StreetGameId): string {
  return VILLAGE_ARTWORK_PATHS[gameId] ?? VILLAGE_ARTWORK_PATHS.heroStory;
}

/**
 * Multi-layered golden-hour painterly SVG fallback rendered behind/under artwork images
 * or swapped cleanly if an external asset load is interrupted.
 */
export function renderVillageSceneFallbackSvg(className = ''): string {
  return `<svg class="${className}" viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="v-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#17141d"/>
        <stop offset="48%" stop-color="#4e2e24"/>
        <stop offset="82%" stop-color="#c96f2d"/>
        <stop offset="100%" stop-color="#5d3221"/>
      </linearGradient>
      <radialGradient id="v-lamp-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fef08a" stop-opacity="0.92"/>
        <stop offset="40%" stop-color="#facc15" stop-opacity="0.34"/>
        <stop offset="100%" stop-color="#ea580c" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="640" height="360" fill="url(#v-sky)"/>
    <ellipse cx="355" cy="182" rx="185" ry="95" fill="url(#v-lamp-glow)"/>
    <path d="M0 248 L640 238 L640 360 L0 360 Z" fill="#4f291c"/>
    <path d="M0 258 Q280 240 640 264 L640 360 L0 360 Z" fill="#693622"/>
    <!-- Terracotta tiled houses (left & right) -->
    <polygon points="0,104 168,148 168,266 0,266" fill="#2e1b18"/>
    <polygon points="0,98 182,150 166,158 0,114" fill="#6e2f20"/>
    <rect x="34" y="168" width="96" height="90" fill="#48281f"/>
    <circle cx="96" cy="176" r="24" fill="url(#v-lamp-glow)"/>
    <circle cx="96" cy="176" r="3.5" fill="#fef08a"/>
    <polygon points="468,144 640,94 640,266 468,266" fill="#281817"/>
    <polygon points="452,150 640,92 640,108 468,158" fill="#733121"/>
    <circle cx="520" cy="176" r="24" fill="url(#v-lamp-glow)"/>
    <circle cx="520" cy="176" r="3.5" fill="#fef08a"/>
    <!-- Neem foliage & streetlamp -->
    <path d="M0 0 Q140 16 196 92 Q122 104 54 78 L0 94 Z" fill="#131614"/>
    <rect x="332" y="102" width="5" height="148" fill="#221c20"/>
    <circle cx="350" cy="108" r="34" fill="url(#v-lamp-glow)"/>
    <circle cx="350" cy="108" r="4.5" fill="#fef9c3"/>
    <!-- Chalk circle & kids silhouettes playing -->
    <ellipse cx="322" cy="296" rx="68" ry="16" fill="none" stroke="#f5ead4" stroke-width="2" stroke-dasharray="6 4" opacity="0.55"/>
    <circle cx="268" cy="264" r="10" fill="#181214"/>
    <path d="M256 274 Q268 296 282 296 L262 298 Z" fill="#2d1e1c"/>
    <circle cx="366" cy="262" r="10" fill="#181214"/>
    <path d="M352 272 Q366 296 378 296 L354 298 Z" fill="#3b261e"/>
  </svg>`;
}
