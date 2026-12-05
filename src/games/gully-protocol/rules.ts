import {
  BOSS_MAX_HITS,
  BOSS_X,
  BOSS_Y,
  COYOTE_TIME_SEC,
  DOUBLE_JUMP_VELOCITY,
  GP_WIDTH,
  GRAVITY,
  GROUND_Y,
  INVULN_DURATION_SEC,
  JUMP_BUFFER_SEC,
  JUMP_VELOCITY,
  MARBLE_MAGNET_RADIUS,
  MARBLE_MAGNET_SPEED,
  MAX_HEARTS,
  PLAYER_DEFAULT_X,
  PLAYER_HEIGHT,
  PLAYER_MAX_X,
  PLAYER_MIN_X,
  PLAYER_NUDGE_SPEED,
  PLAYER_WIDTH,
  SMASH_COOLDOWN_SEC,
  SMASH_DURATION_SEC,
  STAGE_DESCRIPTORS,
  STAGE_HINT_DURATION_SEC,
  SUGAR_RUSH_DURATION_SEC,
  TV_STATIC_DURATION_SEC,
  type IceStickPickup,
  type MarblePickup,
  type PlatformLedge,
  type ProtocolEvent,
  type ProtocolHudSnapshot,
  type ProtocolInputState,
  type ProtocolState,
  type PuddleHazard,
  type ScrollBot,
  type StageNumber,
} from './types';

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

interface StageEntities {
  platforms: PlatformLedge[];
  puddles: PuddleHazard[];
  bots: ScrollBot[];
  marbles: MarblePickup[];
  iceSticks: IceStickPickup[];
}

function buildMarbleArc(
  prefix: string,
  startX: number,
  count: number,
  spacingX: number,
  baseY: number,
  peakLift: number,
  colorOffset: number,
): MarblePickup[] {
  const result: MarblePickup[] = [];
  for (let i = 0; i < count; i++) {
    const t = count <= 1 ? 0.5 : i / (count - 1);
    const arc = Math.sin(t * Math.PI) * peakLift;
    result.push({
      id: `${prefix}-m-${i}`,
      x: startX + i * spacingX,
      y: Math.round(baseY - arc),
      colorIndex: (i + colorOffset) % 5,
      collected: false,
    });
  }
  return result;
}

function buildStageEntities(stage: StageNumber): StageEntities {
  if (stage === 1) {
    const platforms: PlatformLedge[] = [
      { id: 's1-p1', x: 1180, y: 244, width: 110, height: 14, kind: 'brick' },
      { id: 's1-p2', x: 2240, y: 238, width: 92, height: 16, kind: 'scooter' },
      { id: 's1-p3', x: 3260, y: 244, width: 120, height: 14, kind: 'brick' },
      { id: 's1-p4', x: 4220, y: 234, width: 112, height: 14, kind: 'brick' },
    ];

    const puddles: PuddleHazard[] = [
      { id: 's1-pud1', x: 640, width: 48 },
      { id: 's1-pud2', x: 1580, width: 54 },
      { id: 's1-pud3', x: 2640, width: 52 },
      { id: 's1-pud4', x: 3680, width: 56 },
      { id: 's1-pud5', x: 4580, width: 50 },
    ];

    const botSpecs: Array<{
      x: number;
      y: number;
      amp: number;
      variant: ScrollBot['variant'];
    }> = [
      { x: 920, y: GROUND_Y - 24, amp: 8, variant: 'scroll' },
      { x: 1380, y: GROUND_Y - 56, amp: 12, variant: 'ping' },
      { x: 1920, y: GROUND_Y - 24, amp: 7, variant: 'scroll' },
      { x: 2460, y: GROUND_Y - 72, amp: 14, variant: 'spam' },
      { x: 2940, y: GROUND_Y - 24, amp: 8, variant: 'scroll' },
      { x: 3120, y: GROUND_Y - 48, amp: 10, variant: 'ping' },
      { x: 3480, y: GROUND_Y - 24, amp: 9, variant: 'spam' },
      { x: 3960, y: GROUND_Y - 60, amp: 14, variant: 'ping' },
      { x: 4380, y: GROUND_Y - 24, amp: 8, variant: 'scroll' },
      { x: 4820, y: GROUND_Y - 44, amp: 12, variant: 'spam' },
    ];

    const bots: ScrollBot[] = botSpecs.map((spec, idx) => ({
      id: `s1-bot-${idx}`,
      x: spec.x,
      baseY: spec.y,
      y: spec.y,
      bobPhase: idx * 0.9,
      bobAmp: spec.amp,
      speedOffset: 16 + (idx % 3) * 8,
      variant: spec.variant,
      smashed: false,
    }));

    const marbles: MarblePickup[] = [
      ...buildMarbleArc('s1-a', 380, 4, 34, GROUND_Y - 22, 0, 0),
      ...buildMarbleArc('s1-b', 610, 5, 28, GROUND_Y - 34, 46, 1),
      ...buildMarbleArc('s1-c', 1190, 4, 28, 222, 8, 2),
      ...buildMarbleArc('s1-d', 1550, 5, 28, GROUND_Y - 34, 48, 3),
      ...buildMarbleArc('s1-e', 2245, 4, 26, 214, 10, 4),
      ...buildMarbleArc('s1-f', 2615, 4, 30, GROUND_Y - 36, 42, 0),
      ...buildMarbleArc('s1-g', 3270, 4, 30, 222, 10, 2),
      ...buildMarbleArc('s1-h', 3655, 5, 28, GROUND_Y - 36, 48, 1),
      ...buildMarbleArc('s1-i', 4230, 4, 28, 210, 12, 3),
      ...buildMarbleArc('s1-j', 4560, 4, 30, GROUND_Y - 36, 42, 4),
    ];

    return {
      platforms,
      puddles,
      bots,
      marbles,
      iceSticks: [],
    };
  }

  if (stage === 2) {
    const platforms: PlatformLedge[] = [
      { id: 's2-p1', x: 1020, y: 238, width: 132, height: 14, kind: 'chai-awning' },
      { id: 's2-p2', x: 1960, y: 224, width: 118, height: 14, kind: 'chai-awning' },
      { id: 's2-p3', x: 2980, y: 238, width: 134, height: 14, kind: 'chai-awning' },
      { id: 's2-p4', x: 4060, y: 222, width: 126, height: 14, kind: 'chai-awning' },
      { id: 's2-p5', x: 4920, y: 238, width: 116, height: 14, kind: 'brick' },
    ];

    const puddles: PuddleHazard[] = [
      { id: 's2-pud1', x: 840, width: 52 },
      { id: 's2-pud2', x: 1720, width: 58 },
      { id: 's2-pud3', x: 2660, width: 54 },
      { id: 's2-pud4', x: 3740, width: 60 },
      { id: 's2-pud5', x: 4620, width: 56 },
    ];

    const botSpecs: Array<{
      x: number;
      y: number;
      amp: number;
      variant: ScrollBot['variant'];
    }> = [
      { x: 540, y: GROUND_Y - 24, amp: 8, variant: 'scroll' },
      { x: 1090, y: GROUND_Y - 24, amp: 8, variant: 'ping' },
      { x: 1340, y: GROUND_Y - 58, amp: 14, variant: 'spam' },
      { x: 1520, y: GROUND_Y - 24, amp: 10, variant: 'scroll' },
      { x: 2040, y: GROUND_Y - 24, amp: 10, variant: 'ping' },
      { x: 2260, y: GROUND_Y - 68, amp: 14, variant: 'spam' },
      { x: 2440, y: GROUND_Y - 24, amp: 9, variant: 'scroll' },
      { x: 3060, y: GROUND_Y - 24, amp: 8, variant: 'ping' },
      { x: 3440, y: GROUND_Y - 52, amp: 14, variant: 'spam' },
      { x: 3620, y: GROUND_Y - 24, amp: 10, variant: 'scroll' },
      { x: 4140, y: GROUND_Y - 24, amp: 10, variant: 'ping' },
      { x: 4400, y: GROUND_Y - 64, amp: 16, variant: 'spam' },
      { x: 5140, y: GROUND_Y - 24, amp: 9, variant: 'scroll' },
      { x: 5440, y: GROUND_Y - 54, amp: 12, variant: 'ping' },
    ];

    const bots: ScrollBot[] = botSpecs.map((spec, idx) => ({
      id: `s2-bot-${idx}`,
      x: spec.x,
      baseY: spec.y,
      y: spec.y,
      bobPhase: idx * 0.75,
      bobAmp: spec.amp,
      speedOffset: 22 + (idx % 4) * 8,
      variant: spec.variant,
      smashed: false,
    }));

    const iceSticks: IceStickPickup[] = [
      { id: 's2-ice-1', x: 670, y: GROUND_Y - 46, collected: false },
      { id: 's2-ice-2', x: 3260, y: GROUND_Y - 52, collected: false },
    ];

    const marbles: MarblePickup[] = [
      ...buildMarbleArc('s2-a', 360, 4, 30, GROUND_Y - 22, 0, 0),
      ...buildMarbleArc('s2-b', 815, 6, 30, GROUND_Y - 44, 38, 1),
      ...buildMarbleArc('s2-c', 1030, 5, 28, 214, 8, 2),
      ...buildMarbleArc('s2-d', 1320, 6, 32, GROUND_Y - 62, 18, 3),
      ...buildMarbleArc('s2-e', 1970, 4, 28, 200, 8, 4),
      ...buildMarbleArc('s2-f', 2635, 5, 28, GROUND_Y - 38, 44, 0),
      ...buildMarbleArc('s2-g', 2990, 5, 28, 214, 10, 1),
      ...buildMarbleArc('s2-h', 3420, 6, 32, GROUND_Y - 58, 18, 2),
      ...buildMarbleArc('s2-i', 4070, 4, 30, 198, 10, 3),
      ...buildMarbleArc('s2-j', 4595, 5, 28, GROUND_Y - 38, 44, 4),
      ...buildMarbleArc('s2-k', 5240, 5, 32, GROUND_Y - 28, 22, 1),
    ];

    return {
      platforms,
      puddles,
      bots,
      marbles,
      iceSticks,
    };
  }

  // Stage 3 approach -> Boss Arena
  const platforms: PlatformLedge[] = [
    { id: 's3-p1', x: 640, y: 240, width: 108, height: 14, kind: 'brick' },
  ];

  const puddles: PuddleHazard[] = [
    { id: 's3-pud1', x: 460, width: 48 },
  ];

  const bots: ScrollBot[] = [
    {
      id: 's3-bot-0',
      x: 560,
      baseY: GROUND_Y - 48,
      y: GROUND_Y - 48,
      bobPhase: 0.4,
      bobAmp: 10,
      speedOffset: 24,
      variant: 'ping',
      smashed: false,
    },
    {
      id: 's3-bot-1',
      x: 880,
      baseY: GROUND_Y - 24,
      y: GROUND_Y - 24,
      bobPhase: 1.5,
      bobAmp: 8,
      speedOffset: 28,
      variant: 'spam',
      smashed: false,
    },
    {
      id: 's3-bot-2',
      x: 1180,
      baseY: GROUND_Y - 56,
      y: GROUND_Y - 56,
      bobPhase: 2.3,
      bobAmp: 12,
      speedOffset: 26,
      variant: 'scroll',
      smashed: false,
    },
  ];

  const iceSticks: IceStickPickup[] = [
    { id: 's3-ice-1', x: 1020, y: GROUND_Y - 50, collected: false },
  ];

  const marbles: MarblePickup[] = [
    ...buildMarbleArc('s3-a', 340, 4, 30, GROUND_Y - 22, 0, 2),
    ...buildMarbleArc('s3-b', 650, 4, 26, 218, 10, 4),
    ...buildMarbleArc('s3-c', 1120, 5, 30, GROUND_Y - 30, 34, 0),
  ];

  return {
    platforms,
    puddles,
    bots,
    marbles,
    iceSticks,
  };
}

function createFreshPlayer(): ProtocolState['player'] {
  return {
    x: PLAYER_DEFAULT_X,
    y: GROUND_Y,
    vy: 0,
    onGround: true,
    coyoteTimer: COYOTE_TIME_SEC,
    jumpBufferTimer: 0,
    airJumpsRemaining: 1,
    smashTimer: 0,
    smashCooldown: 0,
    invulnTimer: 0,
    sugarRushTimer: 0,
    runCycle: 0,
    squashTimer: 0,
    facing: 1,
  };
}

export function createProtocolState(
  startStage: StageNumber = 1,
  showInitialHint = false,
): ProtocolState {
  const stage: StageNumber =
    startStage === 2 ? 2 : startStage === 3 ? 3 : 1;
  const descriptor = STAGE_DESCRIPTORS[stage];
  const entities = buildStageEntities(stage);

  return {
    stage,
    phase: 'playing',
    cleared: false,
    hearts: MAX_HEARTS,
    maxHearts: MAX_HEARTS,
    score: 0,
    stageStartScore: 0,
    runTimeMs: 0,
    stageElapsedSec: 0,
    scrollX: 0,
    stageLength: descriptor.length,
    scrollSpeed: descriptor.scrollSpeed,
    scrollBotsSmashed: 0,
    iceSticksGrabbed: 0,
    marblesCollected: 0,
    stageBannerTimer: 2.6,
    tvStaticTimer: 0,
    hintTimer: stage === 1 && showInitialHint ? STAGE_HINT_DURATION_SEC : 0,
    player: createFreshPlayer(),
    platforms: entities.platforms,
    puddles: entities.puddles,
    bots: entities.bots,
    marbles: entities.marbles,
    iceSticks: entities.iceSticks,
    pingWaves: [],
    counterOrbs: [],
    boss: {
      active: false,
      x: BOSS_X,
      y: BOSS_Y,
      hits: 0,
      maxHits: BOSS_MAX_HITS,
      attackTimer: 0.9,
      attackIndex: 0,
      hitFlashTimer: 0,
      ringBellTimer: 0,
      defeated: false,
    },
    popups: [],
    nextPopupId: 1,
    nextProjectileId: 1,
  };
}

export function loadStageIntoState(
  state: ProtocolState,
  stage: StageNumber,
  options?: { isRetry?: boolean; showHint?: boolean },
): void {
  const descriptor = STAGE_DESCRIPTORS[stage];
  const entities = buildStageEntities(stage);
  const isRetry = Boolean(options?.isRetry);

  state.stage = stage;
  state.phase = 'playing';
  state.cleared = false;
  state.scrollX = 0;
  state.stageElapsedSec = 0;
  state.stageLength = descriptor.length;
  state.scrollSpeed = descriptor.scrollSpeed;
  state.stageBannerTimer = 2.6;
  state.tvStaticTimer = 0;

  if (isRetry) {
    state.hearts = MAX_HEARTS;
    state.score = state.stageStartScore;
    state.player = createFreshPlayer();
  } else {
    state.stageStartScore = state.score;
    state.hearts = Math.min(MAX_HEARTS, state.hearts + 1);
    state.player.x = PLAYER_DEFAULT_X;
    state.player.y = GROUND_Y;
    state.player.vy = 0;
    state.player.onGround = true;
    state.player.coyoteTimer = COYOTE_TIME_SEC;
    state.player.jumpBufferTimer = 0;
    state.player.airJumpsRemaining = 1;
    state.player.smashTimer = 0;
    state.player.smashCooldown = 0;
    state.player.invulnTimer = 0.5;
  }

  if (stage === 1 && options?.showHint) {
    state.hintTimer = STAGE_HINT_DURATION_SEC;
  } else if (stage !== 1) {
    state.hintTimer = 0;
  }

  state.platforms = entities.platforms;
  state.puddles = entities.puddles;
  state.bots = entities.bots;
  state.marbles = entities.marbles;
  state.iceSticks = entities.iceSticks;
  state.pingWaves = [];
  state.counterOrbs = [];
  state.boss = {
    active: false,
    x: BOSS_X,
    y: BOSS_Y,
    hits: 0,
    maxHits: BOSS_MAX_HITS,
    attackTimer: 0.9,
    attackIndex: 0,
    hitFlashTimer: 0,
    ringBellTimer: 0,
    defeated: false,
  };
}

export function spawnWorldPopup(
  state: ProtocolState,
  x: number,
  y: number,
  text: string,
  color = '#facc15',
): void {
  if (!text) return;
  if (state.popups.length >= 16) {
    state.popups.shift();
  }
  state.popups.push({
    id: `gp-pop-${state.nextPopupId++}`,
    x: clamp(x, 36, GP_WIDTH - 36),
    y: clamp(y, 44, GROUND_Y - 12),
    vy: -36,
    text,
    color,
    age: 0,
    life: 0.85,
  });
}

export function requestJump(state: ProtocolState): void {
  if (state.phase !== 'playing') return;
  state.player.jumpBufferTimer = JUMP_BUFFER_SEC;
}

export function requestSmash(state: ProtocolState): boolean {
  if (state.phase !== 'playing') return false;
  if (state.player.smashCooldown > 0) return false;
  state.player.smashTimer = SMASH_DURATION_SEC;
  state.player.smashCooldown = SMASH_COOLDOWN_SEC;
  return true;
}

function tryConsumeBufferedJump(
  state: ProtocolState,
  events: ProtocolEvent[],
): void {
  const player = state.player;
  if (player.jumpBufferTimer <= 0) return;

  if (player.onGround || player.coyoteTimer > 0) {
    player.vy = JUMP_VELOCITY;
    player.onGround = false;
    player.coyoteTimer = 0;
    player.jumpBufferTimer = 0;
    player.airJumpsRemaining = 1;
    player.squashTimer = 0.14;
    events.push({
      type: 'jumped',
      isDoubleJump: false,
      pos: { x: player.x, y: player.y },
    });
    return;
  }

  if (player.airJumpsRemaining > 0) {
    player.vy = DOUBLE_JUMP_VELOCITY;
    player.onGround = false;
    player.jumpBufferTimer = 0;
    player.airJumpsRemaining = 0;
    player.squashTimer = 0.12;
    events.push({
      type: 'jumped',
      isDoubleJump: true,
      pos: { x: player.x, y: player.y },
    });
  }
}

function applyPlayerDamage(
  state: ProtocolState,
  source: 'bot' | 'puddle' | 'ping-wave',
  events: ProtocolEvent[],
): boolean {
  const player = state.player;
  if (player.sugarRushTimer > 0 || player.invulnTimer > 0 || state.phase !== 'playing') {
    return false;
  }

  state.hearts = Math.max(0, state.hearts - 1);
  player.invulnTimer = INVULN_DURATION_SEC;
  state.tvStaticTimer = TV_STATIC_DURATION_SEC;
  spawnWorldPopup(state, player.x, player.y - 40, 'STATIC! -1 ♥', '#f87171');

  events.push({
    type: 'player-hit',
    pos: { x: player.x, y: player.y - 16 },
    heartsRemaining: state.hearts,
    source,
  });

  if (state.hearts <= 0) {
    state.phase = 'game-over';
    events.push({
      type: 'game-over',
      stage: state.stage,
      timeMs: Math.round(state.runTimeMs),
      score: state.score,
    });
    return true;
  }

  return false;
}

function getSupportingPlatform(
  state: ProtocolState,
  prevY: number,
  nextY: number,
  vy: number,
): PlatformLedge | null {
  if (vy < 0) return null;
  const playerWorldX = state.scrollX + state.player.x;
  let best: PlatformLedge | null = null;

  for (let i = 0; i < state.platforms.length; i++) {
    const plat = state.platforms[i];
    if (
      playerWorldX >= plat.x - 8 &&
      playerWorldX <= plat.x + plat.width + 8 &&
      prevY <= plat.y + 6 &&
      nextY >= plat.y
    ) {
      if (!best || plat.y < best.y) {
        best = plat;
      }
    }
  }
  return best;
}

export function stepProtocolSimulation(
  state: ProtocolState,
  rawDt: number,
  input?: ProtocolInputState,
): ProtocolEvent[] {
  const dt = clamp(Number.isFinite(rawDt) ? rawDt : 0, 0, 0.1);
  const events: ProtocolEvent[] = [];

  // Update floating popups even after victory/game-over so animations finish cleanly
  if (state.popups.length > 0 && dt > 0) {
    let writeIdx = 0;
    for (let i = 0; i < state.popups.length; i++) {
      const pop = state.popups[i];
      pop.age += dt;
      if (pop.age >= pop.life) continue;
      pop.y += pop.vy * dt;
      pop.vy *= Math.exp(-2.5 * dt);
      state.popups[writeIdx++] = pop;
    }
    state.popups.length = writeIdx;
  }

  if (state.tvStaticTimer > 0) {
    state.tvStaticTimer = Math.max(0, state.tvStaticTimer - dt);
  }
  if (state.boss.hitFlashTimer > 0) {
    state.boss.hitFlashTimer = Math.max(0, state.boss.hitFlashTimer - dt);
  }
  if (state.boss.ringBellTimer > 0) {
    state.boss.ringBellTimer = Math.max(0, state.boss.ringBellTimer - dt);
  }

  if (state.phase !== 'playing' || dt <= 0) {
    return events;
  }

  state.runTimeMs += dt * 1000;
  state.stageElapsedSec += dt;

  if (state.stageBannerTimer > 0) {
    state.stageBannerTimer = Math.max(0, state.stageBannerTimer - dt);
  }
  if (state.hintTimer > 0) {
    state.hintTimer = Math.max(0, state.hintTimer - dt);
  }

  const player = state.player;
  const wasSugarRush = player.sugarRushTimer > 0;
  if (player.sugarRushTimer > 0) {
    player.sugarRushTimer = Math.max(0, player.sugarRushTimer - dt);
    if (wasSugarRush && player.sugarRushTimer <= 0) {
      events.push({ type: 'sugar-rush-end' });
    }
  }

  if (player.invulnTimer > 0) {
    player.invulnTimer = Math.max(0, player.invulnTimer - dt);
  }
  if (player.smashTimer > 0) {
    player.smashTimer = Math.max(0, player.smashTimer - dt);
  }
  if (player.smashCooldown > 0) {
    player.smashCooldown = Math.max(0, player.smashCooldown - dt);
  }
  if (player.squashTimer > 0) {
    player.squashTimer = Math.max(0, player.squashTimer - dt);
  }

  // Horizontal lane nudge
  const moveX = clamp(input?.moveX ?? 0, -1, 1);
  if (moveX !== 0) {
    player.x = clamp(
      player.x + moveX * PLAYER_NUDGE_SPEED * dt,
      PLAYER_MIN_X,
      PLAYER_MAX_X,
    );
  }

  // Coyote time decay while airborne before jump check
  const wasOnGround = player.onGround;
  if (!wasOnGround && player.coyoteTimer > 0) {
    player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
  }

  // Try buffered jump (ground / coyote / double-jump)
  tryConsumeBufferedJump(state, events);

  if (player.jumpBufferTimer > 0) {
    player.jumpBufferTimer = Math.max(0, player.jumpBufferTimer - dt);
  }

  // Vertical integration
  const prevY = player.y;
  player.vy += GRAVITY * dt;
  const nextY = prevY + player.vy * dt;

  // Resolve ground or one-way platform landing
  const plat = getSupportingPlatform(state, prevY, nextY, player.vy);
  if (nextY >= GROUND_Y) {
    if (!wasOnGround && player.vy > 140) {
      player.squashTimer = 0.11;
    }
    player.y = GROUND_Y;
    player.vy = 0;
    player.onGround = true;
    player.coyoteTimer = COYOTE_TIME_SEC;
    player.airJumpsRemaining = 1;
  } else if (plat) {
    if (!wasOnGround && player.vy > 140) {
      player.squashTimer = 0.1;
    }
    player.y = plat.y;
    player.vy = 0;
    player.onGround = true;
    player.coyoteTimer = COYOTE_TIME_SEC;
    player.airJumpsRemaining = 1;
  } else {
    player.y = nextY;
    player.onGround = false;
    if (wasOnGround && player.vy >= 0) {
      // Just stepped off a ledge without jumping: keep full 100ms coyote window minus elapsed sub-step
      player.coyoteTimer = Math.max(0, COYOTE_TIME_SEC - dt);
    }
  }

  // If player just landed while holding an unexpired jump buffer (<120ms), trigger immediately
  if (player.onGround && player.jumpBufferTimer > 0) {
    tryConsumeBufferedJump(state, events);
  }

  // Scroll forward unless Stage 3 Boss Arena is locked
  const sugarBoost = player.sugarRushTimer > 0 ? 1.28 : 1;
  const speed = state.scrollSpeed * sugarBoost;

  if (!state.boss.active) {
    state.scrollX += speed * dt;
    player.runCycle += dt * (player.sugarRushTimer > 0 ? 16 : 11);
  } else {
    player.runCycle += dt * 9;
  }

  const playerCenterX = player.x;
  const playerCenterY = player.y - PLAYER_HEIGHT * 0.5;
  const smashActive = player.smashTimer > 0;
  const smashMinX = player.x - 12;
  const smashMaxX = player.x + 76;
  const smashMinY = player.y - 68;
  const smashMaxY = player.y + 12;

  // Collectible glass marbles (+ magnetism during Sugar Rush)
  for (let i = 0; i < state.marbles.length; i++) {
    const marble = state.marbles[i];
    if (marble.collected) continue;

    let screenX = marble.x - state.scrollX;
    if (screenX < -40) continue;

    if (player.sugarRushTimer > 0) {
      const dx = playerCenterX - screenX;
      const dy = playerCenterY - marble.y;
      const d = Math.hypot(dx, dy);
      if (d <= MARBLE_MAGNET_RADIUS && d > 1) {
        const pull = Math.min(d, MARBLE_MAGNET_SPEED * dt);
        marble.x += (dx / d) * pull;
        marble.y += (dy / d) * pull;
        screenX = marble.x - state.scrollX;
      }
    }

    if (
      Math.abs(screenX - playerCenterX) <= 18 &&
      Math.abs(marble.y - playerCenterY) <= 22
    ) {
      marble.collected = true;
      state.marblesCollected += 1;
      state.score += 25;
      spawnWorldPopup(state, screenX, marble.y - 10, '+25', '#38bdf8');
      events.push({
        type: 'marble-collected',
        pos: { x: screenX, y: marble.y },
        points: 25,
      });
    }
  }

  // ₹1 Orange Ice-Stick pickups ("Sugar Rush")
  for (let i = 0; i < state.iceSticks.length; i++) {
    const ice = state.iceSticks[i];
    if (ice.collected) continue;

    const screenX = ice.x - state.scrollX;
    if (
      Math.abs(screenX - playerCenterX) <= 24 &&
      Math.abs(ice.y - playerCenterY) <= 26
    ) {
      ice.collected = true;
      state.iceSticksGrabbed += 1;
      state.score += 150;
      player.sugarRushTimer = SUGAR_RUSH_DURATION_SEC;
      spawnWorldPopup(state, screenX, ice.y - 18, 'SUGAR RUSH! 6s', '#fb923c');
      events.push({
        type: 'sugar-rush-start',
        pos: { x: screenX, y: ice.y },
      });
    }
  }

  // Hovering Scroll Bots
  for (let i = 0; i < state.bots.length; i++) {
    const bot = state.bots[i];
    if (bot.smashed) continue;

    bot.x -= bot.speedOffset * dt;
    bot.bobPhase += dt * 4.2;
    bot.y = bot.baseY + Math.sin(bot.bobPhase) * bot.bobAmp;

    const screenX = bot.x - state.scrollX;
    if (screenX < -60 || screenX > GP_WIDTH + 90) continue;

    const inSmashBox =
      smashActive &&
      screenX >= smashMinX &&
      screenX <= smashMaxX &&
      bot.y >= smashMinY &&
      bot.y <= smashMaxY;

    const collidingBody =
      Math.abs(screenX - playerCenterX) <= PLAYER_WIDTH * 0.5 + 11 &&
      Math.abs(bot.y - playerCenterY) <= PLAYER_HEIGHT * 0.5 + 10;

    if (inSmashBox || (collidingBody && player.sugarRushTimer > 0)) {
      bot.smashed = true;
      state.scrollBotsSmashed += 1;
      const viaSugarRush = !inSmashBox && player.sugarRushTimer > 0;
      const points = viaSugarRush ? 120 : 100;
      state.score += points;
      const quips = ['UNPLUGGED!', 'NO SIGNAL!', 'MUTED!', 'SUGAR SMASH!'];
      const quip = viaSugarRush
        ? 'SUGAR SMASH!'
        : quips[state.scrollBotsSmashed % 3];
      spawnWorldPopup(state, screenX, bot.y - 16, `${quip} +${points}`, '#facc15');
      events.push({
        type: 'bot-smashed',
        pos: { x: screenX, y: bot.y },
        viaSugarRush,
        points,
      });
      continue;
    }

    if (collidingBody) {
      if (applyPlayerDamage(state, 'bot', events)) {
        return events;
      }
    }
  }

  // Street puddles on ground
  if (player.onGround && player.y >= GROUND_Y - 2) {
    const playerWorldX = state.scrollX + player.x;
    for (let i = 0; i < state.puddles.length; i++) {
      const puddle = state.puddles[i];
      if (
        playerWorldX >= puddle.x + 6 &&
        playerWorldX <= puddle.x + puddle.width - 6
      ) {
        if (applyPlayerDamage(state, 'puddle', events)) {
          return events;
        }
        break;
      }
    }
  }

  // Stage progression or Stage 3 Boss activation
  if (!state.boss.active && state.scrollX >= state.stageLength) {
    if (state.stage === 1) {
      loadStageIntoState(state, 2, { isRetry: false });
      events.push({ type: 'stage-clear', fromStage: 1, toStage: 2 });
      return events;
    }
    if (state.stage === 2) {
      loadStageIntoState(state, 3, { isRetry: false });
      events.push({ type: 'stage-clear', fromStage: 2, toStage: 3 });
      return events;
    }
    if (state.stage === 3) {
      state.scrollX = state.stageLength;
      state.boss.active = true;
      state.boss.attackTimer = 0.7;
      state.boss.attackIndex = 0;
      state.stageBannerTimer = 2.4;
      spawnWorldPopup(state, BOSS_X, BOSS_Y - 46, 'BOSS: CURFEW BELL!', '#f87171');
    }
  }

  // Stage 3 Giant Notification Bell Boss fight
  if (state.boss.active && !state.boss.defeated) {
    const boss = state.boss;
    boss.attackTimer -= dt;
    if (boss.attackTimer <= 0) {
      const idx = boss.attackIndex++;
      boss.ringBellTimer = 0.35;

      // Alternate sweeping Red Ping-Waves and Golden Counter-Orbs cleanly
      const spawnOrb = idx % 2 === 1;
      if (spawnOrb) {
        state.counterOrbs.push({
          id: `gp-orb-${state.nextProjectileId++}`,
          x: boss.x - 30,
          y: GROUND_Y - 38,
          vx: -235 - Math.min(45, boss.hits * 9),
          vy: 0,
          radius: 13,
          reflected: false,
          consumed: false,
        });
      } else {
        state.pingWaves.push({
          id: `gp-wave-${state.nextProjectileId++}`,
          x: boss.x - 28,
          y: GROUND_Y - 12,
          vx: -265 - Math.min(55, boss.hits * 11),
          radius: 14,
          hitPlayer: false,
          removed: false,
        });
      }

      const cadence = Math.max(1.25, 1.75 - boss.hits * 0.08);
      boss.attackTimer = cadence;
    }

    // Step Red Ping-Waves
    for (let i = 0; i < state.pingWaves.length; i++) {
      const wave = state.pingWaves[i];
      if (wave.removed) continue;
      wave.x += wave.vx * dt;
      if (wave.x < -40) {
        wave.removed = true;
        continue;
      }

      if (
        !wave.hitPlayer &&
        Math.abs(wave.x - playerCenterX) <= wave.radius + 9 &&
        player.y >= wave.y - wave.radius - 2
      ) {
        wave.hitPlayer = true;
        if (applyPlayerDamage(state, 'ping-wave', events)) {
          return events;
        }
      }
    }
    state.pingWaves = state.pingWaves.filter((w) => !w.removed);

    // Step Golden Counter-Orbs
    for (let i = 0; i < state.counterOrbs.length; i++) {
      const orb = state.counterOrbs[i];
      if (orb.consumed) continue;

      orb.x += orb.vx * dt;
      orb.y += orb.vy * dt;

      if (!orb.reflected) {
        const orbReachX =
          smashActive &&
          orb.x >= player.x - 16 &&
          orb.x <= player.x + 88 &&
          orb.y >= player.y - 84 &&
          orb.y <= player.y + 18;

        if (orbReachX) {
          orb.reflected = true;
          const dx = boss.x - orb.x;
          const dy = boss.y - orb.y;
          const distToBoss = Math.max(1, Math.hypot(dx, dy));
          const reflectSpeed = 580;
          orb.vx = (dx / distToBoss) * reflectSpeed;
          orb.vy = (dy / distToBoss) * reflectSpeed;
          spawnWorldPopup(state, orb.x, orb.y - 18, 'RETURN TO SENDER!', '#facc15');
          events.push({
            type: 'orb-reflected',
            pos: { x: orb.x, y: orb.y },
          });
          continue;
        }

        if (orb.x < -30) {
          orb.consumed = true;
        }
      } else {
        if (orb.x >= boss.x - 30) {
          orb.consumed = true;
          boss.hits += 1;
          boss.hitFlashTimer = 0.28;
          state.score += 200;

          const hitQuips = [
            'MUTED! 1/5',
            'DO NOT DISTURB! 2/5',
            'UNSUBSCRIBED! 3/5',
            'AIRPLANE MODE! 4/5',
            'UNPLUGGED!! 5/5',
          ];
          spawnWorldPopup(
            state,
            boss.x - 28,
            boss.y - 42,
            hitQuips[clamp(boss.hits - 1, 0, 4)],
            '#4ade80',
          );

          events.push({
            type: 'boss-hit',
            hits: boss.hits,
            maxHits: boss.maxHits,
            pos: { x: boss.x, y: boss.y },
          });

          if (boss.hits >= boss.maxHits) {
            boss.defeated = true;
            state.cleared = true;
            state.phase = 'victory';
            state.score += 500 + state.hearts * 100;
            events.push({
              type: 'victory',
              timeMs: Math.round(state.runTimeMs),
              score: state.score,
              scrollBotsSmashed: state.scrollBotsSmashed,
              iceSticksGrabbed: state.iceSticksGrabbed,
            });
            return events;
          }
        }
      }
    }
    state.counterOrbs = state.counterOrbs.filter((o) => !o.consumed);
  }

  return events;
}

export function getProtocolHudSnapshot(
  state: ProtocolState,
): ProtocolHudSnapshot {
  const descriptor = STAGE_DESCRIPTORS[state.stage];
  const progressRatio = clamp(state.scrollX / Math.max(1, state.stageLength), 0, 1);

  return {
    stage: state.stage,
    timeLabel: descriptor.timeLabel,
    stageTitle: descriptor.title,
    episodeTitle: descriptor.episodeTitle,
    phase: state.phase,
    hearts: state.hearts,
    maxHearts: state.maxHearts,
    score: state.score,
    runTimeMs: Math.round(state.runTimeMs),
    progressRatio,
    sugarRushTimer: state.player.sugarRushTimer,
    bossActive: state.boss.active,
    bossHits: state.boss.hits,
    bossMaxHits: state.boss.maxHits,
    scrollBotsSmashed: state.scrollBotsSmashed,
    iceSticksGrabbed: state.iceSticksGrabbed,
  };
}

export function formatProtocolTime(timeMs: number): string {
  const safeMs = Number.isFinite(timeMs) ? Math.max(0, Math.round(timeMs)) : 0;
  const totalTenths = Math.floor(safeMs / 100);
  const tenths = totalTenths % 10;
  const totalSec = Math.floor(totalTenths / 10);
  const secs = totalSec % 60;
  const mins = Math.floor(totalSec / 60);
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return `${mm}:${ss}.${tenths}`;
}

export function buildProtocolShareText(params: {
  timeMs: number;
  score: number;
  scrollBotsSmashed: number;
  iceSticksGrabbed: number;
  cleared?: boolean;
}): string {
  const timeStr = formatProtocolTime(params.timeMs);
  const statusLine =
    params.cleared === false
      ? 'Caught by the 6:30 PM Curfew!'
      : 'Unplugged The Giant Notification Bell & saved Summer Vacation!';
  return [
    'GULLY PROTOCOL: 1998 — Street Report Card',
    statusLine,
    `Time: ${timeStr} | Score: ${Math.max(0, Math.round(params.score))}`,
    `Scroll Bots Smashed: ${Math.max(0, Math.round(params.scrollBotsSmashed))} | Orange Ice-Sticks: ${Math.max(0, Math.round(params.iceSticksGrabbed))}`,
    'Play 90s street classics in GULLY LEGENDS!',
  ].join('\n');
}
