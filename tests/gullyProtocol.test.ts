import { describe, expect, it } from 'vitest';
import { AnalyticsRingBuffer } from '../src/engine/analytics';
import { JuiceManager } from '../src/engine/juice';
import { StorageService } from '../src/engine/storage';
import type { IAudioEngine, StreetGameId } from '../src/engine/types';
import {
  BOSS_MAX_HITS,
  CLEAR_COINS_REWARD,
  COYOTE_TIME_SEC,
  DOUBLE_JUMP_VELOCITY,
  GP_HEIGHT,
  GP_WIDTH,
  GROUND_Y,
  GULLY_PROTOCOL_GAME_MODULE,
  GULLY_PROTOCOL_MODULE,
  GullyProtocolGame,
  GullyProtocolOverlay,
  GullyProtocolRenderer,
  JUMP_BUFFER_SEC,
  JUMP_VELOCITY,
  PLAYER_DEFAULT_X,
  PROTOCOL_STYLE_ID,
  STAGE_DESCRIPTORS,
  SUGAR_RUSH_DURATION_SEC,
  buildProtocolShareText,
  createProtocolState,
  formatProtocolTime,
  getProtocolHudSnapshot,
  requestJump,
  requestSmash,
  stepProtocolSimulation,
  type GullyProtocolOverlayCallbacks,
  type IGullyProtocolOverlay,
  type ProtocolEvent,
  type ProtocolState,
  type ReportCardPayload,
} from '../src/games/gully-protocol';

function createSpyAudio(): {
  audio: IAudioEngine;
  calls: string[];
} {
  const calls: string[] = [];
  const audio: IAudioEngine = {
    unlock() {},
    setMuted() {},
    isMuted: () => false,
    playMarbleClack() {
      calls.push('playMarbleClack');
    },
    playObstacleHit() {},
    playChalkScrape() {},
    playFlickLaunch() {},
    playRingExit() {},
    playScratchFoul() {},
    playSuddenDeathHeartbeat() {},
    playVictoryFanfare() {},
    playDefeatTone() {
      calls.push('playDefeatTone');
    },
    playUiTap() {
      calls.push('playUiTap');
    },
    playStoneShatter() {},
    playStoneStack() {},
    playWoodCrack() {},
    playTopSpinHum() {},
    playMetalClash() {},
    playWhoosh() {},
    playJump() {
      calls.push('playJump');
    },
    playDandaWhack() {
      calls.push('playDandaWhack');
    },
    playIceStickPowerup() {
      calls.push('playIceStickPowerup');
    },
    playBellCheckpoint() {
      calls.push('playBellCheckpoint');
    },
    playTvStaticHit() {
      calls.push('playTvStaticHit');
    },
    playBossDefeat() {
      calls.push('playBossDefeat');
    },
    startProtocolTheme(sugarRush = false) {
      calls.push(`startProtocolTheme:${Boolean(sugarRush)}`);
    },
    setProtocolThemeTempo(sugarRush: boolean) {
      calls.push(`setProtocolThemeTempo:${Boolean(sugarRush)}`);
    },
    stopProtocolTheme() {
      calls.push('stopProtocolTheme');
    },
  };
  return { audio, calls };
}

function stepStateFor(
  state: ProtocolState,
  seconds: number,
  dt = 1 / 60,
): ProtocolEvent[] {
  const all: ProtocolEvent[] = [];
  const steps = Math.max(1, Math.round(seconds / dt));
  for (let i = 0; i < steps; i++) {
    all.push(...stepProtocolSimulation(state, dt));
  }
  return all;
}

describe('Gully Protocol: 1998 Module Contract & Pure Rules', () => {
  it('exports GULLY_PROTOCOL_MODULE and GULLY_PROTOCOL_GAME_MODULE with exact metadata', () => {
    expect(GULLY_PROTOCOL_GAME_MODULE).toBe(GULLY_PROTOCOL_MODULE);
    expect(GULLY_PROTOCOL_MODULE.id).toBe('gully-protocol');
    expect(GULLY_PROTOCOL_MODULE.title).toBe('GULLY PROTOCOL: 1998');
    expect(GULLY_PROTOCOL_MODULE.subtitle).toBe('3-Stage Street Side-Scroller');
    expect(GULLY_PROTOCOL_MODULE.badge).toBe('STORY');
    expect(GULLY_PROTOCOL_MODULE.status).toBe('playable');
    expect(GULLY_PROTOCOL_MODULE.accentColor).toBe('#facc15');
    expect(typeof GULLY_PROTOCOL_MODULE.mount).toBe('function');
  });

  it('supports jump, mid-air double-jump, 100ms coyote time, and 120ms jump buffer', () => {
    // 1. Ground jump + single air double-jump (no triple jump)
    const state = createProtocolState(1);
    expect(state.player.onGround).toBe(true);

    requestJump(state);
    const firstEvents = stepProtocolSimulation(state, 1 / 60);
    expect(firstEvents).toContainEqual(
      expect.objectContaining({ type: 'jumped', isDoubleJump: false }),
    );
    expect(state.player.onGround).toBe(false);
    expect(state.player.vy).toBeLessThan(0);
    expect(state.player.airJumpsRemaining).toBe(1);

    // Mid-air double jump
    requestJump(state);
    const secondEvents = stepProtocolSimulation(state, 1 / 60);
    expect(secondEvents).toContainEqual(
      expect.objectContaining({ type: 'jumped', isDoubleJump: true }),
    );
    expect(state.player.vy).toBeCloseTo(DOUBLE_JUMP_VELOCITY + 1280 * (1 / 60), 2);
    expect(state.player.airJumpsRemaining).toBe(0);

    // Third jump in mid-air is ignored while airborne
    const vyBeforeThird = state.player.vy;
    requestJump(state);
    const thirdEvents = stepProtocolSimulation(state, 1 / 60);
    expect(thirdEvents.some((e) => e.type === 'jumped')).toBe(false);
    expect(state.player.vy).toBeGreaterThan(vyBeforeThird);

    // 2. 100ms coyote time: stepping off platform lets player still do ground jump within 100ms
    const coyoteState = createProtocolState(1);
    coyoteState.platforms = [
      { id: 'test-plat', x: 100, y: 240, width: 100, height: 14, kind: 'brick' },
    ];
    coyoteState.scrollX = 0;
    coyoteState.player.x = 205; // just past right edge (100 + 100 = 200) + 8 grace -> let's push past 208
    coyoteState.player.x = 212;
    coyoteState.player.y = 240;
    coyoteState.player.onGround = true;
    coyoteState.player.coyoteTimer = COYOTE_TIME_SEC;

    // Step 50ms (< 100ms coyote window) after walking off platform
    stepProtocolSimulation(coyoteState, 0.05);
    expect(coyoteState.player.onGround).toBe(false);
    expect(coyoteState.player.coyoteTimer).toBeGreaterThan(0);

    requestJump(coyoteState);
    const coyoteJump = stepProtocolSimulation(coyoteState, 0.016);
    expect(coyoteJump).toContainEqual(
      expect.objectContaining({ type: 'jumped', isDoubleJump: false }),
    );
    // Ground jump via coyote time preserves the 1 air double-jump
    expect(coyoteState.player.airJumpsRemaining).toBe(1);

    // Beyond 100ms coyote time, jumping consumes the air double-jump
    const expiredCoyote = createProtocolState(1);
    expiredCoyote.platforms = [];
    expiredCoyote.player.y = 240;
    expiredCoyote.player.onGround = true;
    expiredCoyote.player.coyoteTimer = COYOTE_TIME_SEC;
    stepProtocolSimulation(expiredCoyote, 0.06);
    stepProtocolSimulation(expiredCoyote, 0.06); // 120ms > 100ms
    expect(expiredCoyote.player.coyoteTimer).toBe(0);
    requestJump(expiredCoyote);
    const lateJump = stepProtocolSimulation(expiredCoyote, 0.016);
    expect(lateJump).toContainEqual(
      expect.objectContaining({ type: 'jumped', isDoubleJump: true }),
    );
    expect(lateJump[0]).toBeTruthy();
    expect(JUMP_VELOCITY).toBeLessThan(DOUBLE_JUMP_VELOCITY);

    // 3. 120ms jump buffer: pressing jump just before landing triggers ground jump on impact
    const bufferState = createProtocolState(1);
    bufferState.player.onGround = false;
    bufferState.player.coyoteTimer = 0;
    bufferState.player.airJumpsRemaining = 0; // already used double-jump
    bufferState.player.y = GROUND_Y - 12;
    bufferState.player.vy = 260;

    requestJump(bufferState);
    expect(bufferState.player.jumpBufferTimer).toBeCloseTo(JUMP_BUFFER_SEC, 5);

    // Lands within ~50ms (< 120ms) and immediately jumps!
    const landingEvents = stepStateFor(bufferState, 0.08, 0.02);
    expect(landingEvents).toContainEqual(
      expect.objectContaining({ type: 'jumped', isDoubleJump: false }),
    );
    expect(bufferState.player.vy).toBeLessThan(0);

    // Expired buffer (> 120ms before landing) does NOT auto-jump on later landing
    const staleBufferState = createProtocolState(1);
    staleBufferState.player.onGround = false;
    staleBufferState.player.coyoteTimer = 0;
    staleBufferState.player.airJumpsRemaining = 0;
    staleBufferState.player.y = 140; // far above ground
    staleBufferState.player.vy = 0;
    requestJump(staleBufferState);
    stepStateFor(staleBufferState, 0.14, 0.02); // > 120ms passes in air
    expect(staleBufferState.player.jumpBufferTimer).toBe(0);
    const laterLand = stepStateFor(staleBufferState, 0.6, 0.02);
    expect(laterLand.some((e) => e.type === 'jumped')).toBe(false);
  });

  it('activates 6s Sugar Rush invincibility, marble magnetism, and enemy smash-through on ₹1 Orange Ice-Stick', () => {
    const state = createProtocolState(2);
    state.puddles = [];
    state.iceSticks = [
      { id: 'test-ice', x: state.scrollX + state.player.x, y: GROUND_Y - 20, collected: false },
    ];
    state.bots = [
      {
        id: 'test-bot',
        x: state.scrollX + state.player.x + 120,
        baseY: GROUND_Y - 22,
        y: GROUND_Y - 22,
        bobPhase: 0,
        bobAmp: 0,
        speedOffset: 0,
        variant: 'scroll',
        smashed: false,
      },
    ];
    state.marbles = [
      {
        id: 'magnet-marble',
        x: state.scrollX + state.player.x + 140,
        y: GROUND_Y - 90,
        colorIndex: 0,
        collected: false,
      },
    ];

    const startEvents = stepProtocolSimulation(state, 1 / 60);
    expect(startEvents).toContainEqual(
      expect.objectContaining({ type: 'sugar-rush-start' }),
    );
    expect(state.iceSticksGrabbed).toBe(1);
    expect(state.player.sugarRushTimer).toBeGreaterThan(5.9);
    expect(state.player.sugarRushTimer).toBeLessThanOrEqual(SUGAR_RUSH_DURATION_SEC);

    // Running into Scroll Bot without pressing Smash automatically smashes through & keeps 3 hearts
    const runEvents = stepStateFor(state, 0.7, 1 / 60);
    expect(runEvents).toContainEqual(
      expect.objectContaining({ type: 'bot-smashed', viaSugarRush: true }),
    );
    expect(runEvents).toContainEqual(
      expect.objectContaining({ type: 'marble-collected' }),
    );
    expect(state.scrollBotsSmashed).toBe(1);
    expect(state.marblesCollected).toBe(1);
    expect(state.hearts).toBe(3);

    // Timer expires cleanly after full 6s window
    const endEvents = stepStateFor(state, 5.5, 1 / 60);
    expect(endEvents).toContainEqual({ type: 'sugar-rush-end' });
    expect(state.player.sugarRushTimer).toBe(0);
  });

  it('progresses cleanly across Stage 1 -> Stage 2 -> Stage 3 and defeats the 5-hit Giant Notification Bell Boss', () => {
    const state = createProtocolState(1);
    // Clear hazards to focus on deterministic stage progression
    state.bots = [];
    state.puddles = [];

    // Advance near Stage 1 end bell checkpoint
    state.scrollX = STAGE_DESCRIPTORS[1].length - 10;
    const s1Clear = stepStateFor(state, 0.25, 1 / 60);
    expect(s1Clear).toContainEqual({
      type: 'stage-clear',
      fromStage: 1,
      toStage: 2,
    });
    expect(state.stage).toBe(2);

    // Clear hazards in Stage 2 and advance to Stage 3
    state.bots = [];
    state.puddles = [];
    state.scrollX = STAGE_DESCRIPTORS[2].length - 10;
    const s2Clear = stepStateFor(state, 0.25, 1 / 60);
    expect(s2Clear).toContainEqual({
      type: 'stage-clear',
      fromStage: 2,
      toStage: 3,
    });
    expect(state.stage).toBe(3);

    // Reach Boss Arena in Stage 3
    state.bots = [];
    state.puddles = [];
    state.scrollX = STAGE_DESCRIPTORS[3].length - 5;
    stepStateFor(state, 0.15, 1 / 60);
    expect(state.boss.active).toBe(true);
    expect(state.boss.hits).toBe(0);
    expect(state.boss.maxHits).toBe(BOSS_MAX_HITS);

    // Jump over ping-waves & Danda-Smash 5 golden counter-orbs back at the boss
    const collectedEvents: ProtocolEvent[] = [];
    for (let step = 0; step < 1800 && state.phase === 'playing'; step++) {
      // Jump if a red ping-wave approaches player
      const incomingWave = state.pingWaves.some(
        (w) => w.x > state.player.x && w.x - state.player.x < 72,
      );
      if (incomingWave && state.player.onGround) {
        requestJump(state);
      }

      // Smash if a golden counter-orb enters Danda reach
      const incomingOrb = state.counterOrbs.some(
        (o) =>
          !o.reflected &&
          o.x >= state.player.x - 10 &&
          o.x <= state.player.x + 80,
      );
      if (incomingOrb) {
        requestSmash(state);
      }

      collectedEvents.push(...stepProtocolSimulation(state, 1 / 60));
    }

    expect(state.boss.hits).toBe(5);
    expect(state.boss.defeated).toBe(true);
    expect(state.cleared).toBe(true);
    expect(state.phase).toBe('victory');
    expect(collectedEvents).toContainEqual(
      expect.objectContaining({ type: 'victory' }),
    );
  });

  it('triggers game-over after 3 heart losses and builds clean HUD + Report Card share text', () => {
    const state = createProtocolState(1);
    state.bots = [];
    state.puddles = [
      { id: 'p1', x: state.scrollX + state.player.x - 10, width: 60 },
    ];

    // Hit 1
    const hit1 = stepProtocolSimulation(state, 1 / 60);
    expect(hit1).toContainEqual(
      expect.objectContaining({ type: 'player-hit', heartsRemaining: 2, source: 'puddle' }),
    );
    expect(state.hearts).toBe(2);

    // Let invuln expire, take Hit 2
    stepStateFor(state, 1.4, 1 / 60);
    state.puddles = [
      { id: 'p2', x: state.scrollX + state.player.x - 10, width: 60 },
    ];
    const hit2 = stepProtocolSimulation(state, 1 / 60);
    expect(hit2).toContainEqual(
      expect.objectContaining({ type: 'player-hit', heartsRemaining: 1 }),
    );

    // Let invuln expire, take Hit 3 -> game-over
    stepStateFor(state, 1.4, 1 / 60);
    state.puddles = [
      { id: 'p3', x: state.scrollX + state.player.x - 10, width: 60 },
    ];
    const hit3 = stepProtocolSimulation(state, 1 / 60);
    expect(hit3).toContainEqual(
      expect.objectContaining({ type: 'game-over', stage: 1 }),
    );
    expect(state.hearts).toBe(0);
    expect(state.phase).toBe('game-over');

    const hud = getProtocolHudSnapshot(state);
    expect(hud.phase).toBe('game-over');
    expect(hud.hearts).toBe(0);

    expect(formatProtocolTime(92340)).toBe('01:32.3');
    const shareText = buildProtocolShareText({
      timeMs: 92340,
      score: 2450,
      scrollBotsSmashed: 14,
      iceSticksGrabbed: 2,
      cleared: true,
    });
    expect(shareText).toContain('GULLY PROTOCOL: 1998');
    expect(shareText).toContain('01:32.3');
    expect(shareText).toContain('2450');
    expect(shareText).toContain('Scroll Bots Smashed: 14');
    expect(shareText).toContain('Orange Ice-Sticks: 2');
  });
});

describe('Gully Protocol Lifecycle, Storage, Audio & Cleanup', () => {
  it('awards +150 coins via recordProtocolRun on Stage 3 clear, single-fires onRoundComplete, bypasses intro for startStage 2/3, and cleans up styles/listeners in destroy()', () => {
    const scope = globalThis as Record<string, unknown>;
    const hadDoc = 'document' in scope;
    const prevDoc = scope.document;
    const hadWin = 'window' in scope;
    const prevWin = scope.window;
    const hadRaf = 'requestAnimationFrame' in scope;
    const prevRaf = scope.requestAnimationFrame;
    const hadCancelRaf = 'cancelAnimationFrame' in scope;
    const prevCancelRaf = scope.cancelAnimationFrame;

    let game: GullyProtocolGame | null = null;

    try {
      type AnyListener = (e: unknown) => void;
      const windowListeners = new Map<string, Set<AnyListener>>();
      const canvasListeners = new Map<string, Set<AnyListener>>();
      const activeRafs = new Map<number, (t: number) => void>();
      const cancelledRafIds: number[] = [];
      let nextRafId = 1;
      const headChildren: Array<{ id?: string; remove?: () => void }> = [];

      const createMockEl = (tag: string) => {
        const el: Record<string, unknown> = {
          tagName: tag.toUpperCase(),
          className: '',
          innerHTML: '',
          width: 0,
          height: 0,
          style: {} as Record<string, string>,
          children: [] as unknown[],
          attrs: {} as Record<string, string>,
          classList: {
            toggle() {},
          },
          setAttribute(k: string, v: string) {
            (this.attrs as Record<string, string>)[k] = v;
          },
          getAttribute(k: string) {
            return (this.attrs as Record<string, string>)[k] ?? null;
          },
          appendChild(child: unknown) {
            (this.children as unknown[]).push(child);
            return child;
          },
          addEventListener(type: string, fn: AnyListener) {
            if (tag === 'canvas') {
              const set = canvasListeners.get(type) ?? new Set<AnyListener>();
              set.add(fn);
              canvasListeners.set(type, set);
            }
          },
          removeEventListener(type: string, fn: AnyListener) {
            if (tag === 'canvas') {
              canvasListeners.get(type)?.delete(fn);
            }
          },
          getContext: () => null,
          getBoundingClientRect: () => ({
            width: 800,
            height: 450,
            left: 0,
            top: 0,
            right: 800,
            bottom: 450,
          }),
          querySelector: () => null,
          remove() {
            this.removed = true;
            const idx = headChildren.indexOf(this);
            if (idx >= 0) headChildren.splice(idx, 1);
          },
        };
        return el;
      };

      const stubContainer = createMockEl('div') as unknown as HTMLElement;

      scope.document = {
        head: {
          appendChild(node: { id?: string; remove?: () => void }) {
            headChildren.push(node);
            return node;
          },
        },
        getElementById(id: string) {
          return headChildren.find((n) => n.id === id) ?? null;
        },
        createElement: (tag: string) => createMockEl(tag),
      };

      scope.window = {
        innerWidth: 1024,
        innerHeight: 768,
        addEventListener(type: string, fn: AnyListener) {
          const set = windowListeners.get(type) ?? new Set<AnyListener>();
          set.add(fn);
          windowListeners.set(type, set);
        },
        removeEventListener(type: string, fn: AnyListener) {
          windowListeners.get(type)?.delete(fn);
        },
      };

      scope.requestAnimationFrame = (cb: (t: number) => void) => {
        const id = nextRafId++;
        activeRafs.set(id, cb);
        return id;
      };
      scope.cancelAnimationFrame = (id: number) => {
        cancelledRafIds.push(id);
        activeRafs.delete(id);
      };

      const storage = new StorageService('test_gp_lifecycle', null);
      const initialCoins = storage.load().coins;
      const { audio, calls } = createSpyAudio();
      const roundCompleteCalls: StreetGameId[] = [];
      let introShownCount = 0;
      let reportCardShown: ReportCardPayload | null = null;
      let gameOverShownCount = 0;
      let capturedCallbacks: GullyProtocolOverlayCallbacks | null = null;

      const makeOverlay = (
        root: HTMLElement,
        cbs: GullyProtocolOverlayCallbacks,
      ): IGullyProtocolOverlay => {
        capturedCallbacks = cbs;
        return {
          getCanvasMount: () => root,
          updateLayoutMode() {},
          updateHud() {},
          showIntroCard() {
            introShownCount += 1;
          },
          hideIntroCard() {},
          showGameOver() {
            gameOverShownCount += 1;
          },
          hideGameOver() {},
          showReportCard(payload) {
            reportCardShown = payload;
          },
          hideReportCard() {},
          destroy() {},
        };
      };

      // Launch Stage 1 -> shows intro, marks seenGameHints after intro skip, starts theme
      game = new GullyProtocolGame(
        {
          container: stubContainer,
          audio,
          storage,
          juice: new JuiceManager(),
          analytics: new AnalyticsRingBuffer(),
          mode: 'rival',
          startStage: 1,
          onExitToHub: () => {},
          onOpenLocker: () => {},
          onRoundComplete: (id) => roundCompleteCalls.push(id),
        },
        { overlayFactory: makeOverlay },
      );

      expect(introShownCount).toBe(1);
      expect(headChildren.some((n) => n.id === PROTOCOL_STYLE_ID)).toBe(true);
      expect(calls.includes('startProtocolTheme:false')).toBe(false);

      // Skip intro -> activates Stage 1 4s hint, marks seenGameHints, starts protocol theme
      capturedCallbacks!.onSkipIntro();
      expect(storage.load().seenGameHints).toContain('gully-protocol');
      expect(game.shouldShowControlHint()).toBe(true);
      expect(calls).toContain('startProtocolTheme:false');

      // Mid-run destroy must NOT fire onRoundComplete and must clean up styles + listeners + stopProtocolTheme
      game.destroy();
      game = null;
      expect(roundCompleteCalls).toEqual([]);
      expect(headChildren.some((n) => n.id === PROTOCOL_STYLE_ID)).toBe(false);
      expect(calls).toContain('stopProtocolTheme');
      expect(windowListeners.get('keydown')?.size ?? 0).toBe(0);
      expect(cancelledRafIds.length).toBeGreaterThanOrEqual(1);

      // Launch Stage 3 directly -> bypasses intro & Stage 1 hint
      introShownCount = 0;
      calls.length = 0;
      game = new GullyProtocolGame(
        {
          container: stubContainer,
          audio,
          storage,
          juice: new JuiceManager(),
          analytics: new AnalyticsRingBuffer(),
          mode: 'rival',
          startStage: 3,
          onExitToHub: () => {},
          onOpenLocker: () => {},
          onRoundComplete: (id) => roundCompleteCalls.push(id),
        },
        { overlayFactory: makeOverlay },
      );
      expect(introShownCount).toBe(0);
      expect(game.getState().stage).toBe(3);
      expect(game.shouldShowControlHint()).toBe(false);
      expect(calls).toContain('startProtocolTheme:false');

      // Fast-forward to Stage 3 Boss and defeat it in 5 hits
      const st = game.getState();
      st.bots = [];
      st.puddles = [];
      st.scrollX = STAGE_DESCRIPTORS[3].length - 2;

      let simNow = performance.now();
      const stepFrame = (ms = 16) => {
        simNow += ms;
        game!.tick(simNow);
      };

      for (let i = 0; i < 1600 && st.phase === 'playing'; i++) {
        if (
          st.pingWaves.some(
            (w) => w.x > st.player.x && w.x - st.player.x < 72,
          ) &&
          st.player.onGround
        ) {
          game.triggerJump();
        }
        if (
          st.counterOrbs.some(
            (o) =>
              !o.reflected &&
              o.x >= st.player.x - 10 &&
              o.x <= st.player.x + 80,
          )
        ) {
          game.triggerSmash();
        }
        stepFrame(16);
      }

      expect(st.phase).toBe('victory');
      expect(st.boss.hits).toBe(5);
      expect(reportCardShown).not.toBeNull();
      expect(roundCompleteCalls).toEqual(['gully-protocol']);
      expect(calls).toContain('playBossDefeat');
      expect(calls).toContain('stopProtocolTheme');

      const afterClear = storage.load();
      expect(afterClear.protocolCleared).toBe(true);
      expect(afterClear.coins).toBe(initialCoins + CLEAR_COINS_REWARD);
      expect(afterClear.protocolBestTimeMs).not.toBeNull();

      // Extra ticks and destroy must NOT double-fire onRoundComplete or double-award coins
      stepFrame(16);
      stepFrame(16);
      expect(roundCompleteCalls).toEqual(['gully-protocol']);
      expect(storage.load().coins).toBe(initialCoins + CLEAR_COINS_REWARD);

      // Retry Stage resets attempt guard and fires once on loss (3-heart defeat)
      capturedCallbacks!.onRetryStage();
      const retryState = game.getState();
      expect(retryState.phase).toBe('playing');
      expect(retryState.hearts).toBe(3);

      for (let h = 0; h < 3; h++) {
        retryState.player.invulnTimer = 0;
        retryState.player.sugarRushTimer = 0;
        retryState.puddles = [
          {
            id: `loss-pud-${h}`,
            x: retryState.scrollX + retryState.player.x - 10,
            width: 60,
          },
        ];
        // Clear any 45ms player-hit hit-stop before stepping the next hit
        stepFrame(60);
        stepFrame(20);
      }

      expect(retryState.phase).toBe('game-over');
      expect(gameOverShownCount).toBe(1);
      expect(roundCompleteCalls).toEqual(['gully-protocol', 'gully-protocol']);
      expect(calls).toContain('playTvStaticHit');

      game.destroy();
      game = null;
      expect(roundCompleteCalls).toEqual(['gully-protocol', 'gully-protocol']);
      expect(headChildren.some((n) => n.id === PROTOCOL_STYLE_ID)).toBe(false);
    } finally {
      game?.destroy();
      if (hadDoc) scope.document = prevDoc;
      else delete scope.document;
      if (hadWin) scope.window = prevWin;
      else delete scope.window;
      if (hadRaf) scope.requestAnimationFrame = prevRaf;
      else delete scope.requestAnimationFrame;
      if (hadCancelRaf) scope.cancelAnimationFrame = prevCancelRaf;
      else delete scope.cancelAnimationFrame;
    }
  });

  it('handles keyboard controls (Jump/Smash/Lane Nudge/repeat guard) and canvas pointerdown smash', () => {
    const scope = globalThis as Record<string, unknown>;
    const hadDoc = 'document' in scope;
    const prevDoc = scope.document;
    const hadWin = 'window' in scope;
    const prevWin = scope.window;
    const hadRaf = 'requestAnimationFrame' in scope;
    const prevRaf = scope.requestAnimationFrame;
    const hadCancelRaf = 'cancelAnimationFrame' in scope;
    const prevCancelRaf = scope.cancelAnimationFrame;

    let game: GullyProtocolGame | null = null;

    try {
      type AnyListener = (e: unknown) => void;
      const windowListeners = new Map<string, Set<AnyListener>>();
      const canvasListeners = new Map<string, Set<AnyListener>>();
      let nextRafId = 1;

      const makeEl = (tag: string) => ({
        tagName: tag.toUpperCase(),
        className: '',
        innerHTML: '',
        width: 0,
        height: 0,
        style: {} as Record<string, string>,
        classList: { toggle() {} },
        setAttribute() {},
        getAttribute: () => null,
        appendChild(c: unknown) {
          return c;
        },
        addEventListener(type: string, fn: AnyListener) {
          if (tag === 'canvas') {
            const set = canvasListeners.get(type) ?? new Set<AnyListener>();
            set.add(fn);
            canvasListeners.set(type, set);
          }
        },
        removeEventListener(type: string, fn: AnyListener) {
          if (tag === 'canvas') {
            canvasListeners.get(type)?.delete(fn);
          }
        },
        getContext: () => null,
        getBoundingClientRect: () => ({
          width: 960,
          height: 540,
          left: 0,
          top: 0,
          right: 960,
          bottom: 540,
        }),
        querySelector: () => null,
        remove() {},
      });

      scope.document = {
        head: { appendChild: (n: unknown) => n },
        getElementById: () => null,
        createElement: (tag: string) => makeEl(tag),
      };
      scope.window = {
        innerWidth: 1280,
        innerHeight: 720,
        addEventListener(type: string, fn: AnyListener) {
          const set = windowListeners.get(type) ?? new Set<AnyListener>();
          set.add(fn);
          windowListeners.set(type, set);
        },
        removeEventListener(type: string, fn: AnyListener) {
          windowListeners.get(type)?.delete(fn);
        },
      };
      scope.requestAnimationFrame = () => nextRafId++;
      scope.cancelAnimationFrame = () => {};

      const storage = new StorageService('test_gp_controls', null);
      const { audio, calls } = createSpyAudio();

      game = new GullyProtocolGame(
        {
          container: makeEl('div') as unknown as HTMLElement,
          audio,
          storage,
          juice: new JuiceManager(),
          analytics: new AnalyticsRingBuffer(),
          mode: 'rival',
          startStage: 1,
          onExitToHub: () => {},
          onOpenLocker: () => {},
        },
        {
          overlayFactory: (root) => ({
            getCanvasMount: () => root,
            updateLayoutMode() {},
            updateHud() {},
            showIntroCard() {},
            hideIntroCard() {},
            showGameOver() {},
            hideGameOver() {},
            showReportCard() {},
            hideReportCard() {},
            destroy() {},
          }),
        },
      );

      const fireKey = (type: 'keydown' | 'keyup', code: string, repeat = false) => {
        for (const fn of windowListeners.get(type) ?? []) {
          fn({
            code,
            key: code,
            repeat,
            target: null,
            preventDefault() {},
          });
        }
      };

      // Space skips intro cleanly without burning a jump
      fireKey('keydown', 'Space', false);
      let simNow = performance.now();
      const stepFrame = (ms = 16) => {
        simNow += ms;
        game!.tick(simNow);
      };
      stepFrame(16);
      expect(game.getState().player.onGround).toBe(true);

      // Space jumps, repeat Space is ignored
      fireKey('keydown', 'Space', false);
      stepFrame(16);
      expect(game.getState().player.onGround).toBe(false);
      expect(game.getState().player.airJumpsRemaining).toBe(1);
      fireKey('keydown', 'Space', true);
      stepFrame(16);
      expect(game.getState().player.airJumpsRemaining).toBe(1);

      // ArrowUp triggers mid-air double-jump
      fireKey('keydown', 'ArrowUp', false);
      stepFrame(16);
      expect(game.getState().player.airJumpsRemaining).toBe(0);

      // KeyX triggers Danda Smash
      calls.length = 0;
      fireKey('keydown', 'KeyX', false);
      expect(calls).toContain('playDandaWhack');
      expect(game.getState().player.smashTimer).toBeGreaterThan(0);

      // ArrowLeft nudges lane subtly left
      const xBeforeLeft = game.getState().player.x;
      expect(xBeforeLeft).toBe(PLAYER_DEFAULT_X);
      fireKey('keydown', 'ArrowLeft', false);
      stepFrame(50);
      stepFrame(50);
      fireKey('keyup', 'ArrowLeft', false);
      expect(game.getState().player.x).toBeLessThan(xBeforeLeft);

      // Wait out smash cooldown, then canvas pointerdown triggers smash
      stepFrame(60);
      stepFrame(60);
      stepFrame(60);
      stepFrame(60);
      stepFrame(60);
      calls.length = 0;
      for (const fn of canvasListeners.get('pointerdown') ?? []) {
        fn({ isPrimary: true, button: 0, pointerType: 'mouse' });
      }
      expect(calls).toContain('playDandaWhack');

      game.destroy();
      game = null;
    } finally {
      game?.destroy();
      if (hadDoc) scope.document = prevDoc;
      else delete scope.document;
      if (hadWin) scope.window = prevWin;
      else delete scope.window;
      if (hadRaf) scope.requestAnimationFrame = prevRaf;
      else delete scope.requestAnimationFrame;
      if (hadCancelRaf) scope.cancelAnimationFrame = prevCancelRaf;
      else delete scope.cancelAnimationFrame;
    }
  });

  it('renders 640x360 pixel scenes with imageSmoothingEnabled=false and zero-text Stage 1 hint', () => {
    const drawnTexts: string[] = [];
    const fillRectCalls: number[] = [];

    const spyCtx = {
      imageSmoothingEnabled: true,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: '',
      textBaseline: '',
      globalAlpha: 1,
      createLinearGradient: () => ({ addColorStop() {} }),
      save() {},
      restore() {},
      translate() {},
      rotate() {},
      fillRect() {
        fillRectCalls.push(1);
      },
      strokeRect() {},
      beginPath() {},
      arc() {},
      ellipse() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      closePath() {},
      fill() {},
      stroke() {},
      fillText(text: string) {
        drawnTexts.push(text);
      },
    };

    const canvas = {
      width: 0,
      height: 0,
      getContext: () => spyCtx as unknown as CanvasRenderingContext2D,
    } as unknown as HTMLCanvasElement;

    const renderer = new GullyProtocolRenderer(canvas);
    expect(canvas.width).toBe(GP_WIDTH);
    expect(canvas.height).toBe(GP_HEIGHT);
    expect(spyCtx.imageSmoothingEnabled).toBe(false);

    // Stage 1 with zero-text hint active & stageBannerTimer=0 must emit zero text
    const s1 = createProtocolState(1, true);
    s1.stageBannerTimer = 0;
    renderer.render({
      state: s1,
      juice: new JuiceManager(),
      shakeOffset: { x: 0, y: 0 },
      elapsedSec: 0.5,
    });
    expect(drawnTexts).toEqual([]);
    expect(fillRectCalls.length).toBeGreaterThan(20);

    // Stage 2 & Stage 3 Boss render cleanly without errors
    const s2 = createProtocolState(2, false);
    s2.player.sugarRushTimer = 4.0;
    renderer.render({
      state: s2,
      juice: new JuiceManager(),
      shakeOffset: { x: 1, y: -1 },
      elapsedSec: 1.2,
    });

    const s3 = createProtocolState(3, false);
    s3.boss.active = true;
    s3.pingWaves.push({
      id: 'w1',
      x: 340,
      y: GROUND_Y - 12,
      vx: -260,
      radius: 14,
      hitPlayer: false,
      removed: false,
    });
    s3.counterOrbs.push({
      id: 'o1',
      x: 240,
      y: GROUND_Y - 38,
      vx: -240,
      vy: 0,
      radius: 13,
      reflected: false,
      consumed: false,
    });
    renderer.render({
      state: s3,
      juice: new JuiceManager(),
      shakeOffset: { x: 0, y: 0 },
      elapsedSec: 2.0,
    });
    expect(drawnTexts.some((t) => t === '99+')).toBe(true);
    renderer.destroy();
  });

  it('renders Overlay modals, thumb controls, and Report Card share with navigator.share + clipboard fallback', async () => {
    const scope = globalThis as Record<string, unknown>;
    const hadDoc = 'document' in scope;
    const prevDoc = scope.document;
    const prevNavDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

    const setNavigator = (val: unknown) => {
      Object.defineProperty(globalThis, 'navigator', {
        value: val,
        configurable: true,
        writable: true,
      });
    };

    try {
      type Listener = (e: Record<string, unknown>) => void;
      interface MockNode {
        tagName: string;
        attrs: Record<string, string>;
        style: Record<string, string>;
        textContent: string;
        innerHTML: string;
        value: string;
        listeners: Map<string, Listener[]>;
        children: MockNode[];
        classList: {
          set: Set<string>;
          toggle: (cls: string, force?: boolean) => void;
        };
        setAttribute: (k: string, v: string) => void;
        getAttribute: (k: string) => string | null;
        addEventListener: (t: string, fn: Listener) => void;
        appendChild: (c: MockNode) => MockNode;
        querySelector: (sel: string) => MockNode | null;
        remove: () => void;
        select: () => void;
      }

      const nodesByTestId = new Map<string, MockNode>();
      const registerHtmlTestIds = (html: string) => {
        const matches = [...html.matchAll(/data-testid="([^"]+)"/g)];
        for (const m of matches) {
          if (!nodesByTestId.has(m[1])) {
            const sub = createMockNode(m[1].includes('btn') ? 'button' : 'span');
            sub.setAttribute('data-testid', m[1]);
            nodesByTestId.set(m[1], sub);
          }
        }
      };
      const createMockNode = (tag: string): MockNode => {
        let htmlBacking = '';
        const node: MockNode = {
          tagName: tag.toUpperCase(),
          attrs: {},
          style: {},
          textContent: '',
          get innerHTML() {
            return htmlBacking;
          },
          set innerHTML(html: string) {
            htmlBacking = html;
            registerHtmlTestIds(html);
          },
          value: '',
          listeners: new Map(),
          children: [],
          classList: {
            set: new Set(),
            toggle(cls: string, force?: boolean) {
              if (force) this.set.add(cls);
              else this.set.delete(cls);
            },
          },
          setAttribute(k, v) {
            this.attrs[k] = v;
            if (k === 'data-testid') nodesByTestId.set(v, this);
          },
          getAttribute(k) {
            return this.attrs[k] ?? null;
          },
          addEventListener(t, fn) {
            const list = this.listeners.get(t) ?? [];
            list.push(fn);
            this.listeners.set(t, list);
          },
          appendChild(c) {
            this.children.push(c);
            return c;
          },
          querySelector(sel) {
            const m = /data-testid="([^"]+)"/.exec(sel);
            if (m && nodesByTestId.has(m[1])) {
              return nodesByTestId.get(m[1])!;
            }
            return null;
          },
          remove() {},
          select() {},
        };
        return node;
      };

      const rootNode = createMockNode('div');

      scope.document = {
        body: createMockNode('body'),
        createElement: (tag: string) => createMockNode(tag),
        execCommand: () => false,
      };

      const { audio } = createSpyAudio();
      let jumped = 0;
      let smashed = 0;
      let skipped = 0;

      const overlay = new GullyProtocolOverlay(
        rootNode as unknown as HTMLElement,
        {
          onSkipIntro: () => {
            skipped += 1;
          },
          onJump: () => {
            jumped += 1;
          },
          onSmash: () => {
            smashed += 1;
          },
          onRetryStage: () => {},
          onPlayAgain: () => {},
          onExitHome: () => {},
        },
        audio,
      );

      expect(nodesByTestId.get('gp-hud-stage')).toBeDefined();
      expect(nodesByTestId.get('gp-hud-hearts')).toBeDefined();
      expect(nodesByTestId.get('gp-hud-score')).toBeDefined();
      expect(nodesByTestId.get('gp-hud-timer')).toBeDefined();
      expect(nodesByTestId.get('gp-btn-jump')?.style.touchAction).toBe('none');
      expect(nodesByTestId.get('gp-btn-smash')?.style.touchAction).toBe('none');

      // Responsive layout class toggle
      overlay.updateLayoutMode(true);
      expect(rootNode.classList.set.has('gp-layout--portrait')).toBe(true);
      overlay.updateLayoutMode(false);
      expect(rootNode.classList.set.has('gp-layout--landscape')).toBe(true);

      // Thumb buttons fire once on pointerdown and suppress duplicate click
      const jumpBtn = nodesByTestId.get('gp-btn-jump')!;
      jumpBtn.listeners.get('pointerdown')?.forEach((fn) => fn({}));
      jumpBtn.listeners.get('click')?.forEach((fn) => fn({}));
      expect(jumped).toBe(1);

      const smashBtn = nodesByTestId.get('gp-btn-smash')!;
      smashBtn.listeners.get('pointerdown')?.forEach((fn) => fn({}));
      expect(smashed).toBe(1);

      // Intro card & skip
      overlay.showIntroCard();
      expect(nodesByTestId.get('gp-intro-card')).toBeDefined();
      nodesByTestId.get('gp-intro-skip')?.listeners.get('click')?.forEach((fn) => fn({}));
      expect(skipped).toBe(1);

      // Report card share: navigator.share first, then clipboard fallback
      const sharedPayloads: Array<{ text?: string }> = [];
      setNavigator({
        share: async (data: { text?: string }) => {
          sharedPayloads.push(data);
        },
      });

      overlay.showReportCard({
        timeMs: 84200,
        score: 3100,
        scrollBotsSmashed: 12,
        iceSticksGrabbed: 2,
        coinsAwarded: CLEAR_COINS_REWARD,
      });
      expect(nodesByTestId.get('gp-report-card')).toBeDefined();
      expect(nodesByTestId.get('gp-play-again-btn')).toBeDefined();
      expect(nodesByTestId.get('gp-explore-btn')).toBeDefined();

      const shareBtn = nodesByTestId.get('gp-share-btn')!;
      shareBtn.listeners.get('click')?.forEach((fn) => fn({}));
      await Promise.resolve();
      expect(sharedPayloads.length).toBe(1);
      expect(sharedPayloads[0].text).toContain('GULLY PROTOCOL: 1998');

      // Clipboard fallback when navigator.share is unavailable
      const copiedTexts: string[] = [];
      setNavigator({
        clipboard: {
          writeText: async (text: string) => {
            copiedTexts.push(text);
          },
        },
      });
      shareBtn.listeners.get('click')?.forEach((fn) => fn({}));
      await Promise.resolve();
      expect(copiedTexts.length).toBe(1);
      expect(copiedTexts[0]).toContain('Scroll Bots Smashed: 12');

      overlay.destroy();
    } finally {
      if (hadDoc) scope.document = prevDoc;
      else delete scope.document;
      if (prevNavDescriptor) {
        Object.defineProperty(globalThis, 'navigator', prevNavDescriptor);
      } else {
        delete scope.navigator;
      }
    }
  });
});
