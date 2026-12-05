/**
 * Procedural "6:15 PM Twilight Gully" backdrop for the GULLY LEGENDS Home Workbench.
 * Renders a fixed zero-dependency SVG neighborhood silhouette, chalk-on-asphalt watermark,
 * sodium-vapor streetlamp light cone, and drifting firefly/dust particles with pause/resume.
 */

export interface BackdropMoodConfig {
  id: string;
  duskHue: string;
  lampIntensity: number;
}

const DEFAULT_MOODS: Record<string, { duskHue: string; lampIntensity: number }> = {
  '4:15': { duskHue: 'rgba(245, 158, 11, 0.14)', lampIntensity: 0.72 },
  '4:30': { duskHue: 'rgba(245, 158, 11, 0.16)', lampIntensity: 0.72 },
  '4:45': { duskHue: 'rgba(234, 88, 12, 0.13)', lampIntensity: 0.85 },
  '5:15': { duskHue: 'rgba(217, 119, 6, 0.15)', lampIntensity: 0.96 },
  '5:30': { duskHue: 'rgba(251, 146, 60, 0.20)', lampIntensity: 0.98 },
  '5:45': { duskHue: 'rgba(250, 204, 21, 0.17)', lampIntensity: 1.15 },
  '6:15': { duskHue: 'rgba(250, 204, 21, 0.14)', lampIntensity: 1.24 },
};

interface FireflyParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  phase: number;
  speed: number;
  warmTint: boolean;
}

export class NostalgiaBackdrop {
  private readonly host: HTMLElement;
  private readonly root: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly reducedMotionQuery: MediaQueryList | null;
  private readonly particles: FireflyParticle[] = [];

  private rafId = 0;
  private paused = false;
  private destroyed = false;
  private width = 1280;
  private height = 800;
  private lastTimestamp = 0;

  private readonly onResize = (): void => {
    this.resizeCanvas();
  };

  private readonly onMotionChange = (): void => {
    if (this.prefersReducedMotion()) {
      this.stopLoop();
      this.drawParticlesStatic();
    } else if (!this.paused && !this.destroyed) {
      this.startLoop();
    }
  };

  constructor(host: HTMLElement) {
    this.host = host;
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

    this.root.innerHTML = this.renderBackdropMarkup();

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'nostalgia-particles';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.root.appendChild(this.canvas);

    this.ctx = this.canvas.getContext('2d');
    this.host.prepend(this.root);

    this.resizeCanvas();
    this.seedParticles(28);

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.onResize);
    }
    if (this.reducedMotionQuery && typeof this.reducedMotionQuery.addEventListener === 'function') {
      this.reducedMotionQuery.addEventListener('change', this.onMotionChange);
    }

    if (this.prefersReducedMotion()) {
      this.drawParticlesStatic();
    } else {
      this.startLoop();
    }
  }

  setMood(moodId: string, override?: Partial<BackdropMoodConfig>): void {
    if (this.destroyed) return;
    const preset = DEFAULT_MOODS[moodId] ?? DEFAULT_MOODS['6:15'];
    const duskHue = override?.duskHue ?? preset.duskHue;
    const lampIntensity = override?.lampIntensity ?? preset.lampIntensity;
    this.root.setAttribute('data-mood', moodId);
    this.root.style.setProperty('--dusk-hue', duskHue);
    this.root.style.setProperty('--lamp-intensity', String(lampIntensity));
  }

  pause(): void {
    if (this.destroyed || this.paused) return;
    this.paused = true;
    this.root.setAttribute('data-paused', 'true');
    this.stopLoop();
  }

  resume(): void {
    if (this.destroyed || !this.paused) return;
    this.paused = false;
    this.root.setAttribute('data-paused', 'false');
    if (this.prefersReducedMotion()) {
      this.drawParticlesStatic();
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
    }
    if (this.reducedMotionQuery && typeof this.reducedMotionQuery.removeEventListener === 'function') {
      this.reducedMotionQuery.removeEventListener('change', this.onMotionChange);
    }
    this.root.remove();
  }

  private prefersReducedMotion(): boolean {
    return Boolean(this.reducedMotionQuery?.matches);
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

  private seedParticles(count: number): void {
    this.particles.length = 0;
    for (let i = 0; i < count; i++) {
      // Cluster ~60% near upper-right streetlamp cone and drift gently across gully
      const nearLamp = i % 5 !== 0;
      const anchorX = nearLamp
        ? this.width * (0.58 + Math.random() * 0.36)
        : this.width * Math.random();
      const anchorY = nearLamp
        ? this.height * (0.08 + Math.random() * 0.56)
        : this.height * Math.random();
      this.particles.push({
        x: anchorX,
        y: anchorY,
        vx: (Math.random() - 0.5) * 8,
        vy: -2.5 - Math.random() * 6,
        radius: 1.1 + Math.random() * 1.9,
        alpha: 0.24 + Math.random() * 0.44,
        phase: Math.random() * Math.PI * 2,
        speed: 0.8 + Math.random() * 1.2,
        warmTint: i % 3 !== 0,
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
      this.updateAndDrawParticles(dt, now * 0.001);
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

  private drawParticlesStatic(): void {
    if (!this.ctx) return;
    this.ctx.clearRect(0, 0, this.width, this.height);
    for (const p of this.particles) {
      this.drawSingleParticle(p, p.alpha * 0.65);
    }
  }

  private updateAndDrawParticles(dt: number, elapsedSec: number): void {
    if (!this.ctx) return;
    this.ctx.clearRect(0, 0, this.width, this.height);

    for (const p of this.particles) {
      p.x += (p.vx + Math.sin(elapsedSec * 0.7 + p.phase) * 3.5) * dt;
      p.y += p.vy * dt;

      if (p.y < -12) {
        p.y = this.height * (0.62 + Math.random() * 0.35);
        p.x = this.width * (0.15 + Math.random() * 0.8);
      }
      if (p.x < -12) p.x = this.width + 8;
      if (p.x > this.width + 12) p.x = -8;

      const flicker = 0.55 + 0.45 * Math.sin(elapsedSec * p.speed + p.phase);
      this.drawSingleParticle(p, p.alpha * flicker);
    }
  }

  private drawSingleParticle(p: FireflyParticle, alpha: number): void {
    if (!this.ctx) return;
    const rgb = p.warmTint ? '250, 204, 21' : '245, 158, 11';
    this.ctx.save();
    this.ctx.fillStyle = `rgba(${rgb}, ${(alpha * 0.22).toFixed(3)})`;
    this.ctx.beginPath();
    this.ctx.arc(p.x, p.y, p.radius * 3.1, 0, Math.PI * 2);
    this.ctx.fill();

    this.ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
    this.ctx.beginPath();
    this.ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    this.ctx.fill();
    this.ctx.restore();
  }

  private renderBackdropMarkup(): string {
    return `
      <div class="nostalgia-dusk-wash"></div>
      <div class="nostalgia-lamp-cone"></div>
      <div class="nostalgia-asphalt-grain"></div>

      <!-- Chalk-on-asphalt 90s street game watermarks -->
      <svg class="nostalgia-chalk-svg" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice">
        <g stroke="#facc15" stroke-linecap="round" stroke-linejoin="round" fill="none">
          <!-- Goli circle & striker target -->
          <circle cx="290" cy="705" r="88" stroke-width="2.2" stroke-dasharray="9 6" />
          <circle cx="290" cy="705" r="10" stroke-width="1.8" />
          <circle cx="268" cy="688" r="6" stroke-width="1.5" />
          <circle cx="312" cy="718" r="6" stroke-width="1.5" />
          <path d="M210 798 Q290 778 372 802" stroke-width="1.8" stroke-dasharray="6 5" />

          <!-- Seven Stones (Lagori) chalk ring & stone stack -->
          <circle cx="725" cy="740" r="64" stroke-width="2" stroke-dasharray="10 7" />
          <ellipse cx="725" cy="762" rx="34" ry="8" stroke-width="1.6" />
          <ellipse cx="725" cy="751" rx="29" ry="7" stroke-width="1.6" />
          <ellipse cx="725" cy="741" rx="25" ry="6" stroke-width="1.5" />
          <ellipse cx="725" cy="731" rx="20" ry="5" stroke-width="1.5" />
          <ellipse cx="725" cy="722" rx="16" ry="4.5" stroke-width="1.4" />

          <!-- Hopscotch / Nondi grid -->
          <g transform="translate(1030 620) rotate(-7)">
            <rect x="0" y="0" width="52" height="46" stroke-width="1.8" />
            <rect x="0" y="46" width="52" height="46" stroke-width="1.8" />
            <rect x="-26" y="92" width="52" height="46" stroke-width="1.8" />
            <rect x="26" y="92" width="52" height="46" stroke-width="1.8" />
            <rect x="0" y="138" width="52" height="46" stroke-width="1.8" />
            <path d="M-26 184 H78 A52 44 0 0 1 -26 184 Z" stroke-width="1.8" />
          </g>
        </g>
      </svg>

      <!-- 90s Neighborhood silhouette: terraces, Yagi TV antennas, water tank, power wires with sparrows, scooter, neem branch, streetlamp -->
      <svg class="nostalgia-skyline-svg" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice">
        <defs>
          <radialGradient id="nostalgia-lamp-bulb" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="#fef08a" stop-opacity="0.95" />
            <stop offset="45%" stop-color="#facc15" stop-opacity="0.55" />
            <stop offset="100%" stop-color="#f59e0b" stop-opacity="0" />
          </radialGradient>
        </defs>

        <!-- Swaying mango / neem foliage silhouette upper-left -->
        <g class="nostalgia-tree-branch" fill="#09090b" opacity="0.62">
          <path d="M-10 20 Q120 42 225 94 Q175 112 110 88 Q42 74 -10 86 Z" />
          <ellipse cx="95" cy="72" rx="34" ry="14" transform="rotate(-18 95 72)" />
          <ellipse cx="152" cy="86" rx="30" ry="12" transform="rotate(-12 152 86)" />
          <ellipse cx="204" cy="108" rx="24" ry="10" transform="rotate(14 204 108)" />
          <ellipse cx="48" cy="102" rx="28" ry="11" transform="rotate(20 48 102)" />
        </g>

        <!-- Distant drifting 90s kite silhouette -->
        <g transform="translate(882 146) rotate(16)" fill="#18181b" stroke="#27272a" stroke-width="1.1" opacity="0.55">
          <polygon points="0,-13 11,0 0,13 -11,0" />
          <polygon points="0,13 4,20 -4,20" />
          <path d="M0,20 Q-6,34 3,48" fill="none" stroke-dasharray="2 2" />
        </g>

        <!-- Overhead electric power lines & perched sparrows -->
        <g stroke="#27272a" stroke-width="1.4" fill="none" opacity="0.65">
          <path d="M0 198 Q380 264 760 228 T1440 204" />
          <path d="M0 226 Q420 294 820 250 T1440 228" />
        </g>
        <g fill="#18181b" opacity="0.72">
          <ellipse cx="418" cy="239" rx="5" ry="3.5" />
          <circle cx="422" cy="235" r="2.4" />
          <ellipse cx="446" cy="242" rx="4.5" ry="3.2" />
          <circle cx="449" cy="238" r="2.2" />
          <ellipse cx="980" cy="227" rx="5" ry="3.4" />
          <circle cx="984" cy="223" r="2.3" />
        </g>

        <!-- Distant terrace rooftops silhouette -->
        <path
          d="M0 725 H155 V662 H245 V638 H365 V696 H520 V654 H670 V704 H855 V648 H1015 V694 H1185 V636 H1345 V675 H1440 V900 H0 Z"
          fill="#0c0c0e"
          opacity="0.78"
        />

        <!-- Classic rooftop overhead water tank -->
        <g fill="#0c0c0e" opacity="0.78">
          <rect x="895" y="616" width="48" height="24" rx="2" />
          <rect x="903" y="640" width="6" height="10" />
          <rect x="929" y="640" width="6" height="10" />
        </g>

        <!-- Classic 90s Yagi rooftop TV antennas -->
        <g stroke="#27272a" stroke-width="2" fill="none" opacity="0.75">
          <line x1="205" y1="662" x2="205" y2="594" />
          <line x1="184" y1="604" x2="226" y2="604" />
          <line x1="188" y1="612" x2="222" y2="612" />
          <line x1="194" y1="622" x2="216" y2="622" />

          <line x1="602" y1="654" x2="602" y2="588" />
          <line x1="582" y1="598" x2="622" y2="598" />
          <line x1="586" y1="608" x2="618" y2="608" />

          <line x1="1265" y1="636" x2="1265" y2="572" />
          <line x1="1244" y1="582" x2="1286" y2="582" />
          <line x1="1249" y1="592" x2="1281" y2="592" />
        </g>

        <!-- Warm lit terrace window specks -->
        <g fill="#facc15" opacity="0.16">
          <rect x="275" y="662" width="12" height="16" rx="1" />
          <rect x="294" y="662" width="12" height="16" rx="1" />
          <rect x="910" y="672" width="14" height="18" rx="1" />
          <rect x="1222" y="662" width="12" height="15" rx="1" />
        </g>

        <!-- Parked 90s steel scooter silhouette along lower-left curb -->
        <g transform="translate(88 730)" fill="#18181b" stroke="#27272a" stroke-width="1.8" opacity="0.82">
          <circle cx="22" cy="48" r="12" />
          <circle cx="86" cy="48" r="12" />
          <path d="M18 46 Q26 24 44 26 L68 28 Q78 20 84 44 L66 48 H34 Z" />
          <path d="M74 30 L68 4 H56" fill="none" stroke-width="2.6" />
          <circle cx="71" cy="7" r="4" fill="#facc15" opacity="0.28" />
        </g>

        <!-- Single tall sodium-vapor streetlamp (upper-right lamp origin) -->
        <g opacity="0.92">
          <path d="M1222 860 V206 Q1222 170 1184 166 L1110 158" stroke="#27272a" stroke-width="7" fill="none" stroke-linecap="round" />
          <ellipse cx="1104" cy="162" rx="18" ry="6" fill="#3f3f46" />
          <circle cx="1104" cy="168" r="44" fill="url(#nostalgia-lamp-bulb)" class="nostalgia-lamp-halo" />
          <circle cx="1104" cy="167" r="6" fill="#fef08a" opacity="0.9" />
        </g>
      </svg>
    `;
  }
}

export function createNostalgiaBackdrop(host: HTMLElement): NostalgiaBackdrop {
  return new NostalgiaBackdrop(host);
}
