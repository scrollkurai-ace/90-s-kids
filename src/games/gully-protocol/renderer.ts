import type { JuiceManager } from '../../engine/juice';
import {
  GP_HEIGHT,
  GP_WIDTH,
  GROUND_Y,
  STAGE_DESCRIPTORS,
  type CounterOrb,
  type PingWave,
  type ProtocolState,
  type ScrollBot,
} from './types';

export interface ProtocolRenderParams {
  state: ProtocolState;
  juice: JuiceManager;
  shakeOffset: { x: number; y: number };
  elapsedSec: number;
}

const MARBLE_PALETTE = [
  { base: '#38bdf8', highlight: '#e0f2fe', swirl: '#0284c7' },
  { base: '#facc15', highlight: '#fef9c3', swirl: '#ca8a04' },
  { base: '#4ade80', highlight: '#dcfce7', swirl: '#16a34a' },
  { base: '#fb923c', highlight: '#ffedd5', swirl: '#c2410c' },
  { base: '#f472b6', highlight: '#fce7f3', swirl: '#db2777' },
];

export class GullyProtocolRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.canvas.width = GP_WIDTH;
    this.canvas.height = GP_HEIGHT;
    this.ctx = this.canvas.getContext('2d');
    if (this.ctx) {
      this.ctx.imageSmoothingEnabled = false;
    }
  }

  public render(params: ProtocolRenderParams): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const { state, juice, shakeOffset, elapsedSec } = params;
    ctx.imageSmoothingEnabled = false;

    ctx.save();
    ctx.translate(Math.round(shakeOffset.x), Math.round(shakeOffset.y));

    this.drawSkyAndParallax(ctx, state, elapsedSec);
    this.drawStreetAndChalk(ctx, state, elapsedSec);
    this.drawPlatforms(ctx, state);
    this.drawCheckpointBell(ctx, state, elapsedSec);
    this.drawPickups(ctx, state, elapsedSec);
    this.drawScrollBots(ctx, state, elapsedSec);

    if (state.stage === 3) {
      this.drawBossAndProjectiles(ctx, state, elapsedSec);
    }

    this.drawPlayer(ctx, state, elapsedSec);
    juice.renderParticlesAndPopups(ctx);
    this.drawWorldPopups(ctx, state);

    if (state.stage === 1 && state.hintTimer > 0 && state.phase === 'playing') {
      this.drawZeroTextControlHint(ctx, state.hintTimer, elapsedSec);
    }

    if (state.stageBannerTimer > 0 && state.phase === 'playing') {
      this.drawStageBanner(ctx, state);
    }

    if (state.tvStaticTimer > 0) {
      this.drawTvStaticFlash(ctx, state.tvStaticTimer, elapsedSec);
    }

    ctx.restore();
  }

  private drawSkyAndParallax(
    ctx: CanvasRenderingContext2D,
    state: ProtocolState,
    elapsedSec: number,
  ): void {
    const { stage, scrollX } = state;

    if (stage === 1) {
      // 4:30 PM Warm Terracotta Back Lane
      const grad = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
      grad.addColorStop(0, '#431922');
      grad.addColorStop(0.38, '#9c3f26');
      grad.addColorStop(0.75, '#e07a38');
      grad.addColorStop(1, '#fcd34d');
      ctx.fillStyle = grad;
      ctx.fillRect(-16, -16, GP_WIDTH + 32, GROUND_Y + 16);

      // Afternoon Sun
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(510, 88, 30, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(254, 240, 138, 0.22)';
      ctx.beginPath();
      ctx.arc(510, 88, 46, 0, Math.PI * 2);
      ctx.fill();

      this.drawRooftopYagiLayer(ctx, scrollX * 0.2, '#5c241b', '#7c2d12');
      this.drawTerracottaCompoundLayer(ctx, scrollX * 0.48);
      return;
    }

    if (stage === 2) {
      // 5:30 PM Golden Sunset Bazaar Street
      const grad = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
      grad.addColorStop(0, '#32102c');
      grad.addColorStop(0.4, '#88291e');
      grad.addColorStop(0.78, '#ea580c');
      grad.addColorStop(1, '#facc15');
      ctx.fillStyle = grad;
      ctx.fillRect(-16, -16, GP_WIDTH + 32, GROUND_Y + 16);

      // Low Sunset Disc
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.arc(465, 132, 34, 0, Math.PI * 2);
      ctx.fill();

      this.drawRooftopYagiLayer(ctx, scrollX * 0.22, '#3b1525', '#581c2e');
      this.drawSwayingKites(ctx, scrollX * 0.14, elapsedSec);
      this.drawChaiStallLayer(ctx, scrollX * 0.5, elapsedSec);
      return;
    }

    // Stage 3: 6:15 PM Deep #121214 Twilight & #facc15 Sodium Streetlamps
    const grad = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    grad.addColorStop(0, '#0c0c0f');
    grad.addColorStop(0.55, '#121214');
    grad.addColorStop(1, '#221c18');
    ctx.fillStyle = grad;
    ctx.fillRect(-16, -16, GP_WIDTH + 32, GROUND_Y + 16);

    // Crisp pixel stars + evening fireflies
    for (let i = 0; i < 24; i++) {
      const sx = ((i * 89 + 37 - scrollX * 0.04) % GP_WIDTH + GP_WIDTH) % GP_WIDTH;
      const sy = 20 + ((i * 47) % 118);
      const blink = Math.sin(elapsedSec * 2.8 + i) > 0.2 ? 0.85 : 0.35;
      ctx.fillStyle = `rgba(250, 204, 21, ${blink})`;
      ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
    }

    this.drawRooftopYagiLayer(ctx, scrollX * 0.22, '#18181b', '#232329');
    this.drawSodiumStreetlamps(ctx, scrollX * 0.72, elapsedSec);
  }

  private drawRooftopYagiLayer(
    ctx: CanvasRenderingContext2D,
    offset: number,
    buildingColor: string,
    antennaColor: string,
  ): void {
    const tileW = 320;
    const startIdx = Math.floor(offset / tileW) - 1;
    const heights = [96, 132, 86, 118];

    for (let tile = startIdx; tile < startIdx + 4; tile++) {
      const baseX = Math.round(tile * tileW - offset);
      for (let b = 0; b < 4; b++) {
        const bx = baseX + b * 80;
        const bh = heights[(b + Math.abs(tile)) % heights.length];
        const by = GROUND_Y - bh - 46;
        ctx.fillStyle = buildingColor;
        ctx.fillRect(bx, by, 76, bh + 46);

        // Rooftop water tank
        if (b % 2 === 0) {
          ctx.fillStyle = antennaColor;
          ctx.fillRect(bx + 10, by - 14, 16, 14);
          ctx.fillRect(bx + 8, by - 16, 20, 3);
        }

        // Yagi TV Antenna
        const ax = bx + 52;
        ctx.fillStyle = antennaColor;
        ctx.fillRect(ax, by - 26, 2, 26);
        ctx.fillRect(ax - 9, by - 23, 20, 2);
        ctx.fillRect(ax - 6, by - 17, 14, 2);
        ctx.fillRect(ax - 4, by - 11, 10, 2);
      }
    }
  }

  private drawTerracottaCompoundLayer(
    ctx: CanvasRenderingContext2D,
    offset: number,
  ): void {
    const segW = 240;
    const startIdx = Math.floor(offset / segW) - 1;
    for (let s = startIdx; s < startIdx + 5; s++) {
      const wx = Math.round(s * segW - offset);
      // Compound wall
      ctx.fillStyle = '#8b3722';
      ctx.fillRect(wx, GROUND_Y - 58, segW - 6, 58);
      ctx.fillStyle = '#b44c2e';
      ctx.fillRect(wx, GROUND_Y - 62, segW - 6, 6);

      // Brick texture lines
      ctx.fillStyle = '#6f2918';
      for (let bx = 12; bx < segW - 20; bx += 36) {
        ctx.fillRect(wx + bx, GROUND_Y - 46, 14, 4);
        ctx.fillRect(wx + bx + 16, GROUND_Y - 30, 12, 4);
      }

      // Retro painted poster / chalk wall stencil
      if (Math.abs(s) % 2 === 0) {
        ctx.fillStyle = '#fef3c7';
        ctx.fillRect(wx + 56, GROUND_Y - 46, 46, 24);
        ctx.fillStyle = '#ea580c';
        ctx.fillRect(wx + 60, GROUND_Y - 42, 38, 6);
        ctx.fillStyle = '#18181b';
        ctx.fillRect(wx + 60, GROUND_Y - 32, 26, 4);
      }
    }
  }

  private drawSwayingKites(
    ctx: CanvasRenderingContext2D,
    offset: number,
    elapsedSec: number,
  ): void {
    const kiteColors = ['#facc15', '#38bdf8', '#f43f5e', '#4ade80'];
    const span = 220;
    const startIdx = Math.floor(offset / span) - 1;

    for (let i = startIdx; i < startIdx + 5; i++) {
      const kx = Math.round(i * span + 95 - offset + Math.sin(elapsedSec * 1.9 + i) * 14);
      const ky = Math.round(62 + (Math.abs(i) % 3) * 26 + Math.cos(elapsedSec * 2.3 + i) * 7);
      const color = kiteColors[Math.abs(i) % kiteColors.length];

      // Kite thread
      ctx.strokeStyle = 'rgba(255, 243, 214, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(kx, ky + 8);
      ctx.lineTo(kx - 28, ky + 66);
      ctx.stroke();

      // Diamond body
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(kx, ky - 11);
      ctx.lineTo(kx + 10, ky);
      ctx.lineTo(kx, ky + 11);
      ctx.lineTo(kx - 10, ky);
      ctx.closePath();
      ctx.fill();

      // Cross spars
      ctx.fillStyle = '#18181b';
      ctx.fillRect(kx - 9, ky, 18, 1);
      ctx.fillRect(kx, ky - 10, 1, 20);

      // Tail triangle
      ctx.fillStyle = '#fff3d6';
      ctx.fillRect(kx - 2, ky + 11, 4, 4);
    }
  }

  private drawChaiStallLayer(
    ctx: CanvasRenderingContext2D,
    offset: number,
    elapsedSec: number,
  ): void {
    const segW = 280;
    const startIdx = Math.floor(offset / segW) - 1;
    for (let s = startIdx; s < startIdx + 4; s++) {
      const sx = Math.round(s * segW - offset);

      // Shop wall
      ctx.fillStyle = '#4a1d19';
      ctx.fillRect(sx + 14, GROUND_Y - 78, 128, 78);
      ctx.fillStyle = '#271216';
      ctx.fillRect(sx + 26, GROUND_Y - 56, 104, 56);

      // Striped chai awning
      for (let k = 0; k < 8; k++) {
        ctx.fillStyle = k % 2 === 0 ? '#ea580c' : '#fef08a';
        ctx.fillRect(sx + 10 + k * 17, GROUND_Y - 82, 17, 14);
      }

      // Warm hanging bulb
      const bulbGlow = 0.55 + 0.25 * Math.sin(elapsedSec * 5 + s);
      ctx.fillStyle = `rgba(250, 204, 21, ${bulbGlow})`;
      ctx.beginPath();
      ctx.arc(sx + 78, GROUND_Y - 52, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef9c3';
      ctx.fillRect(sx + 76, GROUND_Y - 56, 4, 5);

      // Steaming brass kettle on counter
      ctx.fillStyle = '#d97706';
      ctx.fillRect(sx + 38, GROUND_Y - 20, 44, 20);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(sx + 52, GROUND_Y - 30, 12, 10);
      const steamY = GROUND_Y - 36 - ((elapsedSec * 14 + Math.abs(s) * 9) % 12);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.fillRect(sx + 56, Math.round(steamY), 3, 4);
    }
  }

  private drawSodiumStreetlamps(
    ctx: CanvasRenderingContext2D,
    offset: number,
    elapsedSec: number,
  ): void {
    const spacing = 220;
    const startIdx = Math.floor(offset / spacing) - 1;

    for (let i = startIdx; i < startIdx + 5; i++) {
      const lx = Math.round(i * spacing + 90 - offset);
      // Pole
      ctx.fillStyle = '#27272a';
      ctx.fillRect(lx, GROUND_Y - 178, 5, 178);
      ctx.fillRect(lx, GROUND_Y - 178, 26, 4);
      ctx.fillRect(lx + 18, GROUND_Y - 174, 14, 6);

      // Warm sodium glow halo & light cone onto asphalt
      const pulse = 0.92 + 0.08 * Math.sin(elapsedSec * 4 + i);
      ctx.fillStyle = `rgba(250, 204, 21, ${0.14 * pulse})`;
      ctx.beginPath();
      ctx.moveTo(lx + 24, GROUND_Y - 168);
      ctx.lineTo(lx - 42, GROUND_Y);
      ctx.lineTo(lx + 86, GROUND_Y);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#facc15';
      ctx.fillRect(lx + 20, GROUND_Y - 168, 10, 4);
      ctx.fillStyle = `rgba(250, 204, 21, ${0.32 * pulse})`;
      ctx.beginPath();
      ctx.arc(lx + 25, GROUND_Y - 166, 18, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawStreetAndChalk(
    ctx: CanvasRenderingContext2D,
    state: ProtocolState,
    elapsedSec: number,
  ): void {
    const { stage, scrollX } = state;

    // Curb line
    ctx.fillStyle = stage === 3 ? '#27272a' : '#b45309';
    ctx.fillRect(-16, GROUND_Y - 4, GP_WIDTH + 32, 6);

    // Asphalt road
    ctx.fillStyle = stage === 3 ? '#18181b' : '#2e222f';
    ctx.fillRect(-16, GROUND_Y + 2, GP_WIDTH + 32, GP_HEIGHT - GROUND_Y + 16);

    // Scrolling dashed road chalk & hopscotch circles
    const chunk = 160;
    const startIdx = Math.floor(scrollX / chunk) - 1;
    for (let i = startIdx; i < startIdx + 6; i++) {
      const cx = Math.round(i * chunk - scrollX);
      ctx.fillStyle =
        stage === 3 ? 'rgba(250, 204, 21, 0.22)' : 'rgba(255, 243, 214, 0.28)';
      ctx.fillRect(cx + 16, GROUND_Y + 24, 34, 3);

      // Chalk Goli circle or hopscotch grid every 2nd tile
      if (Math.abs(i) % 2 === 0) {
        ctx.strokeStyle =
          stage === 3 ? 'rgba(250, 204, 21, 0.25)' : 'rgba(255, 243, 214, 0.35)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(cx + 104, GROUND_Y + 28, 22, 8, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(255, 243, 214, 0.28)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cx + 90, GROUND_Y + 14, 14, 14);
        ctx.strokeRect(cx + 104, GROUND_Y + 14, 14, 14);
        ctx.strokeRect(cx + 97, GROUND_Y + 28, 14, 14);
      }
    }

    // Street puddles
    for (let i = 0; i < state.puddles.length; i++) {
      const puddle = state.puddles[i];
      const px = Math.round(puddle.x - scrollX);
      if (px + puddle.width < -20 || px > GP_WIDTH + 20) continue;

      ctx.fillStyle = '#0ea5e9';
      ctx.beginPath();
      ctx.ellipse(
        px + puddle.width * 0.5,
        GROUND_Y + 5,
        puddle.width * 0.5,
        6,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();

      ctx.fillStyle = '#bae6fd';
      const ripple = Math.sin(elapsedSec * 7 + i) * 4;
      ctx.fillRect(
        Math.round(px + puddle.width * 0.3 + ripple),
        GROUND_Y + 3,
        Math.max(8, Math.round(puddle.width * 0.28)),
        2,
      );
    }
  }

  private drawPlatforms(
    ctx: CanvasRenderingContext2D,
    state: ProtocolState,
  ): void {
    for (let i = 0; i < state.platforms.length; i++) {
      const plat = state.platforms[i];
      const px = Math.round(plat.x - state.scrollX);
      if (px + plat.width < -20 || px > GP_WIDTH + 20) continue;

      if (plat.kind === 'scooter') {
        // 90s parked scooter silhouette + flat seat platform
        ctx.fillStyle = '#18181b';
        ctx.beginPath();
        ctx.arc(px + 18, GROUND_Y - 12, 12, 0, Math.PI * 2);
        ctx.arc(px + plat.width - 18, GROUND_Y - 12, 12, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(px + 12, plat.y + 8, plat.width - 24, 34);
        ctx.fillRect(px + plat.width - 24, plat.y - 16, 12, 26);

        // Flat seat top
        ctx.fillStyle = '#27272a';
        ctx.fillRect(px + 4, plat.y, plat.width - 12, 10);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(px + 6, plat.y, plat.width - 16, 3);
      } else if (plat.kind === 'chai-awning') {
        // Chai stall canopy ledge
        ctx.fillStyle = '#7c2d12';
        ctx.fillRect(px + 6, plat.y + plat.height, 4, GROUND_Y - (plat.y + plat.height));
        ctx.fillRect(
          px + plat.width - 10,
          plat.y + plat.height,
          4,
          GROUND_Y - (plat.y + plat.height),
        );
        for (let sx = 0; sx < plat.width; sx += 16) {
          ctx.fillStyle = (sx / 16) % 2 === 0 ? '#fb923c' : '#fef08a';
          ctx.fillRect(px + sx, plat.y, Math.min(16, plat.width - sx), plat.height);
        }
        ctx.fillStyle = '#18181b';
        ctx.fillRect(px, plat.y, plat.width, 2);
      } else {
        // Brick ledge
        ctx.fillStyle = '#9c3f26';
        ctx.fillRect(px, plat.y, plat.width, plat.height);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(px, plat.y, plat.width, 3);
        ctx.fillStyle = '#5c241b';
        for (let bx = 8; bx < plat.width - 12; bx += 22) {
          ctx.fillRect(px + bx, plat.y + 6, 10, 3);
        }
      }
    }
  }

  private drawCheckpointBell(
    ctx: CanvasRenderingContext2D,
    state: ProtocolState,
    elapsedSec: number,
  ): void {
    if (state.stage === 3) return;
    const bellX = Math.round(state.stageLength - state.scrollX + 90);
    if (bellX < -40 || bellX > GP_WIDTH + 60) return;

    // Post
    ctx.fillStyle = '#3f3f46';
    ctx.fillRect(bellX - 3, GROUND_Y - 82, 6, 82);
    ctx.fillRect(bellX - 18, GROUND_Y - 82, 36, 4);

    // Brass school/cycle bell
    const sway = Math.sin(elapsedSec * 5) * 2;
    ctx.fillStyle = '#facc15';
    ctx.fillRect(Math.round(bellX - 12 + sway), GROUND_Y - 76, 24, 18);
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(Math.round(bellX - 8 + sway), GROUND_Y - 74, 6, 12);
    ctx.fillStyle = '#ca8a04';
    ctx.fillRect(Math.round(bellX - 15 + sway), GROUND_Y - 60, 30, 4);
    ctx.fillStyle = '#fafafa';
    ctx.fillRect(Math.round(bellX - 2 + sway), GROUND_Y - 56, 4, 5);
  }

  private drawPickups(
    ctx: CanvasRenderingContext2D,
    state: ProtocolState,
    elapsedSec: number,
  ): void {
    // Glass Marbles
    for (let i = 0; i < state.marbles.length; i++) {
      const marble = state.marbles[i];
      if (marble.collected) continue;
      const mx = Math.round(marble.x - state.scrollX);
      if (mx < -20 || mx > GP_WIDTH + 20) continue;

      const my = Math.round(marble.y + Math.sin(elapsedSec * 5 + i) * 2);
      const pal = MARBLE_PALETTE[marble.colorIndex % MARBLE_PALETTE.length];

      ctx.fillStyle = '#121214';
      ctx.beginPath();
      ctx.arc(mx, my, 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = pal.base;
      ctx.beginPath();
      ctx.arc(mx, my, 5.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = pal.swirl;
      ctx.fillRect(mx - 2, my - 1, 5, 2);

      ctx.fillStyle = pal.highlight;
      ctx.fillRect(mx - 3, my - 3, 2, 2);
    }

    // ₹1 Orange Ice-Sticks ("Sugar Rush")
    for (let i = 0; i < state.iceSticks.length; i++) {
      const ice = state.iceSticks[i];
      if (ice.collected) continue;
      const ix = Math.round(ice.x - state.scrollX);
      if (ix < -30 || ix > GP_WIDTH + 30) continue;

      const iy = Math.round(ice.y + Math.sin(elapsedSec * 4.5 + i) * 4);
      const glow = 0.25 + 0.15 * Math.sin(elapsedSec * 8);

      ctx.fillStyle = `rgba(251, 146, 60, ${glow})`;
      ctx.beginPath();
      ctx.arc(ix, iy, 19, 0, Math.PI * 2);
      ctx.fill();

      // Wooden popsicle stick
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(ix - 2, iy + 8, 4, 11);

      // Orange ice body
      ctx.fillStyle = '#121214';
      ctx.fillRect(ix - 8, iy - 13, 16, 23);
      ctx.fillStyle = '#fb923c';
      ctx.fillRect(ix - 6, iy - 11, 12, 19);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(ix - 4, iy - 9, 4, 14);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ix - 5, iy - 10, 2, 5);
    }
  }

  private drawScrollBots(
    ctx: CanvasRenderingContext2D,
    state: ProtocolState,
    elapsedSec: number,
  ): void {
    for (let i = 0; i < state.bots.length; i++) {
      const bot = state.bots[i];
      if (bot.smashed) continue;
      const bx = Math.round(bot.x - state.scrollX);
      if (bx < -40 || bx > GP_WIDTH + 40) continue;
      const by = Math.round(bot.y);

      this.drawSingleScrollBot(ctx, bx, by, bot, elapsedSec);
    }
  }

  private drawSingleScrollBot(
    ctx: CanvasRenderingContext2D,
    bx: number,
    by: number,
    bot: ScrollBot,
    elapsedSec: number,
  ): void {
    // Antenna & flicker ping spark
    ctx.fillStyle = '#a1a1aa';
    ctx.fillRect(bx - 1, by - 22, 2, 8);
    ctx.fillStyle =
      Math.sin(elapsedSec * 12 + bot.bobPhase) > 0 ? '#f87171' : '#facc15';
    ctx.fillRect(bx - 3, by - 25, 6, 4);

    // Bot CRT / scroll chassis
    ctx.fillStyle = '#121214';
    ctx.fillRect(bx - 13, by - 14, 26, 24);
    ctx.fillStyle =
      bot.variant === 'spam'
        ? '#7f1d1d'
        : bot.variant === 'ping'
          ? '#312e81'
          : '#27272a';
    ctx.fillRect(bx - 11, by - 12, 22, 20);

    // Screen face
    ctx.fillStyle = '#09090b';
    ctx.fillRect(bx - 8, by - 9, 16, 12);

    // Angry glowing eyes
    ctx.fillStyle = bot.variant === 'ping' ? '#facc15' : '#f87171';
    ctx.fillRect(bx - 6, by - 5, 4, 4);
    ctx.fillRect(bx + 2, by - 5, 4, 4);

    // Grumpy eyebrows
    ctx.fillStyle = '#fafafa';
    ctx.fillRect(bx - 6, by - 7, 4, 1);
    ctx.fillRect(bx + 2, by - 7, 4, 1);

    // Hover thruster glow
    ctx.fillStyle = '#fb923c';
    ctx.fillRect(bx - 6, by + 10, 12, 3);
  }

  private drawBossAndProjectiles(
    ctx: CanvasRenderingContext2D,
    state: ProtocolState,
    elapsedSec: number,
  ): void {
    const boss = state.boss;
    if (!boss.active && state.scrollX < state.stageLength - 260) {
      return;
    }

    const bx = Math.round(boss.x);
    const by = Math.round(
      boss.y + (boss.defeated ? 24 : Math.sin(elapsedSec * 3.2) * 5),
    );
    const sway = boss.ringBellTimer > 0 ? Math.sin(elapsedSec * 34) * 5 : 0;

    // Power cord connecting Boss to curfew streetlamp pole
    ctx.strokeStyle = boss.defeated ? '#ef4444' : '#3f3f46';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx + 26, by + 14);
    if (boss.defeated) {
      ctx.lineTo(bx + 42, GROUND_Y - 12);
    } else {
      ctx.quadraticCurveTo(bx + 54, by + 40, GP_WIDTH - 12, GROUND_Y - 26);
    }
    ctx.stroke();

    // Boss Hit Flash aura
    if (boss.hitFlashTimer > 0) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.beginPath();
      ctx.arc(bx, by, 48, 0, Math.PI * 2);
      ctx.fill();
    }

    // Giant Notification Bell body
    const bellColor = boss.hitFlashTimer > 0 ? '#ffffff' : boss.defeated ? '#52525b' : '#facc15';
    const bellTrim = boss.hitFlashTimer > 0 ? '#fef08a' : boss.defeated ? '#3f3f46' : '#ca8a04';

    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate((sway * Math.PI) / 180);

    // Crown loop
    ctx.fillStyle = bellTrim;
    ctx.fillRect(-10, -44, 20, 10);
    // Dome
    ctx.fillStyle = '#121214';
    ctx.fillRect(-30, -34, 60, 56);
    ctx.fillStyle = bellColor;
    ctx.fillRect(-26, -30, 52, 48);
    // Flared rim
    ctx.fillStyle = bellTrim;
    ctx.fillRect(-34, 14, 68, 12);
    // Clapper ball
    ctx.fillStyle = boss.defeated ? '#3f3f46' : '#ef4444';
    ctx.fillRect(-8, 26, 16, 12);

    // Angry face
    ctx.fillStyle = '#121214';
    ctx.fillRect(-16, -12, 10, 9);
    ctx.fillRect(6, -12, 10, 9);
    ctx.fillStyle = boss.defeated ? '#71717a' : '#ef4444';
    ctx.fillRect(-13, -9, 5, 5);
    ctx.fillRect(9, -9, 5, 5);
    // Furrowed brow
    ctx.fillStyle = '#121214';
    ctx.fillRect(-18, -17, 14, 4);
    ctx.fillRect(4, -17, 14, 4);
    // Scowl mouth
    ctx.fillRect(-12, 4, 24, 5);

    // Red "99+" Notification Badge on top-right
    if (!boss.defeated) {
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(12, -46, 28, 18);
      ctx.strokeStyle = '#fafafa';
      ctx.lineWidth = 2;
      ctx.strokeRect(12, -46, 28, 18);
      ctx.fillStyle = '#fafafa';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('99+', 26, -37);
    }

    ctx.restore();

    // Boss HP Bar above Boss
    if (boss.active) {
      const remaining = Math.max(0, boss.maxHits - boss.hits);
      const barW = 76;
      const barX = bx - barW / 2;
      const barY = by - 64;
      ctx.fillStyle = '#121214';
      ctx.fillRect(barX - 2, barY - 2, barW + 4, 10);
      for (let seg = 0; seg < boss.maxHits; seg++) {
        ctx.fillStyle = seg < remaining ? '#ef4444' : '#27272a';
        ctx.fillRect(barX + seg * 15 + 1, barY, 13, 6);
      }
    }

    // Sweeping Red Ping-Waves
    for (let i = 0; i < state.pingWaves.length; i++) {
      this.drawPingWave(ctx, state.pingWaves[i], elapsedSec);
    }

    // Golden Counter-Orbs
    for (let i = 0; i < state.counterOrbs.length; i++) {
      this.drawCounterOrb(ctx, state.counterOrbs[i], elapsedSec);
    }
  }

  private drawPingWave(
    ctx: CanvasRenderingContext2D,
    wave: PingWave,
    elapsedSec: number,
  ): void {
    const wx = Math.round(wave.x);
    const wy = Math.round(wave.y);
    const pulse = 1 + 0.14 * Math.sin(elapsedSec * 20);

    ctx.fillStyle = 'rgba(239, 68, 68, 0.3)';
    ctx.beginPath();
    ctx.arc(wx, wy, Math.round(wave.radius * 1.45 * pulse), 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(wx, wy, wave.radius, Math.PI * 0.65, Math.PI * 1.35);
    ctx.stroke();

    ctx.fillStyle = '#fca5a5';
    ctx.fillRect(wx - 5, wy - 7, 6, 14);
  }

  private drawCounterOrb(
    ctx: CanvasRenderingContext2D,
    orb: CounterOrb,
    elapsedSec: number,
  ): void {
    const ox = Math.round(orb.x);
    const oy = Math.round(orb.y);
    const outerColor = orb.reflected
      ? 'rgba(56, 189, 248, 0.4)'
      : 'rgba(250, 204, 21, 0.36)';
    const coreColor = orb.reflected ? '#38bdf8' : '#facc15';

    ctx.fillStyle = outerColor;
    ctx.beginPath();
    ctx.arc(ox, oy, orb.radius + 7, 0, Math.PI * 2);
    ctx.fill();

    // Spinning pixel target ring to cue Danda Smash
    if (!orb.reflected) {
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2;
      const r = orb.radius + 4 + Math.sin(elapsedSec * 12) * 2;
      ctx.beginPath();
      ctx.arc(ox, oy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = '#121214';
    ctx.beginPath();
    ctx.arc(ox, oy, orb.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = coreColor;
    ctx.beginPath();
    ctx.arc(ox, oy, orb.radius - 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(ox - 4, oy - 4, 4, 4);
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    state: ProtocolState,
    elapsedSec: number,
  ): void {
    const p = state.player;
    // Blink during invulnerability frames
    if (p.invulnTimer > 0 && Math.floor(elapsedSec * 20) % 2 === 1) {
      return;
    }

    const px = Math.round(p.x);
    const py = Math.round(p.y);

    // Sugar Rush Golden-Orange Aura
    if (p.sugarRushTimer > 0) {
      const auraR = 26 + Math.sin(elapsedSec * 16) * 4;
      ctx.fillStyle = 'rgba(251, 146, 60, 0.34)';
      ctx.beginPath();
      ctx.arc(px, py - 18, auraR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py - 18, auraR - 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Ground shadow
    const distFromGround = Math.max(0, GROUND_Y - py);
    const shadowScale = Math.max(0.35, 1 - distFromGround / 160);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.beginPath();
    ctx.ellipse(px, GROUND_Y + 2, 12 * shadowScale, 4 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    const stepFrame = Math.floor(p.runCycle) % 4;
    const legAOffset = p.onGround ? (stepFrame === 0 ? -4 : stepFrame === 2 ? 4 : 0) : -3;
    const legBOffset = p.onGround ? (stepFrame === 0 ? 4 : stepFrame === 2 ? -4 : 0) : 3;
    const squashY = p.squashTimer > 0 ? 2 : 0;

    // Legs & white PT shoes
    ctx.fillStyle = '#92400e';
    ctx.fillRect(px - 6 + legAOffset, py - 10, 4, 7);
    ctx.fillRect(px + 2 + legBOffset, py - 10, 4, 7);
    ctx.fillStyle = '#fafafa';
    ctx.fillRect(px - 6 + legAOffset, py - 4, 6, 4);
    ctx.fillRect(px + 2 + legBOffset, py - 4, 6, 4);

    // Shorts
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(px - 7, py - 16 + squashY, 14, 7);

    // Striped 90s T-shirt
    ctx.fillStyle = p.sugarRushTimer > 0 ? '#fb923c' : '#facc15';
    ctx.fillRect(px - 8, py - 27 + squashY, 16, 12);
    ctx.fillStyle = '#ea580c';
    ctx.fillRect(px - 8, py - 23 + squashY, 16, 3);

    // Head
    ctx.fillStyle = '#b45309';
    ctx.fillRect(px - 6, py - 38 + squashY, 13, 11);
    // Hair
    ctx.fillStyle = '#121214';
    ctx.fillRect(px - 7, py - 41 + squashY, 14, 5);
    ctx.fillRect(px + 3, py - 43 + squashY, 4, 3);

    // Handkerchief Headband + fluttering tails
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(px - 7, py - 37 + squashY, 14, 3);
    const tailWag = Math.round(Math.sin(elapsedSec * 14) * 2);
    ctx.fillRect(px - 13, py - 37 + squashY + tailWag, 6, 2);
    ctx.fillRect(px - 12, py - 34 + squashY - tailWag, 5, 2);

    // Eye
    ctx.fillStyle = '#121214';
    ctx.fillRect(px + 3, py - 33 + squashY, 2, 3);

    // Wooden Danda Stick & Smash Arc Smear
    if (p.smashTimer > 0) {
      // Bold 16-bit Danda swing smear
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(px + 10, py - 22, 36, -Math.PI * 0.42, Math.PI * 0.28);
      ctx.stroke();

      ctx.strokeStyle = '#fff3d6';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(px + 10, py - 22, 42, -Math.PI * 0.38, Math.PI * 0.24);
      ctx.stroke();

      // Extended wooden Danda bat
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(px + 6, py - 24, 38, 5);
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(px + 34, py - 25, 10, 7);
    } else {
      // Danda held ready across shoulder/hand
      ctx.fillStyle = '#d97706';
      ctx.fillRect(px + 4, py - 24 + squashY, 18, 4);
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(px + 18, py - 25 + squashY, 5, 6);
    }
  }

  private drawWorldPopups(
    ctx: CanvasRenderingContext2D,
    state: ProtocolState,
  ): void {
    if (state.popups.length === 0) return;

    ctx.save();
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let i = 0; i < state.popups.length; i++) {
      const pop = state.popups[i];
      const t = pop.age / pop.life;
      ctx.globalAlpha = t < 0.65 ? 1 : Math.max(0, (1 - t) / 0.35);

      const x = Math.round(pop.x);
      const y = Math.round(pop.y);
      ctx.fillStyle = '#121214';
      ctx.fillText(pop.text, x - 1, y);
      ctx.fillText(pop.text, x + 1, y);
      ctx.fillText(pop.text, x, y - 1);
      ctx.fillText(pop.text, x, y + 1);

      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, x, y);
    }

    ctx.restore();
  }

  private drawZeroTextControlHint(
    ctx: CanvasRenderingContext2D,
    hintTimer: number,
    elapsedSec: number,
  ): void {
    const fade = Math.min(1, hintTimer / 0.6);
    const pulse = 0.72 + 0.28 * Math.sin(elapsedSec * 7);

    ctx.save();
    ctx.globalAlpha = fade * pulse;

    // Left icon: Jump arc + Up arrow (ZERO text)
    const lx = 58;
    const ly = 214;
    ctx.fillStyle = 'rgba(24, 24, 27, 0.84)';
    ctx.fillRect(lx - 24, ly - 24, 48, 48);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2;
    ctx.strokeRect(lx - 24, ly - 24, 48, 48);

    // Up arrow polygon
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(lx, ly - 15);
    ctx.lineTo(lx + 11, ly - 1);
    ctx.lineTo(lx + 4, ly - 1);
    ctx.lineTo(lx + 4, ly + 11);
    ctx.lineTo(lx - 4, ly + 11);
    ctx.lineTo(lx - 4, ly - 1);
    ctx.lineTo(lx - 11, ly - 1);
    ctx.closePath();
    ctx.fill();

    // Right icon: Danda Stick Smash swing + burst ring (ZERO text)
    const rx = GP_WIDTH - 58;
    const ry = 214;
    ctx.fillStyle = 'rgba(24, 24, 27, 0.84)';
    ctx.fillRect(rx - 24, ry - 24, 48, 48);
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 2;
    ctx.strokeRect(rx - 24, ry - 24, 48, 48);

    // Swing arc + bat glyph
    ctx.strokeStyle = '#fef08a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(rx - 4, ry + 4, 15, -Math.PI * 0.65, Math.PI * 0.15);
    ctx.stroke();

    ctx.fillStyle = '#fb923c';
    ctx.fillRect(rx - 10, ry - 2, 22, 5);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(rx + 10, ry - 6, 4, 4);
    ctx.fillRect(rx + 12, ry + 4, 4, 4);

    ctx.restore();
  }

  private drawStageBanner(
    ctx: CanvasRenderingContext2D,
    state: ProtocolState,
  ): void {
    const desc = STAGE_DESCRIPTORS[state.stage];
    const alpha = Math.min(1, state.stageBannerTimer / 0.45);

    ctx.save();
    ctx.globalAlpha = alpha;

    const bannerW = 360;
    const bannerX = Math.round((GP_WIDTH - bannerW) / 2);
    const bannerY = 44;

    ctx.fillStyle = 'rgba(18, 18, 20, 0.9)';
    ctx.fillRect(bannerX, bannerY, bannerW, 38);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2;
    ctx.strokeRect(bannerX, bannerY, bannerW, 38);

    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      `STAGE ${desc.stage} · ${desc.timeLabel} ${desc.title.toUpperCase()}`,
      GP_WIDTH / 2,
      bannerY + 13,
    );

    ctx.fillStyle = '#fafafa';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(`"${desc.episodeTitle}"`, GP_WIDTH / 2, bannerY + 27);

    ctx.restore();
  }

  private drawTvStaticFlash(
    ctx: CanvasRenderingContext2D,
    timer: number,
    elapsedSec: number,
  ): void {
    const alpha = Math.min(0.45, (timer / 0.3) * 0.45);
    ctx.save();
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
    const seed = Math.floor(elapsedSec * 60);
    for (let i = 0; i < 18; i++) {
      const sy = ((i * 23 + seed * 17) % GP_HEIGHT);
      const sx = ((i * 73 + seed * 41) % (GP_WIDTH - 90));
      const sw = 40 + ((i * 31) % 120);
      ctx.fillRect(sx, sy, sw, 2);
    }
    ctx.restore();
  }

  public destroy(): void {
    // No external DOM/resources allocated by renderer
  }
}
