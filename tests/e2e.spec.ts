import { expect, test, type Locator, type Page } from '@playwright/test';
import { MAX_PULL, MIN_PULL } from '../src/engine/input';
import { clamp, normalize, scale, sub, vec2 } from '../src/engine/math';
import {
  clonePhysicsWorld,
  isWorldSettled,
  launchStriker,
  stepPhysicsSubstep,
} from '../src/engine/physics';
import {
  MAX_SHOT_SPEED,
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
  type PhysicsWorld,
  type Vec2,
} from '../src/engine/types';
import { getDailyPuzzle } from '../src/games/goli/dailyChallenge';
import {
  createDailyWorld,
  getRemainingTargetCount,
  prepareTurnStriker,
} from '../src/games/goli/rules';

test.use({ channel: 'chrome' });

const ARTIFACT_DIR =
  'C:/Users/Ragu/.gemini/antigravity/brain/a8752c71-b6cd-4069-9658-4f8cd994faa0/screenshots';

interface CanvasBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PlannedBrowserShot {
  launchXVirtual: number;
  launchClient: Vec2;
  anchorClient: Vec2;
  pullClient: Vec2;
}

function attachRuntimeErrorGuard(page: Page): () => void {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  return () => {
    expect(errors, 'Zero console.error or uncaught pageerror events expected').toEqual([]);
  };
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    docScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.docScrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
}

async function assertTouchActionNoneOnStageAndCanvas(page: Page): Promise<void> {
  const styles = await page.evaluate(() => {
    const stage = document.querySelector('.game-stage');
    const canvas = document.querySelector('[data-testid="game-canvas"]');
    return {
      stageTouchAction: stage ? getComputedStyle(stage).touchAction : null,
      canvasTouchAction: canvas ? getComputedStyle(canvas).touchAction : null,
    };
  });
  expect(styles.stageTouchAction).toBe('none');
  expect(styles.canvasTouchAction).toBe('none');
}

async function getCanvasPixelStats(
  canvas: Locator,
): Promise<{ width: number; height: number; nonBgPixels: number; distinctColors: number }> {
  return canvas.evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const ctx = c.getContext('2d');
    if (!ctx) {
      return { width: c.width, height: c.height, nonBgPixels: 0, distinctColors: 0 };
    }
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    const colors = new Set<number>();
    let nonBgPixels = 0;
    const step = 4 * 12;
    for (let i = 0; i < data.length; i += step) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const a = data[i + 3];
      if (a > 0) {
        const packed = (r << 16) | (g << 8) | b;
        colors.add(packed);
        if (packed !== 0x2a1b2e && packed !== 0x000000) {
          nonBgPixels += 1;
        }
      }
    }
    return {
      width,
      height,
      nonBgPixels,
      distinctColors: colors.size,
    };
  });
}

function toClientCoords(box: CanvasBox, vx: number, vy: number): Vec2 {
  return {
    x: Math.round(box.x + (vx / VIRTUAL_WIDTH) * box.width),
    y: Math.round(box.y + (vy / VIRTUAL_HEIGHT) * box.height),
  };
}

function fromClientCoords(box: CanvasBox, client: Vec2): Vec2 {
  return {
    x: ((client.x - box.x) * VIRTUAL_WIDTH) / box.width,
    y: ((client.y - box.y) * VIRTUAL_HEIGHT) / box.height,
  };
}

async function performCanvasSlingshot(
  page: Page,
  box: CanvasBox,
  anchorVirtual: Vec2,
  pullVirtual: Vec2,
): Promise<void> {
  const anchorClient = toClientCoords(box, anchorVirtual.x, anchorVirtual.y);
  const pullClient = toClientCoords(box, pullVirtual.x, pullVirtual.y);
  await page.mouse.move(anchorClient.x, anchorClient.y);
  await page.mouse.down();
  await page.mouse.move(pullClient.x, pullClient.y, { steps: 10 });
  await page.mouse.up();
}

async function executePlannedShot(
  page: Page,
  box: CanvasBox,
  shot: PlannedBrowserShot,
  currentStrikerX: number,
): Promise<number> {
  const arcY = toClientCoords(box, shot.launchXVirtual, 515).y;

  if (Math.abs(shot.launchXVirtual - currentStrikerX) > 1.5) {
    if (Math.abs(shot.launchXVirtual - currentStrikerX) <= 24) {
      const detourX = currentStrikerX <= 180 ? 300 : 60;
      const detourClient = toClientCoords(box, detourX, 515);
      await page.mouse.click(detourClient.x, arcY);
    }
    await page.mouse.click(shot.launchClient.x, arcY);
  }

  await page.mouse.move(shot.anchorClient.x, shot.anchorClient.y);
  await page.mouse.down();
  await page.mouse.move(shot.pullClient.x, shot.pullClient.y, { steps: 10 });
  await page.mouse.up();

  return shot.launchXVirtual;
}

function quantizeVelocityFromClient(
  box: CanvasBox,
  anchorClient: Vec2,
  pullClient: Vec2,
): Vec2 | null {
  const qAnchor = fromClientCoords(box, anchorClient);
  const qPull = fromClientCoords(box, pullClient);
  const pullVec = sub(qAnchor, qPull);
  const pullDist = Math.hypot(pullVec.x, pullVec.y);
  if (pullDist < MIN_PULL) return null;
  const clampedPull = clamp(pullDist, MIN_PULL, MAX_PULL);
  const power = clamp(clampedPull / MAX_PULL, 0, 1);
  return scale(normalize(pullVec), power * MAX_SHOT_SPEED);
}

function findDailyBrowserShots(
  dateKey: string,
  box: CanvasBox,
): PlannedBrowserShot[] {
  const puzzle = getDailyPuzzle(dateKey);
  const initialWorld = createDailyWorld(puzzle, 'classic-kanche');
  const startRemaining = getRemainingTargetCount(initialWorld);
  if (startRemaining === 0) return [];

  interface BeamNode {
    world: PhysicsWorld;
    remaining: number;
    shots: PlannedBrowserShot[];
  }

  let beam: BeamNode[] = [
    { world: initialWorld, remaining: startRemaining, shots: [] },
  ];

  const anchorVirtual = vec2(180, 260);
  const anchorClient = toClientCoords(box, anchorVirtual.x, anchorVirtual.y);

  for (let depth = 0; depth < puzzle.maxShots; depth++) {
    const nextNodes: BeamNode[] = [];

    for (const node of beam) {
      const targets = node.world.marbles.filter(
        (m) => !m.removed && (m.kind === 'target' || m.kind === 'raja'),
      );
      const arc = node.world.zones.launchArc;
      const xSpots = [
        (arc.minX + arc.maxX) * 0.5,
        125,
        235,
        arc.minX + 36,
        arc.maxX - 36,
      ];

      for (const power of [1.0, 0.85]) {
        const pullDist = power * MAX_PULL;
        for (const launchX of xSpots) {
          const launchClient = toClientCoords(box, launchX, arc.y);
          const qLaunchX = clamp(
            fromClientCoords(box, launchClient).x,
            arc.minX,
            arc.maxX,
          );

          // Skip launch positions blocked by a remaining marble on the baseline
          const blocked = targets.some(
            (t) => Math.hypot(t.pos.x - qLaunchX, t.pos.y - arc.y) < 26,
          );
          if (blocked) continue;

          const startPos = vec2(qLaunchX, arc.y);
          const angles = new Set<number>();
          if (depth === 0 && puzzle.verifiedHintAngle !== undefined) {
            angles.add(puzzle.verifiedHintAngle);
          }

          for (const t of targets) {
            const base = Math.atan2(t.pos.y - startPos.y, t.pos.x - startPos.x);
            angles.add(base);
            angles.add(base - 0.055);
            angles.add(base + 0.055);

            const mL = vec2(2 * 22.5 - t.pos.x, t.pos.y);
            const mR = vec2(2 * 337.5 - t.pos.x, t.pos.y);
            angles.add(Math.atan2(mL.y - startPos.y, mL.x - startPos.x));
            angles.add(Math.atan2(mR.y - startPos.y, mR.x - startPos.x));
          }

          if (targets.length >= 2) {
            const cx = targets.reduce((s, m) => s + m.pos.x, 0) / targets.length;
            const cy = targets.reduce((s, m) => s + m.pos.y, 0) / targets.length;
            angles.add(Math.atan2(cy - startPos.y, cx - startPos.x));
          }

          for (const angle of angles) {
            const pullVirtual = vec2(
              anchorVirtual.x - Math.cos(angle) * pullDist,
              anchorVirtual.y - Math.sin(angle) * pullDist,
            );
            const pullClient = toClientCoords(box, pullVirtual.x, pullVirtual.y);
            const velocity = quantizeVelocityFromClient(box, anchorClient, pullClient);
            if (!velocity) continue;

            const sim = clonePhysicsWorld(node.world);
            prepareTurnStriker(sim, 'player', 'classic-kanche', undefined, undefined, false);
            const striker = sim.marbles.find((m) => m.id === 'player-striker');
            if (!striker) continue;
            striker.pos.x = qLaunchX;
            striker.pos.y = arc.y;

            launchStriker(sim, 'player-striker', velocity);
            let scratched = false;
            for (let step = 0; step < 1080; step++) {
              const events = stepPhysicsSubstep(sim);
              for (const ev of events) {
                if (ev.type === 'scratch') {
                  scratched = true;
                }
              }
              if (scratched || isWorldSettled(sim) || !sim.shotActive) {
                break;
              }
            }
            if (scratched) continue;

            const plannedShot: PlannedBrowserShot = {
              launchXVirtual: qLaunchX,
              launchClient,
              anchorClient,
              pullClient,
            };

            const rem = getRemainingTargetCount(sim);
            if (rem === 0) {
              return [...node.shots, plannedShot];
            }
            if (rem < node.remaining) {
              nextNodes.push({
                world: sim,
                remaining: rem,
                shots: [...node.shots, plannedShot],
              });
            }
          }
        }
      }
    }

    if (nextNodes.length === 0) break;
    nextNodes.sort((a, b) => a.remaining - b.remaining);
    beam = nextNodes.slice(0, 4);
  }

  throw new Error(`Unable to find deterministic Daily browser solution for ${dateKey}`);
}

test('Desktop (1280x800): Instant-play first launch, first_flick analytics, Neighborhood Map Hub, Phase 2 vote, Locker & mute persistence', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');

  // Zero-friction first visit drops straight onto Rival #1 (Bunty) board
  const canvas = page.getByTestId('game-canvas');
  await expect(canvas).toBeVisible();
  await assertNoHorizontalOverflow(page);
  await assertTouchActionNoneOnStageAndCanvas(page);
  await expect(page.getByTestId('hud-turn')).toContainText('YOUR SHOT');
  await expect(page.getByTestId('hud-shots')).toContainText('SHOTS 0 • PAR 5');
  await expect(page.getByTestId('hud-back-btn')).toBeVisible();

  await expect
    .poll(async () => (await getCanvasPixelStats(canvas)).nonBgPixels)
    .toBeGreaterThan(20);
  await page.waitForTimeout(180);
  await page.screenshot({ path: `${ARTIFACT_DIR}/goli-gameplay.png` });

  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();

  // First flick clears tutorialSeen and records first_flick_completed analytics event
  await performCanvasSlingshot(page, canvasBox!, vec2(180, 515), vec2(190, 595));
  await expect(page.getByTestId('hud-shots')).toContainText('SHOTS 1');

  const firstFlickAnalytics = await page.evaluate(() => {
    const win = window as unknown as {
      __GULLY_ANALYTICS__?: Array<{ name: string; props: Record<string, unknown> }>;
    };
    return win.__GULLY_ANALYTICS__?.find((e) => e.name === 'first_flick_completed') ?? null;
  });
  expect(firstFlickAnalytics).not.toBeNull();
  expect(typeof firstFlickAnalytics!.props.timeToFirstFlickMs).toBe('number');
  expect(firstFlickAnalytics!.props.isFirstVisit).toBe(true);

  // Exit anytime to Neighborhood Map via clear HUD Map button
  await page.getByTestId('hud-back-btn').click();
  const map = page.getByTestId('neighborhood-map');
  await expect(map).toBeVisible();
  await assertNoHorizontalOverflow(page);

  // Verify 9:16 arcade bezel on desktop
  await expect(page.locator('.arcade-marquee')).toBeVisible();
  const screenBox = await page.locator('#arcade-screen').boundingBox();
  expect(screenBox).not.toBeNull();
  expect(screenBox!.width).toBeLessThan(1280);
  expect(Math.abs(screenBox!.width / screenBox!.height - 9 / 16)).toBeLessThan(0.03);

  // Reloading after tutorialSeen lands straight on Neighborhood Map
  await page.reload();
  await expect(map).toBeVisible();

  // Hub stats, Endless card & rival unlock progression
  await expect(page.getByTestId('hub-coins')).toContainText('60');
  await expect(page.getByTestId('hub-streak')).toContainText('0');
  await expect(page.getByTestId('endless-mode-btn')).toBeVisible();

  await expect(page.getByTestId('rival-card-1')).toHaveAttribute('data-unlocked', 'true');
  for (const order of [2, 3, 4, 5]) {
    await expect(page.getByTestId(`rival-card-${order}`)).toHaveAttribute(
      'data-unlocked',
      'false',
    );
  }

  await page.screenshot({ path: `${ARTIFACT_DIR}/hub-desktop.png` });

  // Clicking locked Rival #2 keeps user on hub and displays unlock toast
  await page.getByTestId('rival-card-2').click();
  await expect(page.getByTestId('hub-toast')).toContainText('BEAT BUNTY TO UNLOCK');
  await expect(map).toBeVisible();

  // Phase 2 corner records vote in localStorage + analytics and pops Vote Recorded toast
  await page.getByTestId('coming-soon-lagori').click();
  await expect(page.getByTestId('hub-toast')).toContainText('Vote Recorded! Coming Soon');
  const comingSoonModal = page.getByTestId('coming-soon-modal');
  await expect(comingSoonModal).toBeVisible();
  await expect(comingSoonModal).toContainText('SEVEN STONES');
  await page.getByTestId('coming-soon-close').click();
  await expect(comingSoonModal).toBeHidden();

  const voteState = await page.evaluate(() => {
    const raw = window.localStorage.getItem('gully_legends_v1');
    const win = window as unknown as {
      __GULLY_ANALYTICS__?: Array<{ name: string; props: Record<string, unknown> }>;
    };
    return {
      votedGames: raw ? (JSON.parse(raw) as { votedGames?: string[] }).votedGames : [],
      lockedEvent:
        win.__GULLY_ANALYTICS__?.find((e) => e.name === 'locked_game_clicked') ?? null,
    };
  });
  expect(voteState.votedGames).toContain('lagori');
  expect(voteState.lockedEvent?.props.gameId).toBe('lagori');

  // Marble Locker lists all 6 strikers with Mass / Bounce / Glide meters
  await page.getByTestId('locker-btn').click();
  const lockerModal = page.getByTestId('marble-locker-modal');
  await expect(lockerModal).toBeVisible();

  const expectedStrikerIds = [
    'classic-kanche',
    'heavy-glass',
    'iron-ball',
    'tiger-eye',
    'neon-swirl',
    'soda-banta',
  ];
  await expect(lockerModal.locator('[data-testid^="striker-card-"]')).toHaveCount(6);
  for (const id of expectedStrikerIds) {
    const card = page.getByTestId(`striker-card-${id}`);
    await expect(card).toBeVisible();
    await expect(card).toContainText('MASS');
    await expect(card).toContainText('BOUNCE');
    await expect(card).toContainText('GLIDE');
    await expect(card.locator('.meter-track[role="progressbar"]')).toHaveCount(3);
  }
  await expect(page.getByTestId('striker-action-classic-kanche')).toBeDisabled();
  await expect(page.getByTestId('striker-action-classic-kanche')).toContainText('EQUIPPED');

  await page.screenshot({ path: `${ARTIFACT_DIR}/locker-modal.png` });

  await page.getByTestId('locker-close-btn').click();
  await expect(lockerModal).toBeHidden();

  // Mute toggle persists across page reload in localStorage('gully_legends_v1')
  const muteBtn = page.getByTestId('mute-btn');
  await expect(muteBtn).toHaveAttribute('aria-pressed', 'false');
  await muteBtn.click();
  await expect(muteBtn).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await expect(page.getByTestId('mute-btn')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('mute-btn').click();
  await expect(page.getByTestId('mute-btn')).toHaveAttribute('aria-pressed', 'false');

  assertNoErrors();
});

test('Desktop (1280x800): Rival #1 snappy turn loop and Endless Gully Streak run, leaderboard submit & share', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'gully_legends_v1',
      JSON.stringify({
        version: 1,
        coins: 60,
        muted: false,
        tutorialSeen: true,
        nickname: 'GULLY KID',
        bestEndlessStreak: 0,
        votedGames: [],
        strikers: { unlockedIds: ['classic-kanche'], selectedId: 'classic-kanche' },
        rivals: {},
        daily: { lastCompletedDate: null, streak: 0, bestStreak: 0, history: {} },
      }),
    );
  });
  await page.goto('/');

  await page.getByTestId('rival-card-1').click();
  const canvas = page.getByTestId('game-canvas');
  await expect(canvas).toBeVisible();

  const comic = page.getByTestId('comic-dialogue');
  if (await comic.isVisible()) {
    await comic.click();
  }
  await expect(comic).toBeHidden();

  await page.evaluate(() => {
    const win = window as unknown as {
      __goliTransitions?: { turns: string[]; scores: string[] };
    };
    const turns: string[] = [];
    const scores: string[] = [];
    win.__goliTransitions = { turns, scores };

    const record = () => {
      const t = document.querySelector('[data-testid="hud-turn"]')?.textContent?.trim();
      const s = document.querySelector('[data-testid="hud-score"]')?.textContent?.trim();
      if (t && turns[turns.length - 1] !== t) turns.push(t);
      if (s && scores[scores.length - 1] !== s) scores.push(s);
    };
    record();
    const hud = document.querySelector('.goli-hud');
    if (hud) {
      const obs = new MutationObserver(record);
      obs.observe(hud, { childList: true, subtree: true, characterData: true });
    }
  });

  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();

  await performCanvasSlingshot(page, canvasBox!, vec2(180, 515), vec2(190, 595));
  await expect(page.getByTestId('hud-shots')).toContainText('SHOTS 1');

  const firstFlickAnalytics = await page.evaluate(() => {
    const win = window as unknown as {
      __GULLY_ANALYTICS__?: Array<{ name: string; props: Record<string, unknown> }>;
    };
    return win.__GULLY_ANALYTICS__?.find((e) => e.name === 'first_flick_completed') ?? null;
  });
  expect(firstFlickAnalytics).not.toBeNull();
  expect(typeof firstFlickAnalytics!.props.timeToFirstFlickMs).toBe('number');
  expect(firstFlickAnalytics!.props.isFirstVisit).toBe(false);

  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const win = window as unknown as {
            __goliTransitions?: { turns: string[]; scores: string[] };
          };
          const tr = win.__goliTransitions;
          if (!tr) return false;
          const aiTurnHappened = tr.turns.includes('BUNTY AIMING');
          const scoreChanged = tr.scores.some((s) => !s.includes('YOU 0') || !s.includes('0 BUNTY'));
          const settledTurn = tr.turns[tr.turns.length - 1];
          const readyAgain = settledTurn === 'YOUR SHOT' || settledTurn === 'MATCH OVER';
          return (aiTurnHappened || scoreChanged) && readyAgain;
        }),
      { timeout: 15_000 },
    )
    .toBe(true);

  await page.getByTestId('hud-restart-btn').click();
  await expect(page.getByTestId('hud-shots')).toContainText('SHOTS 0');
  await page.getByTestId('hud-back-btn').click();
  await expect(page.getByTestId('neighborhood-map')).toBeVisible();

  // Launch Endless Gully Streak and test 3-heart loss -> Leaderboard submit -> Share -> Play Again
  await page.getByTestId('endless-mode-btn').click();
  await expect(canvas).toBeVisible();
  await expect(page.getByTestId('hud-hearts')).toContainText('♥♥♥');

  const endlessBox = await canvas.boundingBox();
  expect(endlessBox).not.toBeNull();

  // Fire 3 light shots aimed far left away from center marbles to lose 3 hearts cleanly
  for (let shot = 1; shot <= 3; shot++) {
    await performCanvasSlingshot(page, endlessBox!, vec2(180, 460), vec2(205, 476));
    await expect(page.getByTestId('hud-shots')).toContainText(`SHOTS ${shot}`, {
      timeout: 10_000,
    });
    if (shot < 3) {
      const heartsLeft = 3 - shot;
      const expectedHearts = '♥'.repeat(heartsLeft) + '♡'.repeat(3 - heartsLeft);
      await expect(page.getByTestId('hud-hearts')).toHaveText(expectedHearts, {
        timeout: 10_000,
      });
    }
  }

  const postMatch = page.getByTestId('postmatch-modal');
  await expect(postMatch).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('postmatch-headline')).toContainText('ENDLESS RUN ENDED');

  // Leaderboard adapter submit flow
  await expect(page.getByTestId('leaderboard-panel')).toBeVisible();
  await page.getByTestId('lb-nickname-input').fill('ACE 99');
  await page.getByTestId('lb-submit-btn').click();
  await expect(page.getByTestId('lb-submit-btn')).toContainText('POSTED');
  await expect(page.getByTestId('lb-list')).toContainText('ACE 99');
  await page.screenshot({ path: `${ARTIFACT_DIR}/endless-postmatch.png` });

  // Share Streak card
  await page.getByTestId('postmatch-share-btn').click();
  await expect(page.getByTestId('daily-share-text')).toContainText('ENDLESS GULLY STREAK');
  await page.getByTestId('close-share-btn').click();

  // Play Again resets hearts & records rematch_clicked
  await page.getByTestId('postmatch-rematch-btn').click();
  await expect(postMatch).toBeHidden();
  await expect(page.getByTestId('hud-hearts')).toContainText('♥♥♥');

  const events = await page.evaluate(() => {
    const win = window as unknown as {
      __GULLY_ANALYTICS__?: Array<{ name: string; props: Record<string, unknown> }>;
    };
    return win.__GULLY_ANALYTICS__ ?? [];
  });
  expect(events.some((e) => e.name === 'endless_run_ended')).toBe(true);
  expect(events.some((e) => e.name === 'rematch_clicked' && e.props.mode === 'endless')).toBe(true);

  assertNoErrors();
});

test('Desktop (1280x800): Daily Street Challenge fairness lock, deterministic solve, Daily Leaderboard & Share Analytics', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    window.localStorage.setItem(
      'gully_legends_v1',
      JSON.stringify({
        version: 1,
        coins: 60,
        muted: false,
        tutorialSeen: true,
        nickname: 'DAILY ACE',
        bestEndlessStreak: 0,
        votedGames: [],
        strikers: { unlockedIds: ['classic-kanche'], selectedId: 'classic-kanche' },
        rivals: {},
        daily: { lastCompletedDate: null, streak: 0, bestStreak: 0, history: {} },
      }),
    );
  });
  await page.goto('/');

  const browserDateKey = await page.evaluate(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  });
  const puzzle = getDailyPuzzle(browserDateKey);

  await page.getByTestId('daily-challenge-btn').click();

  const canvas = page.getByTestId('game-canvas');
  await expect(canvas).toBeVisible();
  await assertTouchActionNoneOnStageAndCanvas(page);

  await expect(page.getByTestId('hud-score')).toContainText(puzzle.title);
  await expect(page.getByTestId('hud-shots')).toContainText(
    `SHOTS ${puzzle.maxShots}/${puzzle.maxShots}`,
  );

  // Classic Kanche fairness lock: HUD locker button must be disabled in Daily mode
  const hudLockerBtn = page.getByTestId('hud-locker-btn');
  await expect(hudLockerBtn).toBeDisabled();
  await expect(hudLockerBtn).toHaveAttribute('title', /Classic Kanche locked/i);

  const comic = page.getByTestId('comic-dialogue');
  if (await comic.isVisible()) {
    await comic.click();
  }
  await expect(comic).toBeHidden();

  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();

  const plannedShots = findDailyBrowserShots(browserDateKey, canvasBox!);
  expect(plannedShots.length).toBeGreaterThan(0);
  expect(plannedShots.length).toBeLessThanOrEqual(puzzle.maxShots);

  let currentStrikerX = 180;
  for (let i = 0; i < plannedShots.length; i++) {
    const shot = plannedShots[i];
    currentStrikerX = await executePlannedShot(page, canvasBox!, shot, currentStrikerX);

    const expectedLeft = puzzle.maxShots - (i + 1);
    await expect(page.getByTestId('hud-shots')).toContainText(
      `SHOTS ${expectedLeft}/${puzzle.maxShots}`,
      { timeout: 15_000 },
    );

    if (i < plannedShots.length - 1) {
      await page.waitForTimeout(80);
      currentStrikerX = 180;
    }
  }

  const postMatch = page.getByTestId('postmatch-modal');
  await expect(postMatch).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('postmatch-headline')).toContainText(
    'DAILY CHALLENGE SOLVED',
  );

  // Submit Daily score to mock leaderboard
  await expect(page.getByTestId('leaderboard-panel')).toBeVisible();
  await page.getByTestId('lb-submit-btn').click();
  await expect(page.getByTestId('lb-list')).toContainText('DAILY ACE');

  // Share Result triggers daily_share_clicked analytics + Share Modal
  await page.getByTestId('postmatch-share-btn').click();
  const shareModal = page.getByTestId('daily-share-modal');
  await expect(shareModal).toBeVisible();
  await expect(page.getByTestId('daily-share-text')).toContainText(puzzle.title);
  await expect(page.getByTestId('daily-share-text')).toContainText(browserDateKey);

  await page.getByTestId('copy-share-btn').click();
  await expect(page.getByTestId('share-toast')).toBeVisible();

  const dailyShareEvent = await page.evaluate(() => {
    const win = window as unknown as {
      __GULLY_ANALYTICS__?: Array<{ name: string; props: Record<string, unknown> }>;
    };
    return win.__GULLY_ANALYTICS__?.find((e) => e.name === 'daily_share_clicked') ?? null;
  });
  expect(dailyShareEvent).not.toBeNull();
  expect(dailyShareEvent!.props.streak).toBe(1);

  await page.getByTestId('close-share-btn').click();
  await expect(shareModal).toBeHidden();

  await page.getByTestId('postmatch-map-btn').click();
  await expect(page.getByTestId('neighborhood-map')).toBeVisible();
  await expect(page.getByTestId('hub-streak')).toContainText('1');
  await expect(page.getByTestId('daily-challenge-btn')).toContainText('CLEARED');

  assertNoErrors();
});

test('Mobile (390x844): Instant-play first launch centered 9:16 frame, touch-action: none, flick & map return', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  // Centered 9:16 instant-play shell on mobile inside #140d18 backdrop
  await expect(page.locator('.arcade-marquee')).toBeHidden();
  const shellBg = await page.locator('.arcade-shell').evaluate((el) => {
    return getComputedStyle(el).backgroundColor;
  });
  expect(shellBg).toBe('rgb(20, 13, 24)');

  const screenBox = await page.locator('#arcade-screen').boundingBox();
  expect(screenBox).not.toBeNull();
  expect(Math.abs(screenBox!.width / screenBox!.height - 9 / 16)).toBeLessThan(0.02);
  expect(screenBox!.width).toBeLessThanOrEqual(390);
  expect(screenBox!.height).toBeLessThanOrEqual(844);
  expect(screenBox!.x).toBeGreaterThanOrEqual(0);
  expect(screenBox!.y).toBeGreaterThanOrEqual(0);
  expect(Math.abs(screenBox!.x + screenBox!.width / 2 - 195)).toBeLessThanOrEqual(2);
  expect(Math.abs(screenBox!.y + screenBox!.height / 2 - 422)).toBeLessThanOrEqual(2);

  const canvas = page.getByTestId('game-canvas');
  await expect(canvas).toBeVisible();
  await assertNoHorizontalOverflow(page);
  await assertTouchActionNoneOnStageAndCanvas(page);

  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  expect(Math.abs(canvasBox!.width / canvasBox!.height - 9 / 16)).toBeLessThan(0.02);

  await expect(page.getByTestId('hud-turn')).toContainText('YOUR SHOT');
  await page.waitForTimeout(180);
  await page.screenshot({ path: `${ARTIFACT_DIR}/goli-mobile.png` });

  await performCanvasSlingshot(page, canvasBox!, vec2(180, 515), vec2(215, 590));
  await expect(page.getByTestId('hud-shots')).toContainText('SHOTS 1');

  const backBtn = page.getByTestId('hud-back-btn');
  await expect(backBtn).toContainText('◀ MAP');
  await backBtn.click();
  await expect(page.getByTestId('neighborhood-map')).toBeVisible();
  await assertNoHorizontalOverflow(page);

  assertNoErrors();
});
