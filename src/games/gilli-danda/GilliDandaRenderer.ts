import type { JuiceManager } from '../../engine/juice';
import { clamp, lerp } from '../../engine/math';
import { VIRTUAL_HEIGHT, VIRTUAL_WIDTH, type Vec2 } from '../../engine/types';
import {
  DANDA_MARKER_STEP,
  GROUND_Y,
  PIT_X,
  PIXELS_PER_DANDA,
  STRIKE_CENTER_RADIUS,
  STRIKE_OUTER_RADIUS,
  STRIKE_ZONE_X,
  STRIKE_ZONE_Z,
  computeBaseDandas,
  getStrikeZoneStatus,
} from './rules';
import type { FielderState, GilliDandaState, RoofLedge, StreetProp } from './types';

export interface GilliRenderParams {
  state: GilliDandaState;
  juice: JuiceManager;
  shakeOffset: Vec2;
  elapsedSec: number;
  showOnboardingHint: boolean;
}

const SKY_BANDS: ReadonlyArray<{ y: number; h: number; color: string }> = [
  { y: 0, h: 52, color: '#2a1b2e' },
  { y: 52, h: 46, color: '#46243d' },
  { y: 98, h: 44, color: '#6b323e' },
  { y: 142, h: 44, color: '#9c4338' },
  { y: 186, h: 42, color: '#cf693f' },
  { y: 228, h: 40, color: '#eda15b' },
  { y: 268, h: 32, color: '#f7c87e' },
];

interface WorldPopup {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  age: number;
  life: number;
}

interface DustKick {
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

export class GilliDandaRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private trailPoints: Array<{ x: number; z: number; alpha: number }> = [];
  private worldPopups: WorldPopup[] = [];
  private dustKicks: DustKick[] = [];
  private prevBounces = 0;
  private prevPhase: GilliDandaState['phase'] = 'flip-aim';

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

  public resetTrail(): void {
    this.trailPoints.length = 0;
    this.worldPopups.length = 0;
    this.dustKicks.length = 0;
    this.prevBounces = 0;
    this.prevPhase = 'flip-aim';
  }

  public spawnWorldPopup(
    x: number,
    y: number,
    text: string,
    color = '#ffd966',
  ): void {
    if (!text) return;
    const safeX = Number.isFinite(x) ? Math.max(46, x) : 46;
    let safeY = clamp(
      Number.isFinite(y) ? y - 12 : GROUND_Y - 30,
      62,
      VIRTUAL_HEIGHT - 64,
    );

    for (let i = this.worldPopups.length - 1; i >= 0; i--) {
      const existing = this.worldPopups[i];
      if (
        existing.age < 0.35 &&
        Math.abs(existing.x - safeX) < 56 &&
        Math.abs(existing.y - safeY) < 16
      ) {
        safeY = Math.max(58, existing.y - 14);
      }
    }

    if (this.worldPopups.length >= 10) {
      this.worldPopups.shift();
    }

    this.worldPopups.push({
      x: safeX,
      y: safeY,
      vy: -34,
      text,
      color,
      age: 0,
      life: 0.92,
    });
  }

  public updateEffects(dtSec: number): void {
    if (!Number.isFinite(dtSec) || dtSec <= 0) {
      return;
    }
    if (this.worldPopups.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < this.worldPopups.length; i++) {
        const pop = this.worldPopups[i];
        pop.age += dtSec;
        if (pop.age >= pop.life) continue;
        pop.y += pop.vy * dtSec;
        pop.vy *= Math.exp(-2.4 * dtSec);
        this.worldPopups[writeIdx++] = pop;
      }
      this.worldPopups.length = writeIdx;
    }
    if (this.dustKicks.length > 0) {
      let w = 0;
      for (let i = 0; i < this.dustKicks.length; i++) {
        const d = this.dustKicks[i];
        d.age += dtSec;
        if (d.age >= d.life) continue;
        d.x += d.vx * dtSec;
        d.y += d.vy * dtSec;
        d.vx *= Math.exp(-4.2 * dtSec);
        d.vy *= Math.exp(-3.5 * dtSec);
        d.rx += 12 * dtSec;
        d.ry += 6 * dtSec;
        this.dustKicks[w++] = d;
      }
      this.dustKicks.length = w;
    }
  }

  private spawnDustKick(worldX: number, count = 6): void {
    const colors = ['#d9b084', '#b8835b', '#fff3d6'];
    for (let i = 0; i < count; i++) {
      const dir = i % 2 === 0 ? -1 : 1;
      const spd = 24 + (i % 4) * 14;
      this.dustKicks.push({
        x: worldX + dir * 4,
        y: GROUND_Y + 2,
        vx: dir * spd,
        vy: -14 - (i % 3) * 8,
        rx: 4 + (i % 3) * 1.5,
        ry: 2.5 + (i % 2),
        age: 0,
        life: 0.42 + (i % 3) * 0.08,
        color: colors[i % colors.length],
      });
    }
    if (this.dustKicks.length > 36) {
      this.dustKicks.splice(0, this.dustKicks.length - 36);
    }
  }

  public render(params: GilliRenderParams): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const { state, juice, shakeOffset, elapsedSec, showOnboardingHint } = params;
    ctx.imageSmoothingEnabled = false;

    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    ctx.save();
    const sx = Math.round(shakeOffset.x);
    const sy = Math.round(shakeOffset.y);
    if (sx !== 0 || sy !== 0) {
      ctx.translate(sx, sy);
    }

    const camX = state.cameraX;

    // Trigger dust kicks on pit flip or ground bounce impacts
    if (this.prevPhase === 'flip-aim' && state.phase === 'air-strike') {
      this.spawnDustKick(PIT_X, 6);
    }
    if (state.phase === 'flight' && state.gilli.bounces > this.prevBounces) {
      this.spawnDustKick(state.gilli.x, state.gilli.bounces === 1 ? 8 : 5);
    }
    this.prevBounces = state.gilli.bounces;
    this.prevPhase = state.phase;

    this.drawSkyAndHorizon(ctx, camX, elapsedSec);
    this.drawCompoundWalls(ctx, camX, elapsedSec);
    this.drawRoofLedges(ctx, state.roofLedges, camX, elapsedSec);
    this.drawStreetProps(ctx, state.streetProps, camX, elapsedSec);
    this.drawRoadAndMarkers(ctx, camX);
    this.drawGaliPit(ctx, camX);
    this.drawDustKicks(ctx, camX);

    // Update & draw gilli flight trail during smash
    if (state.phase === 'flight' && state.gilli.launchedFromSmash) {
      this.trailPoints.push({ x: state.gilli.x, z: state.gilli.z, alpha: 1 });
      if (this.trailPoints.length > 18) {
        this.trailPoints.shift();
      }
    } else if (state.phase !== 'flight' && this.trailPoints.length > 0) {
      this.trailPoints.length = 0;
    }
    for (let i = 0; i < this.trailPoints.length; i++) {
      this.trailPoints[i].alpha *= 0.86;
    }

    this.drawFielders(ctx, state.fielders, state, camX, elapsedSec);
    this.drawBatter(ctx, state, camX, elapsedSec);
    this.drawGilliTrail(ctx, state, camX);
    this.drawGilli(ctx, state, camX);

    if (state.phase === 'air-strike') {
      this.drawStrikeZoneRing(ctx, state, camX, elapsedSec, showOnboardingHint);
    }

    if (state.phase === 'flip-aim') {
      this.drawFlipTimingBar(ctx, state, elapsedSec, showOnboardingHint);
    } else if (state.phase === 'flight') {
      this.drawFlightTelemetry(ctx, state);
    } else if (state.phase === 'attempt-result' && state.lastAttemptSummary) {
      this.drawAttemptResultBanner(ctx, state);
    }

    // World-space popups & particles follow camera scroll during flight
    const activeCamX =
      state.phase === 'flight' || state.phase === 'attempt-result' ? camX : 0;
    ctx.save();
    if (activeCamX !== 0) {
      ctx.translate(-Math.round(activeCamX), 0);
    }
    juice.renderParticlesAndPopups(ctx);
    this.drawWorldPopups(ctx, activeCamX);
    ctx.restore();

    ctx.restore();
  }

  private drawSkyAndHorizon(
    ctx: CanvasRenderingContext2D,
    camX: number,
    elapsedSec: number,
  ): void {
    for (const band of SKY_BANDS) {
      ctx.fillStyle = band.color;
      ctx.fillRect(0, band.y, VIRTUAL_WIDTH, band.h);
    }

    // Golden-hour sun disc with stepped pixel halo (slow parallax)
    const sunX = Math.round(284 - camX * 0.03);
    const sunY = 178;
    ctx.fillStyle = 'rgba(255, 226, 166, 0.22)';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 226, 166, 0.45)';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff3d6';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 20, 0, Math.PI * 2);
    ctx.fill();

    // Warm pixel clouds with sunlit undersides
    const cloudOffsets = [48, 178, 305, 435];
    for (let i = 0; i < cloudOffsets.length; i++) {
      const cx =
        ((cloudOffsets[i] - camX * 0.08 + elapsedSec * 2.5) % 460 + 460) % 460 -
        60;
      const cy = 96 + (i % 2) * 28;
      ctx.fillStyle = '#8b4342';
      ctx.fillRect(Math.round(cx), cy, 46, 8);
      ctx.fillRect(Math.round(cx) + 8, cy - 5, 26, 5);
      ctx.fillStyle = '#f5b971';
      ctx.fillRect(Math.round(cx) + 3, cy + 6, 40, 2);
    }

    // Distant coconut & neem silhouettes + sloped terracotta *odu veedu* village roofs (parallax 0.2x)
    const paraX = Math.floor(camX * 0.2);
    const tileW = 240;
    const startTile = Math.floor(paraX / tileW) - 1;
    const endTile = startTile + 3;
    for (let t = startTile; t <= endTile; t++) {
      const ox = t * tileW - paraX;

      // Swaying distant coconut palm & neem silhouettes behind village rooftops
      const sway = Math.round(Math.sin(elapsedSec * 1.1 + t) * 2);
      ctx.fillStyle = '#2e1a2c';
      ctx.fillRect(ox + 78, 198, 4, 102);
      ctx.fillRect(ox + 79 + sway, 186, 3, 14);
      // Coconut frond fan
      ctx.beginPath();
      ctx.moveTo(ox + 80 + sway, 186);
      ctx.lineTo(ox + 58 + sway, 178);
      ctx.lineTo(ox + 66 + sway, 188);
      ctx.lineTo(ox + 80 + sway, 186);
      ctx.lineTo(ox + 102 + sway, 180);
      ctx.lineTo(ox + 94 + sway, 190);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(ox + 194 + sway, 224, 24, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      // Left sloped *odu veedu* terracotta roof house
      ctx.fillStyle = '#381e2f';
      ctx.fillRect(ox + 4, 244, 68, 56);
      ctx.fillStyle = '#6f2e24';
      ctx.beginPath();
      ctx.moveTo(ox - 2, 246);
      ctx.lineTo(ox + 38, 218);
      ctx.lineTo(ox + 78, 246);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#9c4330';
      ctx.beginPath();
      ctx.moveTo(ox + 2, 246);
      ctx.lineTo(ox + 38, 222);
      ctx.lineTo(ox + 72, 246);
      ctx.closePath();
      ctx.fill();
      // Sunlit ridge beam
      ctx.fillStyle = '#f5b971';
      ctx.fillRect(ox + 28, 218, 20, 2);

      // Center taller village house with veranda + TV antenna
      ctx.fillStyle = '#311a2c';
      ctx.fillRect(ox + 114, 228, 72, 72);
      ctx.fillStyle = '#692a22';
      ctx.beginPath();
      ctx.moveTo(ox + 108, 232);
      ctx.lineTo(ox + 150, 204);
      ctx.lineTo(ox + 192, 232);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#8f3b2a';
      ctx.fillRect(ox + 124, 228, 52, 4);
      ctx.fillStyle = '#2a1b2e';
      ctx.fillRect(ox + 168, 184, 2, 22);
      ctx.fillRect(ox + 162, 188, 14, 2);

      // Glowing dusk windows & veranda lantern
      ctx.fillStyle = '#f5b971';
      ctx.fillRect(ox + 16, 256, 7, 8);
      ctx.fillRect(ox + 48, 256, 7, 8);
      ctx.fillRect(ox + 128, 246, 8, 9);
      ctx.fillRect(ox + 156, 246, 8, 9);
      ctx.fillStyle = '#ffe2a6';
      ctx.fillRect(ox + 18, 258, 3, 4);
      ctx.fillRect(ox + 130, 248, 4, 4);
    }
  }

  private drawCompoundWalls(
    ctx: CanvasRenderingContext2D,
    camX: number,
    elapsedSec: number,
  ): void {
    const wallTop = 296;
    const wallBottom = 428;
    const segW = 160;
    const startSeg = Math.floor(camX / segW) - 1;
    const endSeg = startSeg + Math.ceil(VIRTUAL_WIDTH / segW) + 2;

    for (let s = startSeg; s <= endSeg; s++) {
      const sx = Math.round(s * segW - camX);

      // Sloped terracotta *odu veedu* house eave / tile roof sitting behind compound wall
      ctx.fillStyle = '#6d2d22';
      ctx.beginPath();
      ctx.moveTo(sx + 20, wallTop - 4);
      ctx.lineTo(sx + 80, wallTop - 32);
      ctx.lineTo(sx + 146, wallTop - 4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#9c432d';
      for (let tx = 28; tx < 138; tx += 12) {
        ctx.fillRect(sx + tx, wallTop - 10, 8, 6);
      }
      ctx.fillStyle = '#e59259';
      ctx.fillRect(sx + 68, wallTop - 34, 24, 3);

      // Terracotta compound wall body
      ctx.fillStyle = '#b45436';
      ctx.fillRect(sx, wallTop, segW, wallBottom - wallTop);

      // Sunlit upper plaster trim & coping ledge
      ctx.fillStyle = '#d96b43';
      ctx.fillRect(sx, wallTop, segW, 18);
      ctx.fillStyle = '#f5b971';
      ctx.fillRect(sx, wallTop - 4, segW, 5);
      ctx.fillStyle = '#7b3222';
      ctx.fillRect(sx, wallTop + 1, segW, 2);

      // Weathered brick courses
      ctx.fillStyle = '#974029';
      for (let row = 0; row < 4; row++) {
        const ry = wallTop + 26 + row * 24;
        ctx.fillRect(sx, ry, segW, 2);
        const offset = (row % 2) * 20;
        for (let bx = offset; bx < segW; bx += 40) {
          ctx.fillRect(sx + bx, ry, 2, 24);
        }
      }

      // Compound pillar & glowing dusk streetlamp / gate lantern every 160px
      ctx.fillStyle = '#c8603c';
      ctx.fillRect(sx, wallTop - 10, 14, wallBottom - wallTop + 10);
      ctx.fillStyle = '#ffe2a6';
      ctx.fillRect(sx - 2, wallTop - 12, 18, 4);

      const lampGlow = 0.24 + 0.08 * Math.sin(elapsedSec * 4 + s);
      ctx.fillStyle = `rgba(250, 204, 21, ${lampGlow.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx + 7, wallTop - 22, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2a1b2e';
      ctx.fillRect(sx + 4, wallTop - 26, 6, 14);
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(sx + 5, wallTop - 24, 4, 5);

      // Nostalgic warm chalk wall patch
      if (Math.abs(s) % 2 === 1) {
        ctx.fillStyle = 'rgba(255, 243, 214, 0.25)';
        ctx.fillRect(sx + 56, wallTop + 44, 48, 22);
        ctx.fillStyle = '#5b261d';
        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('GULLY 94', sx + 80, wallTop + 55);
      }
    }
  }

  private drawRoofLedges(
    ctx: CanvasRenderingContext2D,
    ledges: RoofLedge[],
    camX: number,
    elapsedSec: number,
  ): void {
    for (const ledge of ledges) {
      const lx = Math.round(ledge.xStart - camX);
      const lw = Math.round(ledge.xEnd - ledge.xStart);
      if (lx + lw < -20 || lx > VIRTUAL_WIDTH + 20) continue;

      const ly = Math.round(GROUND_Y - ledge.z);
      const bouncePulse = 0.5 + 0.5 * Math.sin(elapsedSec * 4.5);

      if (ledge.kind === 'chai-awning') {
        // Corrugated tin & striped cloth awning
        ctx.fillStyle = '#2a1b2e';
        ctx.fillRect(lx - 2, ly - 2, lw + 4, 14);
        for (let px = 0; px < lw; px += 10) {
          ctx.fillStyle = (px / 10) % 2 === 0 ? '#d96b43' : '#ffe2a6';
          ctx.fillRect(lx + px, ly, Math.min(10, lw - px), 10);
        }
        ctx.fillStyle = '#ffe2a6';
        ctx.fillRect(lx, ly, lw, 2);
      } else if (ledge.kind === 'compound-wall') {
        // Slanted terracotta tile parapet ledge
        ctx.fillStyle = '#2a1b2e';
        ctx.fillRect(lx - 2, ly - 2, lw + 4, 15);
        ctx.fillStyle = '#d96b43';
        ctx.fillRect(lx, ly, lw, 11);
        ctx.fillStyle = '#f5b971';
        ctx.fillRect(lx, ly, lw, 3);
        ctx.fillStyle = '#8b3522';
        for (let tx = 8; tx < lw; tx += 12) {
          ctx.fillRect(lx + tx, ly + 3, 2, 8);
        }
      } else {
        // Blue-slate / tin balcony roof
        ctx.fillStyle = '#2a1b2e';
        ctx.fillRect(lx - 2, ly - 2, lw + 4, 14);
        ctx.fillStyle = '#4e7988';
        ctx.fillRect(lx, ly, lw, 10);
        ctx.fillStyle = '#9fd3e6';
        ctx.fillRect(lx, ly, lw, 2);
      }

      // Subtle bounce highlight glint so players recognize roof bounce zones
      ctx.fillStyle = `rgba(255, 226, 166, ${0.35 + bouncePulse * 0.35})`;
      ctx.fillRect(lx + 4, ly - 2, lw - 8, 2);
    }
  }

  private drawStreetProps(
    ctx: CanvasRenderingContext2D,
    props: StreetProp[],
    camX: number,
    elapsedSec: number,
  ): void {
    const sidewalkY = 438;
    for (const prop of props) {
      const px = Math.round(prop.x - camX);
      if (px < -80 || px > VIRTUAL_WIDTH + 80) continue;

      if (prop.kind === 'scooter') {
        this.draw90sScooter(ctx, px, sidewalkY, prop.variant);
      } else if (prop.kind === 'chai-stall') {
        this.drawChaiStall(ctx, px, sidewalkY, elapsedSec);
      } else if (prop.kind === 'tree') {
        this.drawMangoTree(ctx, px, sidewalkY, elapsedSec);
      } else {
        this.drawBicycle(ctx, px, sidewalkY);
      }
    }
  }

  private draw90sScooter(
    ctx: CanvasRenderingContext2D,
    cx: number,
    baseY: number,
    variant: number,
  ): void {
    const body = variant === 0 ? '#57b8a8' : '#e8b95b';
    const shade = variant === 0 ? '#337a71' : '#b28231';

    // Ground shadow
    ctx.fillStyle = 'rgba(23, 13, 27, 0.45)';
    ctx.fillRect(cx - 20, baseY - 2, 42, 5);

    // Wheels
    ctx.fillStyle = '#170d1b';
    ctx.fillRect(cx - 16, baseY - 10, 10, 10);
    ctx.fillRect(cx + 8, baseY - 10, 10, 10);
    ctx.fillStyle = '#d9c7a3';
    ctx.fillRect(cx - 13, baseY - 7, 4, 4);
    ctx.fillRect(cx + 11, baseY - 7, 4, 4);

    // Rear spare-tire cowl & floorboard
    ctx.fillStyle = body;
    ctx.fillRect(cx - 18, baseY - 22, 16, 13);
    ctx.fillRect(cx - 4, baseY - 14, 16, 6);
    ctx.fillStyle = shade;
    ctx.fillRect(cx - 17, baseY - 14, 12, 4);

    // Front legshield & steering column
    ctx.fillStyle = body;
    ctx.fillRect(cx + 8, baseY - 28, 8, 19);
    ctx.fillRect(cx + 6, baseY - 33, 10, 6);

    // Seat
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(cx - 15, baseY - 26, 14, 4);

    // Round headlamp + warm golden glint
    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(cx + 14, baseY - 32, 4, 4);
  }

  private drawChaiStall(
    ctx: CanvasRenderingContext2D,
    cx: number,
    baseY: number,
    elapsedSec: number,
  ): void {
    // Back wooden booth posts & counter
    ctx.fillStyle = '#4a251d';
    ctx.fillRect(cx - 38, baseY - 46, 5, 46);
    ctx.fillRect(cx + 33, baseY - 46, 5, 46);
    ctx.fillStyle = '#8b433b';
    ctx.fillRect(cx - 36, baseY - 24, 72, 24);
    ctx.fillStyle = '#d68b3e';
    ctx.fillRect(cx - 38, baseY - 26, 76, 4);

    // Painted stall board
    ctx.fillStyle = '#ffe2a6';
    ctx.fillRect(cx - 24, baseY - 43, 48, 11);
    ctx.fillStyle = '#9c3f26';
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CHAI', cx, baseY - 37);

    // Glass biscuit jars
    ctx.fillStyle = '#b9e8f5';
    ctx.fillRect(cx - 28, baseY - 34, 7, 8);
    ctx.fillRect(cx - 18, baseY - 34, 7, 8);
    ctx.fillStyle = '#f5b971';
    ctx.fillRect(cx - 27, baseY - 31, 5, 4);

    // Brass tea kettle + steam wisps
    ctx.fillStyle = '#f5b971';
    ctx.fillRect(cx + 12, baseY - 35, 11, 9);
    ctx.fillStyle = '#d68b3e';
    ctx.fillRect(cx + 14, baseY - 37, 7, 2);

    const steamOff = Math.floor(elapsedSec * 5) % 6;
    ctx.fillStyle = 'rgba(255, 243, 214, 0.72)';
    ctx.fillRect(cx + 16, baseY - 40 - steamOff, 2, 3);
    ctx.fillRect(cx + 19, baseY - 44 - (steamOff % 4), 2, 3);
  }

  private drawMangoTree(
    ctx: CanvasRenderingContext2D,
    cx: number,
    baseY: number,
    elapsedSec: number,
  ): void {
    // Trunk
    ctx.fillStyle = '#4e2d24';
    ctx.fillRect(cx - 7, baseY - 90, 14, 90);
    ctx.fillStyle = '#6c4031';
    ctx.fillRect(cx - 4, baseY - 88, 5, 86);

    const sway = Math.round(Math.sin(elapsedSec * 1.4 + cx) * 2);
    // Layered pixel canopy
    ctx.fillStyle = '#245236';
    ctx.fillRect(cx - 38 + sway, baseY - 142, 76, 52);
    ctx.fillStyle = '#387849';
    ctx.fillRect(cx - 30 + sway, baseY - 156, 60, 44);
    ctx.fillStyle = '#5ea355';
    ctx.fillRect(cx - 22 + sway, baseY - 152, 42, 20);
  }

  private drawBicycle(
    ctx: CanvasRenderingContext2D,
    cx: number,
    baseY: number,
  ): void {
    ctx.fillStyle = '#170d1b';
    ctx.fillRect(cx - 16, baseY - 12, 12, 12);
    ctx.fillRect(cx + 4, baseY - 12, 12, 12);
    ctx.fillStyle = '#5c4b59';
    ctx.fillRect(cx - 13, baseY - 9, 6, 6);
    ctx.fillRect(cx + 7, baseY - 9, 6, 6);
    ctx.fillStyle = '#d96b43';
    ctx.fillRect(cx - 10, baseY - 18, 18, 2);
    ctx.fillRect(cx - 4, baseY - 24, 2, 16);
    ctx.fillRect(cx + 6, baseY - 26, 2, 18);
  }

  private drawRoadAndMarkers(
    ctx: CanvasRenderingContext2D,
    camX: number,
  ): void {
    // Dusty sidewalk strip
    ctx.fillStyle = '#b9835b';
    ctx.fillRect(0, 428, VIRTUAL_WIDTH, 20);
    ctx.fillStyle = '#8b5d43';
    ctx.fillRect(0, 448, VIRTUAL_WIDTH, 5);

    // Dusty sun-warmed gully road
    ctx.fillStyle = '#705854';
    ctx.fillRect(0, 453, VIRTUAL_WIDTH, 92);
    ctx.fillStyle = '#81655f';
    ctx.fillRect(0, 464, VIRTUAL_WIDTH, 54);

    // Foreground lower bezel curb
    ctx.fillStyle = '#433138';
    ctx.fillRect(0, 545, VIRTUAL_WIDTH, VIRTUAL_HEIGHT - 545);
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(0, 545, VIRTUAL_WIDTH, 3);

    // Subtle dusty pebbles & road texture scrolling cleanly
    const pebbleStep = 48;
    const startP = Math.floor(camX / pebbleStep) - 1;
    const endP = startP + Math.ceil(VIRTUAL_WIDTH / pebbleStep) + 2;
    for (let p = startP; p <= endP; p++) {
      const px = Math.round(p * pebbleStep - camX);
      ctx.fillStyle = '#5c4645';
      ctx.fillRect(px + 12, 472 + ((p * 7) & 7) * 4, 4, 2);
      ctx.fillStyle = '#a38370';
      ctx.fillRect(px + 28, 496 + ((p * 3) & 3) * 5, 3, 2);
    }

    // Chalk distance markers every 20 Dandas
    const minVisibleDanda = Math.max(
      DANDA_MARKER_STEP,
      Math.floor((camX - PIT_X - 40) / PIXELS_PER_DANDA / DANDA_MARKER_STEP) *
        DANDA_MARKER_STEP,
    );
    const maxVisibleDanda =
      Math.ceil((camX + VIRTUAL_WIDTH - PIT_X + 40) / PIXELS_PER_DANDA / DANDA_MARKER_STEP) *
      DANDA_MARKER_STEP;

    for (
      let d = minVisibleDanda;
      d <= maxVisibleDanda;
      d += DANDA_MARKER_STEP
    ) {
      if (d <= 0) continue;
      const mx = Math.round(PIT_X + d * PIXELS_PER_DANDA - camX);
      if (mx < -28 || mx > VIRTUAL_WIDTH + 28) continue;

      // Chalk line across street
      ctx.fillStyle = 'rgba(255, 243, 214, 0.65)';
      ctx.fillRect(mx - 1, 462, 2, 54);
      ctx.fillStyle = '#fff3d6';
      ctx.fillRect(mx - 2, 484, 4, 6);

      // Curb marker stone with Danda label
      ctx.fillStyle = '#2a1b2e';
      ctx.fillRect(mx - 14, 520, 28, 15);
      ctx.fillStyle = '#fff3d6';
      ctx.fillRect(mx - 13, 521, 26, 13);
      ctx.fillStyle = '#2a1b2e';
      ctx.font = 'bold 8px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${d}D`, mx, 528);
    }
  }

  private drawGaliPit(ctx: CanvasRenderingContext2D, camX: number): void {
    const px = Math.round(PIT_X - camX);
    if (px < -40 || px > VIRTUAL_WIDTH + 40) return;

    // Powdery chalk circle around the gully pit
    ctx.strokeStyle = 'rgba(255, 243, 214, 0.25)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(px, GROUND_Y + 4, 26, 10, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 243, 214, 0.78)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 2]);
    ctx.beginPath();
    ctx.ellipse(px, GROUND_Y + 4, 25, 9.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Packed earth mound & weathered brick collar around pit
    ctx.fillStyle = '#9c6345';
    ctx.beginPath();
    ctx.ellipse(px, GROUND_Y + 3, 18, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Recessed brick gali pit with sunlit top-edge bricks & dark soil core
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(px - 14, GROUND_Y - 2, 28, 10);
    ctx.fillStyle = '#c8603c';
    ctx.fillRect(px - 13, GROUND_Y - 1, 26, 8);
    // Brick joint ticks
    ctx.fillStyle = '#6f2918';
    ctx.fillRect(px - 6, GROUND_Y - 1, 1, 8);
    ctx.fillRect(px + 5, GROUND_Y - 1, 1, 8);
    // Sunlit inner brick lip
    ctx.fillStyle = '#f5b971';
    ctx.fillRect(px - 12, GROUND_Y - 1, 24, 1);
    // Dug dark packed-dirt cavity
    ctx.fillStyle = '#331d19';
    ctx.fillRect(px - 9, GROUND_Y + 1, 18, 5);
    ctx.fillStyle = '#170d1b';
    ctx.fillRect(px - 8, GROUND_Y + 2, 16, 3);
  }

  private drawDustKicks(ctx: CanvasRenderingContext2D, camX: number): void {
    if (this.dustKicks.length === 0) return;
    ctx.save();
    for (let i = 0; i < this.dustKicks.length; i++) {
      const d = this.dustKicks[i];
      const sx = Math.round(d.x - camX);
      if (sx < -30 || sx > VIRTUAL_WIDTH + 30) continue;
      const t = clamp(d.age / d.life, 0, 1);
      ctx.globalAlpha = (1 - t) * 0.52;
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.ellipse(sx, Math.round(d.y), d.rx, d.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawBatter(
    ctx: CanvasRenderingContext2D,
    state: GilliDandaState,
    camX: number,
    elapsedSec: number,
  ): void {
    const bx = Math.round(PIT_X - 32 - camX);
    if (bx < -40 || bx > VIRTUAL_WIDTH + 40) return;
    const by = GROUND_Y;

    const idleBob =
      state.batterPose === 'ready' ? Math.round(Math.sin(elapsedSec * 4) * 1) : 0;

    // Shadow
    ctx.fillStyle = 'rgba(23, 13, 27, 0.45)';
    ctx.fillRect(bx - 10, by + 2, 22, 5);

    // Legs & shoes
    ctx.fillStyle = '#2a3756';
    ctx.fillRect(bx - 6, by - 16, 5, 16);
    ctx.fillRect(bx + 2, by - 16, 5, 16);
    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(bx - 7, by - 2, 6, 3);
    ctx.fillRect(bx + 2, by - 2, 6, 3);

    // Sunny saffron-amber gully jersey
    ctx.fillStyle = '#f5b971';
    ctx.fillRect(bx - 8, by - 34 + idleBob, 17, 18);
    ctx.fillStyle = '#d96b43';
    ctx.fillRect(bx - 8, by - 34 + idleBob, 17, 4);

    // Head + backwards street cap
    ctx.fillStyle = '#c98256';
    ctx.fillRect(bx - 6, by - 46 + idleBob, 12, 12);
    ctx.fillStyle = '#1d1122';
    ctx.fillRect(bx + 1, by - 42 + idleBob, 2, 2);
    ctx.fillStyle = '#d96b43';
    ctx.fillRect(bx - 8, by - 49 + idleBob, 14, 4);
    ctx.fillRect(bx - 11, by - 47 + idleBob, 4, 2);

    // Danda (long wooden striking stick) angle per batter pose
    let stickAngle = -0.55;
    if (state.batterPose === 'flip') {
      stickAngle = -0.95;
    } else if (state.batterPose === 'windup') {
      stickAngle = -2.25;
    } else if (state.batterPose === 'juggle') {
      stickAngle = -0.35;
    } else if (state.batterPose === 'smash') {
      stickAngle = 0.48;
    } else if (state.batterPose === 'miss') {
      stickAngle = 0.85;
    }

    const handX = bx + 6;
    const handY = by - 26 + idleBob;
    const tipX = handX + Math.cos(stickAngle) * 40;
    const tipY = handY + Math.sin(stickAngle) * 40;
    const midX = handX + Math.cos(stickAngle) * 14;
    const midY = handY + Math.sin(stickAngle) * 14;
    const nx = -Math.sin(stickAngle);
    const ny = Math.cos(stickAngle);

    // Heavy turned wooden Danda bat (outer ink silhouette + tapered barrel + wood grain highlight)
    ctx.strokeStyle = '#170d1b';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(handX, handY);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Shaded underside of heavy wood barrel
    ctx.strokeStyle = '#9c5627';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(handX, handY);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Sunlit mango-teak wood upper grain
    ctx.strokeStyle = '#e8a85c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(handX + nx * 0.6, handY + ny * 0.6);
    ctx.lineTo(tipX + nx * 0.6, tipY + ny * 0.6);
    ctx.stroke();

    // Warm cream grip tape & wood band near handle
    ctx.strokeStyle = '#fff3d6';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(handX, handY);
    ctx.lineTo(midX, midY);
    ctx.stroke();

    // Crimson ferrule band near heavy barrel tip
    ctx.strokeStyle = '#d9483b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(handX + Math.cos(stickAngle) * 29, handY + Math.sin(stickAngle) * 29);
    ctx.lineTo(handX + Math.cos(stickAngle) * 33, handY + Math.sin(stickAngle) * 33);
    ctx.stroke();
  }

  private drawFielders(
    ctx: CanvasRenderingContext2D,
    fielders: FielderState[],
    state: GilliDandaState,
    camX: number,
    elapsedSec: number,
  ): void {
    const showCatchThreat =
      state.phase === 'flight' && state.gilli.bounces === 0 && state.gilli.z > 0;

    for (const f of fielders) {
      const fx = Math.round(f.x - camX);
      if (fx < -40 || fx > VIRTUAL_WIDTH + 40) continue;

      // Ground catch zone ring (pulses brightly when gilli is airborne pre-bounce)
      const threatPulse = 0.5 + 0.5 * Math.sin(elapsedSec * 9 + f.index);
      ctx.save();
      ctx.strokeStyle = showCatchThreat
        ? `rgba(255, 90, 95, ${0.42 + threatPulse * 0.45})`
        : 'rgba(255, 243, 214, 0.22)';
      ctx.lineWidth = showCatchThreat ? 2 : 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.ellipse(fx, GROUND_Y + 3, f.catchRadius, 7, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      const jumpY =
        f.caughtCelebrationTimer > 0
          ? -Math.abs(Math.sin(elapsedSec * 14)) * 14
          : Math.abs(Math.sin(f.animPhase)) * 3;
      const fy = Math.round(GROUND_Y - jumpY);

      // Shadow
      ctx.fillStyle = 'rgba(23, 13, 27, 0.45)';
      ctx.fillRect(fx - 8, GROUND_Y + 2, 16, 4);

      // Animated running legs
      const stride = Math.round(Math.sin(f.animPhase) * 4);
      ctx.fillStyle = f.pantsColor;
      ctx.fillRect(fx - 5 + stride, fy - 13, 4, 13);
      ctx.fillRect(fx + 1 - stride, fy - 13, 4, 13);

      // Jersey
      ctx.fillStyle = f.shirtColor;
      ctx.fillRect(fx - 6, fy - 28, 12, 15);

      // Raised catching arms when gilli is airborne or caught
      ctx.fillStyle = f.skinColor;
      if (showCatchThreat || f.caughtCelebrationTimer > 0) {
        ctx.fillRect(fx - 9, fy - 35, 3, 10);
        ctx.fillRect(fx + 6, fy - 35, 3, 10);
      } else {
        ctx.fillRect(fx - 8, fy - 26, 2, 9);
        ctx.fillRect(fx + 6, fy - 26, 2, 9);
      }

      // Head
      ctx.fillStyle = f.skinColor;
      ctx.fillRect(fx - 5, fy - 39, 10, 10);
      ctx.fillStyle = '#170d1b';
      ctx.fillRect(fx - 5, fy - 41, 10, 3);
      ctx.fillRect(fx + (f.facing < 0 ? -3 : 1), fy - 35, 2, 2);
    }
  }

  private drawGilliTrail(
    ctx: CanvasRenderingContext2D,
    state: GilliDandaState,
    camX: number,
  ): void {
    if (this.trailPoints.length < 2) return;
    const isMax = state.currentMultiplier >= 3;
    const trailColor = isMax ? '#56f2ff' : '#ffd966';

    ctx.save();
    for (let i = 0; i < this.trailPoints.length; i++) {
      const pt = this.trailPoints[i];
      const sx = Math.round(pt.x - camX);
      const sy = Math.round(GROUND_Y - pt.z);
      if (sx < -20 || sx > VIRTUAL_WIDTH + 20) continue;
      ctx.globalAlpha = clamp(pt.alpha * 0.65, 0, 0.7);
      const size = i > this.trailPoints.length - 5 ? 5 : 3;
      ctx.fillStyle = i % 2 === 0 ? trailColor : '#fff3d6';
      ctx.fillRect(sx - 1, sy - 1, size, size);
    }
    ctx.restore();
  }

  private drawGilli(
    ctx: CanvasRenderingContext2D,
    state: GilliDandaState,
    camX: number,
  ): void {
    const g = state.gilli;
    const gx = Math.round(g.x - camX);
    const gy = Math.round(GROUND_Y - g.z);

    // Ground shadow scales inversely with height z
    const shadowScale = clamp(1 - g.z / 320, 0.25, 1);
    ctx.fillStyle = `rgba(23, 13, 27, ${0.48 * shadowScale})`;
    ctx.beginPath();
    ctx.ellipse(
      gx,
      GROUND_Y + 3,
      Math.max(4, Math.round(12 * shadowScale)),
      Math.max(2, Math.round(4 * shadowScale)),
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();

    // Tapered chamfered wooden gilli peg (beveled double-cone ends + warm wood grain bands)
    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(g.spinAngle);

    // Dark ink outline
    ctx.fillStyle = '#170d1b';
    ctx.beginPath();
    ctx.moveTo(-14, 0);
    ctx.lineTo(-7, -4.5);
    ctx.lineTo(7, -4.5);
    ctx.lineTo(14, 0);
    ctx.lineTo(7, 4.5);
    ctx.lineTo(-7, 4.5);
    ctx.closePath();
    ctx.fill();

    // Shaded lower bevel body
    ctx.fillStyle = '#b46932';
    ctx.beginPath();
    ctx.moveTo(-12, 0);
    ctx.lineTo(-6, -3);
    ctx.lineTo(6, -3);
    ctx.lineTo(12, 0);
    ctx.lineTo(6, 3.2);
    ctx.lineTo(-6, 3.2);
    ctx.closePath();
    ctx.fill();

    // Warm sunlit mango-wood upper chamfer & barrel
    ctx.fillStyle = '#f5b971';
    ctx.beginPath();
    ctx.moveTo(-11, -0.3);
    ctx.lineTo(-6, -3);
    ctx.lineTo(6, -3);
    ctx.lineTo(11, -0.3);
    ctx.lineTo(6, 1.2);
    ctx.lineTo(-6, 1.2);
    ctx.closePath();
    ctx.fill();

    // Tapered chamfer facets on both conical tips
    ctx.fillStyle = '#ffe2a6';
    ctx.beginPath();
    ctx.moveTo(-11.5, 0);
    ctx.lineTo(-6.5, -2.6);
    ctx.lineTo(-6.5, -0.6);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(11.5, 0);
    ctx.lineTo(6.5, -2.6);
    ctx.lineTo(6.5, -0.6);
    ctx.closePath();
    ctx.fill();

    // Warm wood grain bands & hand-painted crimson center ring
    ctx.fillStyle = '#9c5227';
    ctx.fillRect(-5, 0, 10, 1);
    ctx.fillStyle = '#d9483b';
    ctx.fillRect(-2, -3, 4, 6);
    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(-5, -2.6, 10, 1);

    ctx.restore();
  }

  private drawStrikeZoneRing(
    ctx: CanvasRenderingContext2D,
    state: GilliDandaState,
    camX: number,
    elapsedSec: number,
    showOnboardingHint: boolean,
  ): void {
    const cx = Math.round(STRIKE_ZONE_X - camX);
    const cy = Math.round(GROUND_Y - STRIKE_ZONE_Z);
    const status = getStrikeZoneStatus(state.gilli);
    const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 9);

    ctx.save();

    if (!status.isDescendingReady || state.whiffedThisAttempt) {
      // Subtle dashed ring while gilli is climbing or after a whiff
      ctx.strokeStyle = state.whiffedThisAttempt
        ? 'rgba(255, 90, 95, 0.35)'
        : 'rgba(245, 185, 113, 0.42)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(cx, cy, STRIKE_OUTER_RADIUS, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Active outer Tip-Juggle zone glow
    const outerActive = status.inOuterZone && !status.inDeadCenter;
    ctx.fillStyle = outerActive
      ? 'rgba(245, 185, 113, 0.24)'
      : 'rgba(245, 185, 113, 0.1)';
    ctx.beginPath();
    ctx.arc(cx, cy, STRIKE_OUTER_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = outerActive
      ? '#ffd966'
      : `rgba(245, 185, 113, ${0.55 + pulse * 0.3})`;
    ctx.lineWidth = outerActive ? 3 : 2;
    ctx.beginPath();
    ctx.arc(cx, cy, STRIKE_OUTER_RADIUS, 0, Math.PI * 2);
    ctx.stroke();

    // Inner dead-center Full Danda Smash bullseye
    const centerActive = status.inDeadCenter;
    ctx.fillStyle = centerActive
      ? 'rgba(56, 183, 100, 0.45)'
      : 'rgba(255, 217, 102, 0.18)';
    ctx.beginPath();
    ctx.arc(cx, cy, STRIKE_CENTER_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = centerActive ? '#82f0a5' : '#ffe2a6';
    ctx.lineWidth = centerActive ? 3 : 2;
    ctx.beginPath();
    ctx.arc(cx, cy, STRIKE_CENTER_RADIUS, 0, Math.PI * 2);
    ctx.stroke();

    // Crisp compact zone cue tags above ring
    ctx.font = 'bold 9px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cueText = centerActive
      ? 'SMASH NOW!'
      : outerActive
        ? 'TAP JUGGLE • SWIPE SMASH'
        : 'RING = JUGGLE • CENTER = SMASH';
    ctx.fillStyle = '#170d1b';
    ctx.fillText(cueText, cx + 28, cy - STRIKE_OUTER_RADIUS - 11);
    ctx.fillStyle = centerActive ? '#82f0a5' : '#ffe2a6';
    ctx.fillText(cueText, cx + 27, cy - STRIKE_OUTER_RADIUS - 12);

    if (showOnboardingHint) {
      this.drawZeroTextTapHint(ctx, cx + 32, cy + 10, elapsedSec);
    }

    ctx.restore();
  }

  private drawFlipTimingBar(
    ctx: CanvasRenderingContext2D,
    state: GilliDandaState,
    elapsedSec: number,
    showOnboardingHint: boolean,
  ): void {
    const barX = 48;
    const barY = 568;
    const barW = 264;
    const barH = 22;

    ctx.save();

    // Frame
    ctx.fillStyle = '#170d1b';
    ctx.fillRect(barX - 4, barY - 4, barW + 8, barH + 8);
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(barX - 2, barY - 2, barW + 4, barH + 4);

    // Outer edge zones (0..0.25 and 0.75..1)
    ctx.fillStyle = '#9c3f26';
    ctx.fillRect(barX, barY, barW, barH);

    // Good amber zones (0.25..0.75)
    ctx.fillStyle = '#d68b3e';
    ctx.fillRect(Math.round(barX + barW * 0.25), barY, Math.round(barW * 0.5), barH);

    // Sweet-spot golden-emerald center (0.39..0.61)
    const sweetX = Math.round(barX + barW * 0.39);
    const sweetW = Math.round(barW * 0.22);
    ctx.fillStyle = '#38b764';
    ctx.fillRect(sweetX, barY, sweetW, barH);
    ctx.fillStyle = '#ffd966';
    ctx.fillRect(Math.round(barX + barW * 0.47), barY, Math.round(barW * 0.06), barH);

    // Moving cursor needle
    const needleX = Math.round(barX + state.flipCursor * barW);
    ctx.fillStyle = '#170d1b';
    ctx.fillRect(needleX - 4, barY - 5, 8, barH + 10);
    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(needleX - 2, barY - 3, 4, barH + 6);

    // Minimal label
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff3d6';
    ctx.fillText('TAP TO FLIP GILLI!', VIRTUAL_WIDTH / 2, barY - 13);

    if (showOnboardingHint) {
      this.drawZeroTextTapHint(ctx, VIRTUAL_WIDTH / 2 + 12, barY + barH + 12, elapsedSec);
    }

    ctx.restore();
  }

  private drawFlightTelemetry(
    ctx: CanvasRenderingContext2D,
    state: GilliDandaState,
  ): void {
    const liveBase = computeBaseDandas(state.gilli.x);
    const projected = liveBase * state.currentMultiplier;

    ctx.save();
    ctx.fillStyle = 'rgba(23, 13, 27, 0.88)';
    ctx.fillRect(62, 560, 236, 28);
    ctx.strokeStyle = '#f5b971';
    ctx.lineWidth = 2;
    ctx.strokeRect(62, 560, 236, 28);

    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffe2a6';
    const text =
      state.currentMultiplier > 1
        ? `${liveBase}D x ${state.currentMultiplier} = ${projected} DANDAS`
        : `${liveBase} DANDAS`;
    ctx.fillText(text, VIRTUAL_WIDTH / 2, 574);
    ctx.restore();
  }

  private drawAttemptResultBanner(
    ctx: CanvasRenderingContext2D,
    state: GilliDandaState,
  ): void {
    const summary = state.lastAttemptSummary;
    if (!summary) return;

    const isOut = summary.outcome === 'caught-out';
    const isMiss = summary.outcome === 'dropped' || summary.outcome === 'whiff';
    const headline = isOut
      ? 'CAUGHT OUT! 0 DANDAS'
      : isMiss
        ? 'DEAD DROP! 0 DANDAS'
        : summary.juggleMultiplier > 1
          ? `${summary.baseDistance}D x${summary.juggleMultiplier} = +${summary.shotDandas} DANDAS!`
          : `+${summary.shotDandas} DANDAS!`;

    ctx.save();
    ctx.fillStyle = 'rgba(23, 13, 27, 0.92)';
    ctx.fillRect(36, 558, 288, 34);
    ctx.strokeStyle = isOut || isMiss ? '#ff5a5f' : '#38b764';
    ctx.lineWidth = 2;
    ctx.strokeRect(36, 558, 288, 34);

    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = isOut || isMiss ? '#ff8f92' : '#82f0a5';
    ctx.fillText(headline, VIRTUAL_WIDTH / 2, 575);
    ctx.restore();
  }

  private drawZeroTextTapHint(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    elapsedSec: number,
  ): void {
    // Zero-text pulsing tap ripple + 16-bit pixel hand sprite
    const cycle = (elapsedSec * 1.4) % 1;
    const rippleR = Math.round(lerp(6, 22, cycle));
    const rippleAlpha = clamp(1 - cycle, 0, 0.85);
    const pressOffset = cycle < 0.25 ? 2 : 0;

    ctx.save();
    ctx.strokeStyle = `rgba(255, 243, 214, ${rippleAlpha})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, rippleR, 0, Math.PI * 2);
    ctx.stroke();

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
    const pxScale = 2;
    const ox = x - 4;
    const oy = y - 2 + pressOffset;
    for (let row = 0; row < pixelHand.length; row++) {
      const line = pixelHand[row];
      for (let col = 0; col < line.length; col++) {
        const ch = line[col];
        if (ch === '0') continue;
        ctx.fillStyle = ch === '1' ? '#2a1b2e' : '#fff3d6';
        ctx.fillRect(ox + col * pxScale, oy + row * pxScale, pxScale, pxScale);
      }
    }
    ctx.restore();
  }

  private drawWorldPopups(ctx: CanvasRenderingContext2D, activeCamX: number): void {
    if (this.worldPopups.length === 0) return;

    ctx.save();
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < this.worldPopups.length; i++) {
      const pop = this.worldPopups[i];
      const screenX = pop.x - activeCamX;
      if (screenX < -120 || screenX > VIRTUAL_WIDTH + 120) continue;

      const t = clamp(pop.age / pop.life, 0, 1);
      const alpha = t < 0.65 ? 1 : clamp((1 - t) / 0.35, 0, 1);
      const popIn = pop.age < 0.11 ? lerp(1.32, 1.0, pop.age / 0.11) : 1.0;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(Math.round(pop.x), Math.round(pop.y));
      if (popIn !== 1) {
        ctx.scale(popIn, popIn);
      }

      ctx.fillStyle = '#2a1b2e';
      ctx.fillText(pop.text, -1, 0);
      ctx.fillText(pop.text, 1, 0);
      ctx.fillText(pop.text, 0, -1);
      ctx.fillText(pop.text, 0, 1);
      ctx.fillText(pop.text, 1, 2);

      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  public destroy(): void {
    this.trailPoints.length = 0;
    this.worldPopups.length = 0;
    this.dustKicks.length = 0;
  }
}
