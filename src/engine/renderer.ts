import { clamp, createRng, hashString } from './math';
import { VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './types';
import type {
  AimState,
  BoardZones,
  FoulGapZone,
  MarbleBody,
  MarbleVisualStyle,
  ObstacleKind,
  PhysicsWorld,
  StaticObstacle,
  Vec2,
} from './types';
import type { CourtyardStyle } from '../games/goli/types';
import type { JuiceManager } from './juice';

export interface RenderFrameParams {
  world: PhysicsWorld;
  courtyardStyle: CourtyardStyle;
  aim: AimState | null;
  aiTelegraph: { from: Vec2; to: Vec2; progress: number } | null;
  juice: JuiceManager;
  shakeOffset: Vec2;
  isSuddenDeath: boolean;
  showTutorialHand: boolean;
  elapsedSec: number;
}

type OffscreenSurface = HTMLCanvasElement | OffscreenCanvas;
type DrawCtx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

interface CachedSurface {
  canvas: OffscreenSurface;
  ctx: DrawCtx;
}

interface MarbleSpriteSet {
  size: number;
  center: number;
  shadow: OffscreenSurface;
  baseSphere: OffscreenSurface;
  patternTile: OffscreenSurface;
  tileSize: number;
  overlay: OffscreenSurface;
}

interface ObstacleSprite {
  canvas: OffscreenSurface;
  anchorX: number;
  anchorY: number;
}

interface CourtyardPalette {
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
  pattern: 'asphalt' | 'earth' | 'mango' | 'alley' | 'tiles';
}

const COURTYARD_PALETTES: Record<CourtyardStyle, CourtyardPalette> = {
  'sunny-asphalt': {
    groundBase: '#5b4e52',
    groundMid: '#67585c',
    groundDark: '#4b4044',
    groundLight: '#7b6a69',
    speckleA: '#8c7873',
    speckleB: '#3d3338',
    wallCap: '#d36f45',
    wallCapHi: '#ec9261',
    wallFace: '#b65031',
    wallFaceDark: '#8b3522',
    mortar: '#63261d',
    pattern: 'asphalt',
  },
  'red-earth': {
    groundBase: '#9b513b',
    groundMid: '#aa5d43',
    groundDark: '#82402d',
    groundLight: '#be7151',
    speckleA: '#d48d63',
    speckleB: '#6d3325',
    wallCap: '#cd673e',
    wallCapHi: '#e78b59',
    wallFace: '#ad492c',
    wallFaceDark: '#81311f',
    mortar: '#5b2219',
    pattern: 'earth',
  },
  'mango-shade': {
    groundBase: '#78624b',
    groundMid: '#866e54',
    groundDark: '#63503d',
    groundLight: '#9e825f',
    speckleA: '#b49468',
    speckleB: '#53673e',
    wallCap: '#c6653f',
    wallCapHi: '#e08657',
    wallFace: '#a54a2e',
    wallFaceDark: '#7b3322',
    mortar: '#54221a',
    pattern: 'mango',
  },
  'drain-alley': {
    groundBase: '#5d6068',
    groundMid: '#6b6f78',
    groundDark: '#4c4f57',
    groundLight: '#7d818b',
    speckleA: '#92969f',
    speckleB: '#44584c',
    wallCap: '#bf6547',
    wallCapHi: '#da8662',
    wallFace: '#9d4a33',
    wallFaceDark: '#753324',
    mortar: '#4c211c',
    pattern: 'alley',
  },
  'boss-compound': {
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
    pattern: 'tiles',
  },
};

const MANGO_LEAF_CLUSTERS: ReadonlyArray<{
  x: number;
  y: number;
  rx: number;
  ry: number;
  angle: number;
  phase: number;
}> = [
  { x: 34, y: 66, rx: 14, ry: 5, angle: 0.45, phase: 0.0 },
  { x: 52, y: 58, rx: 12, ry: 4.5, angle: 0.8, phase: 0.7 },
  { x: 24, y: 84, rx: 15, ry: 5, angle: 0.25, phase: 1.4 },
  { x: 46, y: 82, rx: 11, ry: 4, angle: 0.65, phase: 2.1 },
  { x: 70, y: 68, rx: 12, ry: 4, angle: 0.52, phase: 2.8 },
  { x: 320, y: 92, rx: 13, ry: 4.5, angle: -0.55, phase: 1.1 },
  { x: 334, y: 112, rx: 11, ry: 4, angle: -0.85, phase: 1.9 },
  { x: 36, y: 472, rx: 12, ry: 4, angle: 0.35, phase: 2.4 },
  { x: 52, y: 488, rx: 10, ry: 3.5, angle: 0.72, phase: 3.1 },
];

function createSurface(width: number, height: number): CachedSurface | null {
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

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.trim().replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [r || 0, g || 0, b || 0];
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return [
      Number.isFinite(r) ? r : 180,
      Number.isFinite(g) ? g : 120,
      Number.isFinite(b) ? b : 90,
    ];
  }
  return [180, 120, 90];
}

function shadeHex(hex: string, factor: number): string {
  const [r, g, b] = parseHexColor(hex);
  const nr = clamp(Math.round(r * factor), 0, 255);
  const ng = clamp(Math.round(g * factor), 0, 255);
  const nb = clamp(Math.round(b * factor), 0, 255);
  return `rgb(${nr},${ng},${nb})`;
}

export class GameRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;

  private readonly courtyardCache = new Map<string, OffscreenSurface>();
  private readonly marbleCache = new Map<string, MarbleSpriteSet>();
  private readonly obstacleCache = new Map<string, ObstacleSprite>();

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

  public render(params: RenderFrameParams): void {
    const ctx = this.ctx;
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    const shakeX = Math.round(params.shakeOffset.x);
    const shakeY = Math.round(params.shakeOffset.y);

    ctx.save();
    if (shakeX !== 0 || shakeY !== 0) {
      ctx.translate(shakeX, shakeY);
    }

    // 1. Cached 16-bit courtyard ground, compound perimeter walls, chalk markings, foul gaps
    const backdrop = this.getCourtyardSurface(params.courtyardStyle, params.world.zones);
    if (backdrop) {
      ctx.drawImage(backdrop, 0, 0);
    }

    // 2. Recessed chalk trenches (drawn beneath marbles and raised obstacles)
    for (let i = 0; i < params.world.obstacles.length; i++) {
      const obs = params.world.obstacles[i];
      if (obs.kind === 'trench') {
        this.drawObstacle(ctx, obs);
      }
    }

    // 3. Sudden Death golden pulsing target ring halo
    if (params.isSuddenDeath) {
      this.drawSuddenDeathRingGlow(ctx, params.world.zones, params.elapsedSec);
    }

    // 4. Launch-arc slide hint & active striker ring under marbles
    const striker = this.findActiveStriker(params.world);
    if (striker && !params.world.shotActive) {
      this.drawStrikerTurnHalo(ctx, striker, params.world.zones, params.aim, params.elapsedSec);
    }

    // 5. Trajectory preview / AI telegraph under or over ground before raised objects
    if (params.aim && params.aim.isDragging) {
      this.drawAimTrajectory(ctx, striker, params.aim, params.elapsedSec);
    } else if (params.aiTelegraph) {
      this.drawAiTelegraph(ctx, params.aiTelegraph, params.elapsedSec);
    }

    // 6. Raised 2.5D obstacles + rolling marbles depth-sorted by bottom Y
    this.drawSortedObstaclesAndMarbles(ctx, params.world, params.elapsedSec);

    // 7. Slingshot pull bands & cancel ring above striker
    if (params.aim && params.aim.isDragging && striker) {
      this.drawSlingshotPull(ctx, striker, params.aim);
    }

    // 8. Swaying mango-leaf canopy shadow across edges
    this.drawMangoCanopyShadow(ctx, params.courtyardStyle, params.elapsedSec);

    // 9. Zero-text animated ghost hand for first-shot tutorial
    if (params.showTutorialHand && !params.aim?.isDragging && !params.world.shotActive) {
      this.drawTutorialGhostHand(
        ctx,
        striker ? striker.pos : { x: 180, y: params.world.zones.launchArc.y },
        params.world.zones.targetRing.center,
        params.elapsedSec,
      );
    }

    // 10. Juice particles & retro popups
    params.juice.renderParticlesAndPopups(ctx);

    ctx.restore();

    // 11. Screen-space Sudden Death golden vignette border pulse
    if (params.isSuddenDeath) {
      this.drawSuddenDeathVignette(ctx, params.elapsedSec);
    }
  }

  public destroy(): void {
    for (const surface of this.courtyardCache.values()) {
      surface.width = 0;
      surface.height = 0;
    }
    this.courtyardCache.clear();

    for (const set of this.marbleCache.values()) {
      set.shadow.width = 0;
      set.baseSphere.width = 0;
      set.patternTile.width = 0;
      set.overlay.width = 0;
    }
    this.marbleCache.clear();

    for (const obs of this.obstacleCache.values()) {
      obs.canvas.width = 0;
      obs.canvas.height = 0;
    }
    this.obstacleCache.clear();
  }

  private findActiveStriker(world: PhysicsWorld): MarbleBody | null {
    if (!world.activeStrikerId) return null;
    for (let i = 0; i < world.marbles.length; i++) {
      const m = world.marbles[i];
      if (m.id === world.activeStrikerId && !m.removed) {
        return m;
      }
    }
    return null;
  }

  private getCourtyardSurface(
    style: CourtyardStyle,
    zones: BoardZones,
  ): OffscreenSurface | null {
    const foulKey = zones.foulGaps
      .map(
        (g) =>
          `${g.id}:${Math.round(g.pos.x)},${Math.round(g.pos.y)},${Math.round(g.size.x)}x${Math.round(g.size.y)}`,
      )
      .join(';');
    const key = `${style}|${Math.round(zones.targetRing.center.x)},${Math.round(zones.targetRing.center.y)},${Math.round(zones.targetRing.radius)}|${Math.round(zones.launchArc.y)},${Math.round(zones.launchArc.minX)},${Math.round(zones.launchArc.maxX)}|${foulKey}`;

    const cached = this.courtyardCache.get(key);
    if (cached) return cached;

    if (this.courtyardCache.size >= 8) {
      const firstKey = this.courtyardCache.keys().next().value;
      if (firstKey !== undefined) {
        const old = this.courtyardCache.get(firstKey);
        if (old) {
          old.width = 0;
          old.height = 0;
        }
        this.courtyardCache.delete(firstKey);
      }
    }

    const surface = createSurface(VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    if (!surface) return null;

    const { canvas, ctx } = surface;
    const palette = COURTYARD_PALETTES[style];
    const rng = createRng(hashString(style));

    this.paintStreetGround(ctx, palette, rng);
    this.paintCompoundWalls(ctx, palette, rng);
    this.paintFoulGaps(ctx, zones.foulGaps);
    this.paintChalkTargetRing(ctx, zones.targetRing, rng);
    this.paintChalkLaunchArc(ctx, zones.launchArc, rng);

    this.courtyardCache.set(key, canvas);
    return canvas;
  }

  private paintStreetGround(
    ctx: DrawCtx,
    palette: CourtyardPalette,
    rng: () => number,
  ): void {
    ctx.fillStyle = palette.groundBase;
    ctx.fillRect(10, 48, 340, 544);

    if (palette.pattern === 'tiles') {
      // Boss compound inlaid sandstone/terracotta 40x40 street tiles
      const tile = 40;
      for (let y = 48; y < 592; y += tile) {
        for (let x = 10; x < 350; x += tile) {
          const checker = ((Math.floor(x / tile) + Math.floor(y / tile)) & 1) === 0;
          ctx.fillStyle = checker ? palette.groundMid : palette.groundBase;
          ctx.fillRect(x, y, tile - 1, tile - 1);
          ctx.fillStyle = palette.groundLight;
          ctx.fillRect(x, y, tile - 1, 1);
          ctx.fillRect(x, y, 1, tile - 1);
          ctx.fillStyle = palette.groundDark;
          ctx.fillRect(x + tile - 1, y, 1, tile);
          ctx.fillRect(x, y + tile - 1, tile, 1);
        }
      }
    } else if (palette.pattern === 'alley') {
      // Concrete street slabs + subtle gutter stains
      const slabW = 56;
      const slabH = 48;
      for (let y = 48; y < 592; y += slabH) {
        const offset = (Math.floor((y - 48) / slabH) % 2) * 24;
        for (let x = 10 - offset; x < 350; x += slabW) {
          const sx = Math.max(10, x);
          const sw = Math.min(350, x + slabW) - sx;
          if (sw <= 2) continue;
          ctx.fillStyle = rng() > 0.5 ? palette.groundMid : palette.groundBase;
          ctx.fillRect(sx, y, sw - 1, slabH - 1);
          ctx.fillStyle = palette.groundLight;
          ctx.fillRect(sx, y, sw - 1, 1);
          ctx.fillStyle = palette.groundDark;
          ctx.fillRect(sx, y + slabH - 1, sw, 1);
          ctx.fillRect(sx + sw - 1, y, 1, slabH);
        }
      }
    }

    // Dappled warm street patches
    for (let i = 0; i < 42; i++) {
      const px = 14 + Math.floor(rng() * 324);
      const py = 54 + Math.floor(rng() * 526);
      const pw = 8 + Math.floor(rng() * 24);
      const ph = 5 + Math.floor(rng() * 14);
      ctx.fillStyle = i % 2 === 0 ? palette.groundMid : palette.groundDark;
      ctx.globalAlpha = 0.25;
      ctx.fillRect(px, py, pw, ph);
    }
    ctx.globalAlpha = 1;

    // Fine aggregate speckles & worn street texture
    for (let i = 0; i < 680; i++) {
      const px = 12 + Math.floor(rng() * 336);
      const py = 50 + Math.floor(rng() * 538);
      const w = rng() > 0.85 ? 2 : 1;
      ctx.fillStyle =
        rng() > 0.52 ? palette.speckleA : rng() > 0.45 ? palette.speckleB : palette.groundLight;
      ctx.globalAlpha = 0.24 + rng() * 0.34;
      ctx.fillRect(px, py, w, 1);
    }

    // Subtle broom sweep arcs or asphalt cracks
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = palette.groundDark;
    ctx.lineWidth = 1;
    for (let i = 0; i < 9; i++) {
      const cx = 36 + Math.floor(rng() * 288);
      const cy = 80 + Math.floor(rng() * 470);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      let x = cx;
      let y = cy;
      for (let s = 0; s < 5; s++) {
        x += Math.round((rng() - 0.35) * 14);
        y += Math.round((rng() - 0.5) * 9);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Golden-hour late-afternoon sunlight gradient from top-left toward SE twilight
    const sunGrad = ctx.createLinearGradient(10, 48, 350, 592);
    sunGrad.addColorStop(0, 'rgba(245, 185, 113, 0.16)');
    sunGrad.addColorStop(0.45, 'rgba(245, 185, 113, 0.03)');
    sunGrad.addColorStop(1, 'rgba(42, 27, 46, 0.20)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = sunGrad;
    ctx.fillRect(10, 48, 340, 544);
  }

  private paintCompoundWalls(
    ctx: DrawCtx,
    palette: CourtyardPalette,
    rng: () => number,
  ): void {
    // Top compound wall: top cap (0..22) + front brick facade (22..46) + dark bottom lip (46..48)
    ctx.fillStyle = palette.wallCap;
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, 22);
    ctx.fillStyle = palette.wallCapHi;
    ctx.fillRect(0, 2, VIRTUAL_WIDTH, 2);
    ctx.fillRect(0, 20, VIRTUAL_WIDTH, 2);

    // Coping slab seams
    ctx.fillStyle = palette.mortar;
    for (let x = 36; x < VIRTUAL_WIDTH; x += 36) {
      ctx.fillRect(x, 0, 2, 22);
    }

    // Top wall front brick facade
    ctx.fillStyle = palette.mortar;
    ctx.fillRect(0, 22, VIRTUAL_WIDTH, 24);
    const brickW = 18;
    const brickH = 10;
    for (let row = 0; row < 2; row++) {
      const by = 23 + row * (brickH + 1);
      const offset = row === 1 ? 9 : 0;
      for (let x = -offset; x < VIRTUAL_WIDTH; x += brickW) {
        const bx = Math.max(0, x + 1);
        const bw = Math.min(VIRTUAL_WIDTH, x + brickW) - bx;
        if (bw <= 1) continue;
        ctx.fillStyle = rng() > 0.38 ? palette.wallFace : palette.wallFaceDark;
        ctx.fillRect(bx, by, bw, brickH);
        ctx.fillStyle = palette.wallCapHi;
        ctx.globalAlpha = 0.26;
        ctx.fillRect(bx, by, bw, 1);
        ctx.globalAlpha = 1;
      }
    }

    // Bottom edge trim on top wall
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(0, 46, VIRTUAL_WIDTH, 2);

    // Left compound wall (0..10)
    ctx.fillStyle = palette.wallCap;
    ctx.fillRect(0, 0, 10, VIRTUAL_HEIGHT);
    ctx.fillStyle = palette.wallCapHi;
    ctx.fillRect(8, 2, 2, VIRTUAL_HEIGHT - 4);
    ctx.fillStyle = palette.mortar;
    for (let y = 48; y < 592; y += 22) {
      ctx.fillRect(0, y, 10, 2);
    }
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(9, 48, 1, 544);

    // Right compound wall (350..360)
    ctx.fillStyle = palette.wallCap;
    ctx.fillRect(350, 0, 10, VIRTUAL_HEIGHT);
    ctx.fillStyle = palette.wallFaceDark;
    ctx.fillRect(350, 2, 2, VIRTUAL_HEIGHT - 4);
    ctx.fillStyle = palette.mortar;
    for (let y = 48; y < 592; y += 22) {
      ctx.fillRect(350, y, 10, 2);
    }
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(350, 48, 1, 544);

    // Bottom compound ledge (592..640)
    ctx.fillStyle = '#2a1b2e';
    ctx.fillRect(0, 592, VIRTUAL_WIDTH, 2);
    ctx.fillStyle = palette.wallCapHi;
    ctx.fillRect(10, 594, 340, 2);
    ctx.fillStyle = palette.wallCap;
    ctx.fillRect(0, 596, VIRTUAL_WIDTH, 18);
    ctx.fillStyle = palette.mortar;
    for (let x = 28; x < VIRTUAL_WIDTH; x += 36) {
      ctx.fillRect(x, 596, 2, 18);
    }
    ctx.fillStyle = palette.wallFaceDark;
    ctx.fillRect(0, 614, VIRTUAL_WIDTH, 26);

    // SE compound wall cast shadows onto street ground
    ctx.fillStyle = 'rgba(42, 27, 46, 0.28)';
    ctx.fillRect(10, 48, 340, 7);
    ctx.fillRect(10, 55, 7, 537);
    ctx.fillStyle = 'rgba(42, 27, 46, 0.14)';
    ctx.fillRect(17, 55, 333, 5);
    ctx.fillRect(17, 60, 5, 532);
  }

  private paintFoulGaps(ctx: DrawCtx, foulGaps: FoulGapZone[]): void {
    for (let i = 0; i < foulGaps.length; i++) {
      const gap = foulGaps[i];
      const w = Math.max(12, Math.round(gap.size.x));
      const h = Math.max(12, Math.round(gap.size.y));
      const left = Math.round(gap.pos.x - w * 0.5);
      const top = Math.round(gap.pos.y - h * 0.5);

      // Outer hazard border
      ctx.fillStyle = '#2a1b2e';
      ctx.fillRect(left - 2, top - 2, w + 4, h + 4);

      // Recessed dark drain pit
      ctx.fillStyle = '#1b1121';
      ctx.fillRect(left, top, w, h);

      // Diagonal hazard chevron stripes clipped inside gap frame
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, w, h);
      ctx.clip();

      const stripeStep = 10;
      for (let d = -h; d < w + h; d += stripeStep) {
        ctx.fillStyle = Math.floor(d / stripeStep) % 2 === 0 ? '#ff5a5f' : '#f5b971';
        ctx.beginPath();
        ctx.moveTo(left + d, top);
        ctx.lineTo(left + d + 5, top);
        ctx.lineTo(left + d - 5, top + h);
        ctx.lineTo(left + d - 10, top + h);
        ctx.closePath();
        ctx.fill();
      }

      // Inner dark drain core leaving crisp hazard chevron rim
      const rim = Math.min(5, Math.floor(Math.min(w, h) * 0.25));
      if (w > rim * 2 + 4 && h > rim * 2 + 4) {
        ctx.fillStyle = '#19101f';
        ctx.fillRect(left + rim, top + rim, w - rim * 2, h - rim * 2);

        // Drain iron grate slats
        ctx.fillStyle = '#3b2b3f';
        const innerW = w - rim * 2;
        const innerH = h - rim * 2;
        if (innerW >= innerH) {
          for (let gx = left + rim + 4; gx < left + w - rim - 2; gx += 6) {
            ctx.fillRect(gx, top + rim + 1, 2, innerH - 2);
          }
        } else {
          for (let gy = top + rim + 4; gy < top + h - rim - 2; gy += 6) {
            ctx.fillRect(left + rim + 1, gy, innerW - 2, 2);
          }
        }

        // Inner top-left shadow lip
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.fillRect(left + rim, top + rim, innerW, 2);
        ctx.fillRect(left + rim, top + rim, 2, innerH);
      }

      ctx.restore();

      // Tiny corner hazard rivets
      ctx.fillStyle = '#fff3d6';
      ctx.fillRect(left + 1, top + 1, 1, 1);
      ctx.fillRect(left + w - 2, top + 1, 1, 1);
      ctx.fillRect(left + 1, top + h - 2, 1, 1);
      ctx.fillRect(left + w - 2, top + h - 2, 1, 1);
    }
  }

  private paintChalkTargetRing(
    ctx: DrawCtx,
    ring: BoardZones['targetRing'],
    rng: () => number,
  ): void {
    const { center, radius } = ring;

    // Soft dusty chalk under-smudge
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 243, 214, 0.14)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(center.x, center.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Hand-stippled pixel lime-chalk perimeter
    const circumference = Math.PI * 2 * radius;
    const steps = Math.max(96, Math.round(circumference / 1.4));
    for (let i = 0; i < steps; i++) {
      // Occasional micro-gap in rough street chalk
      if (rng() < 0.06) continue;
      const angle = (Math.PI * 2 * i) / steps;
      const radialJitter = (rng() - 0.5) * 1.6;
      const x = Math.round(center.x + Math.cos(angle) * (radius + radialJitter));
      const y = Math.round(center.y + Math.sin(angle) * (radius + radialJitter));
      const size = rng() > 0.62 ? 2 : 1;
      ctx.fillStyle = rng() > 0.25 ? '#fff3d6' : '#e5d4b0';
      ctx.fillRect(x, y, size, size);

      // Occasional outer chalk dust speck
      if (rng() < 0.16) {
        const dx = Math.round((rng() - 0.5) * 5);
        const dy = Math.round((rng() - 0.5) * 5);
        ctx.fillStyle = 'rgba(255, 243, 214, 0.45)';
        ctx.fillRect(x + dx, y + dy, 1, 1);
      }
    }

    // Subtle hand-drawn center cross inside target ring
    const cx = Math.round(center.x);
    const cy = Math.round(center.y);
    ctx.fillStyle = 'rgba(255, 243, 214, 0.42)';
    ctx.fillRect(cx - 4, cy, 3, 1);
    ctx.fillRect(cx + 2, cy, 3, 1);
    ctx.fillRect(cx, cy - 4, 1, 3);
    ctx.fillRect(cx, cy + 2, 1, 3);
    ctx.fillRect(cx, cy, 1, 1);
  }

  private paintChalkLaunchArc(
    ctx: DrawCtx,
    arc: BoardZones['launchArc'],
    rng: () => number,
  ): void {
    const minX = Math.round(arc.minX);
    const maxX = Math.round(arc.maxX);
    const baseY = Math.round(arc.y);

    // Subtle dusty under-streak
    ctx.fillStyle = 'rgba(255, 243, 214, 0.14)';
    ctx.fillRect(minX, baseY - 1, maxX - minX, 3);

    // Hand-stippled baseline chalk line with subtle upward curved ends
    for (let x = minX; x <= maxX; x += 2) {
      if (rng() < 0.05) continue;
      const edgeDist = Math.min(x - minX, maxX - x);
      const curveLift = edgeDist < 18 ? Math.round(((18 - edgeDist) / 18) * 5) : 0;
      const jy = Math.round((rng() - 0.5) * 1.2);
      ctx.fillStyle = rng() > 0.25 ? '#fff3d6' : '#e6d6b5';
      ctx.fillRect(x, baseY - curveLift + jy, rng() > 0.5 ? 2 : 1, rng() > 0.7 ? 2 : 1);
    }

    // Chalk baseline tick marks & center notch
    for (let x = minX + 16; x <= maxX - 16; x += 24) {
      ctx.fillStyle = 'rgba(255, 243, 214, 0.45)';
      ctx.fillRect(x, baseY - 3, 1, 6);
    }
    const midX = Math.round((minX + maxX) * 0.5);
    ctx.fillStyle = '#f5b971';
    ctx.fillRect(midX - 1, baseY - 4, 2, 8);
  }

  private drawSortedObstaclesAndMarbles(
    ctx: DrawCtx,
    world: PhysicsWorld,
    elapsedSec: number,
  ): void {
    type DrawItem =
      | { kind: 'obstacle'; sortY: number; obs: StaticObstacle }
      | { kind: 'marble'; sortY: number; marble: MarbleBody };

    const items: DrawItem[] = [];

    for (let i = 0; i < world.obstacles.length; i++) {
      const obs = world.obstacles[i];
      if (obs.kind === 'trench') continue;
      const halfH =
        obs.shape === 'circle' ? obs.radius ?? 10 : (obs.size?.y ?? 16) * 0.5;
      items.push({
        kind: 'obstacle',
        sortY: obs.pos.y + halfH,
        obs,
      });
    }

    for (let i = 0; i < world.marbles.length; i++) {
      const m = world.marbles[i];
      if (m.removed) continue;
      items.push({
        kind: 'marble',
        sortY: m.pos.y + m.radius,
        marble: m,
      });
    }

    items.sort((a, b) => a.sortY - b.sortY);

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.kind === 'obstacle') {
        this.drawObstacle(ctx, item.obs);
      } else {
        this.drawMarble(ctx, item.marble, elapsedSec);
      }
    }
  }

  private drawObstacle(ctx: DrawCtx, obs: StaticObstacle): void {
    const sprite = this.getObstacleSprite(obs);
    if (!sprite) return;
    ctx.drawImage(
      sprite.canvas,
      Math.round(obs.pos.x - sprite.anchorX),
      Math.round(obs.pos.y - sprite.anchorY),
    );
  }

  private getObstacleSprite(obs: StaticObstacle): ObstacleSprite | null {
    const w = Math.round(obs.size?.x ?? 24);
    const h = Math.round(obs.size?.y ?? 14);
    const r = Math.round(obs.radius ?? 12);
    const angleQ = Math.round((obs.angle ?? 0) * 100);
    const color = obs.color ?? '';
    // Note: pebbles use id hash for deterministic irregular silhouette
    const shapeSeed = obs.kind === 'pebble' ? hashString(obs.id) & 0xff : 0;
    const key = `${obs.kind}|${obs.shape}|${w}x${h}|${r}|${angleQ}|${color}|${shapeSeed}`;

    const cached = this.obstacleCache.get(key);
    if (cached) return cached;

    if (this.obstacleCache.size >= 64) {
      const firstKey = this.obstacleCache.keys().next().value;
      if (firstKey !== undefined) {
        const old = this.obstacleCache.get(firstKey);
        if (old) {
          old.canvas.width = 0;
          old.canvas.height = 0;
        }
        this.obstacleCache.delete(firstKey);
      }
    }

    const span =
      obs.shape === 'circle' ? r * 2 + 24 : Math.ceil(Math.hypot(w, h)) + 26;
    const surface = createSurface(span, span);
    if (!surface) return null;

    const { canvas, ctx } = surface;
    const cx = Math.floor(span * 0.5);
    const cy = Math.floor(span * 0.5);
    const angle = obs.angle ?? 0;

    if (obs.kind === 'trench') {
      this.paintTrenchObstacle(ctx, cx, cy, obs, w, h, r, angle);
    } else if (obs.kind === 'bottlecap') {
      this.paintBottlecapObstacle(ctx, cx, cy, r, color || '#d94848');
    } else if (obs.kind === 'pebble') {
      this.paintPebbleObstacle(ctx, cx, cy, obs, w, h, r, shapeSeed, color);
    } else {
      this.paintExtrudedRectOrCircleObstacle(ctx, cx, cy, obs, w, h, r, angle);
    }

    const sprite: ObstacleSprite = { canvas, anchorX: cx, anchorY: cy };
    this.obstacleCache.set(key, sprite);
    return sprite;
  }

  private paintTrenchObstacle(
    ctx: DrawCtx,
    cx: number,
    cy: number,
    obs: StaticObstacle,
    w: number,
    h: number,
    r: number,
    angle: number,
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    if (angle !== 0) ctx.rotate(angle);

    if (obs.shape === 'circle') {
      // Crumbled lime-chalk rim
      ctx.fillStyle = '#fff3d6';
      ctx.beginPath();
      ctx.arc(0, 0, r + 2, 0, Math.PI * 2);
      ctx.fill();

      // Stepped earth lip
      ctx.fillStyle = '#5a3d42';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      // Deep dark trench core
      ctx.fillStyle = '#251925';
      ctx.beginPath();
      ctx.arc(0, 1, Math.max(3, r - 3), 0, Math.PI * 2);
      ctx.fill();
    } else {
      const hw = Math.round(w * 0.5);
      const hh = Math.round(h * 0.5);

      // Crumbled lime-chalk rim
      ctx.fillStyle = '#fff3d6';
      ctx.fillRect(-hw - 2, -hh - 2, w + 4, h + 4);

      // Stepped inner trench slope
      ctx.fillStyle = '#5a3d42';
      ctx.fillRect(-hw, -hh, w, h);

      // Deep sunken core
      const pad = Math.min(3, Math.floor(Math.min(w, h) * 0.25));
      ctx.fillStyle = '#251925';
      ctx.fillRect(-hw + pad, -hh + pad + 1, Math.max(2, w - pad * 2), Math.max(2, h - pad * 2 - 1));

      // Subtle inner chalk dust hatch ticks
      ctx.fillStyle = 'rgba(255, 243, 214, 0.32)';
      for (let x = -hw + 4; x < hw - 3; x += 6) {
        ctx.fillRect(x, -hh + 1, 2, 1);
      }
    }

    ctx.restore();
  }

  private paintBottlecapObstacle(
    ctx: DrawCtx,
    cx: number,
    cy: number,
    r: number,
    capColor: string,
  ): void {
    const teeth = 14;
    const outerR = Math.max(7, r);
    const innerR = outerR - 1.8;

    const traceScallop = (ox: number, oy: number, scale = 1) => {
      ctx.beginPath();
      for (let i = 0; i < teeth * 2; i++) {
        const a = (Math.PI * i) / teeth;
        const rad = (i % 2 === 0 ? outerR : innerR) * scale;
        const px = ox + Math.cos(a) * rad;
        const py = oy + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };

    // SE drop shadow
    ctx.fillStyle = 'rgba(42, 27, 46, 0.34)';
    traceScallop(cx + 3, cy + 3.5);
    ctx.fill();

    // 2.5D crimped metal skirt layers
    for (let layer = 0; layer <= 2; layer++) {
      ctx.fillStyle = layer === 0 ? '#2a1b2e' : '#6f6572';
      traceScallop(cx, cy - layer);
      ctx.fill();
    }

    // Top enameled metal crown
    const topY = cy - 3;
    ctx.fillStyle = capColor;
    traceScallop(cx, topY, 0.96);
    ctx.fill();

    // Bright metal crimped edge rim
    ctx.strokeStyle = '#fff3d6';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, topY, Math.max(3, outerR - 3), 0, Math.PI * 2);
    ctx.stroke();

    // Off-center metallic glare arc & tiny vintage soda stripe
    ctx.fillStyle = shadeHex(capColor, 1.24);
    ctx.beginPath();
    ctx.arc(cx, topY, Math.max(2, outerR - 4), 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fff8dc';
    ctx.fillRect(Math.round(cx - outerR * 0.4), Math.round(topY - outerR * 0.4), 3, 2);
    ctx.fillRect(Math.round(cx - outerR * 0.2), Math.round(topY - outerR * 0.55), 2, 1);
  }

  private paintPebbleObstacle(
    ctx: DrawCtx,
    cx: number,
    cy: number,
    obs: StaticObstacle,
    w: number,
    h: number,
    r: number,
    seed: number,
    overrideColor: string,
  ): void {
    const rng = createRng(seed + 101);
    const rx = obs.shape === 'circle' ? r : Math.max(6, w * 0.5);
    const ry = obs.shape === 'circle' ? r : Math.max(5, h * 0.5);

    const pts: Vec2[] = [];
    const verts = 9;
    for (let i = 0; i < verts; i++) {
      const a = (Math.PI * 2 * i) / verts;
      const jit = 0.82 + rng() * 0.24;
      pts.push({
        x: Math.cos(a) * rx * jit,
        y: Math.sin(a) * ry * jit,
      });
    }

    const fillPoly = (ox: number, oy: number) => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const px = ox + pts[i].x;
        const py = oy + pts[i].y;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    };

    // SE shadow
    ctx.fillStyle = 'rgba(42, 27, 46, 0.32)';
    fillPoly(cx + 2.5, cy + 3);

    const base = overrideColor || '#8c837c';
    const side = shadeHex(base, 0.68);
    const highlight = shadeHex(base, 1.24);

    // 2.5D stone side extrusion
    ctx.fillStyle = '#2a1b2e';
    fillPoly(cx, cy);
    for (let layer = 1; layer <= 3; layer++) {
      ctx.fillStyle = side;
      fillPoly(cx, cy - layer);
    }

    // Top rock face
    ctx.fillStyle = base;
    fillPoly(cx, cy - 4);

    // Top-left sunlit rock facet
    ctx.fillStyle = highlight;
    ctx.fillRect(Math.round(cx - rx * 0.45), Math.round(cy - 4 - ry * 0.45), Math.max(2, Math.round(rx * 0.55)), Math.max(2, Math.round(ry * 0.4)));
  }

  private paintExtrudedRectOrCircleObstacle(
    ctx: DrawCtx,
    cx: number,
    cy: number,
    obs: StaticObstacle,
    w: number,
    h: number,
    r: number,
    angle: number,
  ): void {
    const kind: ObstacleKind = obs.kind;
    const heightPx = kind === 'wall' ? 7 : 5;

    let topColor = '#d96b43';
    let hiColor = '#f09464';
    let sideColor = '#933724';
    let darkColor = '#66241a';

    if (kind === 'wall') {
      topColor = obs.color || '#cc633e';
      hiColor = '#eba06c';
      sideColor = '#8f3726';
      darkColor = '#5e211b';
    } else if (kind === 'curb') {
      topColor = obs.color || '#9d9893';
      hiColor = '#c4bfb8';
      sideColor = '#6b676d';
      darkColor = '#46434a';
    } else if (obs.color) {
      topColor = obs.color;
      hiColor = shadeHex(obs.color, 1.2);
      sideColor = shadeHex(obs.color, 0.7);
      darkColor = shadeHex(obs.color, 0.5);
    }

    const drawFootprint = (ox: number, oy: number) => {
      ctx.save();
      ctx.translate(ox, oy);
      if (angle !== 0) ctx.rotate(angle);
      if (obs.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-Math.round(w * 0.5), -Math.round(h * 0.5), w, h);
      }
      ctx.restore();
    };

    // SE shadow on street floor
    ctx.fillStyle = 'rgba(42, 27, 46, 0.34)';
    drawFootprint(cx + 3, cy + 4);

    // Base dark outline + stacked 2.5D vertical extrusion
    ctx.fillStyle = '#2a1b2e';
    drawFootprint(cx, cy);

    for (let layer = 1; layer < heightPx; layer++) {
      ctx.fillStyle = layer === 1 ? darkColor : sideColor;
      drawFootprint(cx, cy - layer);
    }

    // Top face at (cx, cy - heightPx)
    ctx.save();
    ctx.translate(cx, cy - heightPx);
    if (angle !== 0) ctx.rotate(angle);

    if (obs.shape === 'circle') {
      ctx.fillStyle = '#2a1b2e';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = topColor;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2, r - 1), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = hiColor;
      ctx.fillRect(-Math.round(r * 0.5), -Math.round(r * 0.55), Math.max(2, Math.round(r * 0.7)), 2);
    } else {
      const hw = Math.round(w * 0.5);
      const hh = Math.round(h * 0.5);

      ctx.fillStyle = '#2a1b2e';
      ctx.fillRect(-hw, -hh, w, h);

      ctx.fillStyle = topColor;
      ctx.fillRect(-hw + 1, -hh + 1, Math.max(1, w - 2), Math.max(1, h - 2));

      // Top-left bevel highlight
      ctx.fillStyle = hiColor;
      ctx.fillRect(-hw + 1, -hh + 1, Math.max(1, w - 2), 2);
      ctx.fillRect(-hw + 1, -hh + 1, 2, Math.max(1, h - 2));

      if (kind === 'brick' && w >= 20 && h >= 10) {
        // Recessed classic clay brick frog indent
        const fw = Math.max(6, w - 12);
        const fh = Math.max(3, h - 7);
        ctx.fillStyle = sideColor;
        ctx.fillRect(-Math.round(fw * 0.5), -Math.round(fh * 0.5), fw, fh);
        ctx.fillStyle = darkColor;
        ctx.fillRect(-Math.round(fw * 0.5), -Math.round(fh * 0.5), fw, 1);
      } else if (kind === 'wall') {
        // Mortar brick joints across wall top
        ctx.fillStyle = darkColor;
        for (let mx = -hw + 14; mx < hw - 4; mx += 16) {
          ctx.fillRect(mx, -hh + 1, 1, Math.max(1, h - 2));
        }
      } else if (kind === 'curb' && w >= 16) {
        // Weathered yellow/dark street curb warning tick near ends
        ctx.fillStyle = '#f5b971';
        ctx.fillRect(-hw + 2, -hh + 1, Math.min(6, Math.floor(w * 0.2)), Math.max(1, h - 2));
        ctx.fillRect(hw - Math.min(8, Math.floor(w * 0.2) + 2), -hh + 1, Math.min(6, Math.floor(w * 0.2)), Math.max(1, h - 2));
      }
    }

    ctx.restore();
  }

  private drawMarble(ctx: DrawCtx, marble: MarbleBody, elapsedSec: number): void {
    const r = Math.max(5, Math.round(marble.radius));
    const sprites = this.getMarbleSpriteSet(marble.visual, r);
    const x = Math.round(marble.pos.x);
    const y = Math.round(marble.pos.y);

    // Ground SE shadow
    if (sprites) {
      ctx.drawImage(
        sprites.shadow,
        x - sprites.center + 2,
        y - sprites.center + 3,
      );
    }

    // Golden aura pulse around the Raja Goli
    if (marble.kind === 'raja') {
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 6.5);
      ctx.save();
      ctx.strokeStyle = `rgba(255, 217, 102, ${0.42 + pulse * 0.35})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, r + 3 + pulse * 1.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Subtle chalk smudge ring if marble is slowed inside a trench
    if (marble.inTrench) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 243, 214, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, r + 1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (!sprites) {
      ctx.fillStyle = marble.visual.baseColor;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    // Base sphere
    ctx.drawImage(sprites.baseSphere, x - sprites.center, y - sprites.center);

    // Clipped rolling internal pattern driven by rollAngle & rollDist
    const tile = sprites.tileSize;
    const rawShift = marble.rollDist % tile;
    const shift = rawShift < 0 ? rawShift + tile : rawShift;

    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, Math.max(2, r - 0.6), 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(x, y);
    ctx.rotate(marble.rollAngle);
    ctx.drawImage(sprites.patternTile, -tile * 0.5 - shift, -tile * 0.5);
    ctx.drawImage(sprites.patternTile, tile * 0.5 - shift, -tile * 0.5);
    ctx.restore();

    // Fixed sphere crescent shade, dark pixel outline, and top-left golden specular glint
    ctx.drawImage(sprites.overlay, x - sprites.center, y - sprites.center);
  }

  private getMarbleSpriteSet(
    visual: MarbleVisualStyle,
    radius: number,
  ): MarbleSpriteSet | null {
    const key = `${visual.pattern}|${visual.baseColor}|${visual.secondaryColor}|${visual.swirlColor}|${visual.sheenColor}|${radius}`;
    const cached = this.marbleCache.get(key);
    if (cached) return cached;

    if (this.marbleCache.size >= 36) {
      const firstKey = this.marbleCache.keys().next().value;
      if (firstKey !== undefined) {
        const old = this.marbleCache.get(firstKey);
        if (old) {
          old.shadow.width = 0;
          old.baseSphere.width = 0;
          old.patternTile.width = 0;
          old.overlay.width = 0;
        }
        this.marbleCache.delete(firstKey);
      }
    }

    const size = radius * 2 + 6;
    const center = Math.floor(size * 0.5);
    const tileSize = Math.max(24, radius * 2 + 8);

    const shadowS = createSurface(size, size);
    const baseS = createSurface(size, size);
    const patternS = createSurface(tileSize, tileSize);
    const overlayS = createSurface(size, size);
    if (!shadowS || !baseS || !patternS || !overlayS) return null;

    // 1. SE pixel shadow
    {
      const sctx = shadowS.ctx;
      sctx.fillStyle = 'rgba(42, 27, 46, 0.34)';
      sctx.beginPath();
      sctx.ellipse(center, center, radius + 0.5, radius * 0.88, 0.3, 0, Math.PI * 2);
      sctx.fill();
    }

    // 2. Base pixel sphere with soft warm-lit center
    {
      const bctx = baseS.ctx;
      bctx.fillStyle = visual.baseColor;
      bctx.beginPath();
      bctx.arc(center, center, radius - 0.4, 0, Math.PI * 2);
      bctx.fill();

      const grad = bctx.createRadialGradient(
        center - radius * 0.35,
        center - radius * 0.35,
        1,
        center,
        center,
        radius,
      );
      grad.addColorStop(0, visual.secondaryColor);
      grad.addColorStop(0.55, 'rgba(255,255,255,0)');
      grad.addColorStop(1, 'rgba(20, 12, 24, 0.35)');
      bctx.fillStyle = grad;
      bctx.beginPath();
      bctx.arc(center, center, radius - 0.4, 0, Math.PI * 2);
      bctx.fill();
    }

    // 3. Seamless tileable internal rolling pattern
    this.paintMarblePatternTile(patternS.ctx, tileSize, visual);

    // 4. Fixed lighting overlay: SE bounce rim, shadow crescent, crisp outline, top-left golden glint
    {
      const octx = overlayS.ctx;
      octx.save();
      octx.beginPath();
      octx.arc(center, center, radius, 0, Math.PI * 2);
      octx.clip();

      // Subtle dark crescent on bottom-right
      octx.strokeStyle = 'rgba(28, 15, 34, 0.42)';
      octx.lineWidth = Math.max(2, Math.round(radius * 0.28));
      octx.beginPath();
      octx.arc(center + radius * 0.12, center + radius * 0.12, radius * 0.92, -0.15, Math.PI * 0.72);
      octx.stroke();

      // Subtle warm golden rim bounce on bottom-right edge
      octx.strokeStyle = visual.sheenColor;
      octx.globalAlpha = 0.28;
      octx.lineWidth = 1;
      octx.beginPath();
      octx.arc(center, center, radius - 1.5, 0.2, Math.PI * 0.55);
      octx.stroke();
      octx.globalAlpha = 1;

      octx.restore();

      // Crisp 1px pixel dark outline around sphere
      octx.strokeStyle = '#2a1b2e';
      octx.lineWidth = 1.2;
      octx.beginPath();
      octx.arc(center, center, radius - 0.3, 0, Math.PI * 2);
      octx.stroke();

      // Fixed top-left golden-hour specular glint
      const gx = Math.round(center - radius * 0.42);
      const gy = Math.round(center - radius * 0.42);
      octx.fillStyle = '#f5b971';
      octx.fillRect(gx - 1, gy, 3, 3);
      octx.fillStyle = '#fff8dc';
      octx.fillRect(gx, gy, 2, 2);
      octx.fillRect(gx + 2, gy - 1, 1, 1);
    }

    const set: MarbleSpriteSet = {
      size,
      center,
      shadow: shadowS.canvas,
      baseSphere: baseS.canvas,
      patternTile: patternS.canvas,
      tileSize,
      overlay: overlayS.canvas,
    };
    this.marbleCache.set(key, set);
    return set;
  }

  private paintMarblePatternTile(
    ctx: DrawCtx,
    tileSize: number,
    visual: MarbleVisualStyle,
  ): void {
    const mid = tileSize * 0.5;
    switch (visual.pattern) {
      case 'catseye': {
        // S-curve glass petal vane inside transparent marble
        ctx.fillStyle = visual.swirlColor;
        for (let x = -tileSize; x < tileSize * 2; x += 2) {
          const wave = Math.sin((x / tileSize) * Math.PI * 2) * (tileSize * 0.18);
          ctx.fillRect(x, Math.round(mid + wave - 3), 3, 6);
        }
        ctx.fillStyle = visual.sheenColor;
        for (let x = -tileSize; x < tileSize * 2; x += 2) {
          const wave = Math.sin((x / tileSize) * Math.PI * 2) * (tileSize * 0.18);
          ctx.fillRect(x, Math.round(mid + wave - 1), 2, 2);
        }
        break;
      }

      case 'swirl': {
        // Intertwined diagonal helical ribbons
        ctx.strokeStyle = visual.swirlColor;
        ctx.lineWidth = 3;
        for (let offset = -tileSize; offset <= tileSize; offset += tileSize * 0.5) {
          ctx.beginPath();
          ctx.moveTo(offset, 0);
          ctx.lineTo(offset + tileSize * 0.5, tileSize);
          ctx.stroke();
        }
        ctx.strokeStyle = visual.sheenColor;
        ctx.lineWidth = 1.5;
        for (let offset = -tileSize; offset <= tileSize; offset += tileSize * 0.5) {
          ctx.beginPath();
          ctx.moveTo(offset + 4, 0);
          ctx.lineTo(offset + tileSize * 0.5 + 4, tileSize);
          ctx.stroke();
        }
        break;
      }

      case 'metallic': {
        // Brushed steel band + dark machining groove
        ctx.fillStyle = visual.swirlColor;
        ctx.globalAlpha = 0.55;
        ctx.fillRect(0, Math.round(mid - 3), tileSize, 6);
        ctx.fillStyle = visual.sheenColor;
        ctx.globalAlpha = 0.72;
        ctx.fillRect(0, Math.round(mid - 1), tileSize, 2);
        ctx.fillRect(Math.round(tileSize * 0.35), 0, 2, tileSize);
        ctx.globalAlpha = 1;
        break;
      }

      case 'gold': {
        // Faceted golden crown shimmer bands (exact periodic repeat across tileSize)
        const step = tileSize / 3;
        ctx.fillStyle = visual.swirlColor;
        ctx.globalAlpha = 0.65;
        for (let i = 0; i < 3; i++) {
          ctx.fillRect(Math.round(i * step), Math.round(mid - 4), 4, 8);
        }
        ctx.fillStyle = '#fff8dc';
        ctx.globalAlpha = 0.78;
        for (let i = 0; i < 3; i++) {
          ctx.fillRect(Math.round(i * step + 2), Math.round(mid - 2), 3, 3);
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'soda': {
        // Periodic aqua soda glass S-swirl + trapped fizzy air bubbles
        ctx.strokeStyle = visual.swirlColor;
        ctx.lineWidth = 2.5;
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.moveTo(0, mid);
        ctx.bezierCurveTo(tileSize * 0.33, mid + 6, tileSize * 0.66, mid - 6, tileSize, mid);
        ctx.stroke();

        ctx.globalAlpha = 0.9;
        ctx.fillStyle = '#ffffff';
        const bubbles = [
          [0.2, 0.28],
          [0.45, 0.62],
          [0.72, 0.34],
          [0.86, 0.72],
          [0.32, 0.78],
        ];
        for (let i = 0; i < bubbles.length; i++) {
          const bx = Math.round(bubbles[i][0] * tileSize);
          const by = Math.round(bubbles[i][1] * tileSize);
          ctx.fillRect(bx, by, 2, 2);
        }
        ctx.globalAlpha = 1;
        break;
      }

      case 'solid':
      default: {
        // Enamel glaze band + subtle porcelain speckles
        ctx.fillStyle = visual.swirlColor;
        ctx.globalAlpha = 0.55;
        ctx.fillRect(0, Math.round(mid - 2), tileSize, 4);
        ctx.fillStyle = visual.sheenColor;
        ctx.globalAlpha = 0.45;
        ctx.fillRect(Math.round(tileSize * 0.25), Math.round(mid - 1), 3, 2);
        ctx.fillRect(Math.round(tileSize * 0.7), Math.round(mid - 5), 2, 2);
        ctx.globalAlpha = 1;
        break;
      }
    }
  }

  private drawStrikerTurnHalo(
    ctx: DrawCtx,
    striker: MarbleBody,
    zones: BoardZones,
    aim: AimState | null,
    elapsedSec: number,
  ): void {
    if (aim?.isDragging) return;

    const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 5.2);
    const x = Math.round(striker.pos.x);
    const y = Math.round(striker.pos.y);

    ctx.save();
    ctx.strokeStyle = `rgba(255, 243, 214, ${0.35 + pulse * 0.35})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, striker.radius + 4 + pulse * 1.5, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle left/right slide chevrons when striker sits on launch baseline
    if (Math.abs(striker.pos.y - zones.launchArc.y) < 6) {
      const arrowOffset = Math.round(striker.radius + 9 + pulse * 2);
      ctx.fillStyle = 'rgba(245, 185, 113, 0.72)';
      // Left chevron '<'
      ctx.fillRect(x - arrowOffset - 2, y, 2, 1);
      ctx.fillRect(x - arrowOffset, y - 2, 1, 5);
      // Right chevron '>'
      ctx.fillRect(x + arrowOffset + 1, y, 2, 1);
      ctx.fillRect(x + arrowOffset, y - 2, 1, 5);
    }
    ctx.restore();
  }

  private drawAimTrajectory(
    ctx: DrawCtx,
    striker: MarbleBody | null,
    aim: AimState,
    elapsedSec: number,
  ): void {
    if (aim.isCancelled || aim.previewPoints.length === 0) return;

    ctx.save();

    // Evenly sample dotted trajectory preview points
    const pts = aim.previewPoints;
    let accum = 0;
    const dotSpacing = 11;
    let prev = striker ? striker.pos : pts[0];
    let dotCount = 0;

    for (let i = 0; i < pts.length; i++) {
      const cur = pts[i];
      const segLen = Math.hypot(cur.x - prev.x, cur.y - prev.y);
      accum += segLen;
      if (accum >= dotSpacing || i === pts.length - 1) {
        accum = 0;
        dotCount++;
        const fade = clamp(1 - i / (pts.length * 1.15), 0.28, 1);
        const px = Math.round(cur.x);
        const py = Math.round(cur.y);
        const dotSize = dotCount % 2 === 0 ? 3 : 2;

        ctx.globalAlpha = fade * 0.9;
        ctx.fillStyle = '#2a1b2e';
        ctx.fillRect(px - 1, py - 1, dotSize + 1, dotSize + 1);

        ctx.fillStyle = dotCount % 2 === 0 ? '#f5b971' : '#fff3d6';
        ctx.fillRect(px - 1, py - 1, dotSize, dotSize);
      }
      prev = cur;
    }

    // 1st-impact marker & reflection hint
    if (aim.impactPoint) {
      const ix = Math.round(aim.impactPoint.x);
      const iy = Math.round(aim.impactPoint.y);
      const hitColor = aim.firstHitKind === 'marble' ? '#38b764' : '#f5b971';
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 9);

      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = '#2a1b2e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ix, iy, 6 + pulse * 1.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = hitColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ix, iy, 6 + pulse * 1.5, 0, Math.PI * 2);
      ctx.stroke();

      if (aim.impactNormal) {
        const vx = aim.velocity.x;
        const vy = aim.velocity.y;
        const vLen = Math.hypot(vx, vy);
        const nx = aim.impactNormal.x;
        const ny = aim.impactNormal.y;

        if (vLen > 0.01) {
          const dx = vx / vLen;
          const dy = vy / vLen;
          const dotVN = dx * nx + dy * ny;
          const rx = dx - 2 * dotVN * nx;
          const ry = dy - 2 * dotVN * ny;

          // Reflection dotted hint vector
          for (let step = 1; step <= 4; step++) {
            const dist = step * 9;
            const hx = Math.round(ix + rx * dist);
            const hy = Math.round(iy + ry * dist);
            ctx.globalAlpha = 0.9 - step * 0.16;
            ctx.fillStyle = '#2a1b2e';
            ctx.fillRect(hx - 1, hy - 1, 3, 3);
            ctx.fillStyle = hitColor;
            ctx.fillRect(hx - 1, hy - 1, 2, 2);
          }

          // For marble impacts, show subtle target push direction (-normal)
          if (aim.firstHitKind === 'marble') {
            ctx.globalAlpha = 0.72;
            ctx.strokeStyle = '#ffd966';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(ix, iy);
            ctx.lineTo(Math.round(ix - nx * 22), Math.round(iy - ny * 22));
            ctx.stroke();
          }
        }
      }
    }

    ctx.restore();
  }

  private drawSlingshotPull(
    ctx: DrawCtx,
    striker: MarbleBody,
    aim: AimState,
  ): void {
    const sx = striker.pos.x;
    const sy = striker.pos.y;
    const cancelRadius = striker.radius + 6;

    ctx.save();

    // Cancel ring around striker
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = aim.isCancelled ? '#ff5a5f' : 'rgba(255, 243, 214, 0.6)';
    ctx.beginPath();
    ctx.arc(Math.round(sx), Math.round(sy), cancelRadius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    if (aim.isCancelled) {
      // Crisp coral X cue inside cancel ring
      ctx.strokeStyle = '#ff5a5f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(Math.round(sx - 5), Math.round(sy - 5));
      ctx.lineTo(Math.round(sx + 5), Math.round(sy + 5));
      ctx.moveTo(Math.round(sx + 5), Math.round(sy - 5));
      ctx.lineTo(Math.round(sx - 5), Math.round(sy + 5));
      ctx.stroke();
      ctx.restore();
      return;
    }

    const dirX = Math.cos(aim.launchAngle);
    const dirY = Math.sin(aim.launchAngle);
    const perpX = -dirY;
    const perpY = dirX;

    const pullLen = 14 + clamp(aim.power, 0, 1) * 62;
    const tailX = sx - dirX * pullLen;
    const tailY = sy - dirY * pullLen;

    const bandColor =
      aim.power > 0.8 ? '#ff6f47' : aim.power > 0.45 ? '#f5b971' : '#fff3d6';

    // Twin slingshot elastic tension bands from striker flanks to pull tail
    const flankOffset = striker.radius * 0.85;
    ctx.strokeStyle = '#2a1b2e';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(sx + perpX * flankOffset, sy + perpY * flankOffset);
    ctx.lineTo(tailX, tailY);
    ctx.lineTo(sx - perpX * flankOffset, sy - perpY * flankOffset);
    ctx.stroke();

    ctx.strokeStyle = bandColor;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(sx + perpX * flankOffset, sy + perpY * flankOffset);
    ctx.lineTo(tailX, tailY);
    ctx.lineTo(sx - perpX * flankOffset, sy - perpY * flankOffset);
    ctx.stroke();

    // Pull tail puck
    ctx.fillStyle = '#2a1b2e';
    ctx.beginPath();
    ctx.arc(Math.round(tailX), Math.round(tailY), 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = bandColor;
    ctx.beginPath();
    ctx.arc(Math.round(tailX), Math.round(tailY), 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawAiTelegraph(
    ctx: DrawCtx,
    telegraph: { from: Vec2; to: Vec2; progress: number },
    elapsedSec: number,
  ): void {
    const { from, to, progress } = telegraph;
    const clampedProg = clamp(progress, 0, 1);

    ctx.save();

    // Animated marching-ants telegraph sightline
    ctx.strokeStyle = '#2a1b2e';
    ctx.lineWidth = 3.5;
    ctx.setLineDash([6, 5]);
    ctx.lineDashOffset = -elapsedSec * 36;
    ctx.beginPath();
    ctx.moveTo(Math.round(from.x), Math.round(from.y));
    ctx.lineTo(Math.round(to.x), Math.round(to.y));
    ctx.stroke();

    ctx.strokeStyle = clampedProg > 0.72 ? '#ff5a5f' : '#f5b971';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(Math.round(from.x), Math.round(from.y));
    ctx.lineTo(Math.round(to.x), Math.round(to.y));
    ctx.stroke();
    ctx.setLineDash([]);

    // Narrowing lock-on target reticle at `to`
    const reticleR = Math.round(22 - clampedProg * 14);
    ctx.strokeStyle = '#ff5a5f';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(Math.round(to.x), Math.round(to.y), reticleR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(Math.round(to.x) - 1, Math.round(to.y) - 1, 3, 3);

    ctx.restore();
  }

  private drawMangoCanopyShadow(
    ctx: DrawCtx,
    style: CourtyardStyle,
    elapsedSec: number,
  ): void {
    const baseAlpha = style === 'mango-shade' ? 0.16 : 0.10;
    ctx.save();
    ctx.fillStyle = '#1b1024';
    ctx.globalAlpha = baseAlpha;

    for (let i = 0; i < MANGO_LEAF_CLUSTERS.length; i++) {
      const leaf = MANGO_LEAF_CLUSTERS[i];
      const swayX = Math.sin(elapsedSec * 1.1 + leaf.phase) * 4.5;
      const swayY = Math.cos(elapsedSec * 0.85 + leaf.phase * 1.3) * 2.5;
      const swayAng = leaf.angle + Math.sin(elapsedSec * 0.95 + leaf.phase) * 0.08;

      ctx.save();
      ctx.translate(leaf.x + swayX, leaf.y + swayY);
      ctx.rotate(swayAng);
      ctx.beginPath();
      ctx.ellipse(0, 0, leaf.rx, leaf.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  private drawTutorialGhostHand(
    ctx: DrawCtx,
    strikerPos: Vec2,
    targetCenter: Vec2,
    elapsedSec: number,
  ): void {
    // 2.2s zero-text drag-back & release loop
    const cycle = (elapsedSec % 2.2) / 2.2;
    const dx = targetCenter.x - strikerPos.x;
    const dy = targetCenter.y - strikerPos.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    const ux = dx / len;
    const uy = dy / len;

    let pullFrac = 0;
    let alpha = 0.85;
    if (cycle < 0.15) {
      alpha = (cycle / 0.15) * 0.85;
      pullFrac = 0;
    } else if (cycle < 0.62) {
      const t = (cycle - 0.15) / 0.47;
      // Ease out pullback opposite to target direction
      pullFrac = 1 - (1 - t) * (1 - t);
    } else if (cycle < 0.78) {
      pullFrac = 1;
    } else {
      const t = (cycle - 0.78) / 0.22;
      pullFrac = 1 - t * 0.4;
      alpha = (1 - t) * 0.85;
    }

    const pullDist = pullFrac * 46;
    const handX = Math.round(strikerPos.x - ux * pullDist);
    const handY = Math.round(strikerPos.y - uy * pullDist);

    ctx.save();
    ctx.globalAlpha = alpha;

    // Ghost aim dots toward target during pull phase
    if (pullFrac > 0.15) {
      for (let step = 1; step <= 5; step++) {
        const d = step * 14 * pullFrac;
        const px = Math.round(strikerPos.x + ux * d);
        const py = Math.round(strikerPos.y + uy * d);
        ctx.fillStyle = '#fff3d6';
        ctx.fillRect(px - 1, py - 1, 2, 2);
      }

      // Faint ghost pullback elastic line
      ctx.strokeStyle = 'rgba(255, 243, 214, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.round(strikerPos.x), Math.round(strikerPos.y));
      ctx.lineTo(handX, handY);
      ctx.stroke();
    }

    // Crisp zero-text 16-bit pixel pointing hand sprite (2px pixel grid)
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
    const ox = handX - 4;
    const oy = handY - 2;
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

  private drawSuddenDeathRingGlow(
    ctx: DrawCtx,
    zones: BoardZones,
    elapsedSec: number,
  ): void {
    const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 5.2);
    const { center, radius } = zones.targetRing;
    ctx.save();
    ctx.strokeStyle = `rgba(255, 217, 102, ${0.22 + pulse * 0.3})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(center.x, center.y, radius + 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawSuddenDeathVignette(ctx: DrawCtx, elapsedSec: number): void {
    const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 5.2);
    const alpha = 0.16 + pulse * 0.18;

    ctx.save();

    // Pulsing golden perimeter edge glow
    const topG = ctx.createLinearGradient(0, 0, 0, 36);
    topG.addColorStop(0, `rgba(245, 185, 113, ${alpha})`);
    topG.addColorStop(1, 'rgba(245, 185, 113, 0)');
    ctx.fillStyle = topG;
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, 36);

    const botG = ctx.createLinearGradient(0, VIRTUAL_HEIGHT - 36, 0, VIRTUAL_HEIGHT);
    botG.addColorStop(0, 'rgba(245, 185, 113, 0)');
    botG.addColorStop(1, `rgba(245, 185, 113, ${alpha})`);
    ctx.fillStyle = botG;
    ctx.fillRect(0, VIRTUAL_HEIGHT - 36, VIRTUAL_WIDTH, 36);

    const leftG = ctx.createLinearGradient(0, 0, 26, 0);
    leftG.addColorStop(0, `rgba(245, 185, 113, ${alpha * 0.9})`);
    leftG.addColorStop(1, 'rgba(245, 185, 113, 0)');
    ctx.fillStyle = leftG;
    ctx.fillRect(0, 0, 26, VIRTUAL_HEIGHT);

    const rightG = ctx.createLinearGradient(VIRTUAL_WIDTH - 26, 0, VIRTUAL_WIDTH, 0);
    rightG.addColorStop(0, 'rgba(245, 185, 113, 0)');
    rightG.addColorStop(1, `rgba(245, 185, 113, ${alpha * 0.9})`);
    ctx.fillStyle = rightG;
    ctx.fillRect(VIRTUAL_WIDTH - 26, 0, 26, VIRTUAL_HEIGHT);

    // Crisp pulsing golden arcade frame & corner brackets
    ctx.strokeStyle = `rgba(255, 217, 102, ${0.42 + pulse * 0.45})`;
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, VIRTUAL_WIDTH - 4, VIRTUAL_HEIGHT - 4);

    ctx.fillStyle = `rgba(255, 243, 214, ${0.55 + pulse * 0.4})`;
    const b = 12;
    ctx.fillRect(2, 2, b, 3);
    ctx.fillRect(2, 2, 3, b);
    ctx.fillRect(VIRTUAL_WIDTH - 2 - b, 2, b, 3);
    ctx.fillRect(VIRTUAL_WIDTH - 5, 2, 3, b);
    ctx.fillRect(2, VIRTUAL_HEIGHT - 5, b, 3);
    ctx.fillRect(2, VIRTUAL_HEIGHT - 2 - b, 3, b);
    ctx.fillRect(VIRTUAL_WIDTH - 2 - b, VIRTUAL_HEIGHT - 5, b, 3);
    ctx.fillRect(VIRTUAL_WIDTH - 5, VIRTUAL_HEIGHT - 2 - b, 3, b);

    ctx.restore();
  }
}
