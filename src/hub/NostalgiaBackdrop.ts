/**
 * Living 1990s Village Street Backdrop for the GULLY LEGENDS Home Workbench.
 * Layers the bespoke golden-hour village street artwork (`village-street-bg.webp`, with
 * immediate painterly SVG fallback), subtle mouse + scroll depth parallax, a radial
 * dark-charcoal legibility vignette, and a live ambient Canvas with flickering tungsten
 * porch/streetlamp halos, swaying neem-leaf shadows, golden play-area dust motes, and
 * dusk fireflies (`prefers-reduced-motion` aware + pause/resume lifecycle).
 */

import { themeManager } from '../engine/theme';
import type { EffectiveTheme } from '../engine/types';
import { renderVillageSceneFallbackSvg, VILLAGE_ARTWORK_PATHS } from './villageArtwork';

export interface BackdropMoodConfig {
  id: string;
  duskHue: string;
  lampIntensity: number;
}

interface MoodPreset {
  duskHue: string;
  lampIntensity: number;
  sunWarmth: number;
  fireflyBoost: number;
}

const DEFAULT_MOODS: Record<string, MoodPreset> = {
  '4:05': {
    duskHue: 'rgba(245, 158, 11, 0.16)',
    lampIntensity: 0.7,
    sunWarmth: 1.15,
    fireflyBoost: 0.65,
  },
  '4:15': {
    duskHue: 'rgba(245, 158, 11, 0.14)',
    lampIntensity: 0.72,
    sunWarmth: 1.12,
    fireflyBoost: 0.7,
  },
  '4:30': {
    duskHue: 'rgba(245, 158, 11, 0.16)',
    lampIntensity: 0.76,
    sunWarmth: 1.1,
    fireflyBoost: 0.75,
  },
  '4:45': {
    duskHue: 'rgba(234, 88, 12, 0.15)',
    lampIntensity: 0.86,
    sunWarmth: 1.05,
    fireflyBoost: 0.82,
  },
  '5:15': {
    duskHue: 'rgba(217, 119, 6, 0.16)',
    lampIntensity: 0.96,
    sunWarmth: 1.02,
    fireflyBoost: 0.9,
  },
  '5:30': {
    duskHue: 'rgba(251, 146, 60, 0.20)',
    lampIntensity: 1.0,
    sunWarmth: 1.0,
    fireflyBoost: 0.95,
  },
  '5:45': {
    duskHue: 'rgba(250, 204, 21, 0.17)',
    lampIntensity: 1.15,
    sunWarmth: 0.88,
    fireflyBoost: 1.05,
  },
  '6:15': {
    duskHue: 'rgba(250, 204, 21, 0.14)',
    lampIntensity: 1.24,
    sunWarmth: 0.78,
    fireflyBoost: 1.15,
  },
};

const BACKDROP_STYLE_ID = 'nostalgia-backdrop-styles';
const SCENE_BLEED_PX = 26;
const DEFAULT_IMG_ASPECT = 16 / 9;

interface AmbientParticle {
  kind: 'mote' | 'firefly';
  u: number;
  v: number;
  vu: number;
  vv: number;
  radius: number;
  alpha: number;
  phase: number;
  speed: number;
  warmGold: boolean;
}

interface NeemLeafCluster {
  u: number;
  v: number;
  scale: number;
  baseAngle: number;
  phase: number;
  isGroundShadow: boolean;
}

const NEEM_CLUSTERS: readonly NeemLeafCluster[] = [
  { u: 0.08, v: 0.07, scale: 1.1, baseAngle: 0.35, phase: 0.2, isGroundShadow: false },
  { u: 0.16, v: 0.13, scale: 0.95, baseAngle: 0.52, phase: 1.4, isGroundShadow: false },
  { u: 0.25, v: 0.08, scale: 0.85, baseAngle: 0.28, phase: 2.5, isGroundShadow: false },
  { u: 0.33, v: 0.14, scale: 0.72, baseAngle: 0.68, phase: 3.7, isGroundShadow: false },
  { u: 0.91, v: 0.11, scale: 0.9, baseAngle: -0.42, phase: 4.3, isGroundShadow: false },
  { u: 0.14, v: 0.66, scale: 1.05, baseAngle: -0.25, phase: 0.9, isGroundShadow: true },
  { u: 0.23, v: 0.79, scale: 0.9, baseAngle: -0.18, phase: 2.8, isGroundShadow: true },
];

const BACKDROP_SCOPED_CSS = `
.nostalgia-backdrop {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  overflow: hidden;
  background: #121214;
  --dusk-hue: rgba(250, 204, 21, 0.14);
  --lamp-intensity: 1.24;
}

.nostalgia-scene-layer {
  position: absolute;
  inset: -${SCENE_BLEED_PX}px;
  will-change: transform;
  transform: translate3d(0px, 0px, 0);
}

.nostalgia-village-fallback {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  transition: opacity 320ms ease;
}

.nostalgia-village-fallback-svg {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.nostalgia-village-img {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 50% 52%;
  filter: saturate(1.06) contrast(1.04) brightness(0.92);
  transition: filter 420ms ease, opacity 320ms ease;
}

.nostalgia-backdrop[data-mood='4:05'] .nostalgia-village-img,
.nostalgia-backdrop[data-mood='4:15'] .nostalgia-village-img,
.nostalgia-backdrop[data-mood='4:30'] .nostalgia-village-img {
  filter: saturate(1.1) contrast(1.03) brightness(0.98);
}

.nostalgia-backdrop[data-mood='5:15'] .nostalgia-village-img,
.nostalgia-backdrop[data-mood='5:30'] .nostalgia-village-img {
  filter: saturate(1.12) contrast(1.05) brightness(0.93);
}

.nostalgia-backdrop[data-mood='6:15'] .nostalgia-village-img {
  filter: saturate(1.04) contrast(1.06) brightness(0.88);
}

.nostalgia-backdrop[data-theme='day'] {
  background: #f6ead8;
}

.nostalgia-backdrop[data-theme='day'] .nostalgia-village-img {
  filter: saturate(1.14) contrast(0.97) brightness(1.13) sepia(0.1);
}

.nostalgia-backdrop[data-theme='day'] .nostalgia-dusk-wash {
  background: radial-gradient(
    ellipse 92% 66% at 64% 18%,
    rgba(251, 191, 36, 0.24) 0%,
    rgba(245, 158, 11, 0.08) 52%,
    transparent 78%
  );
}

.nostalgia-backdrop[data-theme='day'] .nostalgia-lamp-cone {
  background: radial-gradient(
    circle at 56% 20%,
    rgba(254, 240, 138, 0.24) 0%,
    rgba(251, 191, 36, 0.08) 38%,
    transparent 66%
  );
  opacity: 0.22;
}

.nostalgia-backdrop[data-theme='day'] .nostalgia-vignette {
  background: radial-gradient(
    ellipse 76% 72% at 50% 48%,
    rgba(247, 239, 226, 0.70) 0%,
    rgba(247, 237, 222, 0.78) 55%,
    rgba(246, 234, 216, 0.86) 100%
  );
}

.nostalgia-dusk-wash {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse 86% 62% at 62% 24%,
    var(--dusk-hue),
    transparent 74%
  );
  transition: background 420ms ease, opacity 420ms ease;
}

.nostalgia-lamp-cone {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    circle at 56% 26%,
    rgba(250, 204, 21, 0.16) 0%,
    rgba(234, 88, 12, 0.06) 30%,
    transparent 60%
  );
  transform: none;
  transform-origin: 56% 26%;
  opacity: clamp(0.35, calc(var(--lamp-intensity, 1) * 0.72), 1);
  transition: opacity 420ms ease;
}

.nostalgia-vignette {
  position: absolute;
  inset: 0;
  background: radial-gradient(
    ellipse 74% 70% at 50% 48%,
    rgba(14, 12, 16, 0.58) 0%,
    rgba(16, 14, 18, 0.72) 55%,
    rgba(18, 18, 20, 0.84) 100%
  );
}

.nostalgia-particles {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}

@media (prefers-reduced-motion: reduce) {
  .nostalgia-scene-layer {
    transform: translate3d(0px, 0px, 0) !important;
  }
}
`;

function clampVal(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function ensureBackdropStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(BACKDROP_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = BACKDROP_STYLE_ID;
  style.textContent = BACKDROP_SCOPED_CSS;
  document.head.appendChild(style);
}

export class NostalgiaBackdrop {
  private readonly host: HTMLElement;
  private readonly root: HTMLDivElement;
  private readonly sceneLayer: HTMLDivElement;
  private readonly fallbackLayer: HTMLDivElement;
  private readonly villageImg: HTMLImageElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly reducedMotionQuery: MediaQueryList | null;
  private readonly particles: AmbientParticle[] = [];

  private rafId = 0;
  private paused = false;
  private destroyed = false;
  private width = 1280;
  private height = 800;
  private imgAspect = DEFAULT_IMG_ASPECT;
  private lastTimestamp = 0;

  private targetMouseNormX = 0;
  private targetMouseNormY = 0;
  private targetScrollOffsetY = 0;
  private currentParallaxX = 0;
  private currentParallaxY = 0;

  private lampIntensity = DEFAULT_MOODS['6:15'].lampIntensity;
  private sunWarmth = DEFAULT_MOODS['6:15'].sunWarmth;
  private fireflyBoost = DEFAULT_MOODS['6:15'].fireflyBoost;
  private theme: EffectiveTheme = 'night';
  private unsubscribeTheme: (() => void) | null = null;
  private themeAttrObserver: MutationObserver | null = null;

  private readonly onResize = (): void => {
    this.resizeCanvas();
    if (this.prefersReducedMotion() || this.paused) {
      this.drawAmbientStatic();
    }
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (this.paused || this.destroyed || this.prefersReducedMotion()) return;
    const w = Math.max(1, this.width);
    const h = Math.max(1, this.height);
    this.targetMouseNormX = clampVal((e.clientX / w - 0.5) * 2, -1, 1);
    this.targetMouseNormY = clampVal((e.clientY / h - 0.5) * 2, -1, 1);
  };

  private readonly onScroll = (): void => {
    if (this.paused || this.destroyed || this.prefersReducedMotion()) return;
    const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;
    this.targetScrollOffsetY = -clampVal(scrollY * 0.02, 0, 14);
  };

  private readonly onMotionChange = (): void => {
    if (this.prefersReducedMotion()) {
      this.stopLoop();
      this.resetParallax();
      this.drawAmbientStatic();
    } else if (!this.paused && !this.destroyed) {
      this.startLoop();
    }
  };

  constructor(host: HTMLElement) {
    this.host = host;
    ensureBackdropStyles();

    this.reducedMotionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    this.root = document.createElement('div');
    this.root.className = 'nostalgia-backdrop';
    this.root.setAttribute('data-testid', 'nostalgia-backdrop');
    this.root.setAttribute('data-paused', 'false');
    this.root.setAttribute('data-mood', '6:15');
    this.root.setAttribute('aria-hidden', 'true');
    this.root.style.setProperty('--dusk-hue', DEFAULT_MOODS['6:15'].duskHue);
    this.root.style.setProperty('--lamp-intensity', String(DEFAULT_MOODS['6:15'].lampIntensity));

    this.sceneLayer = document.createElement('div');
    this.sceneLayer.className = 'nostalgia-scene-layer';

    this.fallbackLayer = document.createElement('div');
    this.fallbackLayer.className = 'nostalgia-village-fallback';
    this.fallbackLayer.innerHTML = renderVillageSceneFallbackSvg('nostalgia-village-fallback-svg');

    this.villageImg = document.createElement('img');
    this.villageImg.className = 'nostalgia-village-img';
    this.villageImg.src = VILLAGE_ARTWORK_PATHS.villageBg;
    this.villageImg.alt = '';
    this.villageImg.loading = 'eager';
    this.villageImg.decoding = 'async';

    this.villageImg.addEventListener('load', () => {
      if (this.destroyed) return;
      if (this.villageImg.naturalWidth > 0 && this.villageImg.naturalHeight > 0) {
        this.imgAspect = this.villageImg.naturalWidth / this.villageImg.naturalHeight;
      }
      this.fallbackLayer.style.opacity = '0';
      if (this.prefersReducedMotion() || this.paused) {
        this.drawAmbientStatic();
      }
    });

    this.villageImg.addEventListener('error', () => {
      if (this.destroyed) return;
      this.villageImg.style.display = 'none';
      this.fallbackLayer.style.opacity = '1';
      this.root.setAttribute('data-fallback', 'true');
    });

    if (this.villageImg.complete && this.villageImg.naturalWidth > 0) {
      this.imgAspect = this.villageImg.naturalWidth / this.villageImg.naturalHeight;
      this.fallbackLayer.style.opacity = '0';
    }

    this.sceneLayer.append(this.fallbackLayer, this.villageImg);

    const duskWash = document.createElement('div');
    duskWash.className = 'nostalgia-dusk-wash';

    const lampCone = document.createElement('div');
    lampCone.className = 'nostalgia-lamp-cone';

    const vignette = document.createElement('div');
    vignette.className = 'nostalgia-vignette';

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'nostalgia-particles';
    this.canvas.setAttribute('aria-hidden', 'true');

    this.root.append(this.sceneLayer, duskWash, lampCone, vignette, this.canvas);

    this.ctx = this.canvas.getContext('2d');
    this.host.prepend(this.root);

    this.resizeCanvas();
    this.seedAmbientParticles();

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.onResize, { passive: true });
      window.addEventListener('mousemove', this.onMouseMove, { passive: true });
      window.addEventListener('scroll', this.onScroll, { passive: true });
    }
    if (this.reducedMotionQuery && typeof this.reducedMotionQuery.addEventListener === 'function') {
      this.reducedMotionQuery.addEventListener('change', this.onMotionChange);
    }

    const docTheme =
      typeof document !== 'undefined'
        ? document.documentElement?.getAttribute('data-theme')
        : null;
    const initialTheme: EffectiveTheme =
      docTheme === 'day' || docTheme === 'night'
        ? docTheme
        : themeManager.getEffectiveTheme();
    this.setTheme(initialTheme);

    this.unsubscribeTheme = themeManager.subscribe((state) => {
      this.setTheme(state.effective);
    });

    if (
      typeof MutationObserver === 'function' &&
      typeof document !== 'undefined' &&
      document.documentElement
    ) {
      this.themeAttrObserver = new MutationObserver(() => {
        if (this.destroyed) return;
        const attr = document.documentElement.getAttribute('data-theme');
        if (attr === 'day' || attr === 'night') {
          if (attr !== this.theme) {
            this.setTheme(attr);
          }
        }
      });
      this.themeAttrObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
      });
    }

    if (this.prefersReducedMotion()) {
      this.drawAmbientStatic();
    } else {
      this.startLoop();
    }
  }

  setTheme(theme: EffectiveTheme): void {
    if (this.destroyed) return;
    this.theme = theme === 'day' ? 'day' : 'night';
    this.root.setAttribute('data-theme', this.theme);
    if (this.prefersReducedMotion() || this.paused) {
      this.drawAmbientStatic();
    }
  }

  setMood(moodId: string, override?: Partial<BackdropMoodConfig>): void {
    if (this.destroyed) return;
    const preset = DEFAULT_MOODS[moodId] ?? DEFAULT_MOODS['6:15'];
    const duskHue = override?.duskHue ?? preset.duskHue;
    const lampIntensity = override?.lampIntensity ?? preset.lampIntensity;

    this.lampIntensity = lampIntensity;
    this.sunWarmth = preset.sunWarmth;
    this.fireflyBoost = preset.fireflyBoost;

    this.root.setAttribute('data-mood', moodId);
    this.root.style.setProperty('--dusk-hue', duskHue);
    this.root.style.setProperty('--lamp-intensity', String(lampIntensity));

    if (this.prefersReducedMotion() || this.paused) {
      this.drawAmbientStatic();
    }
  }

  pause(): void {
    if (this.destroyed || this.paused) return;
    this.paused = true;
    this.root.setAttribute('data-paused', 'true');
    this.stopLoop();
    this.resetParallax();
  }

  resume(): void {
    if (this.destroyed || !this.paused) return;
    this.paused = false;
    this.root.setAttribute('data-paused', 'false');
    if (this.prefersReducedMotion()) {
      this.drawAmbientStatic();
    } else {
      this.startLoop();
    }
  }

  isPaused(): boolean {
    return this.paused;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopLoop();
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.onResize);
      window.removeEventListener('mousemove', this.onMouseMove);
      window.removeEventListener('scroll', this.onScroll);
    }
    if (this.reducedMotionQuery && typeof this.reducedMotionQuery.removeEventListener === 'function') {
      this.reducedMotionQuery.removeEventListener('change', this.onMotionChange);
    }
    if (this.unsubscribeTheme) {
      this.unsubscribeTheme();
      this.unsubscribeTheme = null;
    }
    if (this.themeAttrObserver) {
      this.themeAttrObserver.disconnect();
      this.themeAttrObserver = null;
    }
    this.root.remove();

    if (typeof document !== 'undefined' && !document.querySelector('.nostalgia-backdrop')) {
      document.getElementById(BACKDROP_STYLE_ID)?.remove();
    }
  }

  private prefersReducedMotion(): boolean {
    return Boolean(this.reducedMotionQuery?.matches);
  }

  private resetParallax(): void {
    this.targetMouseNormX = 0;
    this.targetMouseNormY = 0;
    this.targetScrollOffsetY = 0;
    this.currentParallaxX = 0;
    this.currentParallaxY = 0;
    this.sceneLayer.style.transform = 'translate3d(0px, 0px, 0)';
  }

  private resizeCanvas(): void {
    const w =
      typeof window !== 'undefined' ? Math.max(320, window.innerWidth || 1280) : 1280;
    const h =
      typeof window !== 'undefined' ? Math.max(320, window.innerHeight || 800) : 800;
    const dpr =
      typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 1.5) : 1;
    this.width = w;
    this.height = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  /**
   * Projects normalized village artwork coordinates `(u, v)` onto the viewport canvas
   * accounting for `.nostalgia-scene-layer` bleed, `object-fit: cover` (`50% 52%`), and parallax.
   */
  private projectScenePoint(u: number, v: number): { x: number; y: number; scale: number } {
    const boxW = this.width + SCENE_BLEED_PX * 2;
    const boxH = this.height + SCENE_BLEED_PX * 2;
    const boxAspect = boxW / boxH;

    let drawnW: number;
    let drawnH: number;
    let offsetX = 0;
    let offsetY = 0;

    if (boxAspect > this.imgAspect) {
      drawnW = boxW;
      drawnH = boxW / this.imgAspect;
      offsetY = (boxH - drawnH) * 0.52;
    } else {
      drawnH = boxH;
      drawnW = boxH * this.imgAspect;
      offsetX = (boxW - drawnW) * 0.5;
    }

    const x = -SCENE_BLEED_PX + this.currentParallaxX + offsetX + u * drawnW;
    const y = -SCENE_BLEED_PX + this.currentParallaxY + offsetY + v * drawnH;
    const scale = Math.min(1.4, Math.max(0.65, drawnH / 900));
    return { x, y, scale };
  }

  private seedAmbientParticles(): void {
    this.particles.length = 0;

    // 22 rising sunlit golden dust motes concentrated in the kids' lower play lane
    for (let i = 0; i < 22; i++) {
      this.particles.push({
        kind: 'mote',
        u: 0.34 + Math.random() * 0.46,
        v: 0.58 + Math.random() * 0.34,
        vu: (Math.random() - 0.5) * 0.008,
        vv: -0.007 - Math.random() * 0.011,
        radius: 0.9 + Math.random() * 1.4,
        alpha: 0.16 + Math.random() * 0.24,
        phase: Math.random() * Math.PI * 2,
        speed: 0.9 + Math.random() * 1.1,
        warmGold: i % 2 === 0,
      });
    }

    // 18 soft dusk fireflies drifting near neem canopy, roadside walls & veranda eaves
    for (let i = 0; i < 18; i++) {
      const nearVerandaOrTrees = i % 3 !== 0;
      const u = nearVerandaOrTrees
        ? i % 2 === 0
          ? 0.06 + Math.random() * 0.32
          : 0.64 + Math.random() * 0.32
        : 0.36 + Math.random() * 0.32;
      const v = nearVerandaOrTrees
        ? 0.16 + Math.random() * 0.44
        : 0.24 + Math.random() * 0.46;
      this.particles.push({
        kind: 'firefly',
        u,
        v,
        vu: (Math.random() - 0.5) * 0.012,
        vv: -0.003 + (Math.random() - 0.5) * 0.008,
        radius: 1.2 + Math.random() * 1.8,
        alpha: 0.28 + Math.random() * 0.42,
        phase: Math.random() * Math.PI * 2,
        speed: 1.1 + Math.random() * 1.5,
        warmGold: i % 4 !== 0,
      });
    }
  }

  private startLoop(): void {
    if (
      this.rafId !== 0 ||
      this.paused ||
      this.destroyed ||
      typeof requestAnimationFrame !== 'function'
    ) {
      return;
    }
    this.lastTimestamp = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const tick = (now: number): void => {
      if (this.paused || this.destroyed) {
        this.rafId = 0;
        return;
      }
      const dt = Math.min((now - this.lastTimestamp) / 1000, 0.08);
      this.lastTimestamp = now;
      this.updateParallax(dt);
      this.updateAndDrawAmbient(dt, now * 0.001);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== 0 && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private updateParallax(dt: number): void {
    const targetX = -this.targetMouseNormX * 12;
    const targetY = -this.targetMouseNormY * 7 + this.targetScrollOffsetY;
    const lerp = Math.min(1, dt * 5.2);
    this.currentParallaxX += (targetX - this.currentParallaxX) * lerp;
    this.currentParallaxY += (targetY - this.currentParallaxY) * lerp;
    this.sceneLayer.style.transform = `translate3d(${this.currentParallaxX.toFixed(2)}px, ${this.currentParallaxY.toFixed(2)}px, 0)`;
  }

  private drawAmbientStatic(): void {
    if (!this.ctx) return;
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.drawNeemFoliageShadows(0, true);
    this.drawTungstenHalos(0, true);
    for (const p of this.particles) {
      if (this.theme === 'day' && p.kind === 'firefly') {
        continue;
      }
      this.drawParticle(p, p.alpha * 0.55);
    }
  }

  private updateAndDrawAmbient(dt: number, elapsedSec: number): void {
    if (!this.ctx) return;
    this.ctx.clearRect(0, 0, this.width, this.height);

    this.drawNeemFoliageShadows(elapsedSec, false);
    this.drawTungstenHalos(elapsedSec, false);

    for (const p of this.particles) {
      if (p.kind === 'mote') {
        p.u += (p.vu + Math.sin(elapsedSec * 0.55 + p.phase) * 0.003) * dt;
        p.v += p.vv * dt;
        if (p.v < 0.52) {
          p.v = 0.91 + Math.random() * 0.04;
          p.u = 0.34 + Math.random() * 0.46;
        }
        if (p.u < 0.28) p.u = 0.82;
        if (p.u > 0.84) p.u = 0.3;

        const pulse = 0.55 + 0.45 * Math.sin(elapsedSec * p.speed + p.phase);
        const dayBoost = this.theme === 'day' ? 1.15 : 1;
        this.drawParticle(p, p.alpha * pulse * this.sunWarmth * dayBoost);
      } else if (this.theme === 'night') {
        p.u += (p.vu + Math.sin(elapsedSec * 0.85 + p.phase) * 0.005) * dt;
        p.v += (p.vv + Math.cos(elapsedSec * 0.65 + p.phase) * 0.004) * dt;

        if (p.v < 0.1) p.v = 0.82;
        if (p.v > 0.86) p.v = 0.14;
        if (p.u < 0.03) p.u = 0.96;
        if (p.u > 0.97) p.u = 0.04;

        const flicker = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(elapsedSec * p.speed + p.phase));
        this.drawParticle(p, p.alpha * flicker * this.fireflyBoost);
      }
    }
  }

  private drawTungstenHalos(elapsedSec: number, staticMode: boolean): void {
    if (!this.ctx) return;
    if (this.theme === 'day') {
      // Soft afternoon sun sheen instead of evening tungsten streetlamp cone
      const sunCenter = this.projectScenePoint(0.64, 0.16);
      this.drawBulbHalo(sunCenter.x, sunCenter.y, 170 * sunCenter.scale, 0.14);
      return;
    }
    const intensity = clampVal(this.lampIntensity, 0.6, 1.4);

    // Subtle multi-frequency warm tungsten filament flicker
    const flickerCenter = staticMode
      ? 0.95
      : 0.9 + 0.06 * Math.sin(elapsedSec * 7.3) + 0.04 * Math.sin(elapsedSec * 19.1 + 1.2);
    const flickerLeft = staticMode
      ? 0.94
      : 0.88 + 0.07 * Math.sin(elapsedSec * 5.8 + 0.9) + 0.05 * Math.cos(elapsedSec * 14.2);
    const flickerRight = staticMode
      ? 0.94
      : 0.89 + 0.06 * Math.sin(elapsedSec * 6.4 + 2.1) + 0.04 * Math.sin(elapsedSec * 16.5);

    const centerLamp = this.projectScenePoint(0.556, 0.256);
    const leftPorchA = this.projectScenePoint(0.312, 0.456);
    const leftPorchB = this.projectScenePoint(0.326, 0.456);
    const rightPorch = this.projectScenePoint(0.892, 0.494);

    // Downward warm sodium streetlamp pool onto the lane
    const streetFloor = this.projectScenePoint(0.562, 0.66);
    this.ctx.save();
    const coneGrad = this.ctx.createLinearGradient(
      centerLamp.x,
      centerLamp.y,
      streetFloor.x,
      streetFloor.y,
    );
    const coneAlpha = 0.08 * intensity * flickerCenter;
    coneGrad.addColorStop(0, `rgba(254, 240, 138, ${(coneAlpha * 1.45).toFixed(3)})`);
    coneGrad.addColorStop(0.5, `rgba(250, 204, 21, ${(coneAlpha * 0.72).toFixed(3)})`);
    coneGrad.addColorStop(1, 'rgba(234, 88, 12, 0)');
    this.ctx.fillStyle = coneGrad;
    this.ctx.beginPath();
    this.ctx.moveTo(centerLamp.x - 10 * centerLamp.scale, centerLamp.y);
    this.ctx.lineTo(centerLamp.x + 10 * centerLamp.scale, centerLamp.y);
    this.ctx.lineTo(streetFloor.x + 150 * centerLamp.scale, streetFloor.y);
    this.ctx.lineTo(streetFloor.x - 140 * centerLamp.scale, streetFloor.y);
    this.ctx.closePath();
    this.ctx.fill();
    this.ctx.restore();

    // Streetlamp bulb & left/right veranda porch tungsten halos
    this.drawBulbHalo(centerLamp.x, centerLamp.y, 82 * centerLamp.scale, 0.24 * intensity * flickerCenter);
    this.drawBulbHalo(leftPorchA.x, leftPorchA.y, 46 * leftPorchA.scale, 0.22 * intensity * flickerLeft);
    this.drawBulbHalo(leftPorchB.x, leftPorchB.y, 38 * leftPorchB.scale, 0.17 * intensity * flickerLeft);
    this.drawBulbHalo(rightPorch.x, rightPorch.y, 58 * rightPorch.scale, 0.23 * intensity * flickerRight);
  }

  private drawBulbHalo(x: number, y: number, radius: number, alpha: number): void {
    if (!this.ctx || radius <= 1) return;
    const clampedAlpha = clampVal(alpha, 0, 0.45);
    const grad = this.ctx.createRadialGradient(x, y, 0, x, y, radius);
    grad.addColorStop(0, `rgba(254, 249, 195, ${(clampedAlpha * 1.15).toFixed(3)})`);
    grad.addColorStop(0.28, `rgba(250, 204, 21, ${(clampedAlpha * 0.65).toFixed(3)})`);
    grad.addColorStop(0.65, `rgba(234, 88, 12, ${(clampedAlpha * 0.22).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(234, 88, 12, 0)');

    this.ctx.save();
    this.ctx.fillStyle = grad;
    this.ctx.beginPath();
    this.ctx.arc(x, y, radius, 0, Math.PI * 2);
    this.ctx.fill();
    this.ctx.restore();
  }

  private drawNeemFoliageShadows(elapsedSec: number, staticMode: boolean): void {
    if (!this.ctx) return;

    for (const cluster of NEEM_CLUSTERS) {
      const sway = staticMode ? 0 : Math.sin(elapsedSec * 0.72 + cluster.phase) * 0.07;
      const driftX = staticMode ? 0 : Math.sin(elapsedSec * 0.58 + cluster.phase) * 4;
      const pt = this.projectScenePoint(cluster.u, cluster.v);
      const sz = 28 * pt.scale * cluster.scale;

      this.ctx.save();
      this.ctx.translate(pt.x + driftX, pt.y);
      this.ctx.rotate(cluster.baseAngle + sway);
      this.ctx.fillStyle =
        this.theme === 'day'
          ? cluster.isGroundShadow
            ? 'rgba(78, 56, 32, 0.09)'
            : 'rgba(64, 52, 28, 0.12)'
          : cluster.isGroundShadow
            ? 'rgba(10, 8, 12, 0.16)'
            : 'rgba(8, 10, 9, 0.22)';

      // Draw a sprig of 5 tapered neem leaflets
      for (let i = -2; i <= 2; i++) {
        const lx = i * sz * 0.34;
        const ly = Math.abs(i) * sz * 0.08;
        const leafAngle = i * 0.32;
        this.ctx.save();
        this.ctx.translate(lx, ly);
        this.ctx.rotate(leafAngle);
        this.ctx.beginPath();
        this.ctx.ellipse(0, 0, sz * 0.42, sz * 0.13, 0, 0, Math.PI * 2);
        this.ctx.fill();
        this.ctx.restore();
      }
      this.ctx.restore();
    }
  }

  private drawParticle(p: AmbientParticle, alpha: number): void {
    if (!this.ctx) return;
    const pt = this.projectScenePoint(p.u, p.v);
    if (pt.x < -24 || pt.x > this.width + 24 || pt.y < -24 || pt.y > this.height + 24) {
      return;
    }

    const safeAlpha = clampVal(alpha, 0, 0.85);
    const rgb =
      this.theme === 'day'
        ? p.warmGold
          ? '217, 119, 6'
          : '245, 158, 11'
        : p.kind === 'mote'
          ? p.warmGold
            ? '253, 224, 71'
            : '251, 146, 60'
          : p.warmGold
            ? '254, 240, 138'
            : '250, 204, 21';

    const haloRadius = p.radius * (p.kind === 'firefly' ? 3.8 : 2.6);

    this.ctx.save();
    this.ctx.fillStyle = `rgba(${rgb}, ${(safeAlpha * 0.22).toFixed(3)})`;
    this.ctx.beginPath();
    this.ctx.arc(pt.x, pt.y, haloRadius, 0, Math.PI * 2);
    this.ctx.fill();

    this.ctx.fillStyle = `rgba(${rgb}, ${safeAlpha.toFixed(3)})`;
    this.ctx.beginPath();
    this.ctx.arc(pt.x, pt.y, p.radius, 0, Math.PI * 2);
    this.ctx.fill();
    this.ctx.restore();
  }
}

export function createNostalgiaBackdrop(host: HTMLElement): NostalgiaBackdrop {
  return new NostalgiaBackdrop(host);
}
