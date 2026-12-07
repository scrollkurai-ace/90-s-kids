import { clamp } from './math';
import type { IAudioEngine, ObstacleKind } from './types';

type AudioContextCtor = new () => AudioContext;

function resolveAudioContextCtor(): AudioContextCtor | null {
  const scope = globalThis as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  if (typeof scope.AudioContext === 'function') {
    return scope.AudioContext;
  }
  if (typeof scope.webkitAudioContext === 'function') {
    return scope.webkitAudioContext;
  }
  return null;
}

export class AudioEngine implements IAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean;
  private unlocked = false;
  private variationStep = 0;
  private lastClackAtMs = -1000;
  private lastObstacleAtMs = -1000;
  private lastChalkAtMs = -1000;
  private lastSpinHumAtMs = -1000;
  private lastMetalClashAtMs = -1000;
  private lastWhooshAtMs = -1000;
  private lastJumpAtMs = -1000;
  private lastWhackAtMs = -1000;
  private lastStaticAtMs = -1000;
  private protocolThemeActive = false;
  private protocolThemeSugarRush = false;
  private protocolThemeTimer: number | null = null;
  private protocolThemeStep = 0;
  private eveningAmbienceEnabled = false;
  private eveningAmbiencePaused = false;
  private ambienceGain: GainNode | null = null;
  private breezeSrc: AudioBufferSourceNode | null = null;
  private breezeLfo: OscillatorNode | null = null;
  private cricketTimer: number | null = null;

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      if (!this.unlocked) {
        // Silent 1-sample unlock pulse for mobile browsers
        const buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.connect(ctx.destination);
        src.start(0);
        this.unlocked = true;
      }
    } catch {
      // Ignore audio unlock failures in restricted contexts
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(muted ? 0 : 0.85, now);
    }
    this.syncAmbience();
    this.syncProtocolThemeLoop();
  }

  public isEveningAmbienceOn(): boolean {
    return this.eveningAmbienceEnabled;
  }

  public toggleEveningAmbience(): boolean {
    this.eveningAmbienceEnabled = !this.eveningAmbienceEnabled;
    if (this.eveningAmbienceEnabled) {
      this.unlock();
    }
    this.syncAmbience();
    return this.eveningAmbienceEnabled;
  }

  public setEveningAmbiencePaused(paused: boolean): void {
    this.eveningAmbiencePaused = Boolean(paused);
    this.syncAmbience();
  }

  public stopEveningAmbience(): void {
    this.eveningAmbienceEnabled = false;
    this.syncAmbience();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public playMarbleClack(speed: number, mass = 1.0): void {
    if (this.muted) return;
    const nowMs = Date.now();
    if (nowMs - this.lastClackAtMs < 18) return;
    this.lastClackAtMs = nowMs;

    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const norm = clamp(speed / 650, 0.06, 1.0);
    if (norm <= 0.06 && speed < 14) return;

    const now = ctx.currentTime;
    const massPitch = clamp(1 / Math.pow(Math.max(0.5, mass), 0.16), 0.78, 1.12);
    const jitter = 1 + (((this.variationStep++ % 7) - 3) * 0.011);
    const pitch = massPitch * jitter;
    const gainLevel = 0.06 + 0.34 * Math.pow(norm, 0.85);

    // Primary glassy partial (~2150 Hz) + secondary glassy partial (~3420 Hz)
    this.scheduleTone(ctx, {
      type: 'sine',
      freqStart: 2150 * pitch,
      freqEnd: 2110 * pitch,
      gain: gainLevel * 0.62,
      startTime: now,
      duration: 0.068,
      attack: 0.001,
    });

    this.scheduleTone(ctx, {
      type: 'sine',
      freqStart: 3420 * pitch,
      freqEnd: 3360 * pitch,
      gain: gainLevel * 0.44,
      startTime: now,
      duration: 0.052,
      attack: 0.001,
    });

    // Subtle high glass ring overtone
    this.scheduleTone(ctx, {
      type: 'sine',
      freqStart: 4980 * pitch,
      freqEnd: 4860 * pitch,
      gain: gainLevel * 0.16,
      startTime: now,
      duration: 0.032,
      attack: 0.001,
    });

    // Tactile solid knock transient
    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 880 * pitch,
      freqEnd: 310 * pitch,
      gain: gainLevel * 0.32,
      startTime: now,
      duration: 0.016,
      attack: 0.001,
    });

    // Crisp transient click burst
    this.scheduleNoise(ctx, {
      filterType: 'bandpass',
      freqStart: 3600 * pitch,
      freqEnd: 2900 * pitch,
      q: 2.4,
      gain: gainLevel * 0.28,
      startTime: now,
      duration: 0.014,
      attack: 0.001,
    });
  }

  public playObstacleHit(kind: ObstacleKind, speed: number): void {
    if (this.muted) return;
    const nowMs = Date.now();
    if (nowMs - this.lastObstacleAtMs < 22) return;
    this.lastObstacleAtMs = nowMs;

    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const norm = clamp(speed / 620, 0.08, 1.0);
    if (speed < 14) return;

    const now = ctx.currentTime;
    const jitter = 1 + (((this.variationStep++ % 5) - 2) * 0.015);

    switch (kind) {
      case 'bottlecap': {
        const gain = 0.08 + 0.32 * norm;
        // Metallic crown bottle-cap ping
        this.scheduleTone(ctx, {
          type: 'sine',
          freqStart: 1520 * jitter,
          freqEnd: 1495 * jitter,
          gain: gain * 0.55,
          startTime: now,
          duration: 0.18,
          attack: 0.001,
        });
        this.scheduleTone(ctx, {
          type: 'triangle',
          freqStart: 2840 * jitter,
          freqEnd: 2780 * jitter,
          gain: gain * 0.34,
          startTime: now,
          duration: 0.14,
          attack: 0.001,
        });
        this.scheduleTone(ctx, {
          type: 'sine',
          freqStart: 4380 * jitter,
          freqEnd: 4290 * jitter,
          gain: gain * 0.2,
          startTime: now,
          duration: 0.09,
          attack: 0.001,
        });
        this.scheduleNoise(ctx, {
          filterType: 'highpass',
          freqStart: 3200,
          freqEnd: 3200,
          q: 1.4,
          gain: gain * 0.22,
          startTime: now,
          duration: 0.016,
          attack: 0.001,
        });
        break;
      }

      case 'pebble': {
        const gain = 0.07 + 0.26 * norm;
        this.scheduleTone(ctx, {
          type: 'triangle',
          freqStart: 640 * jitter,
          freqEnd: 290 * jitter,
          gain: gain * 0.52,
          startTime: now,
          duration: 0.042,
          attack: 0.001,
        });
        this.scheduleTone(ctx, {
          type: 'sine',
          freqStart: 1780 * jitter,
          freqEnd: 1320 * jitter,
          gain: gain * 0.24,
          startTime: now,
          duration: 0.026,
          attack: 0.001,
        });
        this.scheduleNoise(ctx, {
          filterType: 'bandpass',
          freqStart: 1850,
          freqEnd: 1100,
          q: 1.8,
          gain: gain * 0.26,
          startTime: now,
          duration: 0.026,
          attack: 0.001,
        });
        break;
      }

      case 'trench': {
        const gain = 0.05 + 0.18 * norm;
        this.scheduleTone(ctx, {
          type: 'sine',
          freqStart: 138 * jitter,
          freqEnd: 68 * jitter,
          gain: gain * 0.5,
          startTime: now,
          duration: 0.075,
          attack: 0.002,
        });
        this.scheduleNoise(ctx, {
          filterType: 'lowpass',
          freqStart: 750,
          freqEnd: 320,
          q: 1.0,
          gain: gain * 0.35,
          startTime: now,
          duration: 0.055,
          attack: 0.002,
        });
        break;
      }

      case 'curb': {
        const gain = 0.08 + 0.3 * norm;
        this.scheduleTone(ctx, {
          type: 'triangle',
          freqStart: 220 * jitter,
          freqEnd: 82 * jitter,
          gain: gain * 0.65,
          startTime: now,
          duration: 0.068,
          attack: 0.001,
        });
        this.scheduleNoise(ctx, {
          filterType: 'bandpass',
          freqStart: 1250,
          freqEnd: 780,
          q: 1.3,
          gain: gain * 0.3,
          startTime: now,
          duration: 0.036,
          attack: 0.001,
        });
        break;
      }

      case 'brick':
      case 'wall':
      default: {
        const gain = 0.09 + 0.34 * norm;
        // Terracotta brick / compound wall thud
        this.scheduleTone(ctx, {
          type: 'triangle',
          freqStart: 175 * jitter,
          freqEnd: 58 * jitter,
          gain: gain * 0.72,
          startTime: now,
          duration: 0.082,
          attack: 0.001,
        });
        this.scheduleTone(ctx, {
          type: 'sine',
          freqStart: 320 * jitter,
          freqEnd: 115 * jitter,
          gain: gain * 0.32,
          startTime: now,
          duration: 0.045,
          attack: 0.001,
        });
        this.scheduleNoise(ctx, {
          filterType: 'bandpass',
          freqStart: 920,
          freqEnd: 520,
          q: 1.2,
          gain: gain * 0.32,
          startTime: now,
          duration: 0.042,
          attack: 0.001,
        });
        break;
      }
    }
  }

  public playChalkScrape(intensity = 0.5): void {
    if (this.muted) return;
    const nowMs = Date.now();
    if (nowMs - this.lastChalkAtMs < 75) return;
    this.lastChalkAtMs = nowMs;

    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const level = clamp(intensity, 0.1, 1.0);
    const now = ctx.currentTime;
    const pitchMod = 1 + (((this.variationStep++ % 4) - 1.5) * 0.04);

    this.scheduleNoise(ctx, {
      filterType: 'bandpass',
      freqStart: 1850 * pitchMod,
      freqEnd: 2950 * pitchMod,
      q: 3.4,
      gain: 0.065 * level,
      startTime: now,
      duration: 0.065,
      attack: 0.008,
    });
  }

  public playFlickLaunch(power: number): void {
    if (this.muted) return;
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const p = clamp(power, 0.05, 1.0);
    const now = ctx.currentTime;

    // Knuckle snap + marble release pop
    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 220 + 110 * p,
      freqEnd: 620 + 220 * p,
      gain: 0.18 + 0.12 * p,
      startTime: now,
      duration: 0.036,
      attack: 0.001,
    });

    this.scheduleTone(ctx, {
      type: 'sine',
      freqStart: 520 + 180 * p,
      freqEnd: 135,
      gain: 0.16 + 0.14 * p,
      startTime: now + 0.012,
      duration: 0.055,
      attack: 0.002,
    });

    // Crisp airy flick whoosh
    this.scheduleNoise(ctx, {
      filterType: 'bandpass',
      freqStart: 620,
      freqEnd: 1400 + 900 * p,
      q: 1.5,
      gain: 0.09 + 0.11 * p,
      startTime: now,
      duration: 0.075,
      attack: 0.004,
    });
  }

  public playRingExit(combo: number, isRaja = false, isBank = false): void {
    if (this.muted) return;
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    // D major pentatonic scale across two octaves for bright street-arcade chimes
    const pentatonic = [
      587.33, // D5
      659.25, // E5
      739.99, // F#5
      880.0,  // A5
      987.77, // B5
      1174.66, // D6
      1318.51, // E6
      1479.98, // F#6
    ];

    const idx = clamp(Math.floor(combo) - 1, 0, pentatonic.length - 1);
    const rootFreq = pentatonic[idx];
    const now = ctx.currentTime;

    if (isBank) {
      // Stylish bank-shot grace note into primary chime
      this.scheduleTone(ctx, {
        type: 'square',
        freqStart: rootFreq * 0.75,
        freqEnd: rootFreq * 0.75,
        gain: 0.11,
        startTime: now,
        duration: 0.07,
        attack: 0.002,
        lowpassHz: 3400,
      });
    }

    const mainDelay = isBank ? 0.055 : 0;

    // Primary pentatonic bell chime
    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: rootFreq,
      freqEnd: rootFreq * 1.004,
      gain: 0.24,
      startTime: now + mainDelay,
      duration: 0.28,
      attack: 0.003,
    });

    this.scheduleTone(ctx, {
      type: 'square',
      freqStart: rootFreq * 2,
      freqEnd: rootFreq * 2,
      gain: 0.09,
      startTime: now + mainDelay,
      duration: 0.18,
      attack: 0.002,
      lowpassHz: 4200,
    });

    // Harmony sparkle fifth
    this.scheduleTone(ctx, {
      type: 'sine',
      freqStart: rootFreq * 1.5,
      freqEnd: rootFreq * 1.5,
      gain: 0.14,
      startTime: now + mainDelay + 0.045,
      duration: 0.24,
      attack: 0.004,
    });

    if (isRaja) {
      // Extra golden Raja Goli triumph arpeggio
      const chord = [rootFreq * 1.25, rootFreq * 1.5, rootFreq * 2];
      chord.forEach((freq, i) => {
        this.scheduleTone(ctx, {
          type: 'triangle',
          freqStart: freq,
          freqEnd: freq,
          gain: 0.2,
          startTime: now + mainDelay + 0.07 * (i + 1),
          duration: 0.42,
          attack: 0.005,
        });
        this.scheduleTone(ctx, {
          type: 'sine',
          freqStart: freq * 2,
          freqEnd: freq * 2,
          gain: 0.08,
          startTime: now + mainDelay + 0.07 * (i + 1),
          duration: 0.34,
          attack: 0.005,
        });
      });
    }
  }

  public playScratchFoul(): void {
    if (this.muted) return;
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;

    // Descending foul slide
    this.scheduleTone(ctx, {
      type: 'sawtooth',
      freqStart: 420,
      freqEnd: 175,
      gain: 0.16,
      startTime: now,
      duration: 0.25,
      attack: 0.006,
      lowpassHz: 1150,
    });
    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 390,
      freqEnd: 150,
      gain: 0.18,
      startTime: now,
      duration: 0.26,
      attack: 0.005,
    });

    // Low hollow drop thud
    this.scheduleTone(ctx, {
      type: 'sine',
      freqStart: 135,
      freqEnd: 62,
      gain: 0.22,
      startTime: now + 0.11,
      duration: 0.16,
      attack: 0.004,
    });
  }

  public playSuddenDeathHeartbeat(): void {
    if (this.muted) return;
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;

    // Beat 1: deep lub
    this.scheduleTone(ctx, {
      type: 'sine',
      freqStart: 82,
      freqEnd: 40,
      gain: 0.38,
      startTime: now,
      duration: 0.14,
      attack: 0.006,
    });
    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 115,
      freqEnd: 52,
      gain: 0.16,
      startTime: now,
      duration: 0.09,
      attack: 0.004,
      lowpassHz: 260,
    });

    // Beat 2: punchier dub
    this.scheduleTone(ctx, {
      type: 'sine',
      freqStart: 96,
      freqEnd: 44,
      gain: 0.44,
      startTime: now + 0.165,
      duration: 0.17,
      attack: 0.005,
    });
    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 135,
      freqEnd: 58,
      gain: 0.19,
      startTime: now + 0.165,
      duration: 0.11,
      attack: 0.004,
      lowpassHz: 300,
    });

    // Subtle tension undertone
    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 220,
      freqEnd: 216,
      gain: 0.05,
      startTime: now + 0.04,
      duration: 0.42,
      attack: 0.08,
      lowpassHz: 600,
    });
  }

  public playVictoryFanfare(): void {
    if (this.muted) return;
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;

    // 16-bit chiptune victory arpeggio: G4 -> C5 -> E5 -> G5 -> C6!
    const notes: Array<{ freq: number; t: number; dur: number; bass?: number }> = [
      { freq: 392.0, t: 0.0, dur: 0.09, bass: 196.0 },
      { freq: 523.25, t: 0.085, dur: 0.09, bass: 261.63 },
      { freq: 659.25, t: 0.17, dur: 0.09, bass: 329.63 },
      { freq: 783.99, t: 0.255, dur: 0.11, bass: 392.0 },
      { freq: 1046.5, t: 0.37, dur: 0.46, bass: 523.25 },
    ];

    for (const note of notes) {
      this.scheduleTone(ctx, {
        type: 'square',
        freqStart: note.freq,
        freqEnd: note.freq,
        gain: 0.13,
        startTime: now + note.t,
        duration: note.dur,
        attack: 0.004,
        lowpassHz: 3800,
      });
      this.scheduleTone(ctx, {
        type: 'triangle',
        freqStart: note.freq,
        freqEnd: note.freq,
        gain: 0.18,
        startTime: now + note.t,
        duration: note.dur,
        attack: 0.004,
      });
      if (note.bass !== undefined) {
        this.scheduleTone(ctx, {
          type: 'triangle',
          freqStart: note.bass,
          freqEnd: note.bass,
          gain: 0.12,
          startTime: now + note.t,
          duration: note.dur,
          attack: 0.004,
        });
      }
    }

    // Harmonized final chord shimmer (E5 + G5)
    this.scheduleTone(ctx, {
      type: 'square',
      freqStart: 659.25,
      freqEnd: 659.25,
      gain: 0.08,
      startTime: now + 0.37,
      duration: 0.46,
      attack: 0.01,
      lowpassHz: 3000,
    });
    this.scheduleTone(ctx, {
      type: 'square',
      freqStart: 783.99,
      freqEnd: 783.99,
      gain: 0.08,
      startTime: now + 0.37,
      duration: 0.46,
      attack: 0.01,
      lowpassHz: 3000,
    });

    // Warm gully crowd cheer swell
    this.scheduleNoise(ctx, {
      filterType: 'bandpass',
      freqStart: 950,
      freqEnd: 1450,
      q: 0.75,
      gain: 0.16,
      startTime: now + 0.18,
      duration: 1.05,
      attack: 0.28,
    });
    this.scheduleNoise(ctx, {
      filterType: 'bandpass',
      freqStart: 1900,
      freqEnd: 2400,
      q: 1.1,
      gain: 0.09,
      startTime: now + 0.24,
      duration: 0.92,
      attack: 0.24,
    });
  }

  public playDefeatTone(): void {
    if (this.muted) return;
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const notes = [
      { freq: 329.63, t: 0.0, dur: 0.16 },   // E4
      { freq: 311.13, t: 0.16, dur: 0.16 },  // Eb4
      { freq: 293.66, t: 0.32, dur: 0.16 },  // D4
      { freq: 261.63, t: 0.48, dur: 0.38 },  // C4
    ];

    for (const note of notes) {
      this.scheduleTone(ctx, {
        type: 'triangle',
        freqStart: note.freq,
        freqEnd: note.freq * 0.985,
        gain: 0.18,
        startTime: now + note.t,
        duration: note.dur,
        attack: 0.008,
      });
      this.scheduleTone(ctx, {
        type: 'square',
        freqStart: note.freq * 0.5,
        freqEnd: note.freq * 0.49,
        gain: 0.07,
        startTime: now + note.t,
        duration: note.dur,
        attack: 0.008,
        lowpassHz: 1100,
      });
    }
  }

  public playUiTap(): void {
    if (this.muted) return;
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 780,
      freqEnd: 510,
      gain: 0.12,
      startTime: now,
      duration: 0.032,
      attack: 0.001,
    });
    this.scheduleTone(ctx, {
      type: 'sine',
      freqStart: 1320,
      freqEnd: 920,
      gain: 0.06,
      startTime: now,
      duration: 0.018,
      attack: 0.001,
    });
  }

  public playComboChime(combo = 1): void {
    if (this.muted) return;
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const pentatonic = [587.33, 659.25, 739.99, 880.0, 987.77, 1174.66];
    const idx = clamp(Math.floor(combo) - 1, 0, pentatonic.length - 1);
    const rootFreq = pentatonic[idx];
    const now = ctx.currentTime;

    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: rootFreq,
      freqEnd: rootFreq * 1.01,
      gain: 0.14,
      startTime: now,
      duration: 0.14,
      attack: 0.002,
    });
    this.scheduleTone(ctx, {
      type: 'sine',
      freqStart: rootFreq * 1.5,
      freqEnd: rootFreq * 1.52,
      gain: 0.09,
      startTime: now + 0.032,
      duration: 0.16,
      attack: 0.003,
    });
  }

  public playStoneShatter(): void {
    if (this.muted) return;
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const clacks = [0, 0.024, 0.052, 0.088];
    const freqs = [340, 480, 260, 560];
    for (let i = 0; i < clacks.length; i++) {
      this.scheduleTone(ctx, {
        type: 'triangle',
        freqStart: freqs[i],
        freqEnd: freqs[i] * 0.42,
        gain: 0.24 - i * 0.035,
        startTime: now + clacks[i],
        duration: 0.065,
        attack: 0.001,
      });
    }
    this.scheduleNoise(ctx, {
      filterType: 'bandpass',
      freqStart: 1600,
      freqEnd: 620,
      q: 1.1,
      gain: 0.24,
      startTime: now,
      duration: 0.14,
      attack: 0.002,
    });
  }

  public playStoneStack(stepIndex: number): void {
    if (this.muted) return;
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const scale = [392.0, 440.0, 493.88, 587.33, 659.25, 739.99, 880.0];
    const idx = clamp(Math.floor(stepIndex), 0, scale.length - 1);
    const note = scale[idx];
    const now = ctx.currentTime;

    // Stony click + ascending pentatonic stack chime
    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 540,
      freqEnd: 210,
      gain: 0.16,
      startTime: now,
      duration: 0.028,
      attack: 0.001,
    });
    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: note,
      freqEnd: note * 1.005,
      gain: 0.22,
      startTime: now + 0.01,
      duration: 0.16,
      attack: 0.002,
    });
    if (idx === scale.length - 1) {
      this.scheduleTone(ctx, {
        type: 'sine',
        freqStart: note * 2,
        freqEnd: note * 2,
        gain: 0.14,
        startTime: now + 0.04,
        duration: 0.28,
        attack: 0.004,
      });
    }
  }

  public playWoodCrack(power: number): void {
    if (this.muted) return;
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const p = clamp(Number.isFinite(power) ? power : 0.6, 0.1, 1.2);
    const now = ctx.currentTime;
    const pitchScale = 0.88 + p * 0.28;

    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 980 * pitchScale,
      freqEnd: 290 * pitchScale,
      gain: 0.22 + 0.14 * Math.min(1, p),
      startTime: now,
      duration: 0.048,
      attack: 0.001,
    });
    this.scheduleTone(ctx, {
      type: 'square',
      freqStart: 1850 * pitchScale,
      freqEnd: 920 * pitchScale,
      gain: 0.11 + 0.08 * Math.min(1, p),
      startTime: now,
      duration: 0.022,
      attack: 0.001,
      lowpassHz: 3200,
    });
    this.scheduleNoise(ctx, {
      filterType: 'bandpass',
      freqStart: 2500 * pitchScale,
      freqEnd: 1200,
      q: 2.2,
      gain: 0.18 + 0.1 * Math.min(1, p),
      startTime: now,
      duration: 0.032,
      attack: 0.001,
    });
  }

  public playTopSpinHum(rpmRatio: number): void {
    if (this.muted) return;
    const nowMs = Date.now();
    if (nowMs - this.lastSpinHumAtMs < 95) return;
    this.lastSpinHumAtMs = nowMs;

    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const rpm = clamp(Number.isFinite(rpmRatio) ? rpmRatio : 0.5, 0.05, 1.3);
    const now = ctx.currentTime;
    const baseFreq = 115 + rpm * 195;

    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: baseFreq,
      freqEnd: baseFreq * 0.96,
      gain: 0.035 + rpm * 0.045,
      startTime: now,
      duration: 0.11,
      attack: 0.015,
      lowpassHz: 750 + rpm * 650,
    });
    this.scheduleNoise(ctx, {
      filterType: 'bandpass',
      freqStart: 420 + rpm * 520,
      freqEnd: 380 + rpm * 480,
      q: 2.8,
      gain: 0.018 + rpm * 0.028,
      startTime: now,
      duration: 0.1,
      attack: 0.015,
    });
  }

  public playMetalClash(intensity: number): void {
    if (this.muted) return;
    const nowMs = Date.now();
    if (nowMs - this.lastMetalClashAtMs < 24) return;
    this.lastMetalClashAtMs = nowMs;

    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const level = clamp(Number.isFinite(intensity) ? intensity : 0.6, 0.08, 1.2);
    const now = ctx.currentTime;
    const jitter = 1 + (((this.variationStep++ % 5) - 2) * 0.018);

    this.scheduleTone(ctx, {
      type: 'sine',
      freqStart: 1840 * jitter,
      freqEnd: 1790 * jitter,
      gain: 0.12 + 0.18 * Math.min(1, level),
      startTime: now,
      duration: 0.13,
      attack: 0.001,
    });
    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 2790 * jitter,
      freqEnd: 2710 * jitter,
      gain: 0.09 + 0.14 * Math.min(1, level),
      startTime: now,
      duration: 0.1,
      attack: 0.001,
    });
    this.scheduleTone(ctx, {
      type: 'sine',
      freqStart: 4120 * jitter,
      freqEnd: 3980 * jitter,
      gain: 0.06 + 0.1 * Math.min(1, level),
      startTime: now,
      duration: 0.075,
      attack: 0.001,
    });
    this.scheduleNoise(ctx, {
      filterType: 'highpass',
      freqStart: 3000,
      freqEnd: 3000,
      q: 1.5,
      gain: 0.08 + 0.1 * Math.min(1, level),
      startTime: now,
      duration: 0.022,
      attack: 0.001,
    });
  }

  public playWhoosh(): void {
    if (this.muted) return;
    const nowMs = Date.now();
    if (nowMs - this.lastWhooshAtMs < 60) return;
    this.lastWhooshAtMs = nowMs;

    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    this.scheduleNoise(ctx, {
      filterType: 'bandpass',
      freqStart: 420,
      freqEnd: 1750,
      q: 1.35,
      gain: 0.16,
      startTime: now,
      duration: 0.13,
      attack: 0.012,
    });
    this.scheduleTone(ctx, {
      type: 'sine',
      freqStart: 260,
      freqEnd: 140,
      gain: 0.07,
      startTime: now,
      duration: 0.09,
      attack: 0.006,
    });
  }

  public playJump(): void {
    if (this.muted) return;
    const nowMs = Date.now();
    if (nowMs - this.lastJumpAtMs < 40) return;
    this.lastJumpAtMs = nowMs;

    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    this.scheduleTone(ctx, {
      type: 'square',
      freqStart: 240,
      freqEnd: 580,
      gain: 0.11,
      startTime: now,
      duration: 0.11,
      attack: 0.003,
      lowpassHz: 2600,
    });
  }

  public playDandaWhack(): void {
    if (this.muted) return;
    const nowMs = Date.now();
    if (nowMs - this.lastWhackAtMs < 45) return;
    this.lastWhackAtMs = nowMs;

    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 390,
      freqEnd: 130,
      gain: 0.24,
      startTime: now,
      duration: 0.085,
      attack: 0.002,
      lowpassHz: 2400,
    });
    this.scheduleNoise(ctx, {
      filterType: 'bandpass',
      freqStart: 1300,
      freqEnd: 2600,
      q: 1.4,
      gain: 0.16,
      startTime: now,
      duration: 0.065,
      attack: 0.002,
    });
  }

  public playIceStickPowerup(): void {
    if (this.muted) return;
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this.scheduleTone(ctx, {
        type: 'square',
        freqStart: freq,
        freqEnd: freq * 1.03,
        gain: 0.12,
        startTime: now + idx * 0.052,
        duration: 0.14,
        attack: 0.004,
        lowpassHz: 3400,
      });
    });
  }

  public playBellCheckpoint(): void {
    if (this.muted) return;
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    this.scheduleTone(ctx, {
      type: 'sine',
      freqStart: 880,
      freqEnd: 880,
      gain: 0.22,
      startTime: now,
      duration: 0.28,
      attack: 0.002,
    });
    this.scheduleTone(ctx, {
      type: 'triangle',
      freqStart: 1318.5,
      freqEnd: 1318.5,
      gain: 0.14,
      startTime: now + 0.06,
      duration: 0.26,
      attack: 0.002,
    });
  }

  public playTvStaticHit(): void {
    if (this.muted) return;
    const nowMs = Date.now();
    if (nowMs - this.lastStaticAtMs < 60) return;
    this.lastStaticAtMs = nowMs;

    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    this.scheduleNoise(ctx, {
      filterType: 'highpass',
      freqStart: 950,
      freqEnd: 2900,
      q: 0.9,
      gain: 0.22,
      startTime: now,
      duration: 0.14,
      attack: 0.002,
    });
    this.scheduleTone(ctx, {
      type: 'sawtooth',
      freqStart: 155,
      freqEnd: 65,
      gain: 0.16,
      startTime: now,
      duration: 0.15,
      attack: 0.003,
      lowpassHz: 850,
    });
  }

  public playBossDefeat(): void {
    if (this.muted) return;
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    const now = ctx.currentTime;
    this.scheduleNoise(ctx, {
      filterType: 'lowpass',
      freqStart: 1900,
      freqEnd: 180,
      q: 1.2,
      gain: 0.26,
      startTime: now,
      duration: 0.34,
      attack: 0.004,
    });
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    fanfare.forEach((freq, idx) => {
      this.scheduleTone(ctx, {
        type: 'square',
        freqStart: freq,
        freqEnd: freq,
        gain: 0.13,
        startTime: now + 0.14 + idx * 0.075,
        duration: 0.24,
        attack: 0.005,
        lowpassHz: 3200,
      });
    });
  }

  public startProtocolTheme(sugarRush = false): void {
    this.protocolThemeActive = true;
    this.protocolThemeSugarRush = Boolean(sugarRush);
    if (this.protocolThemeActive) {
      this.unlock();
    }
    this.syncProtocolThemeLoop();
  }

  public setProtocolThemeTempo(sugarRush: boolean): void {
    const next = Boolean(sugarRush);
    if (this.protocolThemeSugarRush === next) return;
    this.protocolThemeSugarRush = next;
    if (this.protocolThemeActive) {
      this.stopProtocolThemeTimer();
      this.syncProtocolThemeLoop();
    }
  }

  public stopProtocolTheme(): void {
    this.protocolThemeActive = false;
    this.protocolThemeSugarRush = false;
    this.stopProtocolThemeTimer();
  }

  private stopProtocolThemeTimer(): void {
    if (this.protocolThemeTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.protocolThemeTimer);
      this.protocolThemeTimer = null;
    }
  }

  private syncProtocolThemeLoop(): void {
    const shouldPlay = this.protocolThemeActive && !this.muted;
    if (!shouldPlay) {
      this.stopProtocolThemeTimer();
      return;
    }
    if (this.protocolThemeTimer !== null || typeof window === 'undefined') {
      return;
    }

    const melody = [392.0, 440.0, 493.88, 587.33, 659.25, 587.33, 493.88, 440.0];
    const bass = [196.0, 196.0, 220.0, 220.0, 246.94, 246.94, 293.66, 246.94];
    const stepMs = this.protocolThemeSugarRush ? 125 : 195;

    this.protocolThemeTimer = window.setInterval(() => {
      if (!this.protocolThemeActive || this.muted) {
        this.stopProtocolThemeTimer();
        return;
      }
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const ctx = this.getActiveContext();
      if (!ctx || !this.masterGain) return;
      const idx = this.protocolThemeStep++ % melody.length;
      const now = ctx.currentTime;
      const leadFreq = this.protocolThemeSugarRush ? melody[idx] * 1.122 : melody[idx];
      this.scheduleTone(ctx, {
        type: 'square',
        freqStart: leadFreq,
        freqEnd: leadFreq,
        gain: 0.032,
        startTime: now,
        duration: stepMs / 1000 * 0.72,
        attack: 0.004,
        lowpassHz: 1900,
      });
      if (idx % 2 === 0) {
        this.scheduleTone(ctx, {
          type: 'triangle',
          freqStart: bass[idx],
          freqEnd: bass[idx],
          gain: 0.045,
          startTime: now,
          duration: (stepMs / 1000) * 1.4,
          attack: 0.004,
          lowpassHz: 700,
        });
      }
    }, stepMs);
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = resolveAudioContextCtor();
    if (!Ctor) return null;

    try {
      const ctx = new Ctor();
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(this.muted ? 0 : 0.85, ctx.currentTime);

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-12, ctx.currentTime);
      compressor.knee.setValueAtTime(14, ctx.currentTime);
      compressor.ratio.setValueAtTime(6, ctx.currentTime);
      compressor.attack.setValueAtTime(0.003, ctx.currentTime);
      compressor.release.setValueAtTime(0.14, ctx.currentTime);

      masterGain.connect(compressor);
      compressor.connect(ctx.destination);

      this.ctx = ctx;
      this.masterGain = masterGain;
      return ctx;
    } catch {
      this.ctx = null;
      this.masterGain = null;
      return null;
    }
  }

  private getActiveContext(): AudioContext | null {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      try {
        void ctx.resume().catch(() => {});
      } catch {
        // Ignore resume errors before user gesture
      }
    }
    if (ctx.state === 'closed') {
      return null;
    }
    return ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 1.2);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Deterministic xorshift32 noise buffer for crisp repeatable audio transients
    let seed = 0x9051d5;
    for (let i = 0; i < length; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      data[i] = ((seed >>> 0) / 0xffffffff) * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  private scheduleTone(
    ctx: AudioContext,
    opts: {
      type: OscillatorType;
      freqStart: number;
      freqEnd: number;
      gain: number;
      startTime: number;
      duration: number;
      attack: number;
      lowpassHz?: number;
    },
  ): void {
    if (!this.masterGain) return;
    try {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = opts.type;

      const t0 = Math.max(ctx.currentTime, opts.startTime);
      const tAttack = t0 + Math.max(0.001, opts.attack);
      const tEnd = t0 + Math.max(0.01, opts.duration);

      osc.frequency.setValueAtTime(Math.max(20, opts.freqStart), t0);
      if (Math.abs(opts.freqEnd - opts.freqStart) > 0.1) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), tEnd);
      }

      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(Math.max(0.0001, opts.gain), tAttack);
      env.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      if (opts.lowpassHz !== undefined) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(opts.lowpassHz, t0);
        osc.connect(filter);
        filter.connect(env);
      } else {
        osc.connect(env);
      }

      env.connect(this.masterGain);
      osc.start(t0);
      osc.stop(tEnd + 0.01);
    } catch {
      // Ignore scheduling failures
    }
  }

  private scheduleNoise(
    ctx: AudioContext,
    opts: {
      filterType: BiquadFilterType;
      freqStart: number;
      freqEnd: number;
      q: number;
      gain: number;
      startTime: number;
      duration: number;
      attack: number;
    },
  ): void {
    if (!this.masterGain) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = this.getNoiseBuffer(ctx);
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = opts.filterType;
      filter.Q.setValueAtTime(opts.q, ctx.currentTime);

      const env = ctx.createGain();

      const t0 = Math.max(ctx.currentTime, opts.startTime);
      const tAttack = t0 + Math.max(0.001, opts.attack);
      const tEnd = t0 + Math.max(0.01, opts.duration);

      filter.frequency.setValueAtTime(Math.max(40, opts.freqStart), t0);
      if (Math.abs(opts.freqEnd - opts.freqStart) > 0.5) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freqEnd), tEnd);
      }

      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(Math.max(0.0001, opts.gain), tAttack);
      env.gain.exponentialRampToValueAtTime(0.0001, tEnd);

      src.connect(filter);
      filter.connect(env);
      env.connect(this.masterGain);

      const offset = ((this.variationStep++ * 0.17) % 0.8);
      src.start(t0, offset);
      src.stop(tEnd + 0.01);
    } catch {
      // Ignore noise scheduling failures
    }
  }

  private syncAmbience(): void {
    const shouldPlay =
      this.eveningAmbienceEnabled && !this.eveningAmbiencePaused && !this.muted;
    if (shouldPlay) {
      this.startAmbienceNodes();
    } else {
      this.stopAmbienceNodes();
    }
  }

  private startAmbienceNodes(): void {
    if (this.breezeSrc && this.ambienceGain) {
      return;
    }
    const ctx = this.getActiveContext();
    if (!ctx || !this.masterGain) return;

    try {
      const ambienceGain = ctx.createGain();
      ambienceGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      ambienceGain.gain.linearRampToValueAtTime(0.032, ctx.currentTime + 0.45);
      ambienceGain.connect(this.masterGain);

      // Gentle dusk street breeze loop
      const breezeSrc = ctx.createBufferSource();
      breezeSrc.buffer = this.getNoiseBuffer(ctx);
      breezeSrc.loop = true;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(460, ctx.currentTime);

      const breezeGain = ctx.createGain();
      breezeGain.gain.setValueAtTime(0.55, ctx.currentTime);

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.16, ctx.currentTime);
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.setValueAtTime(140, ctx.currentTime);
      lfo.connect(lfoDepth);
      lfoDepth.connect(lp.frequency);

      breezeSrc.connect(lp);
      lp.connect(breezeGain);
      breezeGain.connect(ambienceGain);

      breezeSrc.start(ctx.currentTime);
      lfo.start(ctx.currentTime);

      this.ambienceGain = ambienceGain;
      this.breezeSrc = breezeSrc;
      this.breezeLfo = lfo;
      this.scheduleNextCricketChirp();
    } catch {
      this.stopAmbienceNodes();
    }
  }

  private scheduleNextCricketChirp(): void {
    if (this.cricketTimer !== null || typeof window === 'undefined') {
      return;
    }
    const delayMs = 950 + ((this.variationStep++ % 5) * 180);
    this.cricketTimer = window.setTimeout(() => {
      this.cricketTimer = null;
      if (
        !this.eveningAmbienceEnabled ||
        this.eveningAmbiencePaused ||
        this.muted
      ) {
        return;
      }
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        this.playCricketChirp();
      }
      this.scheduleNextCricketChirp();
    }, delayMs);
  }

  private playCricketChirp(): void {
    const ctx = this.getActiveContext();
    if (!ctx || !this.ambienceGain) return;
    try {
      const now = ctx.currentTime;
      const baseFreq = 4150 + ((this.variationStep++ % 4) * 145);
      for (let i = 0; i < 3; i++) {
        const t0 = now + i * 0.042;
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq, t0);
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(0.18, t0 + 0.006);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.028);
        osc.connect(env);
        env.connect(this.ambienceGain);
        osc.start(t0);
        osc.stop(t0 + 0.032);
      }
    } catch {
      // Ignore ambient chirp scheduling errors
    }
  }

  private stopAmbienceNodes(): void {
    if (this.cricketTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.cricketTimer);
      this.cricketTimer = null;
    }
    try {
      this.breezeSrc?.stop();
    } catch {
      // Already stopped
    }
    try {
      this.breezeLfo?.stop();
    } catch {
      // Already stopped
    }
    try {
      this.breezeSrc?.disconnect();
      this.breezeLfo?.disconnect();
      this.ambienceGain?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    this.breezeSrc = null;
    this.breezeLfo = null;
    this.ambienceGain = null;
  }
}

export function createAudioEngine(initialMuted = false): IAudioEngine {
  return new AudioEngine(initialMuted);
}
