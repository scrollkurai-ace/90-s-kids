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

export class LagoriRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly backdropCache = new Map<number, OffscreenSurface>();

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

    // 2. Center ring restack progress glow / halo
    this.drawCenterRingProgress(ctx, state, elapsedSec);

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
    for (const surface of this.backdropCache.values()) {
      surface.width = 0;
      surface.height = 0;
    }
    this.backdropCache.clear();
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

    // Dappled warm street patches
    for (let i = 0; i < 40; i++) {
      const px = 14 + Math.floor(rng() * 320);
      const py = 54 + Math.floor(rng() * 524);
      const pw = 10 + Math.floor(rng() * 24);
      const ph = 6 + Math.floor(rng() * 14);
      ctx.fillStyle = i % 2 === 0 ? theme.groundMid : theme.groundDark;
      ctx.globalAlpha = 0.26;
      ctx.fillRect(px, py, pw, ph);
    }
    ctx.globalAlpha = 1;

    // Fine aggregate speckles
    for (let i = 0; i < 640; i++) {
      const px = 12 + Math.floor(rng() * 336);
      const py = 50 + Math.floor(rng() * 538);
      const w = rng() > 0.85 ? 2 : 1;
      ctx.fillStyle =
        rng() > 0.52 ? theme.speckleA : rng() > 0.45 ? theme.speckleB : theme.groundLight;
      ctx.globalAlpha = 0.24 + rng() * 0.34;
      ctx.fillRect(px, py, w, 1);
    }
    ctx.globalAlpha = 1;

    // Golden-hour sunlight gradient from top-left to SE twilight
    const grad = ctx.createLinearGradient(10, 48, 350, 592);
    grad.addColorStop(0, 'rgba(245, 185, 113, 0.16)');
    grad.addColorStop(0.5, 'rgba(245, 185, 113, 0.03)');
    grad.addColorStop(1, 'rgba(42, 27, 46, 0.22)');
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
    // Center chalk ring around the 7 stones
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 243, 214, 0.16)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(TOWER_CENTER.x, TOWER_CENTER.y, CENTER_RING_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    const steps = 160;
    for (let i = 0; i < steps; i++) {
      if (rng() < 0.06) continue;
      const a = (Math.PI * 2 * i) / steps;
      const r = CENTER_RING_RADIUS + (rng() - 0.5) * 1.6;
      const x = Math.round(TOWER_CENTER.x + Math.cos(a) * r);
      const y = Math.round(TOWER_CENTER.y + Math.sin(a) * r);
      const sz = rng() > 0.65 ? 2 : 1;
      ctx.fillStyle = rng() > 0.25 ? '#fff3d6' : '#e5d4b0';
      ctx.fillRect(x, y, sz, sz);
    }

    // Inner stacking pedestal cross
    const cx = Math.round(TOWER_CENTER.x);
    const cy = Math.round(TOWER_CENTER.y);
    ctx.fillStyle = 'rgba(255, 243, 214, 0.42)';
    ctx.fillRect(cx - 10, cy, 20, 1);
    ctx.fillRect(cx, cy - 10, 1, 20);

    // Throw baseline chalk line at y = 500
    const minX = 90;
    const maxX = 270;
    const baseY = Math.round(THROWER_ORIGIN.y);
    ctx.fillStyle = 'rgba(255, 243, 214, 0.14)';
    ctx.fillRect(minX, baseY - 1, maxX - minX, 3);
    for (let x = minX; x <= maxX; x += 2) {
      if (rng() < 0.06) continue;
      const jy = Math.round((rng() - 0.5) * 1.2);
      ctx.fillStyle = rng() > 0.25 ? '#fff3d6' : '#e6d6b5';
      ctx.fillRect(x, baseY + jy, rng() > 0.55 ? 2 : 1, 1);
    }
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

  private drawStoneStack(
    ctx: DrawCtx,
    stones: LagoriStone[],
    state: LagoriState,
    elapsedSec: number,
  ): void {
    const cx = Math.round(TOWER_CENTER.x);
    const baseY = Math.round(TOWER_CENTER.y);

    // Base shadow under stack
    ctx.fillStyle = 'rgba(42, 27, 46, 0.42)';
    ctx.beginPath();
    ctx.ellipse(cx + 3, baseY + 4, 17, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < stones.length; i++) {
      const s = stones[i];
      const yOffset = Math.round(i * 4.8);
      const sy = baseY - yOffset;
      const hw = Math.round(s.width * 0.5);
      const hh = Math.round(s.height * 0.5);

      // Dark ink outline
      ctx.fillStyle = '#1d1122';
      ctx.fillRect(cx - hw - 1, sy - hh - 1, s.width + 2, s.height + 4);

      // Shaded lower rim
      ctx.fillStyle = s.rimColor;
      ctx.fillRect(cx - hw, sy, s.width, hh + 2);

      // Flat river-stone top face
      ctx.fillStyle = s.color;
      ctx.fillRect(cx - hw, sy - hh, s.width, s.height);

      // Top-left sunlit highlight
      ctx.fillStyle = '#fff3d6';
      ctx.globalAlpha = 0.45;
      ctx.fillRect(cx - hw + 2, sy - hh + 1, Math.max(3, s.width - 6), 1);
      ctx.globalAlpha = 1;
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
    ctx.fillStyle = 'rgba(42, 27, 46, 0.36)';
    ctx.beginPath();
    ctx.ellipse(gx + 2, gy + 3, stone.width * 0.46, stone.height * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    // Stone body raised by z
    const drawY = Math.round(stone.pos.y - stone.z);
    ctx.save();
    ctx.translate(gx, drawY);
    if (stone.angle !== 0) {
      ctx.rotate(stone.angle);
    }
    const hw = Math.round(stone.width * 0.5);
    const hh = Math.round(stone.height * 0.5);
    ctx.fillStyle = '#1d1122';
    ctx.fillRect(-hw - 1, -hh - 1, stone.width + 2, stone.height + 3);
    ctx.fillStyle = stone.rimColor;
    ctx.fillRect(-hw, 0, stone.width, hh + 1);
    ctx.fillStyle = stone.color;
    ctx.fillRect(-hw, -hh, stone.width, stone.height);
    ctx.fillStyle = '#fff3d6';
    ctx.globalAlpha = 0.4;
    ctx.fillRect(-hw + 2, -hh + 1, Math.max(3, stone.width - 6), 1);
    ctx.restore();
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
    ctx.fillStyle = 'rgba(42, 27, 46, 0.38)';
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
    const r = ball.radius;

    // 16-bit rubber/sponge street ball (vibrant terracotta-orange + cream seam)
    ctx.fillStyle = '#1d1122';
    ctx.beginPath();
    ctx.arc(gx, by, r + 1.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e55934';
    ctx.beginPath();
    ctx.arc(gx, by, r, 0, Math.PI * 2);
    ctx.fill();

    // Lower shaded crescent
    ctx.fillStyle = '#9c2d1e';
    ctx.beginPath();
    ctx.arc(gx + 1, by + 2, r - 2, 0.15, Math.PI - 0.15);
    ctx.fill();

    // Cream stripe & top-left glint
    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(gx - 4, by - 4, 3, 2);
    ctx.fillRect(
      Math.round(gx + Math.cos(ball.spin) * 3 - 1),
      Math.round(by + Math.sin(ball.spin) * 3 - 1),
      2,
      2,
    );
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

    // Carried river stone held overhead!
    if (heldStone) {
      const sy = y - 20;
      const hw = Math.round(heldStone.width * 0.5);
      const hh = Math.round(heldStone.height * 0.5);
      ctx.fillStyle = '#1d1122';
      ctx.fillRect(x - hw - 1, sy - hh - 1, heldStone.width + 2, heldStone.height + 3);
      ctx.fillStyle = heldStone.rimColor;
      ctx.fillRect(x - hw, sy, heldStone.width, hh + 1);
      ctx.fillStyle = heldStone.color;
      ctx.fillRect(x - hw, sy - hh, heldStone.width, heldStone.height);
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

    ctx.fillStyle = 'rgba(42, 27, 46, 0.35)';
    ctx.beginPath();
    ctx.ellipse(bx + 2, by + 5, ball.radius * 0.8, ball.radius * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1d1122';
    ctx.beginPath();
    ctx.arc(bx, by, ball.radius + 1, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ff5a5f';
    ctx.beginPath();
    ctx.arc(bx, by, ball.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffe2a6';
    ctx.fillRect(bx - 3, by - 3, 2, 2);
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
