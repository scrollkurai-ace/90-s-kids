import type { JuiceManager } from '../../engine/juice';
import { clamp, createRng, hashString } from '../../engine/math';
import type { Vec2 } from '../../engine/types';
import {
  CENTER_RING_RADIUS,
  DEFENDER_LOCK_FREEZE_SEC,
  DEFENDER_TELEGRAPH_SEC,
  LAGORI_HEIGHT,
  LAGORI_WIDTH,
  MAX_SLING_PULL,
  THROWER_ORIGIN,
  TOWER_CENTER,
  type DefenderBall,
  type LagoriAimState,
  type LagoriDefender,
  type LagoriRunner,
  type LagoriState,
  type LagoriStone,
} from './types';

export interface LagoriRenderParams {
  state: LagoriState;
  aim: LagoriAimState | null;
  dragOrigin: Vec2 | null;
  dragCurrent: Vec2 | null;
  juice: JuiceManager;
  shakeOffset: Vec2;
  elapsedSec: number;
  showSmashHint?: boolean;
  showRestackHint?: boolean;
}

interface CourtyardTheme {
  groundBase: string;
  groundMid: string;
  groundDark: string;
  groundLight: string;
  speckleA: string;
  speckleB: string;
  wallCap: string;
  wallCapHi: string;
  wallFace: string;
  wallFaceDark: string;
  mortar: string;
}

const WAVE_THEMES: readonly CourtyardTheme[] = [
  {
    groundBase: '#8f4d39',
    groundMid: '#9f5942',
    groundDark: '#753b2b',
    groundLight: '#b86e51',
    speckleA: '#d48d63',
    speckleB: '#5c2c22',
    wallCap: '#d36f45',
    wallCapHi: '#ec9261',
    wallFace: '#b65031',
    wallFaceDark: '#8b3522',
    mortar: '#63261d',
  },
  {
    groundBase: '#5b4e52',
    groundMid: '#68595d',
    groundDark: '#4a3f43',
    groundLight: '#7b6a69',
    speckleA: '#8e7a74',
    speckleB: '#3b3136',
    wallCap: '#cc683f',
    wallCapHi: '#ea8d5c',
    wallFace: '#ad492d',
    wallFaceDark: '#813120',
    mortar: '#5b221a',
  },
  {
    groundBase: '#78624b',
    groundMid: '#866e54',
    groundDark: '#624e3c',
    groundLight: '#9e825f',
    speckleA: '#b49468',
    speckleB: '#53673e',
    wallCap: '#c6653f',
    wallCapHi: '#e08657',
    wallFace: '#a54a2e',
    wallFaceDark: '#7b3322',
    mortar: '#54221a',
  },
  {
    groundBase: '#6c4b44',
    groundMid: '#7d574e',
    groundDark: '#573a35',
    groundLight: '#976c5b',
    speckleA: '#cfa06d',
    speckleB: '#422a2a',
    wallCap: '#c45b38',
    wallCapHi: '#f5b971',
    wallFace: '#9d3d2c',
    wallFaceDark: '#712821',
    mortar: '#4a1b19',
  },
];

const MANGO_LEAVES: ReadonlyArray<{
  x: number;
  y: number;
  rx: number;
  ry: number;
  angle: number;
  phase: number;
}> = [
  { x: 28, y: 66, rx: 14, ry: 4.5, angle: 0.45, phase: 0.0 },
  { x: 46, y: 58, rx: 12, ry: 4.0, angle: 0.78, phase: 0.8 },
  { x: 24, y: 86, rx: 13, ry: 4.5, angle: 0.28, phase: 1.5 },
  { x: 326, y: 78, rx: 13, ry: 4.5, angle: -0.52, phase: 1.1 },
  { x: 336, y: 98, rx: 11, ry: 4.0, angle: -0.82, phase: 2.2 },
  { x: 32, y: 522, rx: 12, ry: 4.0, angle: 0.35, phase: 2.6 },
];

type OffscreenSurface = HTMLCanvasElement | OffscreenCanvas;
type DrawCtx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function createOffscreen(width: number, height: number): {
  canvas: OffscreenSurface;
  ctx: DrawCtx;
} | null {
  try {
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = false;
      return { canvas: c, ctx };
    }
    if (typeof OffscreenCanvas !== 'undefined') {
      const c = new OffscreenCanvas(width, height);
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = false;
      return { canvas: c, ctx };
    }
  } catch {
    return null;
  }
  return null;
}

interface MortarPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rx: number;
  ry: number;
  age: number;
  life: number;
  color: string;
}

export class LagoriRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly backdropCache = new Map<number, OffscreenSurface>();
  private mortarPuffs: MortarPuff[] = [];
  private prevTowerIntact = true;
  private lastElapsedSec = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.canvas.width = LAGORI_WIDTH;
    this.canvas.height = LAGORI_HEIGHT;
    const ctx = this.canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
    }
    this.ctx = ctx;
  }

  public render(params: LagoriRenderParams): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const { state, aim, juice, shakeOffset, elapsedSec } = params;
    const dt = this.lastElapsedSec > 0 ? clamp(elapsedSec - this.lastElapsedSec, 0, 0.08) : 0;
    this.lastElapsedSec = elapsedSec;

    if (this.prevTowerIntact && !state.towerIntact) {
      this.spawnMortarDustExplosion();
    }
    this.prevTowerIntact = state.towerIntact;
    this.updateMortarPuffs(dt);

    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(0, 0, LAGORI_WIDTH, LAGORI_HEIGHT);

    const sx = Math.round(shakeOffset.x);
    const sy = Math.round(shakeOffset.y);

    ctx.save();
    if (sx !== 0 || sy !== 0) {
      ctx.translate(sx, sy);
    }

    // 1. Cached 16-bit courtyard & chalk markings
    const themeIdx = (state.wave - 1) % WAVE_THEMES.length;
    const backdrop = this.getBackdropSurface(themeIdx);
    if (backdrop) {
      ctx.drawImage(backdrop, 0, 0);
    }

    // 2. Center ring restack progress glow / halo & ground mortar dust puffs
    this.drawCenterRingProgress(ctx, state, elapsedSec);
    this.drawMortarPuffs(ctx);

    // 3. Phase 1 Slingshot trajectory preview under entities
    if (state.phase === 'smash-aim' && aim && aim.isDragging && !aim.isCancelled) {
      this.drawThrowPreview(ctx, aim, elapsedSec);
    }

    // 4. Phase 2 Defender red aim telegraph lines (0.45s crisp warning)
    if (state.phase === 'restack') {
      this.drawDefenderTelegraphs(ctx, state.defenders, elapsedSec);
    }

    // 5. Depth-sorted stones, runner, defenders, throw ball, dodgeballs
    this.drawSortedEntities(ctx, params);

    // 6. Slingshot rubber bands when dragging in Phase 1
    if (
      state.phase === 'smash-aim' &&
      aim &&
      aim.isDragging &&
      params.dragOrigin &&
      params.dragCurrent
    ) {
      this.drawSlingshotBands(ctx, aim, params.dragOrigin, params.dragCurrent);
    }

    // 7. Swaying mango canopy shadow
    this.drawCanopyShadow(ctx, elapsedSec);

    // 8. Zero-text first-launch onboarding cues
    const showSmashCue =
      params.showSmashHint ?? (state.wave === 1 && state.smashHintTimer > 0);
    const showRestackCue =
      params.showRestackHint ?? (state.wave === 1 && state.restackHintTimer > 0);
    if (state.phase === 'smash-aim' && showSmashCue && !aim?.isDragging) {
      this.drawSmashOnboardingCue(ctx, elapsedSec);
    } else if (
      state.phase === 'restack' &&
      showRestackCue &&
      !state.runner.targetPos
    ) {
      this.drawRestackOnboardingCue(ctx, state, elapsedSec);
    }

    // 9. Juice particles & popups
    juice.renderParticlesAndPopups(ctx);

    ctx.restore();

    // 10. Celebration vignette border on wave-clear
    if (state.phase === 'wave-clear') {
      this.drawCelebrationBorder(ctx, elapsedSec);
    }
  }

  public destroy(): void {
    this.mortarPuffs.length = 0;
    for (const surface of this.backdropCache.values()) {
      surface.width = 0;
      surface.height = 0;
    }
    this.backdropCache.clear();
  }

  private spawnMortarDustExplosion(): void {
    const colors = ['#e5c9a8', '#c47c5a', '#fff3d6', '#a89274'];
    for (let i = 0; i < 18; i++) {
      const a = (Math.PI * 2 * i) / 18 + (i % 3) * 0.14;
      const spd = 28 + (i % 5) * 14;
      this.mortarPuffs.push({
        x: TOWER_CENTER.x + Math.cos(a) * 6,
        y: TOWER_CENTER.y + Math.sin(a) * 4,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd * 0.72,
        rx: 5 + (i % 3) * 2,
        ry: 3 + (i % 2) * 1.5,
        age: 0,
        life: 0.45 + (i % 4) * 0.12,
        color: colors[i % colors.length],
      });
    }
  }

  private updateMortarPuffs(dt: number): void {
    if (dt <= 0 || this.mortarPuffs.length === 0) return;
    let w = 0;
    for (let i = 0; i < this.mortarPuffs.length; i++) {
      const p = this.mortarPuffs[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= Math.exp(-3.6 * dt);
      p.vy *= Math.exp(-3.6 * dt);
      p.rx += 14 * dt;
      p.ry += 9 * dt;
      this.mortarPuffs[w++] = p;
    }
    this.mortarPuffs.length = w;
  }

  private drawMortarPuffs(ctx: DrawCtx): void {
    if (this.mortarPuffs.length === 0) return;
    ctx.save();
    for (let i = 0; i < this.mortarPuffs.length; i++) {
      const p = this.mortarPuffs[i];
      const t = clamp(p.age / p.life, 0, 1);
      ctx.globalAlpha = (1 - t) * 0.44;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(Math.round(p.x), Math.round(p.y), p.rx, p.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private getBackdropSurface(themeIdx: number): OffscreenSurface | null {
    const cached = this.backdropCache.get(themeIdx);
    if (cached) return cached;

    const surface = createOffscreen(LAGORI_WIDTH, LAGORI_HEIGHT);
    if (!surface) return null;

    const { canvas, ctx } = surface;
    const theme = WAVE_THEMES[themeIdx] ?? WAVE_THEMES[0];
    const rng = createRng(hashString(`lagori-courtyard-${themeIdx}`));

    this.paintGround(ctx, theme, rng);
    this.paintWalls(ctx, theme, rng);
    this.paintChalkMarkings(ctx, rng);

    this.backdropCache.set(themeIdx, canvas);
    return canvas;
  }

  private paintGround(
    ctx: DrawCtx,
    theme: CourtyardTheme,
    rng: () => number,
  ): void {
    ctx.fillStyle = theme.groundBase;
    ctx.fillRect(10, 48, 340, 544);

    // Multi-tone packed red-earth / weathered stone patches
    for (let i = 0; i < 52; i++) {
      const px = 14 + Math.floor(rng() * 320);
      const py = 54 + Math.floor(rng() * 524);
      const pw = 10 + Math.floor(rng() * 26);
      const ph = 6 + Math.floor(rng() * 14);
      ctx.fillStyle =
        i % 3 === 0 ? theme.groundMid : i % 3 === 1 ? theme.groundDark : theme.groundLight;
      ctx.globalAlpha = i % 3 === 2 ? 0.14 : 0.25;
      ctx.fillRect(px, py, pw, ph);
    }
    ctx.globalAlpha = 1;

    // Fine aggregate speckles & grit
    for (let i = 0; i < 720; i++) {
      const px = 12 + Math.floor(rng() * 336);
      const py = 50 + Math.floor(rng() * 538);
      const w = rng() > 0.84 ? 2 : 1;
      ctx.fillStyle =
        rng() > 0.52 ? theme.speckleA : rng() > 0.45 ? theme.speckleB : theme.groundLight;
      ctx.globalAlpha = 0.22 + rng() * 0.34;
      ctx.fillRect(px, py, w, 1);
    }
    ctx.globalAlpha = 1;

    // Hairline earth fissures & subtle dusk lane cracks
    ctx.strokeStyle = theme.groundDark;
    ctx.lineWidth = 1;
    for (let i = 0; i < 10; i++) {
      const cx = 24 + Math.floor(rng() * 312);
      const cy = 62 + Math.floor(rng() * 500);
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      let x = cx;
      let y = cy;
      for (let s = 0; s < 5; s++) {
        x += Math.round((rng() - 0.4) * 14);
        y += Math.round((rng() - 0.5) * 10);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Warm dusk village lane props: scattered fallen neem leaves & tiny edge pebbles
    for (let i = 0; i < 24; i++) {
      const edgeSide = rng() < 0.72;
      const lx = edgeSide
        ? rng() < 0.5
          ? 14 + Math.floor(rng() * 50)
          : 294 + Math.floor(rng() * 50)
        : 34 + Math.floor(rng() * 290);
      const ly = 58 + Math.floor(rng() * 518);
      const ang = rng() * Math.PI * 2;
      const dry = rng() > 0.55;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(29, 17, 34, 0.25)';
      ctx.fillRect(-3, 0, 7, 2);
      ctx.fillStyle = dry ? '#b88b4a' : '#587842';
      ctx.fillRect(-3, -1, 6, 2);
      ctx.fillStyle = dry ? '#d6aa63' : '#739854';
      ctx.fillRect(-2, -1, 3, 1);
      ctx.restore();
    }

    // Subtle corner village stone/terracotta pot props hugging top compound edges
    for (const corner of [
      { x: 24, y: 62 },
      { x: 334, y: 64 },
    ]) {
      ctx.fillStyle = 'rgba(29, 17, 34, 0.34)';
      ctx.beginPath();
      ctx.ellipse(corner.x + 2, corner.y + 3, 8, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2a1b2e';
      ctx.beginPath();
      ctx.arc(corner.x, corner.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#c45b38';
      ctx.beginPath();
      ctx.arc(corner.x, corner.y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#53733e';
      ctx.fillRect(corner.x - 3, corner.y - 4, 6, 4);
      ctx.fillStyle = '#84a85e';
      ctx.fillRect(corner.x - 2, corner.y - 4, 3, 2);
    }

    // Warm diagonal dusk sunlight shafts from top-left
    const shaft = ctx.createLinearGradient(10, 48, 220, 460);
    shaft.addColorStop(0, 'rgba(255, 226, 166, 0.12)');
    shaft.addColorStop(0.55, 'rgba(245, 185, 113, 0.04)');
    shaft.addColorStop(1, 'rgba(245, 185, 113, 0)');
    ctx.fillStyle = shaft;
    ctx.beginPath();
    ctx.moveTo(14, 48);
    ctx.lineTo(136, 48);
    ctx.lineTo(295, 592);
    ctx.lineTo(150, 592);
    ctx.closePath();
    ctx.fill();

    // Golden-hour sunlight gradient from top-left to SE twilight
    const grad = ctx.createLinearGradient(10, 48, 350, 592);
    grad.addColorStop(0, 'rgba(245, 185, 113, 0.17)');
    grad.addColorStop(0.5, 'rgba(245, 185, 113, 0.03)');
    grad.addColorStop(1, 'rgba(32, 20, 38, 0.24)');
    ctx.fillStyle = grad;
    ctx.fillRect(10, 48, 340, 544);
  }

  private paintWalls(
    ctx: DrawCtx,
    theme: CourtyardTheme,
    rng: () => number,
  ): void {
    // Top coping + brick facade
    ctx.fillStyle = theme.wallCap;
    ctx.fillRect(0, 0, LAGORI_WIDTH, 22);
    ctx.fillStyle = theme.wallCapHi;
    ctx.fillRect(0, 2, LAGORI_WIDTH, 2);
    ctx.fillRect(0, 20, LAGORI_WIDTH, 2);

    ctx.fillStyle = theme.mortar;
    for (let x = 36; x < LAGORI_WIDTH; x += 36) {
      ctx.fillRect(x, 0, 2, 22);
    }

    ctx.fillStyle = theme.mortar;
    ctx.fillRect(0, 22, LAGORI_WIDTH, 24);
    for (let row = 0; row < 2; row++) {
      const by = 23 + row * 11;
      const offset = row === 1 ? 9 : 0;
      for (let x = -offset; x < LAGORI_WIDTH; x += 18) {
        const bx = Math.max(0, x + 1);
        const bw = Math.min(LAGORI_WIDTH, x + 18) - bx;
        if (bw <= 1) continue;
        ctx.fillStyle = rng() > 0.38 ? theme.wallFace : theme.wallFaceDark;
        ctx.fillRect(bx, by, bw, 10);
        ctx.fillStyle = theme.wallCapHi;
        ctx.globalAlpha = 0.25;
        ctx.fillRect(bx, by, bw, 1);
        ctx.globalAlpha = 1;
      }
    }
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(0, 46, LAGORI_WIDTH, 2);

    // Side compound walls
    ctx.fillStyle = theme.wallCap;
    ctx.fillRect(0, 0, 10, LAGORI_HEIGHT);
    ctx.fillStyle = theme.wallCapHi;
    ctx.fillRect(8, 2, 2, LAGORI_HEIGHT - 4);
    ctx.fillStyle = theme.mortar;
    for (let y = 48; y < 592; y += 22) {
      ctx.fillRect(0, y, 10, 2);
    }
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(9, 48, 1, 544);

    ctx.fillStyle = theme.wallCap;
    ctx.fillRect(350, 0, 10, LAGORI_HEIGHT);
    ctx.fillStyle = theme.wallFaceDark;
    ctx.fillRect(350, 2, 2, LAGORI_HEIGHT - 4);
    ctx.fillStyle = theme.mortar;
    for (let y = 48; y < 592; y += 22) {
      ctx.fillRect(350, y, 10, 2);
    }
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(350, 48, 1, 544);

    // Bottom compound ledge
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(0, 592, LAGORI_WIDTH, 2);
    ctx.fillStyle = theme.wallCapHi;
    ctx.fillRect(10, 594, 340, 2);
    ctx.fillStyle = theme.wallCap;
    ctx.fillRect(0, 596, LAGORI_WIDTH, 18);
    ctx.fillStyle = theme.mortar;
    for (let x = 28; x < LAGORI_WIDTH; x += 36) {
      ctx.fillRect(x, 596, 2, 18);
    }
    ctx.fillStyle = theme.wallFaceDark;
    ctx.fillRect(0, 614, LAGORI_WIDTH, 26);

    // SE cast shadows
    ctx.fillStyle = 'rgba(42, 27, 46, 0.28)';
    ctx.fillRect(10, 48, 340, 7);
    ctx.fillRect(10, 55, 7, 537);
  }

  private paintChalkMarkings(ctx: DrawCtx, rng: () => number): void {
    // Rich powdery chalk halo around the 7 stones
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 243, 214, 0.12)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(TOWER_CENTER.x, TOWER_CENTER.y, CENTER_RING_RADIUS, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 243, 214, 0.20)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(TOWER_CENTER.x, TOWER_CENTER.y, CENTER_RING_RADIUS, 0, Math.PI * 2);
    ctx.stroke();

    // Organic jittered hand-drawn powdery chalk segments
    const segs = 28;
    for (let s = 0; s < segs; s++) {
      const a0 = (Math.PI * 2 * s) / segs + (rng() - 0.5) * 0.05;
      const a1 = a0 + ((Math.PI * 2) / segs) * (0.68 + rng() * 0.32);
      const rOff = (rng() - 0.5) * 2.1;
      ctx.strokeStyle = rng() > 0.25 ? 'rgba(255, 243, 214, 0.68)' : 'rgba(229, 212, 176, 0.52)';
      ctx.lineWidth = 1.4 + rng() * 1.4;
      ctx.beginPath();
      ctx.arc(TOWER_CENTER.x, TOWER_CENTER.y, CENTER_RING_RADIUS + rOff, a0, a1);
      ctx.stroke();
    }
    ctx.restore();

    const steps = 190;
    for (let i = 0; i < steps; i++) {
      if (rng() < 0.08) continue;
      const a = (Math.PI * 2 * i) / steps;
      const r = CENTER_RING_RADIUS + (rng() - 0.5) * 2.6;
      const x = Math.round(TOWER_CENTER.x + Math.cos(a) * r);
      const y = Math.round(TOWER_CENTER.y + Math.sin(a) * r);
      const sz = rng() > 0.64 ? 2 : 1;
      ctx.fillStyle = rng() > 0.25 ? '#fff3d6' : '#e5d4b0';
      ctx.globalAlpha = 0.55 + rng() * 0.42;
      ctx.fillRect(x, y, sz, sz);
      if (rng() < 0.24) {
        ctx.globalAlpha = 0.25;
        ctx.fillRect(
          x + Math.round((rng() - 0.5) * 6),
          y + Math.round((rng() - 0.5) * 6),
          1,
          1,
        );
      }
    }
    ctx.globalAlpha = 1;

    // Inner stacking pedestal cross
    const cx = Math.round(TOWER_CENTER.x);
    const cy = Math.round(TOWER_CENTER.y);
    ctx.fillStyle = 'rgba(255, 243, 214, 0.48)';
    ctx.fillRect(cx - 10, cy, 20, 1);
    ctx.fillRect(cx, cy - 10, 1, 20);

    // Throw baseline chalk line at y = 500
    const minX = 90;
    const maxX = 270;
    const baseY = Math.round(THROWER_ORIGIN.y);
    ctx.fillStyle = 'rgba(255, 243, 214, 0.14)';
    ctx.fillRect(minX - 2, baseY - 2, maxX - minX + 4, 5);
    for (let x = minX; x <= maxX; x += 2) {
      if (rng() < 0.07) continue;
      const jy = Math.round((rng() - 0.5) * 1.8);
      ctx.fillStyle = rng() > 0.25 ? '#fff3d6' : '#e6d6b5';
      ctx.globalAlpha = 0.65 + rng() * 0.35;
      ctx.fillRect(x, baseY + jy, rng() > 0.55 ? 2 : 1, rng() > 0.7 ? 2 : 1);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#f5b971';
    ctx.fillRect(THROWER_ORIGIN.x - 2, baseY - 4, 4, 8);
  }

  private drawCenterRingProgress(
    ctx: DrawCtx,
    state: LagoriState,
    elapsedSec: number,
  ): void {
    if (state.phase === 'restack' && state.heldStoneId !== null) {
      // Pulsing emerald drop-zone ring when carrying a stone back to center
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 7);
      ctx.save();
      ctx.strokeStyle = `rgba(56, 183, 100, ${(0.38 + pulse * 0.35).toFixed(2)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(
        TOWER_CENTER.x,
        TOWER_CENTER.y,
        CENTER_RING_RADIUS - 6 + pulse * 3,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
      ctx.restore();
    } else if (state.phase === 'wave-clear') {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 212, 71, 0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(TOWER_CENTER.x, TOWER_CENTER.y, CENTER_RING_RADIUS + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawThrowPreview(
    ctx: DrawCtx,
    aim: LagoriAimState,
    elapsedSec: number,
  ): void {
    const pts = aim.previewPoints;
    if (pts.length === 0) return;

    ctx.save();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const fade = 1 - i / (pts.length + 2);
      ctx.fillStyle = aim.willHitTower ? '#ffd447' : '#fff3d6';
      ctx.globalAlpha = 0.35 + fade * 0.55;
      const sz = i % 2 === 0 ? 3 : 2;
      ctx.fillRect(Math.round(p.x - sz * 0.5), Math.round(p.y - sz * 0.5), sz, sz);
    }

    if (aim.willHitTower) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 12);
      ctx.globalAlpha = 0.65 + pulse * 0.25;
      ctx.strokeStyle = '#ffd447';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(TOWER_CENTER.x, TOWER_CENTER.y, 24 + pulse * 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawSlingshotBands(
    ctx: DrawCtx,
    aim: LagoriAimState,
    origin: Vec2,
    current: Vec2,
  ): void {
    const dx = origin.x - current.x;
    const dy = origin.y - current.y;
    const pullDist = Math.hypot(dx, dy);
    const clampedDist = Math.min(pullDist, MAX_SLING_PULL);
    const ratio = pullDist > 1e-4 ? clampedDist / pullDist : 0;
    const knob = {
      x: THROWER_ORIGIN.x - dx * ratio,
      y: THROWER_ORIGIN.y - dy * ratio,
    };

    ctx.save();
    ctx.strokeStyle = aim.isCancelled ? '#ff5a5f' : '#f5b971';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(THROWER_ORIGIN.x - 14, THROWER_ORIGIN.y + 2);
    ctx.lineTo(knob.x, knob.y);
    ctx.lineTo(THROWER_ORIGIN.x + 14, THROWER_ORIGIN.y + 2);
    ctx.stroke();

    ctx.fillStyle = aim.isCancelled ? '#ff5a5f' : '#ffe2a6';
    ctx.fillRect(Math.round(knob.x - 3), Math.round(knob.y - 3), 6, 6);

    if (aim.isCancelled) {
      ctx.strokeStyle = 'rgba(255, 90, 95, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(THROWER_ORIGIN.x, THROWER_ORIGIN.y, 16, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawDefenderTelegraphs(
    ctx: DrawCtx,
    defenders: LagoriDefender[],
    elapsedSec: number,
  ): void {
    for (let i = 0; i < defenders.length; i++) {
      const def = defenders[i];
      if (def.state !== 'telegraph') continue;

      const progress = clamp(
        1 - def.telegraphTimer / DEFENDER_TELEGRAPH_SEC,
        0,
        1,
      );
      const locked = def.telegraphTimer <= DEFENDER_LOCK_FREEZE_SEC;
      const blink = Math.floor(elapsedSec * 24) % 2 === 0;

      ctx.save();
      ctx.strokeStyle = locked && blink ? '#fff3d6' : '#ff5a5f';
      ctx.lineWidth = locked ? 2.5 : 1.5;
      ctx.globalAlpha = 0.55 + progress * 0.45;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(Math.round(def.pos.x), Math.round(def.pos.y));
      ctx.lineTo(Math.round(def.aimTarget.x), Math.round(def.aimTarget.y));
      ctx.stroke();
      ctx.setLineDash([]);

      // Target lock reticle
      const reticleR = Math.max(4, Math.round(14 * (1 - progress * 0.65)));
      ctx.strokeStyle = '#ff5a5f';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(
        Math.round(def.aimTarget.x),
        Math.round(def.aimTarget.y),
        reticleR,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawSortedEntities(
    ctx: DrawCtx,
    params: LagoriRenderParams,
  ): void {
    const { state, elapsedSec } = params;

    type DrawItem =
      | { kind: 'tower-stack'; sortY: number; stones: LagoriStone[] }
      | { kind: 'stone'; sortY: number; stone: LagoriStone }
      | { kind: 'runner'; sortY: number; runner: LagoriRunner; heldStone: LagoriStone | null }
      | { kind: 'defender'; sortY: number; defender: LagoriDefender }
      | { kind: 'throw-ball'; sortY: number }
      | { kind: 'dodge-ball'; sortY: number; ball: DefenderBall };

    const items: DrawItem[] = [];

    const towerAndStacked = state.stones
      .filter((s) => s.state === 'tower' || s.state === 'stacked')
      .sort((a, b) => a.index - b.index);

    if (towerAndStacked.length > 0) {
      items.push({
        kind: 'tower-stack',
        sortY: TOWER_CENTER.y + 6,
        stones: towerAndStacked,
      });
    }

    for (let i = 0; i < state.stones.length; i++) {
      const s = state.stones[i];
      if (s.state === 'scattered') {
        items.push({
          kind: 'stone',
          sortY: s.pos.y + s.height * 0.5,
          stone: s,
        });
      }
    }

    if (
      state.phase === 'restack' ||
      state.phase === 'wave-clear' ||
      state.phase === 'game-over'
    ) {
      const heldStone = state.heldStoneId
        ? state.stones.find((s) => s.id === state.heldStoneId) ?? null
        : null;
      items.push({
        kind: 'runner',
        sortY: state.runner.pos.y + state.runner.radius,
        runner: state.runner,
        heldStone,
      });
    }

    for (let i = 0; i < state.defenders.length; i++) {
      const def = state.defenders[i];
      items.push({
        kind: 'defender',
        sortY: def.pos.y + 12,
        defender: def,
      });
    }

    if (
      state.phase === 'smash-aim' ||
      state.phase === 'smash-flight'
    ) {
      items.push({
        kind: 'throw-ball',
        sortY: state.throwBall.pos.y + state.throwBall.radius,
      });
    }

    for (let i = 0; i < state.defenderBalls.length; i++) {
      const b = state.defenderBalls[i];
      if (!b.active) continue;
      items.push({
        kind: 'dodge-ball',
        sortY: b.pos.y + b.radius,
        ball: b,
      });
    }

    items.sort((a, b) => a.sortY - b.sortY);

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      switch (item.kind) {
        case 'tower-stack':
          this.drawStoneStack(ctx, item.stones, state, elapsedSec);
          break;
        case 'stone':
          this.drawScatteredStone(ctx, item.stone, state.phase === 'restack', elapsedSec);
          break;
        case 'runner':
          this.drawRunner(ctx, item.runner, item.heldStone, elapsedSec);
          break;
        case 'defender':
          this.drawDefender(ctx, item.defender, elapsedSec);
          break;
        case 'throw-ball':
          this.drawThrowBall(ctx, state, elapsedSec);
          break;
        case 'dodge-ball':
          this.drawDodgeBall(ctx, item.ball);
          break;
      }
    }
  }

  private drawChippedTile(
    ctx: DrawCtx,
    cx: number,
    cy: number,
    stone: LagoriStone,
    thickness: number,
  ): void {
    const hw = Math.round(stone.width * 0.5);
    const hh = Math.round(stone.height * 0.5);
    const chipTL = stone.index % 2 === 0 ? 3 : 2;
    const chipTR = stone.index % 3 === 0 ? 3 : 2;
    const chipBR = stone.index % 2 === 1 ? 3 : 2;
    const chipBL = (stone.index + 1) % 3 === 0 ? 3 : 2;
    const notchX = ((stone.index * 5) % Math.max(4, Math.floor(stone.width * 0.4))) - Math.floor(stone.width * 0.2);

    const traceFace = (ox: number, oy: number, pad = 0) => {
      const l = ox - hw - pad;
      const r = ox + hw + pad;
      const t = oy - hh - pad;
      const b = oy + hh + pad;
      ctx.beginPath();
      ctx.moveTo(l + chipTL, t);
      ctx.lineTo(ox + notchX - 1, t);
      ctx.lineTo(ox + notchX + 1, t + 1);
      ctx.lineTo(r - chipTR, t);
      ctx.lineTo(r, t + chipTR);
      ctx.lineTo(r, b - chipBR);
      ctx.lineTo(r - chipBR, b);
      ctx.lineTo(l + chipBL, b);
      ctx.lineTo(l, b - chipBL);
      ctx.lineTo(l, t + chipTL);
      ctx.closePath();
    };

    // Crisp dark ink outline spanning tile + beveled lower skirt
    ctx.fillStyle = '#1d1122';
    traceFace(cx, cy + thickness, 1);
    ctx.fill();
    traceFace(cx, cy, 1);
    ctx.fill();

    // 2.5D beveled lower rim (hand-chipped terracotta / slate side)
    ctx.fillStyle = stone.rimColor;
    for (let layer = thickness; layer >= 1; layer--) {
      traceFace(cx, cy + layer, 0);
      ctx.fill();
    }

    // Flat top face
    ctx.fillStyle = stone.color;
    traceFace(cx, cy, 0);
    ctx.fill();

    // Warm sunset bevel highlight rim along top-left edge
    ctx.strokeStyle = '#ffe2a6';
    ctx.globalAlpha = 0.52;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - hw + chipTL, cy - hh + 0.5);
    ctx.lineTo(cx + hw - chipTR, cy - hh + 0.5);
    ctx.moveTo(cx - hw + 0.5, cy - hh + chipTL);
    ctx.lineTo(cx - hw + 0.5, cy + hh - chipBL);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Subtle stone grain & weathered pit speckles
    ctx.fillStyle = stone.rimColor;
    ctx.globalAlpha = 0.45;
    ctx.fillRect(cx - Math.max(2, hw - 4), cy, 2, 1);
    ctx.fillRect(cx + Math.max(1, Math.floor(hw * 0.25)), cy - 1, 2, 1);
    ctx.globalAlpha = 1;
  }

  private drawStoneStack(
    ctx: DrawCtx,
    stones: LagoriStone[],
    state: LagoriState,
    elapsedSec: number,
  ): void {
    const cx = Math.round(TOWER_CENTER.x);
    const baseY = Math.round(TOWER_CENTER.y);

    // Rich sunset cast shadow under stack
    ctx.fillStyle = 'rgba(29, 17, 34, 0.24)';
    ctx.beginPath();
    ctx.ellipse(cx + 5, baseY + 6, 20, 8, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(29, 17, 34, 0.44)';
    ctx.beginPath();
    ctx.ellipse(cx + 3, baseY + 4, 16, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const stackJitter = [-1, 1, 0, -1, 1, 0, 0];
    for (let i = 0; i < stones.length; i++) {
      const s = stones[i];
      const yOffset = Math.round(i * 4.8);
      const sx = cx + (stackJitter[s.index] ?? 0);
      const sy = baseY - yOffset;
      this.drawChippedTile(ctx, sx, sy, s, 2.5);
    }

    // Subtle golden sparkle on top capstone when full 7-stack
    if (stones.length === 7 && (state.phase === 'smash-aim' || state.phase === 'wave-clear')) {
      const glint = Math.floor(elapsedSec * 5) % 3 === 0;
      if (glint) {
        const topY = baseY - 6 * 5 - 6;
        ctx.fillStyle = '#ffe2a6';
        ctx.fillRect(cx - 1, topY, 2, 2);
      }
    }
  }

  private drawScatteredStone(
    ctx: DrawCtx,
    stone: LagoriStone,
    highlightCollectible: boolean,
    elapsedSec: number,
  ): void {
    const gx = Math.round(stone.pos.x);
    const gy = Math.round(stone.pos.y);

    // Pickup indicator ring in restack phase
    if (highlightCollectible && stone.z <= 1) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 6 + stone.index);
      ctx.save();
      ctx.strokeStyle = `rgba(245, 185, 113, ${(0.35 + pulse * 0.4).toFixed(2)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(gx, gy, 15 + pulse * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Ground shadow
    ctx.fillStyle = 'rgba(29, 17, 34, 0.38)';
    ctx.beginPath();
    ctx.ellipse(gx + 2, gy + 3.5, stone.width * 0.48, stone.height * 0.44, 0, 0, Math.PI * 2);
    ctx.fill();

    // Stone body raised by z
    const drawY = Math.round(stone.pos.y - stone.z);
    ctx.save();
    ctx.translate(gx, drawY);
    if (stone.angle !== 0) {
      ctx.rotate(stone.angle);
    }
    this.drawChippedTile(ctx, 0, 0, stone, 2);
    ctx.restore();
  }

  private drawStitchedBall(
    ctx: DrawCtx,
    bx: number,
    by: number,
    r: number,
    spin: number,
    bodyColor: string,
    shadeColor: string,
  ): void {
    // Ink outline
    ctx.fillStyle = '#1d1122';
    ctx.beginPath();
    ctx.arc(bx, by, r + 1.2, 0, Math.PI * 2);
    ctx.fill();

    // Main rubber/tennis sphere
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, Math.PI * 2);
    ctx.fill();

    // Shaded SE crescent
    ctx.fillStyle = shadeColor;
    ctx.beginPath();
    ctx.arc(bx + 1, by + 1.5, Math.max(2, r - 1.5), 0.1, Math.PI - 0.1);
    ctx.fill();

    // Stitched cream rubber/tennis seam curve rotating cleanly with ball spin
    ctx.save();
    ctx.strokeStyle = '#fff3d6';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    const seamSteps = 6;
    for (let i = 0; i <= seamSteps; i++) {
      const t = (i / seamSteps) * 2 - 1;
      const sx = bx + Math.cos(spin) * t * (r * 0.78) - Math.sin(spin) * Math.sin(t * 1.4) * (r * 0.38);
      const sy = by + Math.sin(spin) * t * (r * 0.78) + Math.cos(spin) * Math.sin(t * 1.4) * (r * 0.38);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Fine stitch tick marks along seam
    ctx.fillStyle = '#ffe2a6';
    for (let i = 1; i < seamSteps; i += 2) {
      const t = (i / seamSteps) * 2 - 1;
      const sx = Math.round(bx + Math.cos(spin) * t * (r * 0.78) - Math.sin(spin) * Math.sin(t * 1.4) * (r * 0.38));
      const sy = Math.round(by + Math.sin(spin) * t * (r * 0.78) + Math.cos(spin) * Math.sin(t * 1.4) * (r * 0.38));
      ctx.fillRect(sx, sy, 1, 1);
    }
    ctx.restore();

    // Warm sunlit top-left specular glint
    ctx.fillStyle = '#fff8dc';
    ctx.fillRect(bx - Math.round(r * 0.45), by - Math.round(r * 0.45), 2, 2);
  }

  private drawThrowBall(
    ctx: DrawCtx,
    state: LagoriState,
    elapsedSec: number,
  ): void {
    const ball = state.throwBall;
    const gx = Math.round(ball.pos.x);
    const gy = Math.round(ball.pos.y);

    // Shadow on ground
    const shadowScale = clamp(1 - ball.z / 90, 0.5, 1);
    ctx.fillStyle = 'rgba(29, 17, 34, 0.38)';
    ctx.beginPath();
    ctx.ellipse(
      gx + 2,
      gy + 4,
      ball.radius * shadowScale,
      ball.radius * 0.55 * shadowScale,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    if (state.phase === 'smash-aim') {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 5);
      ctx.save();
      ctx.strokeStyle = `rgba(245, 185, 113, ${(0.35 + pulse * 0.4).toFixed(2)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(gx, gy, ball.radius + 5 + pulse * 2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const by = Math.round(ball.pos.y - ball.z);
    this.drawStitchedBall(ctx, gx, by, ball.radius, ball.spin, '#e55934', '#9c2d1e');
  }

  private drawRunner(
    ctx: DrawCtx,
    runner: LagoriRunner,
    heldStone: LagoriStone | null,
    elapsedSec: number,
  ): void {
    // Invulnerability blink after hit
    if (runner.invulnTimer > 0 && Math.floor(elapsedSec * 16) % 2 === 0) {
      return;
    }

    const x = Math.round(runner.pos.x);
    const y = Math.round(runner.pos.y);

    // Close-call speed burst cyan aura
    if (runner.speedBurstTimer > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(86, 242, 255, 0.72)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, runner.radius + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Ground shadow
    ctx.fillStyle = 'rgba(42, 27, 46, 0.42)';
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 9, 10, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const moving = Math.hypot(runner.vel.x, runner.vel.y) > 8;
    const stride = moving ? Math.round(Math.sin(runner.walkCycle) * 3) : 0;
    const hurt = runner.hurtFlashTimer > 0;

    // Legs / sneakers
    ctx.fillStyle = '#1d1122';
    ctx.fillRect(x - 5, y + 4 + stride, 4, 5);
    ctx.fillRect(x + 1, y + 4 - stride, 4, 5);
    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(x - 5, y + 7 + stride, 4, 2);
    ctx.fillRect(x + 1, y + 7 - stride, 4, 2);

    // Torso (emerald gully jersey)
    ctx.fillStyle = '#1d1122';
    ctx.fillRect(x - 7, y - 5, 14, 11);
    ctx.fillStyle = hurt ? '#ff5a5f' : '#38b764';
    ctx.fillRect(x - 6, y - 4, 12, 9);
    // Amber chest stripe
    ctx.fillStyle = '#f5b971';
    ctx.fillRect(x - 6, y - 1, 12, 2);

    // Head + hair + headband
    ctx.fillStyle = '#1d1122';
    ctx.fillRect(x - 6, y - 15, 12, 11);
    ctx.fillStyle = '#c98860';
    ctx.fillRect(x - 5, y - 14, 10, 9);
    // Hair & red/gold street headband
    ctx.fillStyle = '#241628';
    ctx.fillRect(x - 5, y - 15, 10, 3);
    ctx.fillStyle = '#ffd447';
    ctx.fillRect(x - 5, y - 12, 10, 2);
    // Eyes
    ctx.fillStyle = '#1d1122';
    ctx.fillRect(x - 3, y - 9, 2, 2);
    ctx.fillRect(x + 1, y - 9, 2, 2);

    // Carried beveled tile held overhead!
    if (heldStone) {
      this.drawChippedTile(ctx, x, y - 20, heldStone, 2);
    }
  }

  private drawDefender(
    ctx: DrawCtx,
    def: LagoriDefender,
    elapsedSec: number,
  ): void {
    const x = Math.round(def.pos.x);
    const y = Math.round(def.pos.y);

    // Ground shadow
    ctx.fillStyle = 'rgba(42, 27, 46, 0.42)';
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 9, 10, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const stride =
      def.state === 'patrol' ? Math.round(Math.sin(elapsedSec * 9 + def.cornerIndex) * 2) : 0;

    // Legs
    ctx.fillStyle = '#1d1122';
    ctx.fillRect(x - 5, y + 4 + stride, 4, 5);
    ctx.fillRect(x + 1, y + 4 - stride, 4, 5);

    // Jersey
    ctx.fillStyle = '#1d1122';
    ctx.fillRect(x - 7, y - 5, 14, 11);
    ctx.fillStyle = def.shirtColor;
    ctx.fillRect(x - 6, y - 4, 12, 9);
    ctx.fillStyle = def.accentColor;
    ctx.fillRect(x - 6, y - 1, 12, 2);

    // Head
    ctx.fillStyle = '#1d1122';
    ctx.fillRect(x - 6, y - 15, 12, 11);
    ctx.fillStyle = '#b97852';
    ctx.fillRect(x - 5, y - 14, 10, 9);
    ctx.fillStyle = '#1f1224';
    ctx.fillRect(x - 5, y - 15, 10, 4);
    ctx.fillStyle = '#1d1122';
    ctx.fillRect(x - 3, y - 9, 2, 2);
    ctx.fillRect(x + 1, y - 9, 2, 2);

    // Raised dodgeball in hand during telegraph!
    if (def.state === 'telegraph') {
      ctx.fillStyle = '#1d1122';
      ctx.beginPath();
      ctx.arc(x + 8, y - 6, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff5a5f';
      ctx.beginPath();
      ctx.arc(x + 8, y - 6, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawDodgeBall(ctx: DrawCtx, ball: DefenderBall): void {
    // Motion trail
    for (let i = 0; i < ball.trail.length; i++) {
      const t = ball.trail[i];
      const frac = (i + 1) / (ball.trail.length + 1);
      ctx.fillStyle = `rgba(255, 90, 95, ${(frac * 0.42).toFixed(2)})`;
      const r = Math.max(2, Math.round(ball.radius * frac * 0.75));
      ctx.beginPath();
      ctx.arc(Math.round(t.x), Math.round(t.y), r, 0, Math.PI * 2);
      ctx.fill();
    }

    const bx = Math.round(ball.pos.x);
    const by = Math.round(ball.pos.y);

    ctx.fillStyle = 'rgba(29, 17, 34, 0.35)';
    ctx.beginPath();
    ctx.ellipse(bx + 2, by + 5, ball.radius * 0.85, ball.radius * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();

    const spinAngle = Math.atan2(ball.vel.y, ball.vel.x);
    this.drawStitchedBall(ctx, bx, by, ball.radius, spinAngle, '#ff5a5f', '#a82832');
  }

  private drawCanopyShadow(ctx: DrawCtx, elapsedSec: number): void {
    ctx.save();
    ctx.fillStyle = 'rgba(26, 15, 32, 0.14)';
    for (let i = 0; i < MANGO_LEAVES.length; i++) {
      const leaf = MANGO_LEAVES[i];
      const swayX = Math.sin(elapsedSec * 1.15 + leaf.phase) * 2.5;
      const swayY = Math.cos(elapsedSec * 0.85 + leaf.phase) * 1.4;
      ctx.save();
      ctx.translate(leaf.x + swayX, leaf.y + swayY);
      ctx.rotate(leaf.angle + Math.sin(elapsedSec * 1.1 + leaf.phase) * 0.05);
      ctx.beginPath();
      ctx.ellipse(0, 0, leaf.rx, leaf.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  private drawSmashOnboardingCue(ctx: DrawCtx, elapsedSec: number): void {
    // Zero-text animated pull-back -> release visual cue
    const cycle = (elapsedSec * 0.85) % 1;
    const pull = cycle < 0.72 ? cycle / 0.72 : 1;
    const alpha = cycle < 0.85 ? 0.9 : (1 - cycle) / 0.15;

    const startY = THROWER_ORIGIN.y + 8;
    const endY = startY + 56 * pull;

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);

    // Upward target chevron toward the 7-stone tower
    ctx.strokeStyle = '#ffd447';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(THROWER_ORIGIN.x, THROWER_ORIGIN.y - 18);
    ctx.lineTo(THROWER_ORIGIN.x, TOWER_CENTER.y + 42);
    ctx.stroke();
    ctx.setLineDash([]);

    // Arrowhead at top
    ctx.fillStyle = '#ffd447';
    ctx.beginPath();
    ctx.moveTo(THROWER_ORIGIN.x, TOWER_CENTER.y + 34);
    ctx.lineTo(THROWER_ORIGIN.x - 6, TOWER_CENTER.y + 44);
    ctx.lineTo(THROWER_ORIGIN.x + 6, TOWER_CENTER.y + 44);
    ctx.closePath();
    ctx.fill();

    // Animated downward pull path + pixel pointer circle
    ctx.strokeStyle = '#fff3d6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(THROWER_ORIGIN.x, startY);
    ctx.lineTo(THROWER_ORIGIN.x, endY);
    ctx.stroke();

    ctx.fillStyle = '#fff3d6';
    ctx.beginPath();
    ctx.arc(THROWER_ORIGIN.x, endY, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1d1122';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.restore();
  }

  private drawRestackOnboardingCue(
    ctx: DrawCtx,
    state: LagoriState,
    elapsedSec: number,
  ): void {
    // Zero-text animated arrow from runner -> nearest scattered stone -> center ring
    const scattered = state.stones.find((s) => s.state === 'scattered');
    if (!scattered) return;

    const cycle = (elapsedSec * 0.75) % 1;
    const from = state.runner.pos;
    const mid = scattered.pos;
    const target = TOWER_CENTER;

    const fingerPos =
      state.heldStoneId !== null || cycle >= 0.5
        ? {
            x: mid.x + (target.x - mid.x) * (state.heldStoneId ? cycle : (cycle - 0.5) * 2),
            y: mid.y + (target.y - mid.y) * (state.heldStoneId ? cycle : (cycle - 0.5) * 2),
          }
        : {
            x: from.x + (mid.x - from.x) * (cycle * 2),
            y: from.y + (mid.y - from.y) * (cycle * 2),
          };

    ctx.save();
    ctx.globalAlpha = 0.82;
    ctx.strokeStyle = '#56f2ff';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    if (!state.heldStoneId) {
      ctx.moveTo(Math.round(from.x), Math.round(from.y));
      ctx.lineTo(Math.round(mid.x), Math.round(mid.y));
    } else {
      ctx.moveTo(Math.round(from.x), Math.round(from.y));
    }
    ctx.lineTo(Math.round(target.x), Math.round(target.y));
    ctx.stroke();
    ctx.setLineDash([]);

    // Moving pixel pointer indicator
    ctx.fillStyle = '#56f2ff';
    ctx.beginPath();
    ctx.arc(Math.round(fingerPos.x), Math.round(fingerPos.y), 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1d1122';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  private drawCelebrationBorder(ctx: DrawCtx, elapsedSec: number): void {
    const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 10);
    ctx.save();
    ctx.strokeStyle = `rgba(255, 212, 71, ${(0.35 + pulse * 0.45).toFixed(2)})`;
    ctx.lineWidth = 5;
    ctx.strokeRect(2.5, 2.5, LAGORI_WIDTH - 5, LAGORI_HEIGHT - 5);
    ctx.restore();
  }
}
