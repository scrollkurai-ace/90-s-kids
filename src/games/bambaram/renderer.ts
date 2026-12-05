import type { JuiceManager } from '../../engine/juice';
import { clamp, createRng, hashString } from '../../engine/math';
import { VIRTUAL_HEIGHT, VIRTUAL_WIDTH, type Vec2 } from '../../engine/types';
import {
  ARENA_CENTER,
  ARENA_RADIUS,
  NAIL_BASH_COOLDOWN_SEC,
  SWEET_SPOT_MAX,
  SWEET_SPOT_MIN,
  WHIP_METER_CENTER,
  WHIP_METER_RADIUS,
  type BambaramState,
  type SpinBoostPickup,
  type TopEntity,
  type WhipLaunchState,
} from './types';

export interface BambaramRenderParams {
  state: BambaramState;
  whip: WhipLaunchState | null;
  steerTarget: Vec2 | null;
  juice: JuiceManager;
  shakeOffset: Vec2;
  elapsedSec: number;
  showWhipHint?: boolean;
}

type OffscreenSurface = HTMLCanvasElement | OffscreenCanvas;
type DrawCtx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const MANGO_CANOPY = [
  { x: 30, y: 74, rx: 15, ry: 5, angle: 0.45, phase: 0.2 },
  { x: 48, y: 64, rx: 12, ry: 4.5, angle: 0.78, phase: 0.9 },
  { x: 326, y: 88, rx: 14, ry: 4.5, angle: -0.55, phase: 1.5 },
  { x: 34, y: 504, rx: 13, ry: 4, angle: 0.35, phase: 2.2 },
  { x: 324, y: 512, rx: 14, ry: 4.5, angle: -0.45, phase: 2.9 },
];

function createSurface(width: number, height: number): {
  canvas: OffscreenSurface;
  ctx: DrawCtx;
} | null {
  try {
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = false;
      return { canvas, ctx };
    }
    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = false;
      return { canvas, ctx };
    }
  } catch {
    return null;
  }
  return null;
}

interface NailSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  px: number;
  py: number;
  age: number;
  life: number;
  color: string;
}

interface DirtScratch {
  x: number;
  y: number;
  angle: number;
  radius: number;
  age: number;
  life: number;
}

export class BambaramRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private cachedBackdrop: OffscreenSurface | null = null;
  private nailSparks: NailSpark[] = [];
  private dirtScratches: DirtScratch[] = [];
  private lastElapsedSec = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.canvas.width = VIRTUAL_WIDTH;
    this.canvas.height = VIRTUAL_HEIGHT;
    const ctx = this.canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
    }
    this.ctx = ctx;
  }

  public render(params: BambaramRenderParams): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const dt = this.lastElapsedSec > 0 ? clamp(params.elapsedSec - this.lastElapsedSec, 0, 0.08) : 0;
    this.lastElapsedSec = params.elapsedSec;
    this.updateDynamicEffects(params.state, dt, params.elapsedSec);

    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    const shakeX = Math.round(params.shakeOffset.x);
    const shakeY = Math.round(params.shakeOffset.y);

    ctx.save();
    if (shakeX !== 0 || shakeY !== 0) {
      ctx.translate(shakeX, shakeY);
    }

    const backdrop = this.getBackdropSurface();
    if (backdrop) {
      ctx.drawImage(backdrop, 0, 0);
    } else {
      ctx.fillStyle = '#8b4e38';
      ctx.fillRect(10, 48, 340, 544);
    }

    // Subtle pulsing chalk warning glow when player is near edge or wobbling
    this.drawArenaAlerts(ctx, params.state, params.elapsedSec);
    this.drawDynamicDirtScratches(ctx);

    // Gyroscopic trails
    this.drawTopTrail(ctx, params.state.player);
    for (let i = 0; i < params.state.rivals.length; i++) {
      this.drawTopTrail(ctx, params.state.rivals[i]);
    }

    // Spin Boost pickups
    for (let i = 0; i < params.state.pickups.length; i++) {
      this.drawBoostPickup(ctx, params.state.pickups[i], params.elapsedSec);
    }

    // Active steer target ripple & onboarding steer halo
    if (params.state.phase === 'wave-active' && !params.state.player.removed) {
      if (params.steerTarget) {
        this.drawSteerIndicator(ctx, params.state.player.pos, params.steerTarget, params.elapsedSec);
      } else if (!params.state.hasSteeredOnce) {
        this.drawOnboardingSteerHalo(ctx, params.state.player.pos, params.elapsedSec);
      }
    }

    // Depth-sorted spinning tops
    const tops: TopEntity[] = [];
    if (!params.state.player.removed) tops.push(params.state.player);
    for (let i = 0; i < params.state.rivals.length; i++) {
      const r = params.state.rivals[i];
      if (!r.removed) tops.push(r);
    }
    tops.sort((a, b) => a.pos.y - b.pos.y);

    for (let i = 0; i < tops.length; i++) {
      this.drawTopEntity(ctx, tops[i], params.elapsedSec);
    }
    this.drawNailSparks(ctx);

    // Circular cotton-cord tension meter & whip-launch visuals
    if (params.state.phase === 'whip-launch') {
      this.drawWhipMeter(ctx, params.state, params.whip, params.elapsedSec);
      const showWhipHint =
        params.showWhipHint ?? !params.state.hasWhipLaunchedOnce;
      if (showWhipHint && !params.whip?.isDragging) {
        this.drawWhipOnboardingHint(ctx, params.elapsedSec);
      }
    }

    // Swaying mango canopy shadow on edges
    this.drawMangoCanopyShadow(ctx, params.elapsedSec);

    // Wave Clear banner stamp
    if (params.state.phase === 'wave-clear') {
      this.drawWaveClearBanner(ctx, params.state, params.elapsedSec);
    }

    // Juice particles & floating popups
    params.juice.renderParticlesAndPopups(ctx);

    ctx.restore();
  }

  public destroy(): void {
    this.nailSparks.length = 0;
    this.dirtScratches.length = 0;
    if (this.cachedBackdrop) {
      this.cachedBackdrop.width = 0;
      this.cachedBackdrop.height = 0;
      this.cachedBackdrop = null;
    }
  }

  private updateDynamicEffects(
    state: BambaramState,
    dt: number,
    elapsedSec: number,
  ): void {
    if (dt <= 0) return;

    // Update earth scratch rings left by spinning steel nail tips
    let sw = 0;
    for (let i = 0; i < this.dirtScratches.length; i++) {
      const s = this.dirtScratches[i];
      s.age += dt;
      if (s.age >= s.life) continue;
      this.dirtScratches[sw++] = s;
    }
    this.dirtScratches.length = sw;

    // Update steel nail sparks + trails
    let kw = 0;
    for (let i = 0; i < this.nailSparks.length; i++) {
      const sp = this.nailSparks[i];
      sp.age += dt;
      if (sp.age >= sp.life) continue;
      sp.px = sp.x;
      sp.py = sp.y;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vx *= Math.exp(-5.5 * dt);
      sp.vy *= Math.exp(-5.5 * dt);
      this.nailSparks[kw++] = sp;
    }
    this.nailSparks.length = kw;

    if (state.phase !== 'wave-active') return;

    const allTops: TopEntity[] = [state.player, ...state.rivals];
    for (let i = 0; i < allTops.length; i++) {
      const top = allTops[i];
      if (top.removed || top.rpm <= 1) continue;
      const spd = Math.hypot(top.vel.x, top.vel.y);
      if (spd > 35 && this.dirtScratches.length < 48 && Math.floor((elapsedSec * 20 + i * 7)) % 3 === 0) {
        this.dirtScratches.push({
          x: top.pos.x,
          y: top.pos.y,
          angle: top.spinAngle,
          radius: 4 + (top.isWobbling ? 3 : 1),
          age: 0,
          life: 0.9,
        });
      }

      // Emit bright steel-nail tip contact sparks on Nail Bash lunge & clash flash
      if (top.bashTimer > 0 || top.hitFlashTimer > 0.04) {
        const sparkCount = top.bashTimer > 0 ? 3 : 2;
        for (let k = 0; k < sparkCount; k++) {
          if (this.nailSparks.length >= 64) break;
          const a = top.spinAngle + k * 2.1 + elapsedSec * 19;
          const v = 90 + ((k * 43 + Math.floor(elapsedSec * 100)) % 95);
          const ox = top.pos.x + Math.cos(a) * 4;
          const oy = top.pos.y + Math.sin(a) * 4;
          this.nailSparks.push({
            x: ox,
            y: oy,
            px: top.pos.x,
            py: top.pos.y,
            vx: Math.cos(a) * v - top.vel.x * 0.25,
            vy: Math.sin(a) * v - top.vel.y * 0.25,
            age: 0,
            life: 0.22 + (k % 2) * 0.08,
            color: top.bashTimer > 0 ? (k === 0 ? '#ffffff' : '#56f2ff') : (k === 0 ? '#fff9df' : '#ffd966'),
          });
        }
      }
    }
  }

  private drawDynamicDirtScratches(ctx: DrawCtx): void {
    if (this.dirtScratches.length === 0) return;
    ctx.save();
    ctx.strokeStyle = '#5a2d20';
    ctx.lineWidth = 1.2;
    for (let i = 0; i < this.dirtScratches.length; i++) {
      const s = this.dirtScratches[i];
      const t = clamp(s.age / s.life, 0, 1);
      ctx.globalAlpha = (1 - t) * 0.28;
      ctx.beginPath();
      ctx.arc(Math.round(s.x), Math.round(s.y), s.radius, s.angle, s.angle + 1.45);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawNailSparks(ctx: DrawCtx): void {
    if (this.nailSparks.length === 0) return;
    ctx.save();
    for (let i = 0; i < this.nailSparks.length; i++) {
      const sp = this.nailSparks[i];
      const t = clamp(sp.age / sp.life, 0, 1);
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = sp.color;
      ctx.lineWidth = 1.8 - t * 0.8;
      ctx.beginPath();
      ctx.moveTo(Math.round(sp.px), Math.round(sp.py));
      ctx.lineTo(Math.round(sp.x), Math.round(sp.y));
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(sp.x) - 1, Math.round(sp.y) - 1, 2, 2);
    }
    ctx.restore();
  }

  private getBackdropSurface(): OffscreenSurface | null {
    if (this.cachedBackdrop) return this.cachedBackdrop;
    const surface = createSurface(VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    if (!surface) return null;

    const { canvas, ctx } = surface;
    const rng = createRng(hashString('bambaram-courtyard-v1'));

    // Warm sunbaked dirt / asphalt street ground
    ctx.fillStyle = '#8b513b';
    ctx.fillRect(10, 48, 340, 544);

    // Dappled packed-earth & sunlit asphalt patches
    for (let i = 0; i < 46; i++) {
      const px = 14 + Math.floor(rng() * 320);
      const py = 54 + Math.floor(rng() * 525);
      const pw = 10 + Math.floor(rng() * 28);
      const ph = 6 + Math.floor(rng() * 14);
      ctx.fillStyle = i % 2 === 0 ? '#9c5c43' : '#774231';
      ctx.globalAlpha = 0.28;
      ctx.fillRect(px, py, pw, ph);
    }
    ctx.globalAlpha = 1;

    // Fine grit & red-earth speckles
    for (let i = 0; i < 660; i++) {
      const px = 12 + Math.floor(rng() * 336);
      const py = 50 + Math.floor(rng() * 538);
      const w = rng() > 0.84 ? 2 : 1;
      ctx.fillStyle =
        rng() > 0.55 ? '#c47b56' : rng() > 0.4 ? '#5f3226' : '#ad6a4a';
      ctx.globalAlpha = 0.24 + rng() * 0.32;
      ctx.fillRect(px, py, w, 1);
    }
    ctx.globalAlpha = 1;

    // Golden-hour warm top-left sunlight gradient
    const sunGrad = ctx.createLinearGradient(10, 48, 350, 592);
    sunGrad.addColorStop(0, 'rgba(245, 185, 113, 0.20)');
    sunGrad.addColorStop(0.5, 'rgba(245, 185, 113, 0.04)');
    sunGrad.addColorStop(1, 'rgba(42, 27, 46, 0.24)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(10, 48, 340, 544);

    // Compound perimeter brick walls (matching Goli 90s street architecture)
    this.paintCompoundWalls(ctx, rng);

    // Chalked Battle Arena floor shading & concentric marks
    this.paintChalkArena(ctx, rng);

    this.cachedBackdrop = canvas;
    return canvas;
  }

  private paintCompoundWalls(ctx: DrawCtx, rng: () => number): void {
    // Top compound wall cap + brick facade
    ctx.fillStyle = '#cf683e';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, 22);
    ctx.fillStyle = '#eb8e5b';
    ctx.fillRect(0, 2, VIRTUAL_WIDTH, 2);
    ctx.fillRect(0, 20, VIRTUAL_WIDTH, 2);

    ctx.fillStyle = '#5c2219';
    for (let x = 36; x < VIRTUAL_WIDTH; x += 36) {
      ctx.fillRect(x, 0, 2, 22);
    }

    ctx.fillStyle = '#5c2219';
    ctx.fillRect(0, 22, VIRTUAL_WIDTH, 24);
    for (let row = 0; row < 2; row++) {
      const by = 23 + row * 11;
      const offset = row === 1 ? 9 : 0;
      for (let x = -offset; x < VIRTUAL_WIDTH; x += 18) {
        const bx = Math.max(0, x + 1);
        const bw = Math.min(VIRTUAL_WIDTH, x + 18) - bx;
        if (bw <= 1) continue;
        ctx.fillStyle = rng() > 0.4 ? '#ac4a2c' : '#853320';
        ctx.fillRect(bx, by, bw, 10);
        ctx.fillStyle = 'rgba(255, 226, 166, 0.2)';
        ctx.fillRect(bx, by, bw, 1);
      }
    }
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(0, 46, VIRTUAL_WIDTH, 2);

    // Left and right perimeter walls
    ctx.fillStyle = '#cf683e';
    ctx.fillRect(0, 0, 10, VIRTUAL_HEIGHT);
    ctx.fillRect(350, 0, 10, VIRTUAL_HEIGHT);
    ctx.fillStyle = '#eb8e5b';
    ctx.fillRect(8, 2, 2, VIRTUAL_HEIGHT - 4);
    ctx.fillStyle = '#853320';
    ctx.fillRect(350, 2, 2, VIRTUAL_HEIGHT - 4);
    ctx.fillStyle = '#5c2219';
    for (let y = 48; y < 592; y += 22) {
      ctx.fillRect(0, y, 10, 2);
      ctx.fillRect(350, y, 10, 2);
    }
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(9, 48, 1, 544);
    ctx.fillRect(350, 48, 1, 544);

    // Bottom compound ledge
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(0, 592, VIRTUAL_WIDTH, 2);
    ctx.fillStyle = '#eb8e5b';
    ctx.fillRect(10, 594, 340, 2);
    ctx.fillStyle = '#cf683e';
    ctx.fillRect(0, 596, VIRTUAL_WIDTH, 18);
    ctx.fillStyle = '#5c2219';
    for (let x = 28; x < VIRTUAL_WIDTH; x += 36) {
      ctx.fillRect(x, 596, 2, 18);
    }
    ctx.fillStyle = '#853320';
    ctx.fillRect(0, 614, VIRTUAL_WIDTH, 26);

    // Wall cast shadow
    ctx.fillStyle = 'rgba(42, 27, 46, 0.28)';
    ctx.fillRect(10, 48, 340, 7);
    ctx.fillRect(10, 55, 7, 537);
  }

  private paintChalkArena(ctx: DrawCtx, rng: () => number): void {
    const cx = ARENA_CENTER.x;
    const cy = ARENA_CENTER.y;
    const r = ARENA_RADIUS;

    // Swept smooth dirt disc inside battle arena
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#9f6045';
    ctx.fill();

    // Subtle concentric broom/steel-nail earth scratch rings carved into dirt
    ctx.strokeStyle = 'rgba(72, 36, 26, 0.22)';
    ctx.lineWidth = 1;
    for (const ringR of [24, 38, 56, 74, 96, 114]) {
      for (let seg = 0; seg < 4; seg++) {
        const a0 = seg * 1.55 + (rng() - 0.5) * 0.35;
        ctx.beginPath();
        ctx.arc(cx, cy, ringR + (rng() - 0.5) * 3, a0, a0 + 0.8 + rng() * 0.5);
        ctx.stroke();
      }
    }

    // Scattered fallen neem leaves around outside corners of dirt courtyard
    for (let i = 0; i < 16; i++) {
      const a = (Math.PI * 2 * i) / 16 + rng() * 0.2;
      const d = r + 18 + rng() * 24;
      const lx = Math.round(cx + Math.cos(a) * d);
      const ly = Math.round(cy + Math.sin(a) * d);
      if (lx < 16 || lx > 344 || ly < 56 || ly > 584) continue;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(rng() * Math.PI);
      ctx.fillStyle = rng() > 0.5 ? '#587842' : '#b88b4a';
      ctx.fillRect(-3, -1, 6, 2);
      ctx.restore();
    }
    ctx.restore();

    // Terracotta chalk outer border band
    ctx.save();
    ctx.strokeStyle = 'rgba(217, 107, 67, 0.55)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#d96b43';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Rich powdery hand-stippled lime-chalk boundary ring (multi-pass organic strokes + dust)
    ctx.save();
    for (let s = 0; s < 36; s++) {
      const a0 = (Math.PI * 2 * s) / 36;
      const a1 = a0 + (Math.PI * 2) / 36 * (0.72 + rng() * 0.28);
      ctx.strokeStyle = rng() > 0.25 ? 'rgba(255, 243, 214, 0.65)' : 'rgba(230, 211, 173, 0.5)';
      ctx.lineWidth = 1.5 + rng() * 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, r + (rng() - 0.5) * 2.2, a0, a1);
      ctx.stroke();
    }
    ctx.restore();

    const steps = Math.round((Math.PI * 2 * r) / 1.15);
    for (let i = 0; i < steps; i++) {
      if (rng() < 0.07) continue;
      const a = (Math.PI * 2 * i) / steps;
      const jit = (rng() - 0.5) * 2.4;
      const x = Math.round(cx + Math.cos(a) * (r + jit));
      const y = Math.round(cy + Math.sin(a) * (r + jit));
      const size = rng() > 0.55 ? 2 : 1;
      ctx.fillStyle = rng() > 0.2 ? '#fff3d6' : '#e6d3ad';
      ctx.globalAlpha = 0.6 + rng() * 0.4;
      ctx.fillRect(x, y, size, size);
      if (rng() < 0.22) {
        ctx.globalAlpha = 0.26;
        ctx.fillRect(x + Math.round((rng() - 0.5) * 6), y + Math.round((rng() - 0.5) * 6), 1, 1);
      }
    }
    ctx.globalAlpha = 1;

    // Inner bullseye chalk cross & inner battle ring
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 243, 214, 0.28)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    ctx.fillStyle = 'rgba(255, 243, 214, 0.5)';
    ctx.fillRect(cx - 6, cy, 5, 1);
    ctx.fillRect(cx + 2, cy, 5, 1);
    ctx.fillRect(cx, cy - 6, 1, 5);
    ctx.fillRect(cx, cy + 2, 1, 5);
  }

  private drawArenaAlerts(
    ctx: DrawCtx,
    state: BambaramState,
    elapsedSec: number,
  ): void {
    if (state.phase !== 'wave-active') return;
    const d = Math.hypot(
      state.player.pos.x - ARENA_CENTER.x,
      state.player.pos.y - ARENA_CENTER.y,
    );
    const nearEdge = d > ARENA_RADIUS - 26;
    if (!nearEdge && !state.player.isWobbling) return;

    const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 10);
    ctx.save();
    ctx.strokeStyle = state.player.isWobbling
      ? `rgba(255, 90, 95, ${0.25 + pulse * 0.4})`
      : `rgba(245, 185, 113, ${0.22 + pulse * 0.35})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(ARENA_CENTER.x, ARENA_CENTER.y, ARENA_RADIUS + 1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawTopTrail(ctx: DrawCtx, top: TopEntity): void {
    if (top.removed || top.trail.length < 2) return;
    ctx.save();
    for (let i = 1; i < top.trail.length; i++) {
      const a = top.trail[i - 1];
      const b = top.trail[i];
      const frac = i / top.trail.length;
      ctx.globalAlpha = frac * (b.turbo ? 0.65 : top.isPlayer ? 0.42 : 0.25);
      ctx.strokeStyle = b.turbo
        ? '#ffd966'
        : top.isPlayer
          ? '#a9f5c0'
          : top.palette.stripeColor;
      ctx.lineWidth = b.turbo ? 3.5 : 2;
      ctx.beginPath();
      ctx.moveTo(Math.round(a.x), Math.round(a.y));
      ctx.lineTo(Math.round(b.x), Math.round(b.y));
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawBoostPickup(
    ctx: DrawCtx,
    pickup: SpinBoostPickup,
    elapsedSec: number,
  ): void {
    const px = Math.round(pickup.pos.x);
    const py = Math.round(pickup.pos.y + Math.sin(elapsedSec * 4 + pickup.pulsePhase) * 2);
    const blink =
      pickup.lifeSec - pickup.ageSec < 2.2
        ? Math.floor(elapsedSec * 10) % 2 === 0
          ? 0.45
          : 1
        : 1;

    ctx.save();
    ctx.globalAlpha = blink;

    // Soft glowing green-gold wax ring
    const pulseR = pickup.radius + 3 + Math.sin(elapsedSec * 5 + pickup.pulsePhase) * 2;
    ctx.strokeStyle = 'rgba(56, 183, 100, 0.72)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(px, py, pulseR, 0, Math.PI * 2);
    ctx.stroke();

    // Drop shadow
    ctx.fillStyle = 'rgba(29, 17, 34, 0.42)';
    ctx.beginPath();
    ctx.ellipse(px + 2, py + 4, 8, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Wax/chalk octagonal token
    ctx.fillStyle = '#1b1020';
    ctx.fillRect(px - 7, py - 7, 14, 14);
    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(px - 6, py - 6, 12, 12);
    ctx.fillStyle = '#ffe2a6';
    ctx.fillRect(px - 5, py - 5, 10, 4);
    ctx.fillStyle = '#38b764';
    ctx.fillRect(px - 3, py - 3, 6, 6);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(px - 2, py - 2, 2, 2);

    ctx.restore();
  }

  private drawSteerIndicator(
    ctx: DrawCtx,
    playerPos: Vec2,
    steerTarget: Vec2,
    elapsedSec: number,
  ): void {
    ctx.save();
    ctx.strokeStyle = 'rgba(169, 245, 192, 0.52)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.lineDashOffset = -elapsedSec * 28;
    ctx.beginPath();
    ctx.moveTo(Math.round(playerPos.x), Math.round(playerPos.y));
    ctx.lineTo(Math.round(steerTarget.x), Math.round(steerTarget.y));
    ctx.stroke();
    ctx.setLineDash([]);

    const r = 8 + Math.sin(elapsedSec * 8) * 2;
    ctx.strokeStyle = '#38b764';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(Math.round(steerTarget.x), Math.round(steerTarget.y), r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(Math.round(steerTarget.x) - 1, Math.round(steerTarget.y) - 1, 2, 2);
    ctx.restore();
  }

  private drawOnboardingSteerHalo(
    ctx: DrawCtx,
    playerPos: Vec2,
    elapsedSec: number,
  ): void {
    const pulse = (elapsedSec % 1.4) / 1.4;
    const r = 20 + pulse * 14;
    ctx.save();
    ctx.globalAlpha = (1 - pulse) * 0.78;
    ctx.strokeStyle = '#a9f5c0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(Math.round(playerPos.x), Math.round(playerPos.y), r, 0, Math.PI * 2);
    ctx.stroke();

    // 4 crisp directional micro-chevrons around the top (zero text)
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = '#fff3d6';
    const d = 24 + Math.sin(elapsedSec * 5) * 2;
    const cx = Math.round(playerPos.x);
    const cy = Math.round(playerPos.y);
    ctx.fillRect(cx - 1, cy - d - 2, 2, 4);
    ctx.fillRect(cx - 1, cy + d - 2, 2, 4);
    ctx.fillRect(cx - d - 2, cy - 1, 4, 2);
    ctx.fillRect(cx + d - 2, cy - 1, 4, 2);
    ctx.restore();
  }

  private drawTopEntity(
    ctx: DrawCtx,
    top: TopEntity,
    elapsedSec: number,
  ): void {
    const wobbleAmp = top.isWobbling ? 3.2 : top.rpm > 0 ? 0.5 : 0;
    const wx = Math.cos(top.wobblePhase) * wobbleAmp;
    const wy = Math.sin(top.wobblePhase * 1.15) * wobbleAmp * 0.75;
    const cx = Math.round(top.pos.x + wx);
    const cy = Math.round(top.pos.y + wy);
    const r = top.radius;

    ctx.save();

    // Rival lunge telegraph ring & arrow
    if (!top.isPlayer && top.aiWindupTimer > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 24);
      ctx.strokeStyle = `rgba(255, 90, 95, ${0.55 + pulse * 0.4})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#ff5a5f';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(
        Math.round(cx + top.aiLungeDir.x * (r + 14)),
        Math.round(cy + top.aiLungeDir.y * (r + 14)),
      );
      ctx.stroke();
    }

    // Nail Bash lunge shockcone & cooldown indicator
    if (top.isPlayer && top.bashTimer > 0) {
      ctx.strokeStyle = '#56f2ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
      ctx.stroke();

      const bashAngle = Math.atan2(top.bashDir.y, top.bashDir.x);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 9, bashAngle - 0.65, bashAngle + 0.65);
      ctx.stroke();
    } else if (top.isPlayer && top.bashCooldown > 0) {
      const readyFrac = clamp(1 - top.bashCooldown / NAIL_BASH_COOLDOWN_SEC, 0, 1);
      ctx.strokeStyle = 'rgba(86, 242, 255, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * readyFrac);
      ctx.stroke();
    }

    // Turbo Spin golden aura or Wobble warning ring
    if (top.isPlayer && top.isTurbo && top.turboBoostTimer > 0) {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 14);
      ctx.strokeStyle = `rgba(255, 217, 102, ${0.55 + pulse * 0.4})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
      ctx.stroke();
    } else if (top.isPlayer && top.isWobbling) {
      ctx.strokeStyle = '#ff5a5f';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Ground SE drop shadow
    ctx.fillStyle = 'rgba(20, 9, 24, 0.45)';
    ctx.beginPath();
    ctx.ellipse(cx + 3, cy + 4, r + 0.5, r * 0.88, 0, 0, Math.PI * 2);
    ctx.fill();

    // RPM-proportional rotational motion-blur aura arcs around fast-spinning top
    const speedRatio = clamp(top.rpm / 100, 0, 1);
    if (speedRatio > 0.12) {
      const blurSweep = 0.5 + speedRatio * 1.35;
      const blurAlpha = 0.14 + speedRatio * 0.36;
      ctx.strokeStyle = top.isTurbo
        ? `rgba(255, 226, 166, ${blurAlpha.toFixed(2)})`
        : top.isPlayer
          ? `rgba(56, 183, 100, ${(blurAlpha * 0.85).toFixed(2)})`
          : `rgba(245, 185, 113, ${(blurAlpha * 0.78).toFixed(2)})`;
      ctx.lineWidth = 1.6 + speedRatio * 1.2;
      for (let b = 0; b < 3; b++) {
        const a0 = top.spinAngle + (Math.PI * 2 * b) / 3;
        ctx.beginPath();
        ctx.arc(cx, cy, r + 2.4, a0, a0 + blurSweep * 0.65);
        ctx.stroke();
      }
    }

    // Outer pixel outline
    ctx.fillStyle = '#170d1b';
    ctx.beginPath();
    ctx.arc(cx, cy, r + 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Brass/steel spinning outer rim
    ctx.fillStyle = top.hitFlashTimer > 0 ? '#ffffff' : top.palette.tipColor;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Lathe-turned tamarind wood base shoulder
    ctx.fillStyle = top.palette.woodShade;
    ctx.beginPath();
    ctx.arc(cx, cy, r - 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = top.palette.woodBase;
    ctx.beginPath();
    ctx.arc(cx - 0.8, cy - 0.8, r - 2.6, 0, Math.PI * 2);
    ctx.fill();

    // Stepped lathe-turned wood groove rings + glossy painted crimson/gold/emerald horizontal bands
    // Outer painted lacquer band (player emerald / rival crimson-stripe)
    ctx.strokeStyle = top.isPlayer ? '#16a34a' : '#dc2626';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(4, r - 4.2), 0, Math.PI * 2);
    ctx.stroke();

    // Dark lathe-turned wood groove separator
    ctx.strokeStyle = '#2a1518';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(3, r - 5.6), 0, Math.PI * 2);
    ctx.stroke();

    // Glossy antique gold band
    ctx.strokeStyle = top.isTurbo ? '#fef08a' : '#facc15';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(3, r - 7.0), 0, Math.PI * 2);
    ctx.stroke();

    // Inner crimson/emerald accent ring
    ctx.strokeStyle = top.isPlayer ? '#dc2626' : top.palette.stripeColor;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(2.5, r - 9.0), 0, Math.PI * 2);
    ctx.stroke();

    // RPM-proportional rotational motion-blur arcs across painted lacquer bands
    const spokeSpan = 0.35 + speedRatio * 1.45;
    ctx.strokeStyle = top.isTurbo ? '#ffffff' : '#ffe2a6';
    ctx.globalAlpha = 0.45 + speedRatio * 0.45;
    ctx.lineWidth = 1.5;
    for (let k = 0; k < 2; k++) {
      const a0 = top.spinAngle + k * Math.PI;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(3, r - 4.2), a0, a0 + spokeSpan);
      ctx.stroke();
    }
    ctx.strokeStyle = top.palette.trimColor;
    ctx.lineWidth = 1.2;
    for (let k = 0; k < 2; k++) {
      const a0 = top.spinAngle + Math.PI * 0.5 + k * Math.PI;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(2.5, r - 7.2), a0, a0 + spokeSpan * 0.78);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Glossy top-left lacquer specular highlight arc
    ctx.strokeStyle = 'rgba(255, 250, 232, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(3, r - 3.6), Math.PI * 1.08, Math.PI * 1.45);
    ctx.stroke();

    // Center raised wooden crown + gleaming steel nail tip peg
    ctx.fillStyle = '#2a1b2e';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = top.bashTimer > 0 ? '#56f2ff' : top.isPlayer ? '#e2e8f0' : '#f5b971';
    ctx.beginPath();
    ctx.arc(cx, cy, 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 1, cy - 1, 1, 1);

    ctx.restore();
  }

  private drawWhipMeter(
    ctx: DrawCtx,
    state: BambaramState,
    whip: WhipLaunchState | null,
    elapsedSec: number,
  ): void {
    const mx = WHIP_METER_CENTER.x;
    const my = WHIP_METER_CENTER.y;
    const r = WHIP_METER_RADIUS;
    const startAngle = Math.PI * 0.75;
    const sweepTotal = Math.PI * 1.5; // 270 deg gauge

    ctx.save();

    // Back plate of circular cotton-cord tension meter
    ctx.fillStyle = 'rgba(25, 14, 29, 0.84)';
    ctx.beginPath();
    ctx.arc(mx, my, r + 9, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#120915';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Track background arc
    ctx.strokeStyle = '#472c4d';
    ctx.lineWidth = 8;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.arc(mx, my, r, startAngle, startAngle + sweepTotal);
    ctx.stroke();

    // Golden Sweet Spot zone (82% - 96%)
    const sweetStart = startAngle + sweepTotal * SWEET_SPOT_MIN;
    const sweetEnd = startAngle + sweepTotal * SWEET_SPOT_MAX;
    const sweetPulse = 0.55 + 0.45 * Math.sin(elapsedSec * 7);
    ctx.strokeStyle = whip?.inSweetSpot
      ? '#ffffff'
      : `rgba(255, 217, 102, ${0.65 + sweetPulse * 0.35})`;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(mx, my, r, sweetStart, sweetEnd);
    ctx.stroke();

    // Live tension fill arc
    const tension = whip && whip.isDragging && !whip.isCancelled ? whip.tension : 0;
    if (tension > 0) {
      const fillColor = whip?.inSweetSpot
        ? '#ffd966'
        : tension > SWEET_SPOT_MAX
          ? '#ff5a5f'
          : '#38b764';
      ctx.strokeStyle = fillColor;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(mx, my, r, startAngle, startAngle + sweepTotal * tension);
      ctx.stroke();
    }

    // Coiled cotton cord rings in center (unwinding dynamically as tension builds)
    const coiledVisible = tension < 0.85 ? 3 : tension < 0.95 ? 2 : 1;
    ctx.strokeStyle = '#e7d7b8';
    ctx.lineWidth = 2;
    const coilRadii = [16, 12, 8];
    for (let ci = 0; ci < coiledVisible; ci++) {
      const coilR = coilRadii[ci];
      ctx.beginPath();
      ctx.arc(mx, my, coilR, tension * 1.4, Math.PI * 2 + tension * 0.5);
      ctx.stroke();
    }
    ctx.fillStyle = '#9c522b';
    ctx.beginPath();
    ctx.arc(mx, my, 6, 0, Math.PI * 2);
    ctx.fill();

    // Uncoiled cotton cord whip curve & aim preview while dragging
    if (whip && whip.isDragging && !whip.isCancelled) {
      const pullX = clamp(mx + whip.pullOffset.x, 18, VIRTUAL_WIDTH - 18);
      const pullY = clamp(my + whip.pullOffset.y, 120, VIRTUAL_HEIGHT - 16);
      const dx = pullX - mx;
      const dy = pullY - my;
      const distLen = Math.max(1, Math.hypot(dx, dy));
      const perpX = -dy / distLen;
      const perpY = dx / distLen;
      const whipAmp = (1 - tension * 0.55) * 12 + Math.sin(elapsedSec * 14) * (tension > 0.75 ? 2.5 : 1);

      const traceWhipCurve = () => {
        ctx.beginPath();
        const segs = 12;
        for (let s = 0; s <= segs; s++) {
          const t = s / segs;
          const wave = Math.sin(t * Math.PI * (1 + tension * 0.8)) * whipAmp * (1 - t * 0.25);
          const wx = mx + dx * t + perpX * wave;
          const wy = my + dy * t + perpY * wave;
          if (s === 0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
      };

      ctx.strokeStyle = '#2a1b2e';
      ctx.lineWidth = 4.4;
      traceWhipCurve();
      ctx.stroke();

      ctx.strokeStyle = whip.inSweetSpot ? '#ffd966' : '#f3e5c6';
      ctx.lineWidth = 2.2;
      traceWhipCurve();
      ctx.stroke();

      // Braided cotton cord knots along whip curve
      ctx.fillStyle = '#d9b88c';
      for (const kt of [0.25, 0.55, 0.82]) {
        const wave = Math.sin(kt * Math.PI * (1 + tension * 0.8)) * whipAmp * (1 - kt * 0.25);
        ctx.fillRect(
          Math.round(mx + dx * kt + perpX * wave) - 1,
          Math.round(my + dy * kt + perpY * wave) - 1,
          2,
          2,
        );
      }

      ctx.fillStyle = '#2a1b2e';
      ctx.beginPath();
      ctx.arc(Math.round(pullX), Math.round(pullY), 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = whip.inSweetSpot ? '#ffd966' : '#fff3d6';
      ctx.beginPath();
      ctx.arc(Math.round(pullX), Math.round(pullY), 4.2, 0, Math.PI * 2);
      ctx.fill();

      // Dotted entry trajectory into ring
      const launchStart = state.player.pos;
      const aimX = clamp(whip.aimDir.x, -0.78, 0.78);
      const aimY = -Math.max(0.62, Math.abs(whip.aimDir.y));
      const nLen = Math.hypot(aimX, aimY) || 1;
      const ux = aimX / nLen;
      const uy = aimY / nLen;
      for (let step = 1; step <= 6; step++) {
        const px = Math.round(launchStart.x + ux * step * 16);
        const py = Math.round(launchStart.y + uy * step * 16);
        ctx.fillStyle = whip.inSweetSpot ? '#ffd966' : '#fff3d6';
        ctx.fillRect(px - 1, py - 1, 3, 3);
      }
    }

    // Crisp compact gauge readout inside bottom gap of dial
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const pct = Math.round(tension * 100);
    ctx.fillStyle = whip?.inSweetSpot ? '#ffd966' : '#fff3d6';
    ctx.fillText(
      whip?.inSweetSpot ? 'TURBO!' : tension > 0 ? `${pct}%` : 'PULL',
      mx,
      my + r - 8,
    );

    ctx.restore();
  }

  private drawWhipOnboardingHint(ctx: DrawCtx, elapsedSec: number): void {
    const cycle = (elapsedSec % 1.9) / 1.9;
    const pullFrac = cycle < 0.6 ? cycle / 0.6 : cycle < 0.82 ? 1 : 1 - (cycle - 0.82) / 0.18;
    const mx = WHIP_METER_CENTER.x;
    const my = WHIP_METER_CENTER.y;
    const endY = my + 12 + pullFrac * 56;

    ctx.save();
    ctx.globalAlpha = 0.88;

    // Animated dashed cord-pull arrow downward
    ctx.strokeStyle = '#ffd966';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(mx, my + 8);
    ctx.lineTo(mx, endY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Arrowhead
    ctx.fillStyle = '#ffd966';
    ctx.beginPath();
    ctx.moveTo(mx, endY + 5);
    ctx.lineTo(mx - 5, endY - 2);
    ctx.lineTo(mx + 5, endY - 2);
    ctx.closePath();
    ctx.fill();

    // 16-bit pixel pointing hand sprite
    const pixelHand = [
      '00110000',
      '01221000',
      '01221110',
      '01222221',
      '11222221',
      '12222221',
      '12222221',
      '01222210',
      '00111100',
    ];
    const ox = Math.round(mx - 4);
    const oy = Math.round(endY + 4);
    for (let row = 0; row < pixelHand.length; row++) {
      const line = pixelHand[row];
      for (let col = 0; col < line.length; col++) {
        const ch = line[col];
        if (ch === '0') continue;
        ctx.fillStyle = ch === '1' ? '#170d1b' : '#fff3d6';
        ctx.fillRect(ox + col * 2, oy + row * 2, 2, 2);
      }
    }

    ctx.restore();
  }

  private drawMangoCanopyShadow(ctx: DrawCtx, elapsedSec: number): void {
    ctx.save();
    ctx.fillStyle = '#1b1024';
    ctx.globalAlpha = 0.11;
    for (let i = 0; i < MANGO_CANOPY.length; i++) {
      const leaf = MANGO_CANOPY[i];
      const sx = Math.sin(elapsedSec * 1.1 + leaf.phase) * 4;
      const sy = Math.cos(elapsedSec * 0.9 + leaf.phase) * 2.5;
      ctx.save();
      ctx.translate(leaf.x + sx, leaf.y + sy);
      ctx.rotate(leaf.angle + Math.sin(elapsedSec + leaf.phase) * 0.08);
      ctx.beginPath();
      ctx.ellipse(0, 0, leaf.rx, leaf.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  private drawWaveClearBanner(
    ctx: DrawCtx,
    state: BambaramState,
    elapsedSec: number,
  ): void {
    ctx.save();
    const bob = Math.sin(elapsedSec * 10) * 2;
    const bx = ARENA_CENTER.x;
    const by = ARENA_CENTER.y - 12 + bob;

    ctx.fillStyle = 'rgba(21, 12, 25, 0.9)';
    ctx.fillRect(bx - 102, by - 26, 204, 52);
    ctx.strokeStyle = '#ffd966';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx - 102, by - 26, 204, 52);

    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#38b764';
    ctx.fillText('WAVE CLEAR!', bx, by - 6);

    ctx.font = 'bold 11px monospace';
    ctx.fillStyle = '#ffe2a6';
    ctx.fillText(`+${state.lastWaveCoins} STREET COINS`, bx, by + 13);

    ctx.restore();
  }
}
