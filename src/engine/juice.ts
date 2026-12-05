import { VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './types';
import type { Vec2 } from './types';

export interface JuiceStepResult {
  simDt: number;
  shakeOffset: Vec2;
  isFrozen: boolean;
  timeScale: number;
}

interface Particle {
  kind: 'chalk' | 'spark' | 'ring';
  x: number;
  y: number;
  vx: number;
  vy: number;
  drag: number;
  size: number;
  color: string;
  age: number;
  life: number;
}

interface FloatingPopup {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  age: number;
  life: number;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export class JuiceManager {
  private particles: Particle[] = [];
  private popups: FloatingPopup[] = [];

  private shakeIntensity = 0;
  private shakeDir: Vec2 = { x: 1, y: 0 };
  private hasShakeDir = false;
  private shakePhase = 0;

  private hitStopMs = 0;
  private slowMoScale = 1;
  private slowMoMs = 0;
  private slowMoTotalMs = 0;

  private rngState = 0x51a7c3;

  public triggerShake(intensity: number, dir?: Vec2): void {
    const safeIntensity = clamp(Number.isFinite(intensity) ? intensity : 0, 0, 20);
    if (safeIntensity <= 0) return;

    this.shakeIntensity = clamp(
      Math.max(this.shakeIntensity, safeIntensity) +
        Math.min(this.shakeIntensity, safeIntensity) * 0.25,
      0,
      20,
    );

    if (dir) {
      const dLen = Math.hypot(dir.x, dir.y);
      if (dLen > 0.001) {
        this.shakeDir = { x: dir.x / dLen, y: dir.y / dLen };
        this.hasShakeDir = true;
      } else {
        this.hasShakeDir = false;
      }
    } else {
      this.hasShakeDir = false;
    }

    this.shakePhase = 0;
  }

  public triggerHitStop(ms: number): void {
    const safeMs = clamp(Number.isFinite(ms) ? ms : 0, 0, 250);
    if (safeMs > this.hitStopMs) {
      this.hitStopMs = safeMs;
    }
  }

  public triggerSlowMo(scale: number, durationMs: number): void {
    const safeScale = clamp(Number.isFinite(scale) ? scale : 1, 0.08, 1);
    const safeDuration = clamp(Number.isFinite(durationMs) ? durationMs : 0, 0, 3000);
    if (safeDuration <= 0) return;

    this.slowMoScale = safeScale;
    this.slowMoMs = Math.max(this.slowMoMs, safeDuration);
    this.slowMoTotalMs = Math.max(this.slowMoTotalMs, safeDuration);
  }

  public spawnChalkBurst(pos: Vec2, count = 12, color = '#fff3d6'): void {
    const safeCount = clamp(Math.floor(count), 1, 32);

    // Subtle puff ring
    this.pushParticle({
      kind: 'ring',
      x: pos.x,
      y: pos.y,
      vx: 0,
      vy: 0,
      drag: 0,
      size: 15,
      color,
      age: 0,
      life: 0.24,
    });

    for (let i = 0; i < safeCount; i++) {
      const angle = (Math.PI * 2 * i) / safeCount + (this.nextRand() - 0.5) * 0.65;
      const speed = 26 + this.nextRand() * 82;
      this.pushParticle({
        kind: 'chalk',
        x: pos.x + (this.nextRand() - 0.5) * 5,
        y: pos.y + (this.nextRand() - 0.5) * 5,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 8,
        drag: 5.2,
        size: 1.5 + this.nextRand() * 2.0,
        color,
        age: 0,
        life: 0.26 + this.nextRand() * 0.26,
      });
    }
  }

  public spawnSparkBurst(pos: Vec2, color = '#ffd966', count = 14): void {
    const safeCount = clamp(Math.floor(count), 1, 36);

    // Crisp impact shockwave ring
    this.pushParticle({
      kind: 'ring',
      x: pos.x,
      y: pos.y,
      vx: 0,
      vy: 0,
      drag: 0,
      size: 19,
      color,
      age: 0,
      life: 0.2,
    });

    for (let i = 0; i < safeCount; i++) {
      const angle = (Math.PI * 2 * i) / safeCount + (this.nextRand() - 0.5) * 0.45;
      const speed = 78 + this.nextRand() * 155;
      this.pushParticle({
        kind: 'spark',
        x: pos.x,
        y: pos.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        drag: 6.8,
        size: 1.5 + this.nextRand() * 1.5,
        color: i % 4 === 0 ? '#ffffff' : color,
        age: 0,
        life: 0.18 + this.nextRand() * 0.2,
      });
    }
  }

  public spawnPopup(pos: Vec2, text: string, color = '#ffd966'): void {
    if (!text) return;

    let x = clamp(pos.x, 42, VIRTUAL_WIDTH - 42);
    let y = clamp(pos.y - 12, 62, VIRTUAL_HEIGHT - 64);

    // Stagger vertically if another fresh popup is nearby
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const existing = this.popups[i];
      if (
        existing.age < 0.35 &&
        Math.abs(existing.x - x) < 46 &&
        Math.abs(existing.y - y) < 15
      ) {
        y = Math.max(58, existing.y - 14);
      }
    }

    if (this.popups.length >= 12) {
      this.popups.shift();
    }

    this.popups.push({
      x,
      y,
      vy: -34,
      text,
      color,
      age: 0,
      life: 0.92,
    });
  }

  public update(realDtMs: number): JuiceStepResult {
    const dtMs = clamp(Number.isFinite(realDtMs) ? realDtMs : 0, 0, 100);
    const dtSec = dtMs / 1000;

    const isFrozen = this.hitStopMs > 0;
    let timeScale = 1;
    let simDt = 0;

    if (isFrozen) {
      this.hitStopMs = Math.max(0, this.hitStopMs - dtMs);
      timeScale = this.slowMoMs > 0 ? this.slowMoScale : 1;
      simDt = 0;
    } else {
      if (this.slowMoMs > 0) {
        const rampWindow = Math.min(120, Math.max(1, this.slowMoTotalMs * 0.35));
        const blend =
          this.slowMoMs < rampWindow
            ? clamp(1 - this.slowMoMs / rampWindow, 0, 1)
            : 0;
        timeScale = lerp(this.slowMoScale, 1, blend);
        this.slowMoMs = Math.max(0, this.slowMoMs - dtMs);
        if (this.slowMoMs <= 0) {
          this.slowMoScale = 1;
          this.slowMoTotalMs = 0;
        }
      }
      simDt = dtSec * timeScale;
    }

    // Update particles & popups (keep subtle motion during hitstop)
    const fxDt = isFrozen ? dtSec * 0.35 : dtSec * lerp(0.55, 1.0, timeScale);
    this.updateParticles(fxDt);
    this.updatePopups(fxDt);

    // Update camera shake
    let shakeOffset: Vec2 = { x: 0, y: 0 };
    if (this.shakeIntensity > 0.15) {
      this.shakePhase += dtSec * 58;
      const mag = this.shakeIntensity;
      const waveA = Math.cos(this.shakePhase);
      const waveB = Math.sin(this.shakePhase * 1.47 + 0.7);

      if (this.hasShakeDir) {
        const perpX = -this.shakeDir.y;
        const perpY = this.shakeDir.x;
        const rawX = this.shakeDir.x * waveA * mag + perpX * waveB * mag * 0.45;
        const rawY = this.shakeDir.y * waveA * mag + perpY * waveB * mag * 0.45;
        shakeOffset = { x: Math.round(rawX) || 0, y: Math.round(rawY) || 0 };
      } else {
        shakeOffset = {
          x: Math.round(waveA * mag) || 0,
          y: Math.round(waveB * mag) || 0,
        };
      }

      const decayRate = isFrozen ? 6 : 15;
      this.shakeIntensity *= Math.exp(-decayRate * dtSec);
      if (this.shakeIntensity < 0.15) {
        this.shakeIntensity = 0;
      }
    }

    return {
      simDt,
      shakeOffset,
      isFrozen,
      timeScale,
    };
  }

  public renderParticlesAndPopups(ctx: CanvasRenderingContext2D): void {
    if (this.particles.length === 0 && this.popups.length === 0) {
      return;
    }

    ctx.save();

    // Render rings, chalk dust, and spark streaks
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      const t = clamp(p.age / p.life, 0, 1);
      const alpha = 1 - t;

      if (p.kind === 'ring') {
        const r = lerp(4, p.size, 1 - (1 - t) * (1 - t));
        ctx.globalAlpha = alpha * 0.75;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = t < 0.5 ? 2 : 1;
        ctx.beginPath();
        ctx.arc(Math.round(p.x), Math.round(p.y), Math.round(r), 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'chalk') {
        const pxSize = Math.max(1, Math.round(p.size * (1 - t * 0.35)));
        ctx.globalAlpha = alpha * 0.85;
        ctx.fillStyle = p.color;
        ctx.fillRect(
          Math.round(p.x - pxSize * 0.5),
          Math.round(p.y - pxSize * 0.5),
          pxSize,
          pxSize,
        );
      } else {
        // Spark streak + crisp pixel head
        const speed = Math.hypot(p.vx, p.vy);
        const tailScale = clamp(speed / 240, 0.25, 1) * 5.5;
        const inv = speed > 0.01 ? 1 / speed : 0;
        const tx = p.x - p.vx * inv * tailScale;
        const ty = p.y - p.vy * inv * tailScale;

        ctx.globalAlpha = alpha;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1, Math.round(p.size * 0.75));
        ctx.beginPath();
        ctx.moveTo(Math.round(tx), Math.round(ty));
        ctx.lineTo(Math.round(p.x), Math.round(p.y));
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(p.x) - 1, Math.round(p.y) - 1, 2, 2);
      }
    }

    // Render crisp retro arcade floating popups
    if (this.popups.length > 0) {
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let i = 0; i < this.popups.length; i++) {
        const pop = this.popups[i];
        const t = clamp(pop.age / pop.life, 0, 1);
        const alpha = t < 0.65 ? 1 : clamp((1 - t) / 0.35, 0, 1);

        // Quick punch-in scale over first 100ms
        const popIn = pop.age < 0.11 ? lerp(1.32, 1.0, pop.age / 0.11) : 1.0;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(Math.round(pop.x), Math.round(pop.y));
        if (popIn !== 1) {
          ctx.scale(popIn, popIn);
        }

        // 4-way crisp pixel outline + drop shadow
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
    }

    ctx.restore();
  }

  public reset(): void {
    this.particles.length = 0;
    this.popups.length = 0;
    this.shakeIntensity = 0;
    this.hasShakeDir = false;
    this.shakePhase = 0;
    this.hitStopMs = 0;
    this.slowMoScale = 1;
    this.slowMoMs = 0;
    this.slowMoTotalMs = 0;
  }

  private updateParticles(dtSec: number): void {
    if (dtSec <= 0 || this.particles.length === 0) return;

    let writeIdx = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      p.age += dtSec;
      if (p.age >= p.life) continue;

      if (p.kind !== 'ring') {
        const damp = Math.exp(-p.drag * dtSec);
        p.vx *= damp;
        p.vy *= damp;
        if (p.kind === 'chalk') {
          p.vy -= 12 * dtSec; // gentle dusty updraft
        }
        p.x += p.vx * dtSec;
        p.y += p.vy * dtSec;
      }

      this.particles[writeIdx++] = p;
    }
    this.particles.length = writeIdx;
  }

  private updatePopups(dtSec: number): void {
    if (dtSec <= 0 || this.popups.length === 0) return;

    let writeIdx = 0;
    for (let i = 0; i < this.popups.length; i++) {
      const pop = this.popups[i];
      pop.age += dtSec;
      if (pop.age >= pop.life) continue;

      pop.y += pop.vy * dtSec;
      pop.vy *= Math.exp(-2.4 * dtSec);
      this.popups[writeIdx++] = pop;
    }
    this.popups.length = writeIdx;
  }

  private pushParticle(p: Particle): void {
    if (this.particles.length >= 180) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  private nextRand(): number {
    this.rngState ^= this.rngState << 13;
    this.rngState ^= this.rngState >>> 17;
    this.rngState ^= this.rngState << 5;
    return (this.rngState >>> 0) / 0xffffffff;
  }
}
