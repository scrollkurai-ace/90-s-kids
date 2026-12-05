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
  type StreetGameId,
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

interface RecordedEvent {
  name: string;
  props: Record<string, unknown>;
}

const GAME_IDS: readonly StreetGameId[] = [
  'goli',
  'lagori',
  'gilli-danda',
  'bambaram',
];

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

async function getAnalyticsEvents(page: Page): Promise<RecordedEvent[]> {
  return page.evaluate(() => {
    const win = window as unknown as {
      __GULLY_ANALYTICS__?: Array<{ name: string; props: Record<string, unknown> }>;
    };
    return win.__GULLY_ANALYTICS__ ?? [];
  });
}

async function assertImageLoaded(img: Locator): Promise<void> {
  await expect(img).toBeVisible();
  await expect
    .poll(async () =>
      img.evaluate((el) => {
        const image = el as HTMLImageElement;
        return image.complete ? image.naturalWidth : 0;
      }),
    )
    .toBeGreaterThan(0);
}

async function readIntroStorySeen(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const raw = localStorage.getItem('gully_legends_v1');
    if (!raw) return false;
    return (JSON.parse(raw) as { introStorySeen?: boolean }).introStorySeen === true;
  });
}

async function dismissOpeningStoryIfVisible(page: Page): Promise<void> {
  await expect(page.getByTestId('home-workbench')).toBeVisible();
  const modal = page.getByTestId('opening-story-modal');
  if (await modal.isVisible()) {
    await page.getByTestId('intro-skip-btn').click();
    await expect(modal).toBeHidden();
  }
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

async function assertMobileNineSixteenStage(page: Page): Promise<CanvasBox> {
  await assertNoHorizontalOverflow(page);
  await assertTouchActionNoneOnStageAndCanvas(page);

  const screenEl = page.getByTestId('arcade-screen');
  await expect(screenEl).not.toHaveClass(/arcade-screen--landscape/);
  const screenBox = await screenEl.boundingBox();
  expect(screenBox).not.toBeNull();
  expect(Math.abs(screenBox!.width / screenBox!.height - 9 / 16)).toBeLessThan(0.02);
  expect(screenBox!.width).toBeLessThanOrEqual(390);
  expect(screenBox!.height).toBeLessThanOrEqual(844);
  expect(screenBox!.x).toBeGreaterThanOrEqual(0);
  expect(screenBox!.y).toBeGreaterThanOrEqual(0);
  expect(Math.abs(screenBox!.x + screenBox!.width / 2 - 195)).toBeLessThanOrEqual(2);

  const canvas = page.getByTestId('game-canvas');
  await expect(canvas).toBeVisible();
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  expect(Math.abs(canvasBox!.width / canvasBox!.height - 9 / 16)).toBeLessThan(0.02);
  expect(canvasBox!.width).toBeLessThanOrEqual(390);
  expect(canvasBox!.height).toBeLessThanOrEqual(844);

  await expect
    .poll(async () => (await getCanvasPixelStats(canvas)).nonBgPixels)
    .toBeGreaterThan(20);

  return canvasBox!;
}

async function assertProtocolLandscapeStage(page: Page): Promise<CanvasBox> {
  await assertNoHorizontalOverflow(page);
  await assertTouchActionNoneOnStageAndCanvas(page);

  await expect(page.getByTestId('arcade-screen')).toHaveClass(/arcade-screen--landscape/);

  const canvas = page.getByTestId('game-canvas');
  await expect(canvas).toBeVisible();
  await expect(canvas).toHaveAttribute('width', '640');
  await expect(canvas).toHaveAttribute('height', '360');

  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  expect(Math.abs(canvasBox!.width / canvasBox!.height - 16 / 9)).toBeLessThan(0.08);

  return canvasBox!;
}

async function assertProtocolTouchControls(page: Page): Promise<{
  jumpBtn: Locator;
  smashBtn: Locator;
  jumpBox: CanvasBox;
  smashBox: CanvasBox;
}> {
  const jumpBtn = page.getByTestId('gp-btn-jump');
  const smashBtn = page.getByTestId('gp-btn-smash');
  await expect(jumpBtn).toBeVisible();
  await expect(smashBtn).toBeVisible();

  const touchActions = await page.evaluate(() => {
    const j = document.querySelector('[data-testid="gp-btn-jump"]');
    const s = document.querySelector('[data-testid="gp-btn-smash"]');
    return {
      jump: j ? getComputedStyle(j).touchAction : null,
      smash: s ? getComputedStyle(s).touchAction : null,
    };
  });
  expect(touchActions.jump).toBe('none');
  expect(touchActions.smash).toBe('none');

  const jumpBox = await jumpBtn.boundingBox();
  const smashBox = await smashBtn.boundingBox();
  expect(jumpBox).not.toBeNull();
  expect(smashBox).not.toBeNull();
  return {
    jumpBtn,
    smashBtn,
    jumpBox: jumpBox!,
    smashBox: smashBox!,
  };
}

function parseProtocolTimerSeconds(text: string): number {
  const match = /(\d{2}):(\d{2})\.(\d)/.exec(text.trim());
  if (!match) return 0;
  return Number(match[1]) * 60 + Number(match[2]) + Number(match[3]) * 0.1;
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

async function waitForGilliStrikeRingAndSmash(
  page: Page,
  canvas: Locator,
  box: CanvasBox,
): Promise<void> {
  // Tap canvas to flip gilli out of the pit
  const tapPt = toClientCoords(box, 180, 420);
  await page.mouse.click(tapPt.x, tapPt.y);

  await page.waitForTimeout(550);
  await expect
    .poll(
      async () =>
        canvas.evaluate((el) => {
          const c = el as HTMLCanvasElement;
          const ctx = c.getContext('2d');
          if (!ctx) return false;
          const outerPx = ctx.getImageData(128, 350, 1, 1).data;
          const centerPx = ctx.getImageData(96, 350, 1, 1).data;
          const isGoldOuter = outerPx[0] > 235 && outerPx[1] > 200 && outerPx[2] < 130;
          const isGreenCenter = centerPx[1] > 215 && centerPx[2] > 140 && centerPx[0] < 170;
          return isGoldOuter || isGreenCenter;
        }),
      { timeout: 4_000, intervals: [20] },
    )
    .toBe(true);

  const swipeStart = toClientCoords(box, 80, 400);
  const swipeEnd = toClientCoords(box, 90, 325);
  await page.mouse.move(swipeStart.x, swipeStart.y);
  await page.mouse.down();
  await page.mouse.move(swipeEnd.x, swipeEnd.y, { steps: 4 });
  await page.mouse.up();

  await expect
    .poll(
      async () => {
        const scoreText = (await page.getByTestId('hud-score').textContent()) ?? '';
        const attemptText = (await page.getByTestId('hud-attempt').textContent()) ?? '';
        return (
          scoreText.includes('FLYING') ||
          !/DANDAS 0\b/.test(scoreText) ||
          attemptText.includes('TRY 2/3')
        );
      },
      { timeout: 6_000 },
    )
    .toBe(true);
}

test('Desktop (1280x800): Opening Story Curtain 3-beat flow & replay, Village backdrop, frosted panels, 90s Story Hero & 3 Episodes, illustrated 4 cards, Favorites/Recent persistence, Command Palette, shortcuts 1-4 & Locker', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');

  // Default landing opens HomeWorkbench with Opening Story Curtain on first visit (!introStorySeen)
  const workbench = page.getByTestId('home-workbench');
  const backdrop = page.getByTestId('nostalgia-backdrop');
  await expect(workbench).toBeVisible();
  await expect(page.getByTestId('game-canvas')).toHaveCount(0);

  const storyModal = page.getByTestId('opening-story-modal');
  const storyDialog = storyModal.locator('.os-dialog');
  await expect(storyModal).toBeVisible();
  await expect(storyDialog).toHaveAttribute('data-beat', '1');
  await expect(backdrop).toHaveAttribute('data-mood', '4:30');
  await expect(page.getByTestId('intro-time-pill')).toContainText('4:05 PM');
  await expect(page.getByTestId('intro-beat-title')).toContainText(
    'The School Bell & The Thinnai',
  );
  await expect(page.getByTestId('intro-skip-btn')).toContainText('Skip to Street');
  await expect(page.getByTestId('intro-ambience-btn')).toBeVisible();
  await expect(page.getByTestId('intro-prev-btn')).toBeDisabled();
  await expect(page.getByTestId('intro-next-btn')).toBeVisible();
  await expect(page.getByTestId('intro-dot-0')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('intro-dot-1')).toHaveAttribute('aria-selected', 'false');
  await expect(page.getByTestId('intro-dot-2')).toHaveAttribute('aria-selected', 'false');
  await assertImageLoaded(storyModal.locator('.os-art-slide--active img.os-art-img'));
  await assertNoHorizontalOverflow(page);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${ARTIFACT_DIR}/opening-story-beat1.png` });

  // Step Next -> Beat 2 -> Next -> Beat 3
  await page.getByTestId('intro-next-btn').click();
  await expect(storyDialog).toHaveAttribute('data-beat', '2');
  await expect(backdrop).toHaveAttribute('data-mood', '5:30');
  await expect(page.getByTestId('intro-time-pill')).toContainText('5:15 PM');
  await expect(page.getByTestId('intro-beat-title')).toContainText('Under the Neem Tree');
  await expect(page.getByTestId('intro-prev-btn')).toBeEnabled();
  await expect(page.getByTestId('intro-dot-1')).toHaveAttribute('aria-selected', 'true');
  await assertImageLoaded(storyModal.locator('.os-art-slide--active img.os-art-img'));

  await page.getByTestId('intro-next-btn').click();
  await expect(storyDialog).toHaveAttribute('data-beat', '3');
  await expect(backdrop).toHaveAttribute('data-mood', '6:15');
  await expect(page.getByTestId('intro-time-pill')).toContainText('6:15 PM');
  await expect(page.getByTestId('intro-beat-title')).toContainText(
    'Before the Streetlights Hum',
  );
  await expect(page.getByTestId('intro-next-btn')).toBeHidden();
  await expect(page.getByTestId('intro-dot-2')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('intro-explore-btn')).toBeVisible();
  await expect(page.getByTestId('intro-play-story-btn')).toBeVisible();
  await assertImageLoaded(storyModal.locator('.os-art-slide--active img.os-art-img'));
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${ARTIFACT_DIR}/opening-story-beat3.png` });

  // Explore Games dismisses curtain & persists introStorySeen: true across reloads
  await page.getByTestId('intro-explore-btn').click();
  await expect(storyModal).toBeHidden();
  expect(await readIntroStorySeen(page)).toBe(true);

  await page.reload();
  await expect(workbench).toBeVisible();
  await expect(storyModal).toHaveCount(0);
  await expect(backdrop).toHaveAttribute('data-mood', '6:15');

  // Replay 90s Story button reopens curtain at Beat 1, and Skip to Street dismisses it cleanly
  const replayIntroBtn = page.getByTestId('replay-intro-btn');
  await expect(replayIntroBtn).toBeVisible();
  await expect(replayIntroBtn).toContainText('Replay 90s Story');
  await replayIntroBtn.click();
  await expect(storyModal).toBeVisible();
  await expect(storyDialog).toHaveAttribute('data-beat', '1');
  await page.getByTestId('intro-skip-btn').click();
  await expect(storyModal).toBeHidden();
  await expect(backdrop).toHaveAttribute('data-mood', '6:15');
  await page.evaluate(() => window.scrollTo(0, 0));
  await assertNoHorizontalOverflow(page);

  // Verify 3-column layout geometry & Village Dusk Frosted Charcoal + Gold palette (rgba(20, 18, 22, 0.78) / #121214 / #facc15)
  const leftRail = page.locator('.wb-rail-left');
  const workspace = page.locator('.wb-workspace');
  const rightRail = page.locator('.wb-rail-right');
  await expect(leftRail).toBeVisible();
  await expect(workspace).toBeVisible();
  await expect(rightRail).toBeVisible();

  const [leftBox, workBox, rightBox] = await Promise.all([
    leftRail.boundingBox(),
    workspace.boundingBox(),
    rightRail.boundingBox(),
  ]);
  expect(leftBox).not.toBeNull();
  expect(workBox).not.toBeNull();
  expect(rightBox).not.toBeNull();
  expect(leftBox!.x + leftBox!.width).toBeLessThanOrEqual(workBox!.x + 2);
  expect(workBox!.x + workBox!.width).toBeLessThanOrEqual(rightBox!.x + 2);
  expect(Math.abs(leftBox!.y - workBox!.y)).toBeLessThan(24);
  expect(Math.abs(rightBox!.y - workBox!.y)).toBeLessThan(24);

  await expect(backdrop).toBeVisible();
  await expect(backdrop).toHaveAttribute('data-paused', 'false');
  await expect(backdrop).toHaveAttribute('data-mood', '6:15');
  await assertImageLoaded(backdrop.locator('img.nostalgia-village-img'));

  const colors = await page.evaluate(() => {
    const bodyBg = getComputedStyle(document.body).backgroundColor;
    const rail = document.querySelector('.wb-rail-left');
    const gameCard = document.querySelector('.wb-game-card');
    const sideCard = document.querySelector('.wb-side-card.wb-pocket-card');
    const bgEl = document.querySelector('[data-testid="nostalgia-backdrop"]');
    const cta = document.querySelector('[data-testid="play-game-goli"]');
    return {
      bodyBg,
      railBg: rail ? getComputedStyle(rail).backgroundColor : null,
      railBlur: rail ? getComputedStyle(rail).backdropFilter : null,
      cardBg: gameCard ? getComputedStyle(gameCard).backgroundColor : null,
      cardBlur: gameCard ? getComputedStyle(gameCard).backdropFilter : null,
      sideCardBg: sideCard ? getComputedStyle(sideCard).backgroundColor : null,
      sideCardBlur: sideCard ? getComputedStyle(sideCard).backdropFilter : null,
      bgPointerEvents: bgEl ? getComputedStyle(bgEl).pointerEvents : null,
      bgZIndex: bgEl ? getComputedStyle(bgEl).zIndex : null,
      ctaBg: cta ? getComputedStyle(cta).backgroundColor : null,
      ctaColor: cta ? getComputedStyle(cta).color : null,
    };
  });
  expect(colors.bodyBg).toBe('rgb(18, 18, 20)');
  expect(colors.railBg).toBe('rgba(20, 18, 22, 0.78)');
  expect(colors.railBlur).toContain('blur(');
  expect(colors.cardBg).toBe('rgba(20, 18, 22, 0.78)');
  expect(colors.cardBlur).toContain('blur(');
  expect(colors.sideCardBg).toBe('rgba(20, 18, 22, 0.78)');
  expect(colors.sideCardBlur).toContain('blur(');
  expect(colors.bgPointerEvents).toBe('none');
  expect(colors.bgZIndex).toBe('0');
  expect(colors.ctaBg).toBe('rgb(250, 204, 21)');
  expect(colors.ctaColor).toBe('rgb(18, 18, 20)');

  // Verify Topbar & Live Gully Pulse Strip
  await expect(page.getByTestId('topbar-brand')).toBeVisible();
  await expect(page.getByTestId('cmd-palette-trigger')).toBeVisible();
  await expect(page.getByTestId('replay-intro-btn')).toBeVisible();
  await expect(page.getByTestId('topbar-trust-cue')).toBeVisible();
  await expect(page.getByTestId('quick-protocol')).toBeVisible();
  await expect(page.getByTestId('live-pulse-bar')).toBeVisible();
  await expect(page.getByTestId('live-pulse-minutes-saved')).toBeVisible();
  await expect(page.locator('[data-pulse-field="minutesSaved"]')).toBeVisible();
  await expect(page.getByTestId('live-pulse-source')).toBeVisible();

  // Verify Mustache-Style 1998 Hero, illustrated artwork, 3 Episodes, mood shift, dusk ambience & gang share
  const storySection = page.getByTestId('ninety-story-section');
  await expect(storySection).toBeVisible();
  await expect(storySection).toContainText('4:30 PM: Life Before Wi-Fi');
  await expect(storySection).toContainText('GULLY PROTOCOL: 1998');
  await expect(page.getByTestId('protocol-hero')).toBeVisible();
  await expect(page.getByTestId('protocol-preview-scene')).toBeVisible();
  await assertImageLoaded(
    page.locator('[data-testid="protocol-preview-scene"] img.wb-hero-artwork-img'),
  );
  await expect(page.getByTestId('play-protocol-hero-btn')).toContainText('PLAY THE 2-MIN STORY ▶');
  await expect(page.getByTestId('golden-days-quote')).toBeVisible();
  await expect(page.getByTestId('story-episodes')).toBeVisible();
  await expect(page.getByTestId('lifestyle-cards').locator('.wb-lifestyle-card')).toHaveCount(3);

  const episodeMoods: Array<{ stage: 1 | 2 | 3; mood: string }> = [
    { stage: 1, mood: '4:30' },
    { stage: 2, mood: '5:30' },
    { stage: 3, mood: '6:15' },
  ];
  for (const { stage, mood } of episodeMoods) {
    const ep = page.getByTestId(`story-episode-${stage}`);
    await expect(ep).toBeVisible();
    await expect(ep).toHaveAttribute('data-episode-stage', String(stage));
    await expect(ep).toHaveAttribute('data-story-mood', mood);
    await expect(page.getByTestId(`episode-jump-${stage}`)).toBeVisible();
    await ep.hover();
    await expect(backdrop).toHaveAttribute('data-mood', mood);
    await expect(page.getByTestId(`episode-tip-${stage}`)).toBeVisible();
  }

  const ambienceBtn = page.getByTestId('ambience-btn');
  await expect(ambienceBtn).toHaveAttribute('aria-pressed', 'false');
  await ambienceBtn.click();
  await expect(ambienceBtn).toHaveAttribute('aria-pressed', 'true');
  await ambienceBtn.click();
  await expect(ambienceBtn).toHaveAttribute('aria-pressed', 'false');

  await page.getByTestId('story-share-btn').click();
  await expect(page.getByTestId('hub-toast')).toContainText(/Copied! Send it to your childhood gang/i);
  await page.getByTestId('share-gang-btn').click();
  await expect(page.getByTestId('hub-toast')).toContainText(/Copied! Send it to your childhood gang/i);

  // Verify all 4 street game card illustrations decoded before capturing workbench screenshots
  for (const id of GAME_IDS) {
    await assertImageLoaded(
      page.getByTestId(`game-card-${id}`).locator('img.wb-card-artwork-img'),
    );
  }

  // Wait for right-rail Live Top Scores to populate before capturing Story Hero & Workbench screenshots
  await expect(page.getByTestId('hub-lb-list').locator('.wb-lb-row').first()).toBeVisible();
  await expect(page.getByTestId('hub-coins')).toContainText('60');
  await expect(page.getByTestId('hub-streak')).toContainText('0');

  await page.getByTestId('story-episode-2').hover();
  await page.waitForTimeout(220);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${ARTIFACT_DIR}/story-hero-desktop.png` });

  await page.getByTestId('wb-section-title').scrollIntoViewIfNeeded();
  await page.waitForTimeout(120);
  await page.screenshot({ path: `${ARTIFACT_DIR}/workbench-desktop.png` });
  await page.evaluate(() => window.scrollTo(0, 0));

  // All 4 game cards render 90s Memory line, 3-step How It Works, Favorite toggle & gold Play Now CTA
  for (const id of GAME_IDS) {
    const card = page.getByTestId(`game-card-${id}`);
    await expect(card).toBeVisible();
    await expect(card.locator('.wb-memory-kicker')).toContainText('90s Real-World Memory');
    const memoryText = (await card.locator('.wb-memory-text').textContent()) ?? '';
    expect(memoryText.trim().length).toBeGreaterThan(20);
    await expect(card.locator('.wb-howto-kicker')).toContainText('How It Works');
    await expect(card.locator('.wb-step')).toHaveCount(3);
    await expect(page.getByTestId(`fav-btn-${id}`)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId(`play-game-${id}`)).toContainText('Play Now');
  }

  // Goli Rules & Rivals drawer shows Rivals 1-5 and locked Rival #2 toast
  await page.getByTestId('details-btn-goli').click();
  await expect(page.getByTestId('details-panel-goli')).toBeVisible();
  await expect(page.getByTestId('rival-card-1')).toHaveAttribute('data-unlocked', 'true');
  for (const order of [2, 3, 4, 5]) {
    await expect(page.getByTestId(`rival-card-${order}`)).toHaveAttribute('data-unlocked', 'false');
  }
  await page.getByTestId('rival-card-2').click();
  await expect(page.getByTestId('hub-toast')).toContainText(/Beat Bunty to unlock/i);
  await page.getByTestId('details-btn-goli').click();

  // Favorite toggle updates Favorites counter, view & analytics
  await page.getByTestId('fav-btn-lagori').click();
  await page.getByTestId('fav-btn-bambaram').click();
  await expect(page.getByTestId('fav-btn-lagori')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fav-btn-bambaram')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('nav-favorites-count')).toHaveText('2');

  const favEvents = await getAnalyticsEvents(page);
  expect(
    favEvents.some(
      (e) =>
        e.name === 'game_favorited' &&
        e.props.gameId === 'lagori' &&
        e.props.favorited === true,
    ),
  ).toBe(true);

  await page.getByTestId('nav-favorites').click();
  await expect(page.getByTestId('wb-section-title')).toContainText('Favorite Classics (2)');
  await expect(page.getByTestId('game-card-lagori')).toBeVisible();
  await expect(page.getByTestId('game-card-bambaram')).toBeVisible();
  await expect(page.getByTestId('game-card-goli')).toHaveCount(0);
  await page.getByTestId('nav-home').click();
  await expect(page.getByTestId('wb-section-title')).toContainText('All Street Games (4)');

  // Ctrl+K opens Command Palette, Esc closes cleanly, filter + Enter launches cleanly
  await page.keyboard.press('Control+k');
  const palette = page.getByTestId('command-palette');
  await expect(palette).toBeVisible();
  const searchInput = page.getByTestId('palette-search-input');
  await expect(searchInput).toBeFocused();
  await page.screenshot({ path: `${ARTIFACT_DIR}/command-palette.png` });

  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
  await expect(workbench).toBeVisible();

  await page.keyboard.press('Control+k');
  await expect(palette).toBeVisible();
  await searchInput.fill('protocol');
  await expect(page.getByTestId('palette-action-game-gully-protocol')).toBeVisible();
  await expect(page.getByTestId('palette-action-game-lagori')).toHaveCount(0);

  await searchInput.fill('lagori');
  await expect(page.getByTestId('palette-action-game-lagori')).toBeVisible();
  await expect(page.getByTestId('palette-action-game-bambaram')).toHaveCount(0);
  await page.keyboard.press('Enter');

  await expect(palette).toBeHidden();
  await expect(page.getByTestId('game-canvas')).toBeVisible();
  await expect(page.getByTestId('arcade-screen')).not.toHaveClass(/arcade-screen--landscape/);
  await expect(page.getByTestId('stage-title')).toContainText('Seven Stones');
  await expect(backdrop).toHaveAttribute('data-paused', 'true');

  await page.getByTestId('stage-home-btn').click();
  await expect(workbench).toBeVisible();
  await expect(backdrop).toHaveAttribute('data-paused', 'false');
  await expect(page.getByTestId('nav-recent-count')).toHaveText('1');

  // Shortcuts 1-4 launch games cleanly and Esc / ← Home return cleanly
  await page.keyboard.press('3');
  await expect(page.getByTestId('game-canvas')).toBeVisible();
  await expect(page.getByTestId('stage-title')).toContainText('Gilli Danda');
  await page.keyboard.press('Escape');
  await expect(workbench).toBeVisible();

  await page.keyboard.press('4');
  await expect(page.getByTestId('game-canvas')).toBeVisible();
  await expect(page.getByTestId('stage-title')).toContainText('Bambaram');
  await page.getByTestId('stage-home-btn').click();
  await expect(workbench).toBeVisible();

  await page.keyboard.press('1');
  await expect(page.getByTestId('game-canvas')).toBeVisible();
  await expect(page.getByTestId('stage-title')).toContainText('Goli');
  await expect(page.getByTestId('stage-locker-btn')).toBeVisible();

  // Esc inside stage closes Locker first, then exits game to Home
  await page.getByTestId('stage-locker-btn').click();
  await expect(page.getByTestId('marble-locker-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('marble-locker-modal')).toBeHidden();
  await expect(page.getByTestId('game-canvas')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(workbench).toBeVisible();

  // Verify Recent counter (4) & MRU order [goli, bambaram, gilli-danda, lagori]
  await expect(page.getByTestId('nav-recent-count')).toHaveText('4');
  await page.getByTestId('nav-recent').click();
  const recentOrder = await page
    .locator('.wb-games-grid > article')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')));
  expect(recentOrder).toEqual([
    'game-card-goli',
    'game-card-bambaram',
    'game-card-gilli-danda',
    'game-card-lagori',
  ]);
  await page.getByTestId('nav-home').click();

  // Mute + Favorites + Recent persist across page.reload()
  const muteBtn = page.getByTestId('mute-btn');
  await expect(muteBtn).toHaveAttribute('aria-pressed', 'false');
  await muteBtn.click();
  await expect(muteBtn).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await expect(workbench).toBeVisible();
  await expect(storyModal).toHaveCount(0);
  await expect(page.getByTestId('mute-btn')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('nav-favorites-count')).toHaveText('2');
  await expect(page.getByTestId('nav-recent-count')).toHaveText('4');
  await expect(page.getByTestId('fav-btn-lagori')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('fav-btn-bambaram')).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('nav-recent').click();
  const reloadedRecentOrder = await page
    .locator('.wb-games-grid > article')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')));
  expect(reloadedRecentOrder).toEqual([
    'game-card-goli',
    'game-card-bambaram',
    'game-card-gilli-danda',
    'game-card-lagori',
  ]);
  await page.getByTestId('nav-home').click();
  await page.getByTestId('mute-btn').click();
  await expect(page.getByTestId('mute-btn')).toHaveAttribute('aria-pressed', 'false');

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

  assertNoErrors();
});

test('Desktop (1280x800): GULLY PROTOCOL 1998 launch via Hero, Ep 2/3 Jump In, Command Palette & Shortcut 0, 16:9 stage, Sugar Rush & Home return', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await dismissOpeningStoryIfVisible(page);

  const workbench = page.getByTestId('home-workbench');
  const backdrop = page.getByTestId('nostalgia-backdrop');
  await expect(workbench).toBeVisible();
  await expect(backdrop).toHaveAttribute('data-paused', 'false');

  // 1. Launch Stage 1 via "PLAY THE 2-MIN STORY ▶" Hero CTA
  await page.getByTestId('play-protocol-hero-btn').click();
  await expect(backdrop).toHaveAttribute('data-paused', 'true');
  await expect(page.getByTestId('stage-title')).toContainText('Gully Protocol: 1998');
  const stage1CanvasBox = await assertProtocolLandscapeStage(page);
  expect(stage1CanvasBox.width).toBeGreaterThan(500);

  await expect(page.getByTestId('gp-hud-stage')).toContainText('EP 1 · 4:30 PM');
  await expect(page.getByTestId('gp-hud-hearts')).toHaveText('♥♥♥');
  await expect(page.getByTestId('gp-hud-score')).toContainText('SCORE 0');
  await expect(page.getByTestId('gp-hud-timer')).toHaveText('00:00.0');

  const introCard = page.getByTestId('gp-intro-card');
  const introSkip = page.getByTestId('gp-intro-skip');
  await expect(introCard).toBeVisible();
  await expect(introSkip).toBeVisible();
  await introSkip.click();
  await expect(introCard).toBeHidden();

  await assertProtocolTouchControls(page);

  const canvas = page.getByTestId('game-canvas');
  await expect
    .poll(async () => {
      const stats = await getCanvasPixelStats(canvas);
      return stats.nonBgPixels > 20 && stats.distinctColors > 5;
    })
    .toBe(true);

  await expect
    .poll(async () => {
      const timerText = (await page.getByTestId('gp-hud-timer').textContent()) ?? '00:00.0';
      return parseProtocolTimerSeconds(timerText);
    })
    .toBeGreaterThanOrEqual(1.3);

  await expect(page.getByTestId('gp-hud-score')).not.toHaveText('SCORE 0', { timeout: 6_000 });
  await page.keyboard.press('Space');
  await page.waitForTimeout(80);
  await page.keyboard.press('KeyX');
  await page.waitForTimeout(100);
  await page.screenshot({ path: `${ARTIFACT_DIR}/gully-protocol-stage1.png` });

  await page.getByTestId('stage-home-btn').click();
  await expect(workbench).toBeVisible();
  await expect(backdrop).toHaveAttribute('data-paused', 'false');
  await assertNoHorizontalOverflow(page);

  // 2. Launch Stage 2 directly from Episode 2 "Jump In →" (intro bypassed + ₹1 Orange Ice-Stick Sugar Rush)
  await page.getByTestId('episode-jump-2').click();
  await expect(backdrop).toHaveAttribute('data-paused', 'true');
  await expect(page.getByTestId('stage-title')).toContainText('Ep 2: Bazaar Street');
  await expect(page.getByTestId('gp-intro-card')).toHaveCount(0);
  await assertProtocolLandscapeStage(page);
  await expect(page.getByTestId('gp-hud-stage')).toContainText('EP 2 · 5:30 PM');

  // Smash the early Bazaar Scroll Bot at ~1.45s, then jump at ~2.00s to catch the ₹1 Orange Ice-Stick on descent
  await expect
    .poll(
      async () => {
        const timerText = (await page.getByTestId('gp-hud-timer').textContent()) ?? '00:00.0';
        return parseProtocolTimerSeconds(timerText);
      },
      { timeout: 6_000, intervals: [25] },
    )
    .toBeGreaterThanOrEqual(1.45);
  await page.keyboard.press('KeyX');

  await expect
    .poll(
      async () => {
        const timerText = (await page.getByTestId('gp-hud-timer').textContent()) ?? '00:00.0';
        return parseProtocolTimerSeconds(timerText);
      },
      { timeout: 6_000, intervals: [25] },
    )
    .toBeGreaterThanOrEqual(2.0);
  await page.keyboard.press('Space');

  await expect(page.getByTestId('gp-hud-score')).toContainText(/RUSH \d\.\ds/, {
    timeout: 6_000,
  });
  await page.waitForTimeout(160);
  await page.screenshot({ path: `${ARTIFACT_DIR}/gully-protocol-stage2-sugarrush.png` });

  await page.keyboard.press('Escape');
  await expect(workbench).toBeVisible();
  await expect(backdrop).toHaveAttribute('data-paused', 'false');
  await assertNoHorizontalOverflow(page);

  // 3. Launch Stage 3 directly from Episode 3 "Jump In →" (intro bypassed)
  await page.getByTestId('episode-jump-3').click();
  await expect(backdrop).toHaveAttribute('data-paused', 'true');
  await expect(page.getByTestId('stage-title')).toContainText('Ep 3: Streetlight Curfew');
  await expect(page.getByTestId('gp-intro-card')).toHaveCount(0);
  await assertProtocolLandscapeStage(page);
  await expect(page.getByTestId('gp-hud-stage')).toContainText('EP 3 · 6:15 PM');
  await page.getByTestId('stage-home-btn').click();
  await expect(workbench).toBeVisible();
  await expect(backdrop).toHaveAttribute('data-paused', 'false');

  // 4. Command Palette filter 'protocol' -> Enter launches Gully Protocol
  await page.keyboard.press('Control+k');
  const palette = page.getByTestId('command-palette');
  await expect(palette).toBeVisible();
  const searchInput = page.getByTestId('palette-search-input');
  await searchInput.fill('protocol');
  await expect(page.getByTestId('palette-action-game-gully-protocol')).toBeVisible();
  await expect(page.getByTestId('palette-action-game-lagori')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(palette).toBeHidden();
  await expect(page.getByTestId('gp-intro-card')).toBeVisible();
  await assertProtocolLandscapeStage(page);
  await page.keyboard.press('Escape');
  await expect(workbench).toBeVisible();
  await expect(backdrop).toHaveAttribute('data-paused', 'false');

  // 5. Shortcut '0' launches Gully Protocol cleanly
  await page.keyboard.press('0');
  await expect(page.getByTestId('gp-intro-card')).toBeVisible();
  await assertProtocolLandscapeStage(page);
  await page.getByTestId('stage-home-btn').click();
  await expect(workbench).toBeVisible();
  await expect(backdrop).toHaveAttribute('data-paused', 'false');

  const events = await getAnalyticsEvents(page);
  expect(
    events.some((e) => e.name === 'game_started' && e.props.gameId === 'gully-protocol'),
  ).toBe(true);
  expect(
    events.some(
      (e) => e.name === 'home_game_launched' && e.props.gameId === 'gully-protocol',
    ),
  ).toBe(true);

  assertNoErrors();
});

test('Desktop (1280x800): Goli first-visit flick, Rival #1 turn loop, Endless Gully Streak, leaderboard submit & Home return', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await dismissOpeningStoryIfVisible(page);

  // Launch Goli from HomeWorkbench on first visit (!tutorialSeen)
  await expect(page.getByTestId('home-workbench')).toBeVisible();
  await page.getByTestId('play-game-goli').click();

  const canvas = page.getByTestId('game-canvas');
  await expect(canvas).toBeVisible();
  await expect(page.getByTestId('arcade-screen')).not.toHaveClass(/arcade-screen--landscape/);
  await assertNoHorizontalOverflow(page);
  await assertTouchActionNoneOnStageAndCanvas(page);
  await expect(page.getByTestId('stage-home-btn')).toContainText('Home');
  await expect(page.getByTestId('stage-locker-btn')).toBeVisible();
  await expect(page.getByTestId('hud-turn')).toContainText('YOUR SHOT');
  await expect(page.getByTestId('hud-shots')).toContainText('SHOTS 0 • PAR 5');
  await expect(page.getByTestId('hud-back-btn')).toBeVisible();

  await expect
    .poll(async () => (await getCanvasPixelStats(canvas)).nonBgPixels)
    .toBeGreaterThan(20);
  await page.waitForTimeout(180);
  await page.screenshot({ path: `${ARTIFACT_DIR}/goli-gameplay.png` });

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

  // First flick clears tutorialSeen and emits first_flick_completed (isFirstVisit: true)
  await performCanvasSlingshot(page, canvasBox!, vec2(180, 515), vec2(190, 595));
  await expect(page.getByTestId('hud-shots')).toContainText('SHOTS 1');

  const eventsAfterFlick = await getAnalyticsEvents(page);
  const firstFlick = eventsAfterFlick.find((e) => e.name === 'first_flick_completed');
  expect(firstFlick).toBeDefined();
  expect(typeof firstFlick!.props.timeToFirstFlickMs).toBe('number');
  expect(firstFlick!.props.isFirstVisit).toBe(true);
  expect(
    eventsAfterFlick.some(
      (e) =>
        e.name === 'home_game_launched' &&
        e.props.gameId === 'goli' &&
        e.props.source === 'card',
    ),
  ).toBe(true);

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
  await page.getByTestId('stage-home-btn').click();
  await expect(page.getByTestId('home-workbench')).toBeVisible();

  // Launch Endless Gully Streak from left rail -> 3-heart loss -> Leaderboard submit -> Share -> Play Again
  await page.getByTestId('quick-endless').click();
  await expect(canvas).toBeVisible();
  await expect(page.getByTestId('hud-hearts')).toContainText('♥♥♥');

  const endlessBox = await canvas.boundingBox();
  expect(endlessBox).not.toBeNull();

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

  await expect(page.getByTestId('leaderboard-panel')).toBeVisible();
  await page.getByTestId('lb-nickname-input').fill('ACE 99');
  await page.getByTestId('lb-submit-btn').click();
  await expect(page.getByTestId('lb-submit-btn')).toContainText('POSTED');
  await expect(page.getByTestId('lb-list')).toContainText('ACE 99');
  await page.screenshot({ path: `${ARTIFACT_DIR}/endless-postmatch.png` });

  await page.getByTestId('postmatch-share-btn').click();
  await expect(page.getByTestId('daily-share-text')).toContainText('ENDLESS GULLY STREAK');
  await page.getByTestId('close-share-btn').click();

  await page.getByTestId('postmatch-rematch-btn').click();
  await expect(postMatch).toBeHidden();
  await expect(page.getByTestId('hud-hearts')).toContainText('♥♥♥');

  const events = await getAnalyticsEvents(page);
  expect(events.some((e) => e.name === 'endless_run_ended')).toBe(true);
  expect(events.some((e) => e.name === 'rematch_clicked' && e.props.mode === 'endless')).toBe(true);

  await page.getByTestId('stage-home-btn').click();
  await expect(page.getByTestId('home-workbench')).toBeVisible();

  assertNoErrors();
});

test('Desktop (1280x800): Goli Daily Street Challenge fairness lock, deterministic solve, Daily Leaderboard & Share Analytics', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await dismissOpeningStoryIfVisible(page);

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
  await expect(page.getByTestId('arcade-screen')).not.toHaveClass(/arcade-screen--landscape/);
  await assertTouchActionNoneOnStageAndCanvas(page);

  await expect(page.getByTestId('hud-score')).toContainText(puzzle.title);
  await expect(page.getByTestId('hud-shots')).toContainText(
    `SHOTS ${puzzle.maxShots}/${puzzle.maxShots}`,
  );

  // Classic Kanche fairness lock in both HUD and Play Stage topbar
  const hudLockerBtn = page.getByTestId('hud-locker-btn');
  await expect(hudLockerBtn).toBeDisabled();
  await expect(hudLockerBtn).toHaveAttribute('title', /Classic Kanche locked/i);
  await expect(page.getByTestId('stage-locker-btn')).toBeDisabled();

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
  await page.getByTestId('lb-nickname-input').fill('DAILY ACE');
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

  const events = await getAnalyticsEvents(page);
  const dailyShareEvent = events.find((e) => e.name === 'daily_share_clicked');
  expect(dailyShareEvent).toBeDefined();
  expect(dailyShareEvent!.props.streak).toBe(1);

  await page.getByTestId('close-share-btn').click();
  await expect(shareModal).toBeHidden();

  await page.getByTestId('postmatch-map-btn').click();
  await expect(page.getByTestId('home-workbench')).toBeVisible();
  await expect(page.getByTestId('hub-streak')).toContainText('1');
  await expect(page.getByTestId('daily-challenge-btn')).toContainText(/Cleared Today/i);

  assertNoErrors();
});

test('Desktop (1280x800): Seven Stones (Lagori) launch, tower shatter, restack dodge & Home return', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await dismissOpeningStoryIfVisible(page);

  await page.getByTestId('play-game-lagori').click();

  const canvas = page.getByTestId('game-canvas');
  await expect(canvas).toBeVisible();
  await expect(page.getByTestId('arcade-screen')).not.toHaveClass(/arcade-screen--landscape/);
  await assertNoHorizontalOverflow(page);
  await assertTouchActionNoneOnStageAndCanvas(page);

  await expect
    .poll(async () => (await getCanvasPixelStats(canvas)).nonBgPixels)
    .toBeGreaterThan(20);

  await expect(page.getByTestId('hud-back-btn')).toContainText('◀ HOME');
  await expect(page.getByTestId('hud-hearts')).toContainText('♥♥♥');
  await expect(page.getByTestId('hud-wave')).toContainText('WAVE 1');
  await expect(page.getByTestId('hud-stones')).toContainText('STONES 0/7');
  await expect(page.getByTestId('hud-score')).toContainText('3 THROWS');

  const events = await getAnalyticsEvents(page);
  expect(
    events.some((e) => e.name === 'game_started' && e.props.gameId === 'lagori'),
  ).toBe(true);
  expect(
    events.some((e) => e.name === 'home_game_launched' && e.props.gameId === 'lagori'),
  ).toBe(true);

  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();

  // Slingshot throw straight up from (180, 500) to shatter the 7-stone stack at (180, 270)
  await performCanvasSlingshot(page, canvasBox!, vec2(180, 500), vec2(180, 588));
  await expect(page.getByTestId('hud-score')).toContainText('DODGE!', { timeout: 10_000 });

  // Move runner via pointer drag toward scattered stones
  const startPt = toClientCoords(canvasBox!, 180, 472);
  const movePt = toClientCoords(canvasBox!, 145, 340);
  await page.mouse.move(startPt.x, startPt.y);
  await page.mouse.down();
  await page.mouse.move(movePt.x, movePt.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(180);

  await page.screenshot({ path: `${ARTIFACT_DIR}/lagori-gameplay.png` });

  await page.getByTestId('hud-restart-btn').click();
  await expect(page.getByTestId('hud-score')).toContainText('3 THROWS');

  await page.getByTestId('stage-home-btn').click();
  await expect(page.getByTestId('home-workbench')).toBeVisible();
  await assertNoHorizontalOverflow(page);

  assertNoErrors();
});

test('Desktop (1280x800): Gilli Danda launch, flip & smash flight, HUD updates & Home return', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await dismissOpeningStoryIfVisible(page);

  await page.getByTestId('play-game-gilli-danda').click();

  const canvas = page.getByTestId('game-canvas');
  await expect(canvas).toBeVisible();
  await expect(page.getByTestId('arcade-screen')).not.toHaveClass(/arcade-screen--landscape/);
  await assertNoHorizontalOverflow(page);
  await assertTouchActionNoneOnStageAndCanvas(page);

  await expect
    .poll(async () => (await getCanvasPixelStats(canvas)).nonBgPixels)
    .toBeGreaterThan(20);

  await expect(page.getByTestId('hud-back-btn')).toContainText('◀ HOME');
  await expect(page.getByTestId('hud-score')).toContainText('DANDAS 0');
  await expect(page.getByTestId('hud-attempt')).toContainText('TRY 1/3');
  await expect(page.getByTestId('hud-combo')).toContainText('COMBO x1');
  await expect(page.getByTestId('hud-best')).toContainText('BEST 0D');

  const events = await getAnalyticsEvents(page);
  expect(
    events.some((e) => e.name === 'game_started' && e.props.gameId === 'gilli-danda'),
  ).toBe(true);

  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();

  await waitForGilliStrikeRingAndSmash(page, canvas, canvasBox!);
  await page.waitForTimeout(160);
  await page.screenshot({ path: `${ARTIFACT_DIR}/gilli-danda-gameplay.png` });

  await page.getByTestId('stage-home-btn').click();
  await expect(page.getByTestId('home-workbench')).toBeVisible();
  await assertNoHorizontalOverflow(page);

  assertNoErrors();
});

test('Desktop (1280x800): Bambaram launch, whip tension launch, steer, Nail Bash & Home return', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await dismissOpeningStoryIfVisible(page);

  await page.getByTestId('play-game-bambaram').click();

  const canvas = page.getByTestId('game-canvas');
  await expect(canvas).toBeVisible();
  await expect(page.getByTestId('arcade-screen')).not.toHaveClass(/arcade-screen--landscape/);
  await assertNoHorizontalOverflow(page);
  await assertTouchActionNoneOnStageAndCanvas(page);

  await expect
    .poll(async () => (await getCanvasPixelStats(canvas)).nonBgPixels)
    .toBeGreaterThan(20);

  await expect(page.getByTestId('hud-back-btn')).toContainText('◀ HOME');
  await expect(page.getByTestId('hud-wave')).toContainText('WAVE 1');
  await expect(page.getByTestId('hud-rpm')).toContainText('CORD READY');

  const events = await getAnalyticsEvents(page);
  expect(
    events.some((e) => e.name === 'game_started' && e.props.gameId === 'bambaram'),
  ).toBe(true);

  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();

  // Pull back to whip-launch the top into the chalk ring
  await performCanvasSlingshot(page, canvasBox!, vec2(180, 520), vec2(180, 600));
  await expect(page.getByTestId('hud-rpm')).toContainText('%', { timeout: 5_000 });

  // Steer spinning top inside the arena
  const steerFrom = toClientCoords(canvasBox!, 180, 340);
  const steerTo = toClientCoords(canvasBox!, 225, 305);
  await page.mouse.move(steerFrom.x, steerFrom.y);
  await page.mouse.down();
  await page.mouse.move(steerTo.x, steerTo.y, { steps: 8 });
  await page.waitForTimeout(160);
  await page.mouse.up();

  // Trigger Nail Bash via Spacebar -> costs 4% RPM stamina and fires lunge burst
  const rpmBeforeText = (await page.getByTestId('hud-rpm').textContent()) ?? '';
  const rpmBeforeMatch = /(\d+)%/.exec(rpmBeforeText);
  const rpmBefore = rpmBeforeMatch ? Number(rpmBeforeMatch[1]) : 0;
  expect(rpmBefore).toBeGreaterThan(10);

  await page.keyboard.press('Space');
  await page.waitForTimeout(120);
  await page.screenshot({ path: `${ARTIFACT_DIR}/bambaram-gameplay.png` });

  const rpmAfterText = (await page.getByTestId('hud-rpm').textContent()) ?? '';
  const rpmAfterMatch = /(\d+)%/.exec(rpmAfterText);
  if (rpmAfterMatch) {
    expect(Number(rpmAfterMatch[1])).toBeLessThanOrEqual(rpmBefore - 3);
  }

  await page.getByTestId('stage-home-btn').click();
  await expect(page.getByTestId('home-workbench')).toBeVisible();
  await assertNoHorizontalOverflow(page);

  assertNoErrors();
});

test('Mobile (390x844): Opening Story Curtain zero overflow & dismiss, Village backdrop & illustrated cards, Story Hero & 3 Episodes, Gully Protocol 16:9 + touch buttons, all 4 street games exact 9:16 geometry & Home return', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const workbench = page.getByTestId('home-workbench');
  const backdrop = page.getByTestId('nostalgia-backdrop');
  await expect(workbench).toBeVisible();

  // Verify Opening Story Curtain fits inside 390px with zero horizontal overflow & dismisses cleanly
  const storyModal = page.getByTestId('opening-story-modal');
  const storyDialog = storyModal.locator('.os-dialog');
  await expect(storyModal).toBeVisible();
  await expect(storyDialog).toHaveAttribute('data-beat', '1');
  await assertNoHorizontalOverflow(page);
  const dialogBox = await storyDialog.boundingBox();
  expect(dialogBox).not.toBeNull();
  expect(dialogBox!.x).toBeGreaterThanOrEqual(0);
  expect(dialogBox!.x + dialogBox!.width).toBeLessThanOrEqual(390.5);
  expect(dialogBox!.y).toBeGreaterThanOrEqual(0);
  expect(dialogBox!.y + dialogBox!.height).toBeLessThanOrEqual(844.5);

  const skipBtn = page.getByTestId('intro-skip-btn');
  await expect(skipBtn).toBeVisible();
  const skipBox = await skipBtn.boundingBox();
  expect(skipBox).not.toBeNull();
  expect(skipBox!.x + skipBox!.width).toBeLessThanOrEqual(390.5);
  await assertImageLoaded(storyModal.locator('.os-art-slide--active img.os-art-img'));

  await skipBtn.click();
  await expect(storyModal).toBeHidden();
  expect(await readIntroStorySeen(page)).toBe(true);
  await assertNoHorizontalOverflow(page);
  await expect(backdrop).toHaveAttribute('data-mood', '6:15');

  // Verify Village Backdrop, Story Hero artwork, 3 Episode cards, Live Pulse & 4 illustrated Street Game cards fit cleanly within 390px
  await assertImageLoaded(backdrop.locator('img.nostalgia-village-img'));
  await expect(page.getByTestId('mobile-cats-toggle')).toBeVisible();
  await expect(page.getByTestId('live-pulse-bar')).toBeVisible();
  await expect(page.getByTestId('live-pulse-minutes-saved')).toBeVisible();
  await expect(page.getByTestId('ninety-story-section')).toBeVisible();
  await expect(page.getByTestId('protocol-hero')).toBeVisible();
  await expect(page.getByTestId('protocol-preview-scene')).toBeVisible();
  await assertImageLoaded(
    page.locator('[data-testid="protocol-preview-scene"] img.wb-hero-artwork-img'),
  );
  await expect(page.getByTestId('play-protocol-hero-btn')).toBeVisible();
  await expect(page.getByTestId('story-episodes')).toBeVisible();
  for (const stage of [1, 2, 3] as const) {
    const ep = page.getByTestId(`story-episode-${stage}`);
    await expect(ep).toBeVisible();
    const epBox = await ep.boundingBox();
    expect(epBox).not.toBeNull();
    expect(epBox!.x + epBox!.width).toBeLessThanOrEqual(390.5);
  }
  for (const id of GAME_IDS) {
    const card = page.getByTestId(`game-card-${id}`);
    await expect(card).toBeVisible();
    await assertImageLoaded(card.locator('img.wb-card-artwork-img'));
    const cardBox = await card.boundingBox();
    expect(cardBox).not.toBeNull();
    expect(cardBox!.x + cardBox!.width).toBeLessThanOrEqual(390.5);
  }
  await expect(backdrop).toHaveAttribute('data-paused', 'false');
  await expect(page.getByTestId('hub-lb-list').locator('.wb-lb-row').first()).toBeVisible();
  await page.screenshot({ path: `${ARTIFACT_DIR}/workbench-mobile.png` });

  // Tap Episode 2 card to verify mood shift + tip reveal on mobile, then capture Story Hero mobile screenshot
  await page.getByTestId('story-episode-2').locator('.wb-episode-title').click();
  await expect(backdrop).toHaveAttribute('data-mood', '5:30');
  await expect(page.getByTestId('episode-tip-2')).toBeVisible();
  await page.getByTestId('ninety-story-section').scrollIntoViewIfNeeded();
  await page.waitForTimeout(220);
  await page.screenshot({ path: `${ARTIFACT_DIR}/story-hero-mobile.png` });

  // 0. GULLY PROTOCOL: 1998 on Mobile 390x844 (16:9 canvas + JUMP/SMASH touch buttons below canvas)
  await page.getByTestId('play-protocol-hero-btn').click();
  await expect(backdrop).toHaveAttribute('data-paused', 'true');
  const gpCanvasBox = await assertProtocolLandscapeStage(page);
  expect(gpCanvasBox.width).toBeLessThanOrEqual(390);
  expect(gpCanvasBox.height).toBeLessThanOrEqual(844);

  await expect(page.getByTestId('gp-intro-card')).toBeVisible();
  await page.getByTestId('gp-intro-skip').click();
  await expect(page.getByTestId('gp-intro-card')).toBeHidden();

  const { jumpBtn, smashBtn, jumpBox, smashBox } = await assertProtocolTouchControls(page);
  expect(jumpBox.x).toBeGreaterThanOrEqual(0);
  expect(smashBox.x + smashBox.width).toBeLessThanOrEqual(390.5);
  expect(jumpBox.x + jumpBox.width).toBeLessThanOrEqual(smashBox.x + 1);
  expect(jumpBox.y).toBeGreaterThanOrEqual(gpCanvasBox.y + gpCanvasBox.height - 2);
  expect(smashBox.y).toBeGreaterThanOrEqual(gpCanvasBox.y + gpCanvasBox.height - 2);
  expect(jumpBox.y + jumpBox.height).toBeLessThanOrEqual(844);
  expect(smashBox.y + smashBox.height).toBeLessThanOrEqual(844);

  const gpCanvas = page.getByTestId('game-canvas');
  await expect
    .poll(async () => (await getCanvasPixelStats(gpCanvas)).nonBgPixels)
    .toBeGreaterThan(20);

  await jumpBtn.click();
  await page.waitForTimeout(90);
  await smashBtn.click();
  await expect(page.getByTestId('gp-hud-timer')).not.toHaveText('00:00.0');
  await page.waitForTimeout(100);
  await page.screenshot({ path: `${ARTIFACT_DIR}/gully-protocol-mobile.png` });

  await page.getByTestId('stage-home-btn').click();
  await expect(workbench).toBeVisible();
  await expect(backdrop).toHaveAttribute('data-paused', 'false');
  await assertNoHorizontalOverflow(page);

  // 1. Goli on Mobile 390x844
  await page.getByTestId('play-game-goli').click();
  await expect(backdrop).toHaveAttribute('data-paused', 'true');
  const goliBox = await assertMobileNineSixteenStage(page);
  await expect(page.getByTestId('hud-turn')).toContainText('YOUR SHOT');
  await performCanvasSlingshot(page, goliBox, vec2(180, 515), vec2(215, 590));
  await expect(page.getByTestId('hud-shots')).toContainText('SHOTS 1');
  await page.getByTestId('stage-home-btn').click();
  await expect(workbench).toBeVisible();
  await expect(backdrop).toHaveAttribute('data-paused', 'false');
  await assertNoHorizontalOverflow(page);

  // 2. Lagori on Mobile 390x844
  await page.getByTestId('play-game-lagori').click();
  const lagoriBox = await assertMobileNineSixteenStage(page);
  await performCanvasSlingshot(page, lagoriBox, vec2(180, 500), vec2(180, 588));
  await expect(page.getByTestId('hud-score')).toContainText('DODGE!', { timeout: 10_000 });
  await page.getByTestId('stage-home-btn').click();
  await expect(workbench).toBeVisible();
  await assertNoHorizontalOverflow(page);

  // 3. Gilli Danda on Mobile 390x844
  await page.getByTestId('play-game-gilli-danda').click();
  const gilliBox = await assertMobileNineSixteenStage(page);
  await waitForGilliStrikeRingAndSmash(page, page.getByTestId('game-canvas'), gilliBox);
  await page.getByTestId('stage-home-btn').click();
  await expect(workbench).toBeVisible();
  await assertNoHorizontalOverflow(page);

  // 4. Bambaram on Mobile 390x844 (whip-launch swipe + quick tap Nail Bash)
  await page.getByTestId('play-game-bambaram').click();
  const bambaramBox = await assertMobileNineSixteenStage(page);
  await performCanvasSlingshot(page, bambaramBox, vec2(180, 520), vec2(180, 600));
  await expect(page.getByTestId('hud-rpm')).toContainText('%', { timeout: 5_000 });
  const bashPt = toClientCoords(bambaramBox, 180, 290);
  await page.mouse.click(bashPt.x, bashPt.y);
  await page.waitForTimeout(100);
  await expect(page.getByTestId('hud-rpm')).toContainText('%');
  await page.getByTestId('stage-home-btn').click();
  await expect(workbench).toBeVisible();
  await expect(page.getByTestId('nav-recent-count')).toHaveText('5');
  await assertNoHorizontalOverflow(page);

  assertNoErrors();
});
