import { clamp, lerp } from '../../engine/math';
import type {
  AirStrikeGesture,
  AttemptSummary,
  FielderState,
  FlipEvaluation,
  FlipQuality,
  GilliBody,
  GilliDandaState,
  GilliEvent,
  GilliHudSnapshot,
  RoofLedge,
  StreetProp,
} from './types';

export const MAX_ATTEMPTS = 3;
export const MAX_JUGGLE_MULTIPLIER = 4;

export const PIT_X = 76;
export const PIT_REST_Z = 14;
export const GROUND_Y = 486;

export const STRIKE_ZONE_X = 76;
export const STRIKE_ZONE_Z = 136;
export const STRIKE_OUTER_RADIUS = 52;
export const STRIKE_CENTER_RADIUS = 20;
export const STRIKE_READY_MAX_VZ = 45;

export const PIXELS_PER_DANDA = 24;
export const DANDA_MARKER_STEP = 20;

export const FLIGHT_GRAVITY = 370;
export const GROUND_FRICTION = 480;
export const FIELDER_CATCH_HEIGHT = 42;
export const FIELDER_REACTION_DELAY = 0.12;
export const ATTEMPT_RESULT_DURATION = 0.75;

const SUBSTEP_DT = 1 / 120;

export function createRoofLedges(): RoofLedge[] {
  return [
    {
      id: 'ledge-chai',
      xStart: 350,
      xEnd: 438,
      z: 92,
      label: 'CHAI AWNING',
      kind: 'chai-awning',
    },
    {
      id: 'ledge-wall-1',
      xStart: 590,
      xEnd: 705,
      z: 116,
      label: 'COMPOUND LEDGE',
      kind: 'compound-wall',
    },
    {
      id: 'ledge-shed-1',
      xStart: 830,
      xEnd: 945,
      z: 106,
      label: 'TIN ROOF',
      kind: 'balcony',
    },
    {
      id: 'ledge-wall-2',
      xStart: 1110,
      xEnd: 1225,
      z: 120,
      label: 'TERRACE LEDGE',
      kind: 'compound-wall',
    },
    {
      id: 'ledge-shed-2',
      xStart: 1410,
      xEnd: 1530,
      z: 112,
      label: 'BALCONY ROOF',
      kind: 'balcony',
    },
  ];
}

export function createStreetProps(): StreetProp[] {
  return [
    { id: 'prop-tree-0', x: 165, kind: 'tree', variant: 0 },
    { id: 'prop-scooter-1', x: 245, kind: 'scooter', variant: 0 },
    { id: 'prop-chai-1', x: 394, kind: 'chai-stall', variant: 0 },
    { id: 'prop-bike-1', x: 525, kind: 'bicycle', variant: 0 },
    { id: 'prop-scooter-2', x: 755, kind: 'scooter', variant: 1 },
    { id: 'prop-tree-1', x: 995, kind: 'tree', variant: 1 },
    { id: 'prop-scooter-3', x: 1280, kind: 'scooter', variant: 0 },
    { id: 'prop-chai-2', x: 1470, kind: 'chai-stall', variant: 1 },
    { id: 'prop-bike-2', x: 1640, kind: 'bicycle', variant: 1 },
  ];
}

export function createFielders(): FielderState[] {
  return [
    {
      id: 'fielder-infield',
      index: 0,
      x: 295,
      homeX: 295,
      minX: 205,
      maxX: 405,
      speed: 155,
      catchRadius: 24,
      shirtColor: '#d96b43',
      pantsColor: '#2a3756',
      skinColor: '#c98256',
      facing: -1,
      animPhase: 0,
      diving: false,
      caughtCelebrationTimer: 0,
    },
    {
      id: 'fielder-mid',
      index: 1,
      x: 475,
      homeX: 475,
      minX: 385,
      maxX: 590,
      speed: 158,
      catchRadius: 24,
      shirtColor: '#38b764',
      pantsColor: '#2a1b2e',
      skinColor: '#b76e45',
      facing: -1,
      animPhase: 1.4,
      diving: false,
      caughtCelebrationTimer: 0,
    },
    {
      id: 'fielder-deep',
      index: 2,
      x: 645,
      homeX: 645,
      minX: 565,
      maxX: 745,
      speed: 145,
      catchRadius: 23,
      shirtColor: '#6cc9ff',
      pantsColor: '#35263b',
      skinColor: '#d39264',
      facing: -1,
      animPhase: 2.7,
      diving: false,
      caughtCelebrationTimer: 0,
    },
  ];
}

function createPitGilli(): GilliBody {
  return {
    x: PIT_X,
    z: PIT_REST_Z,
    vx: 0,
    vz: 0,
    spinAngle: -0.22,
    spinRate: 0,
    bounces: 0,
    roofBounces: 0,
    peakZ: PIT_REST_Z,
    launchedFromSmash: false,
  };
}

export function createGilliDandaState(attemptIndex = 1): GilliDandaState {
  return {
    phase: 'flip-aim',
    attemptIndex,
    maxAttempts: MAX_ATTEMPTS,
    totalDandas: 0,
    bestShotDandas: 0,
    bestCombo: 1,
    currentJuggleCount: 0,
    currentMultiplier: 1,
    currentFlipQuality: null,
    currentFlipAccuracy: 0,
    currentSmashType: 'none',
    flipCursor: 0.15,
    flipCursorDir: 1,
    flipCursorSpeed: 1.25,
    airGravity: 300,
    airElapsed: 0,
    flightElapsed: 0,
    whiffedThisAttempt: false,
    gilli: createPitGilli(),
    fielders: createFielders(),
    roofLedges: createRoofLedges(),
    streetProps: createStreetProps(),
    cameraX: 0,
    batterSwingTimer: 0,
    batterPose: 'ready',
    attemptBannerTimer: 0,
    lastAttemptSummary: null,
    attempts: [],
    coinsEarned: 0,
  };
}

export function computeCoinsEarned(totalDandas: number): number {
  if (!Number.isFinite(totalDandas) || totalDandas <= 0) {
    return 0;
  }
  return Math.floor(totalDandas / 5);
}

export function computeBaseDandas(gilliX: number): number {
  const deltaPx = gilliX - PIT_X;
  if (!Number.isFinite(deltaPx) || deltaPx <= 4) {
    return 0;
  }
  return Math.max(1, Math.round(deltaPx / PIXELS_PER_DANDA));
}

export function computeShotDandas(
  baseDistance: number,
  juggleMultiplier: number,
): number {
  const safeBase = Math.max(0, Math.round(baseDistance));
  const safeMult = clamp(Math.round(juggleMultiplier), 1, MAX_JUGGLE_MULTIPLIER);
  return safeBase * safeMult;
}

export function evaluateFlipTiming(cursor: number): FlipEvaluation {
  const c = clamp(Number.isFinite(cursor) ? cursor : 0.5, 0, 1);
  const distFromCenter = Math.abs(c - 0.5);
  const accuracy = clamp(1 - distFromCenter * 2, 0, 1);

  let quality: FlipQuality = 'edge';
  if (distFromCenter <= 0.11) {
    quality = 'sweet';
  } else if (distFromCenter <= 0.25) {
    quality = 'good';
  }

  const flipVz = lerp(322, 376, accuracy);
  const airGravity = lerp(410, 265, accuracy);
  const expectedPeakZ = PIT_REST_Z + (flipVz * flipVz) / (2 * airGravity);

  return {
    quality,
    accuracy,
    flipVz,
    airGravity,
    expectedPeakZ,
  };
}

export function performFlip(state: GilliDandaState): GilliEvent[] {
  if (state.phase !== 'flip-aim') return [];

  const evalRes = evaluateFlipTiming(state.flipCursor);
  state.currentFlipQuality = evalRes.quality;
  state.currentFlipAccuracy = evalRes.accuracy;
  state.currentJuggleCount = 0;
  state.currentMultiplier = 1;
  state.currentSmashType = 'none';
  state.airElapsed = 0;
  state.flightElapsed = 0;
  state.whiffedThisAttempt = false;
  state.airGravity = evalRes.airGravity;

  state.gilli = {
    x: PIT_X,
    z: PIT_REST_Z,
    vx: 0,
    vz: evalRes.flipVz,
    spinAngle: -0.2,
    spinRate: lerp(11, 20, evalRes.accuracy),
    bounces: 0,
    roofBounces: 0,
    peakZ: PIT_REST_Z,
    launchedFromSmash: false,
  };

  state.batterPose = 'flip';
  state.batterSwingTimer = 0.24;
  state.phase = 'air-strike';

  return [
    {
      type: 'flipped',
      quality: evalRes.quality,
      accuracy: evalRes.accuracy,
      peakZ: evalRes.expectedPeakZ,
    },
  ];
}

export interface StrikeZoneStatus {
  distToCenter: number;
  inOuterZone: boolean;
  inDeadCenter: boolean;
  isDescendingReady: boolean;
}

export function getStrikeZoneStatus(gilli: GilliBody): StrikeZoneStatus {
  const distToCenter = Math.hypot(
    gilli.x - STRIKE_ZONE_X,
    gilli.z - STRIKE_ZONE_Z,
  );
  return {
    distToCenter,
    inOuterZone: distToCenter <= STRIKE_OUTER_RADIUS,
    inDeadCenter: distToCenter <= STRIKE_CENTER_RADIUS,
    isDescendingReady: gilli.vz <= STRIKE_READY_MAX_VZ,
  };
}

export function attemptAirStrike(
  state: GilliDandaState,
  gesture: AirStrikeGesture,
): GilliEvent[] {
  if (state.phase !== 'air-strike' || state.whiffedThisAttempt) {
    return [];
  }

  const status = getStrikeZoneStatus(state.gilli);
  if (!status.isDescendingReady) {
    return [];
  }

  // Missing the strike ring during descent triggers a whiff and lets the gilli drop dead.
  if (!status.inOuterZone) {
    state.whiffedThisAttempt = true;
    state.batterPose = 'miss';
    state.batterSwingTimer = 0.36;
    state.gilli.spinRate *= 0.4;
    return [
      {
        type: 'whiffed',
        gilliX: state.gilli.x,
        gilliZ: state.gilli.z,
      },
    ];
  }

  const centerPrecision = clamp(
    1 - status.distToCenter / STRIKE_OUTER_RADIUS,
    0,
    1,
  );

  // Dead-center tap or up-forward swipe triggers a Full Danda Smash.
  if (status.inDeadCenter || gesture === 'swipe-smash') {
    const smashKind: 'dead-center' | 'swipe' = status.inDeadCenter
      ? 'dead-center'
      : 'swipe';
    state.currentSmashType = smashKind;

    const juggleBonus = Math.min(0.08, state.currentJuggleCount * 0.03);
    const flipAcc = state.currentFlipAccuracy;
    const rawPower =
      smashKind === 'dead-center'
        ? 0.5 + 0.36 * flipAcc + 0.14 * centerPrecision + juggleBonus
        : 0.45 + 0.34 * flipAcc + 0.16 * centerPrecision + juggleBonus;
    const power = clamp(rawPower, 0.45, 1.0);

    // Booming drive on well-timed flip + center smash (or any combo smash); low pop-up on sloppy/edge swings.
    const isCrushedDrive =
      (smashKind === 'dead-center' && flipAcc >= 0.48) ||
      state.currentJuggleCount >= 1 ||
      (smashKind === 'swipe' && flipAcc >= 0.72 && centerPrecision >= 0.42);

    const vx = isCrushedDrive ? lerp(325, 415, power) : lerp(185, 275, power);
    const vz = isCrushedDrive ? lerp(275, 360, power) : lerp(120, 205, power);

    state.gilli.vx = vx;
    state.gilli.vz = vz;
    state.gilli.bounces = 0;
    state.gilli.roofBounces = 0;
    state.gilli.peakZ = state.gilli.z;
    state.gilli.spinRate = 26 + power * 18;
    state.gilli.launchedFromSmash = true;

    state.flightElapsed = 0;
    state.phase = 'flight';
    state.batterPose = 'smash';
    state.batterSwingTimer = 0.42;

    return [
      {
        type: 'smashed',
        smashKind,
        multiplier: state.currentMultiplier,
        power,
        gilliX: state.gilli.x,
        gilliZ: state.gilli.z,
      },
    ];
  }

  // Outer-zone tap performs a quick upward Tip-Juggle, stacking up to x4.
  state.currentJuggleCount += 1;
  state.currentMultiplier = Math.min(
    MAX_JUGGLE_MULTIPLIER,
    1 + state.currentJuggleCount,
  );
  state.bestCombo = Math.max(state.bestCombo, state.currentMultiplier);

  state.gilli.x = lerp(state.gilli.x, STRIKE_ZONE_X, 0.8);
  state.gilli.vx = 0;
  state.gilli.vz = 325;
  state.airGravity = 275;
  state.gilli.spinRate = 18 + state.currentJuggleCount * 3;
  state.batterPose = 'juggle';
  state.batterSwingTimer = 0.24;

  return [
    {
      type: 'juggled',
      combo: state.currentMultiplier,
      power: 0.75 + 0.1 * state.currentMultiplier,
      gilliX: state.gilli.x,
      gilliZ: state.gilli.z,
    },
  ];
}

export function predictFirstBounceX(gilli: GilliBody): number {
  if (gilli.bounces > 0 || gilli.vx <= 0) {
    return gilli.x;
  }
  const vz = gilli.vz;
  const z = Math.max(0, gilli.z);
  const disc = vz * vz + 2 * FLIGHT_GRAVITY * z;
  const tToGround = Math.max(0, (vz + Math.sqrt(disc)) / FLIGHT_GRAVITY);
  return gilli.x + gilli.vx * tToGround;
}

function finalizeAttempt(
  state: GilliDandaState,
  params: {
    outcome: AttemptSummary['outcome'];
    baseDistance: number;
    shotDandas: number;
    caughtByFielderId: string | null;
  },
  events: GilliEvent[],
): void {
  const summary: AttemptSummary = {
    attemptNumber: state.attemptIndex,
    flipQuality: state.currentFlipQuality,
    flipAccuracy: state.currentFlipAccuracy,
    juggleCount: state.currentJuggleCount,
    juggleMultiplier: state.currentMultiplier,
    smashType: state.currentSmashType,
    baseDistance: params.baseDistance,
    shotDandas: params.shotDandas,
    outcome: params.outcome,
    caughtByFielderId: params.caughtByFielderId,
    roofBounces: state.gilli.roofBounces,
  };

  state.totalDandas += params.shotDandas;
  state.bestShotDandas = Math.max(state.bestShotDandas, params.shotDandas);
  state.lastAttemptSummary = summary;
  state.attempts.push(summary);
  state.coinsEarned = computeCoinsEarned(state.totalDandas);

  state.phase = 'attempt-result';
  state.attemptBannerTimer = ATTEMPT_RESULT_DURATION;

  events.push({ type: 'attempt-complete', summary });
}

export function advanceAttempt(state: GilliDandaState): GilliEvent[] {
  if (state.phase !== 'attempt-result') {
    return [];
  }

  if (state.attemptIndex >= state.maxAttempts) {
    state.phase = 'round-end';
    state.coinsEarned = computeCoinsEarned(state.totalDandas);
    return [
      {
        type: 'round-complete',
        totalDandas: state.totalDandas,
        bestShotDandas: state.bestShotDandas,
        bestCombo: state.bestCombo,
        coinsEarned: state.coinsEarned,
      },
    ];
  }

  state.attemptIndex += 1;
  state.phase = 'flip-aim';
  state.currentJuggleCount = 0;
  state.currentMultiplier = 1;
  state.currentFlipQuality = null;
  state.currentFlipAccuracy = 0;
  state.currentSmashType = 'none';
  state.airElapsed = 0;
  state.flightElapsed = 0;
  state.whiffedThisAttempt = false;
  state.flipCursor = 0.15;
  state.flipCursorDir = 1;
  state.flipCursorSpeed = 1.25 + (state.attemptIndex - 1) * 0.12;
  state.gilli = createPitGilli();
  state.fielders = createFielders();
  state.cameraX = 0;
  state.batterPose = 'ready';
  state.batterSwingTimer = 0;
  state.attemptBannerTimer = 0;
  return [];
}

function stepSubstep(state: GilliDandaState, dt: number, events: GilliEvent[]): void {
  if (state.batterSwingTimer > 0) {
    state.batterSwingTimer = Math.max(0, state.batterSwingTimer - dt);
    if (state.batterSwingTimer === 0) {
      if (state.phase === 'air-strike') {
        state.batterPose = 'windup';
      } else if (state.phase === 'flip-aim') {
        state.batterPose = 'ready';
      }
    }
  }

  if (state.phase === 'flip-aim') {
    state.flipCursor += state.flipCursorDir * state.flipCursorSpeed * dt;
    if (state.flipCursor >= 1) {
      state.flipCursor = 2 - state.flipCursor;
      state.flipCursorDir = -1;
    } else if (state.flipCursor <= 0) {
      state.flipCursor = -state.flipCursor;
      state.flipCursorDir = 1;
    }
    state.flipCursor = clamp(state.flipCursor, 0, 1);
    return;
  }

  if (state.phase === 'air-strike') {
    state.airElapsed += dt;
    const g = state.gilli;
    g.z += g.vz * dt;
    g.vz -= state.airGravity * dt;
    g.spinAngle += g.spinRate * dt;
    g.peakZ = Math.max(g.peakZ, g.z);

    if (g.z <= 0) {
      g.z = 0;
      g.vz = 0;
      g.spinRate = 0;
      const reason: 'whiff' | 'dropped' = state.whiffedThisAttempt
        ? 'whiff'
        : 'dropped';
      events.push({ type: 'dropped-dead', x: g.x, reason });
      finalizeAttempt(
        state,
        {
          outcome: reason,
          baseDistance: 0,
          shotDandas: 0,
          caughtByFielderId: null,
        },
        events,
      );
    }
    return;
  }

  if (state.phase === 'flight') {
    state.flightElapsed += dt;
    const g = state.gilli;
    const prevZ = g.z;

    g.x += g.vx * dt;

    if (g.z > 0 || g.vz > 0) {
      g.z += g.vz * dt;
      g.vz -= FLIGHT_GRAVITY * dt;
      g.spinAngle += g.spinRate * dt;
      g.peakZ = Math.max(g.peakZ, g.z);
    } else {
      g.z = 0;
      g.vz = 0;
      g.vx = Math.max(0, g.vx - GROUND_FRICTION * dt);
      g.spinAngle += g.vx * 0.08 * dt;
    }

    // Check compound roof ledge / chai awning bounces while descending.
    if (g.vz < 0) {
      for (const ledge of state.roofLedges) {
        if (
          prevZ >= ledge.z &&
          g.z <= ledge.z &&
          g.x >= ledge.xStart &&
          g.x <= ledge.xEnd
        ) {
          g.z = ledge.z + 0.5;
          g.vz = Math.max(155, Math.abs(g.vz) * 0.68 + 65);
          g.vx = Math.max(140, g.vx * 1.03);
          g.roofBounces += 1;
          g.spinRate *= 1.15;
          events.push({ type: 'roof-bounce', ledge, x: g.x, z: g.z });
          break;
        }
      }
    }

    // Update rival fielders chasing the shadow.
    const predictedX = predictFirstBounceX(g);
    for (const f of state.fielders) {
      if (state.flightElapsed >= FIELDER_REACTION_DELAY && g.bounces === 0) {
        const targetX = clamp(predictedX, f.minX, f.maxX);
        const dx = targetX - f.x;
        if (Math.abs(dx) > 1.5) {
          const step = Math.min(Math.abs(dx), f.speed * dt);
          f.x += Math.sign(dx) * step;
          f.facing = dx >= 0 ? 1 : -1;
          f.animPhase += dt * 11;
          f.diving = Math.abs(dx) < 34 && g.z < 55 && g.vz < 0;
        } else {
          f.diving = false;
        }
      } else {
        f.animPhase += dt * 2;
      }
    }

    // Pre-bounce catch check: only if gilli has not bounced on ground yet.
    if (
      g.bounces === 0 &&
      g.vz < 0 &&
      g.z > 0 &&
      g.z <= FIELDER_CATCH_HEIGHT
    ) {
      for (const f of state.fielders) {
        if (Math.abs(g.x - f.x) <= f.catchRadius) {
          f.caughtCelebrationTimer = 1.5;
          g.vx = 0;
          g.vz = 0;
          g.z = 26;
          g.x = f.x;
          g.spinRate = 0;
          events.push({
            type: 'caught-out',
            fielderId: f.id,
            x: g.x,
            z: g.z,
          });
          finalizeAttempt(
            state,
            {
              outcome: 'caught-out',
              baseDistance: 0,
              shotDandas: 0,
              caughtByFielderId: f.id,
            },
            events,
          );
          return;
        }
      }
    }

    // Ground contact: bounce/skip or slide to settle.
    if (g.z <= 0) {
      g.z = 0;
      if (g.vz < 0) {
        const impactSpeed = Math.abs(g.vz);
        g.bounces += 1;
        if (impactSpeed > 48 && g.bounces <= 3) {
          g.vz = impactSpeed * 0.38;
          g.vx *= 0.8;
          g.spinRate *= 0.72;
          events.push({
            type: 'ground-bounce',
            x: g.x,
            speed: impactSpeed,
            bounceIndex: g.bounces,
          });
        } else {
          g.vz = 0;
          g.spinRate = 0;
        }
      }

      if (g.vz === 0 && g.vx <= 6) {
        g.vx = 0;
        g.spinRate = 0;
        const baseDistance = computeBaseDandas(g.x);
        const shotDandas = computeShotDandas(baseDistance, state.currentMultiplier);
        finalizeAttempt(
          state,
          {
            outcome: 'scored',
            baseDistance,
            shotDandas,
            caughtByFielderId: null,
          },
          events,
        );
        return;
      }
    }

    const targetCamX = Math.max(0, g.x - 115);
    state.cameraX += (targetCamX - state.cameraX) * Math.min(1, 9 * dt);
    return;
  }

  if (state.phase === 'attempt-result') {
    for (const f of state.fielders) {
      if (f.caughtCelebrationTimer > 0) {
        f.caughtCelebrationTimer = Math.max(0, f.caughtCelebrationTimer - dt);
        f.animPhase += dt * 10;
      }
    }
    state.attemptBannerTimer -= dt;
    if (state.attemptBannerTimer <= 0) {
      const nextEvents = advanceAttempt(state);
      events.push(...nextEvents);
    }
  }
}

export function stepGilliDanda(
  state: GilliDandaState,
  dtSec: number,
): GilliEvent[] {
  const safeDt = clamp(Number.isFinite(dtSec) ? dtSec : 0, 0, 0.25);
  if (safeDt <= 0 || state.phase === 'round-end') {
    return [];
  }

  const events: GilliEvent[] = [];
  let remaining = safeDt;

  while (remaining > 1e-6) {
    const step = Math.min(remaining, SUBSTEP_DT);
    stepSubstep(state, step, events);
    if (events.some((ev) => ev.type === 'round-complete')) {
      break;
    }
    remaining -= step;
  }

  return events;
}

export function getHudSnapshot(state: GilliDandaState): GilliHudSnapshot {
  const liveDandas =
    state.phase === 'flight' ? computeBaseDandas(state.gilli.x) : 0;

  return {
    phase: state.phase,
    attemptIndex: state.attemptIndex,
    maxAttempts: state.maxAttempts,
    totalDandas: state.totalDandas,
    bestShotDandas: state.bestShotDandas,
    bestCombo: state.bestCombo,
    currentMultiplier: state.currentMultiplier,
    liveDandas,
    coinsEarned: state.coinsEarned,
    attempts: state.attempts.map((a) => ({ ...a })),
    lastAttemptSummary: state.lastAttemptSummary
      ? { ...state.lastAttemptSummary }
      : null,
  };
}

export function buildGilliShareText(state: GilliDandaState): string {
  const lines: string[] = [
    `🏏 GILLI DANDA • GULLY LEGENDS`,
    `🏆 TOTAL: ${state.totalDandas} DANDAS (BEST: ${state.bestShotDandas}D)`,
    `🔥 MAX COMBO: x${state.bestCombo}`,
  ];

  for (const att of state.attempts) {
    if (att.outcome === 'caught-out') {
      lines.push(`🧤 TRY ${att.attemptNumber}: 🟥 CAUGHT OUT! (0D)`);
    } else if (att.outcome === 'dropped' || att.outcome === 'whiff') {
      lines.push(`💨 TRY ${att.attemptNumber}: ⬛ MISSED PIT! (0D)`);
    } else {
      const pips = clamp(Math.ceil(att.shotDandas / 35), 1, 5);
      const bar = '🟩'.repeat(pips) + '⬜'.repeat(5 - pips);
      const roofTag = att.roofBounces > 0 ? ' 🏠' : '';
      lines.push(
        `💥 TRY ${att.attemptNumber}: ${bar} ${att.shotDandas}D (x${att.juggleMultiplier})${roofTag}`,
      );
    }
  }

  lines.push(`🪙 +${state.coinsEarned} COINS • BEAT MY DISTANCE!`);
  return lines.join('\n');
}
