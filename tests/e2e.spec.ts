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

const UPCOMING_STREET_IDS = [
  'gully-cricket',
  'nondi-stapoo',
  'kite-fighting',
  'five-stones',
  'cycle-tyre',
  'chupan-chupai',
] as const;

const UPCOMING_CLASSROOM_IDS = [
  'pen-fight',
  'rock-paper-scissors',
  'snake-water-gun',
  'snake-and-ladder',
] as const;

const UPCOMING_GAME_IDS = [...UPCOMING_STREET_IDS, ...UPCOMING_CLASSROOM_IDS] as const;

async function installMockSupabaseRoutes(page: Page): Promise<void> {
  const pulsePerGame: Record<string, number> = {
    goli: 1420,
    lagori: 980,
    'gilli-danda': 760,
    bambaram: 640,
    'gully-protocol': 510,
  };
  let totalVisitors = 1284;
  let totalRounds = 4317;
  const seenPulseVisitors = new Set<string>();

  const upcomingCounts: Record<string, number> = {
    'gully-cricket': 148,
    'nondi-stapoo': 96,
    'kite-fighting': 112,
    'five-stones': 71,
    'cycle-tyre': 63,
    'chupan-chupai': 84,
    'pen-fight': 134,
    'rock-paper-scissors': 76,
    'snake-water-gun': 89,
    'snake-and-ladder': 108,
    '3d-village-experience': 214,
  };
  const upcomingVotesByVisitor = new Map<string, Set<string>>();

  const leaderboardRows: Array<{
    id: string;
    board: string;
    nickname: string;
    score: number;
    date_key: string | null;
    created_at: string;
  }> = [
    {
      id: 'seed-d-1',
      board: 'daily',
      nickname: 'KAVYA ACE',
      score: 750,
      date_key: null,
      created_at: '2026-12-01T10:00:00Z',
    },
    {
      id: 'seed-d-2',
      board: 'daily',
      nickname: 'RAJU CAROM',
      score: 625,
      date_key: null,
      created_at: '2026-12-01T10:01:00Z',
    },
    {
      id: 'seed-e-1',
      board: 'endless',
      nickname: 'VIKRAM BOSS',
      score: 7,
      date_key: null,
      created_at: '2026-12-01T10:00:00Z',
    },
    {
      id: 'seed-l-1',
      board: 'lagori',
      nickname: 'LAGORI PRO',
      score: 420,
      date_key: null,
      created_at: '2026-12-01T10:00:00Z',
    },
    {
      id: 'seed-g-1',
      board: 'gilli-danda',
      nickname: 'GILLI KING',
      score: 94,
      date_key: null,
      created_at: '2026-12-01T10:00:00Z',
    },
    {
      id: 'seed-b-1',
      board: 'bambaram',
      nickname: 'SPIN MASTER',
      score: 14,
      date_key: null,
      created_at: '2026-12-01T10:00:00Z',
    },
  ];
  let nextRowSeq = 1;

  const buildUpcomingPayload = (visitorId: string) => {
    const voted = Array.from(upcomingVotesByVisitor.get(visitorId) ?? []);
    const totalCombined = Object.values(upcomingCounts).reduce((a, b) => a + b, 0);
    return {
      counts: { ...upcomingCounts },
      voted_ids: voted,
      total_combined: totalCombined,
      milestone_goal: 2500,
    };
  };

  await page.route('https://*.supabase.co/rest/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method().toUpperCase();

    if (pathname.endsWith('/rpc/ping_gully_pulse')) {
      const body = JSON.parse(req.postData() ?? '{}') as {
        p_visitor_id?: string;
        p_action?: string;
        p_game_id?: string | null;
      };
      if (body.p_visitor_id && !seenPulseVisitors.has(body.p_visitor_id)) {
        seenPulseVisitors.add(body.p_visitor_id);
        if (seenPulseVisitors.size > 1) {
          totalVisitors += 1;
        }
      }
      if (body.p_action === 'round_complete' && body.p_game_id) {
        totalRounds += 1;
        pulsePerGame[body.p_game_id] = (pulsePerGame[body.p_game_id] ?? 0) + 1;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          total_visitors: totalVisitors,
          online_now: 12,
          total_rounds: totalRounds,
          minutes_saved: totalRounds * 2,
          trending_game: 'goli',
          per_game: { ...pulsePerGame },
        }),
      });
      return;
    }

    if (pathname.endsWith('/rpc/get_upcoming_votes')) {
      const body = JSON.parse(req.postData() ?? '{}') as { p_visitor_id?: string };
      const visitorId = body.p_visitor_id ?? 'anon';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(buildUpcomingPayload(visitorId)),
      });
      return;
    }

    if (pathname.endsWith('/rpc/toggle_upcoming_vote')) {
      const body = JSON.parse(req.postData() ?? '{}') as {
        p_visitor_id?: string;
        p_game_id?: string;
      };
      const visitorId = body.p_visitor_id ?? 'anon';
      const gameId = body.p_game_id ?? '';
      if (!Object.prototype.hasOwnProperty.call(upcomingCounts, gameId)) {
        await route.fulfill({ status: 400, contentType: 'application/json', body: '{}' });
        return;
      }
      const votedSet = upcomingVotesByVisitor.get(visitorId) ?? new Set<string>();
      if (votedSet.has(gameId)) {
        votedSet.delete(gameId);
        upcomingCounts[gameId] = Math.max(0, upcomingCounts[gameId] - 1);
      } else {
        votedSet.add(gameId);
        upcomingCounts[gameId] += 1;
      }
      upcomingVotesByVisitor.set(visitorId, votedSet);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(buildUpcomingPayload(visitorId)),
      });
      return;
    }

    if (pathname.endsWith('/leaderboard_scores') && method === 'GET') {
      const boardFilter = (url.searchParams.get('board') ?? '').replace(/^eq\./, '');
      const dateFilter = (url.searchParams.get('date_key') ?? '').replace(/^eq\./, '');
      const limit = Number(url.searchParams.get('limit') ?? '5') || 5;

      const filtered = leaderboardRows
        .filter((row) => {
          if (boardFilter && row.board !== boardFilter) return false;
          if (dateFilter && row.date_key !== null && row.date_key !== dateFilter) return false;
          return true;
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(filtered),
      });
      return;
    }

    if (pathname.endsWith('/leaderboard_scores') && method === 'POST') {
      const body = JSON.parse(req.postData() ?? '{}') as {
        board: string;
        nickname: string;
        score: number;
        date_key?: string | null;
      };
      const row = {
        id: `mock-lb-${nextRowSeq++}`,
        board: body.board,
        nickname: body.nickname,
        score: body.score,
        date_key: body.date_key ?? null,
        created_at: new Date().toISOString(),
      };
      leaderboardRows.push(row);
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify([row]),
      });
      return;
    }

    await route.fulfill({ status: 404, contentType: 'application/json', body: '{}' });
  });
}

test.beforeEach(async ({ page }) => {
  await installMockSupabaseRoutes(page);
});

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
  expect(metrics.docScrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
  expect(metrics.bodyScrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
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

async function assertMobileNineSixteenStage(
  page: Page,
  viewportWidth = 390,
  viewportHeight = 844,
): Promise<CanvasBox> {
  await assertNoHorizontalOverflow(page);
  await assertTouchActionNoneOnStageAndCanvas(page);

  const screenEl = page.getByTestId('arcade-screen');
  await expect(screenEl).not.toHaveClass(/arcade-screen--landscape/);
  const screenBox = await screenEl.boundingBox();
  expect(screenBox).not.toBeNull();
  expect(Math.abs(screenBox!.width / screenBox!.height - 9 / 16)).toBeLessThan(0.02);
  expect(screenBox!.width).toBeLessThanOrEqual(viewportWidth + 0.5);
  expect(screenBox!.height).toBeLessThanOrEqual(viewportHeight + 0.5);
  expect(screenBox!.x).toBeGreaterThanOrEqual(0);
  expect(screenBox!.y).toBeGreaterThanOrEqual(0);
  expect(
    Math.abs(screenBox!.x + screenBox!.width / 2 - viewportWidth / 2),
  ).toBeLessThanOrEqual(2.5);

  const canvas = page.getByTestId('game-canvas');
  await expect(canvas).toBeVisible();
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  expect(Math.abs(canvasBox!.width / canvasBox!.height - 9 / 16)).toBeLessThan(0.02);
  expect(canvasBox!.width).toBeLessThanOrEqual(viewportWidth + 0.5);
  expect(canvasBox!.height).toBeLessThanOrEqual(viewportHeight + 0.5);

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

async function assertTouchHeightAtLeast(locator: Locator, minHeight = 40): Promise<void> {
  await expect(locator).toBeVisible();
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(minHeight);
}

async function assertOpeningStoryFitsAndDismiss(
  page: Page,
  viewportWidth: number,
  viewportHeight: number,
): Promise<void> {
  const storyModal = page.getByTestId('opening-story-modal');
  const storyDialog = storyModal.locator('.os-dialog');
  await expect(storyModal).toBeVisible();
  await expect(storyDialog).toHaveAttribute('data-beat', '1');
  await assertNoHorizontalOverflow(page);

  const dialogBox = await storyDialog.boundingBox();
  expect(dialogBox).not.toBeNull();
  expect(dialogBox!.x).toBeGreaterThanOrEqual(0);
  expect(dialogBox!.x + dialogBox!.width).toBeLessThanOrEqual(viewportWidth + 1);
  expect(dialogBox!.y).toBeGreaterThanOrEqual(0);
  expect(dialogBox!.y + dialogBox!.height).toBeLessThanOrEqual(viewportHeight + 1);

  const nextBtn = page.getByTestId('intro-next-btn');
  const skipBtn = page.getByTestId('intro-skip-btn');
  await expect(nextBtn).toBeVisible();
  await expect(skipBtn).toBeVisible();
  const [nextBox, skipBox] = await Promise.all([nextBtn.boundingBox(), skipBtn.boundingBox()]);
  expect(nextBox).not.toBeNull();
  expect(skipBox).not.toBeNull();
  expect(nextBox!.y + nextBox!.height).toBeLessThanOrEqual(viewportHeight + 1);
  expect(skipBox!.x + skipBox!.width).toBeLessThanOrEqual(viewportWidth + 1);
  expect(skipBox!.y + skipBox!.height).toBeLessThanOrEqual(viewportHeight + 1);
  await assertImageLoaded(storyModal.locator('.os-art-slide--active img.os-art-img'));

  await nextBtn.click();
  await expect(storyDialog).toHaveAttribute('data-beat', '2');

  await skipBtn.click();
  await expect(storyModal).toBeHidden();
  expect(await readIntroStorySeen(page)).toBe(true);
  await assertNoHorizontalOverflow(page);
}

async function assertSlideOverDrawerBehavior(
  page: Page,
  viewportWidth: number,
): Promise<void> {
  const toggleBtn = page.getByTestId('drawer-toggle-btn');
  const closeBtn = page.getByTestId('drawer-close-btn');
  const backdrop = page.getByTestId('wb-drawer-backdrop');
  const leftRail = page.locator('.wb-rail-left');
  const catsToggle = page.getByTestId('mobile-cats-toggle');
  const catsGroup = page.locator('.wb-nav-group--categories');

  await expect(toggleBtn).toBeVisible();
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
  await expect(leftRail).not.toHaveClass(/wb-rail-left--open/);
  await expect(documentBodyHasScrollLock(page)).resolves.toBe(false);

  // 1. Open via drawer-toggle-btn -> mobile-cats-toggle becomes visible & interactive; close via drawer-close-btn
  await toggleBtn.click();
  await expect(leftRail).toHaveClass(/wb-rail-left--open/);
  await expect(backdrop).toHaveClass(/wb-drawer-backdrop--open/);
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
  await expect(documentBodyHasScrollLock(page)).resolves.toBe(true);
  await expect(catsToggle).toBeVisible();
  await catsToggle.click();
  await expect(catsGroup).toHaveClass(/wb-nav-group--open/);

  await closeBtn.click();
  await expect(leftRail).not.toHaveClass(/wb-rail-left--open/);
  await expect(backdrop).not.toHaveClass(/wb-drawer-backdrop--open/);
  await expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
  await expect(documentBodyHasScrollLock(page)).resolves.toBe(false);

  // 2. Reopen & close via wb-drawer-backdrop click outside drawer width
  await toggleBtn.click();
  await expect(leftRail).toHaveClass(/wb-rail-left--open/);
  await expect(documentBodyHasScrollLock(page)).resolves.toBe(true);
  await backdrop.click({ position: { x: Math.max(viewportWidth - 16, 320), y: 200 } });
  await expect(leftRail).not.toHaveClass(/wb-rail-left--open/);
  await expect(documentBodyHasScrollLock(page)).resolves.toBe(false);

  // 3. Reopen & close via Escape key restoring scroll lock
  await toggleBtn.click();
  await expect(leftRail).toHaveClass(/wb-rail-left--open/);
  await expect(documentBodyHasScrollLock(page)).resolves.toBe(true);
  await page.keyboard.press('Escape');
  await expect(leftRail).not.toHaveClass(/wb-rail-left--open/);
  await expect(documentBodyHasScrollLock(page)).resolves.toBe(false);
}

async function documentBodyHasScrollLock(page: Page): Promise<boolean> {
  return page.evaluate(() => document.body.classList.contains('wb-scroll-locked'));
}

async function assertMobileQuickBarAndTouchTargets(page: Page): Promise<void> {
  const bottomNav = page.getByTestId('mobile-bottom-nav');
  await expect(bottomNav).toBeVisible();
  for (const id of [
    'mbnav-home',
    'mbnav-story',
    'mbnav-daily',
    'mbnav-locker',
    'mbnav-vote',
  ]) {
    await assertTouchHeightAtLeast(page.getByTestId(id), 40);
  }
  await expect(page.getByTestId('mobile-pocket-strip')).toBeVisible();
  await assertTouchHeightAtLeast(page.getByTestId('mobile-pocket-daily-btn'), 40);
  await assertTouchHeightAtLeast(page.getByTestId('play-protocol-hero-btn'), 40);
  for (const id of GAME_IDS) {
    await assertTouchHeightAtLeast(page.getByTestId(`play-game-${id}`), 40);
  }
  await assertTouchHeightAtLeast(page.getByTestId('upvote-btn-gully-cricket'), 40);
  await assertTouchHeightAtLeast(page.getByTestId('milestone-3d-back-btn'), 40);
}

async function assertModalsAndDailyFlow(
  page: Page,
  options: { width: number; height: number; isMobile: boolean },
): Promise<void> {
  const workbench = page.getByTestId('home-workbench');

  // Marble Locker modal
  if (options.isMobile) {
    await page.getByTestId('mbnav-locker').click();
  } else {
    await page.getByTestId('pocket-locker-btn').click();
  }
  const lockerModal = page.getByTestId('marble-locker-modal');
  await expect(lockerModal).toBeVisible();
  const lockerBox = await lockerModal.locator('.arcade-modal').boundingBox();
  expect(lockerBox).not.toBeNull();
  expect(lockerBox!.height).toBeLessThanOrEqual(options.height + 1);
  await assertNoHorizontalOverflow(page);
  await page.getByTestId('locker-close-btn').click();
  await expect(lockerModal).toBeHidden();

  // Command Palette modal
  await page.getByTestId('cmd-palette-trigger').click();
  const palette = page.getByTestId('command-palette');
  await expect(palette).toBeVisible();
  const paletteDialog = palette.locator('.cmd-palette-dialog');
  const paletteBox = await paletteDialog.boundingBox();
  expect(paletteBox).not.toBeNull();
  expect(paletteBox!.height).toBeLessThanOrEqual(options.height + 1);
  await page.getByTestId('palette-search-input').fill('protocol');
  await expect(page.getByTestId('palette-action-game-gully-protocol')).toBeVisible();
  if (options.isMobile) {
    await page.getByTestId('palette-close-btn').click();
  } else {
    await page.keyboard.press('Escape');
  }
  await expect(palette).toBeHidden();
  await assertNoHorizontalOverflow(page);

  // Daily Challenge launch & Home return
  if (options.isMobile) {
    await page.getByTestId('mbnav-daily').click();
  } else {
    await page.getByTestId('daily-challenge-btn').click();
  }
  await assertMobileNineSixteenStage(page, options.width, options.height);
  await expect(page.getByTestId('hud-locker-btn')).toBeDisabled();
  await page.getByTestId('stage-home-btn').click();
  await expect(workbench).toBeVisible();
  await assertNoHorizontalOverflow(page);
}

async function assertResponsiveProfileSuite(
  page: Page,
  options: { width: number; height: number; isMobile: boolean },
): Promise<void> {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.setViewportSize({ width: options.width, height: options.height });
  await page.goto('/');

  const workbench = page.getByTestId('home-workbench');
  const backdrop = page.getByTestId('nostalgia-backdrop');
  await expect(workbench).toBeVisible();

  await assertOpeningStoryFitsAndDismiss(page, options.width, options.height);
  await assertSlideOverDrawerBehavior(page, options.width);

  if (options.isMobile) {
    await assertMobileQuickBarAndTouchTargets(page);
  } else {
    await expect(page.getByTestId('mobile-bottom-nav')).toBeHidden();
    await expect(page.getByTestId('mobile-pocket-strip')).toBeHidden();
    const [g0, g1] = await Promise.all([
      page.locator('.wb-games-grid > article').nth(0).boundingBox(),
      page.locator('.wb-games-grid > article').nth(1).boundingBox(),
    ]);
    expect(g0).not.toBeNull();
    expect(g1).not.toBeNull();
    expect(Math.abs(g0!.y - g1!.y)).toBeLessThan(12);
    expect(g0!.x + g0!.width).toBeLessThanOrEqual(g1!.x + 2);
  }

  // Upcoming Votes section visible & fits within viewport width
  const upcomingSection = page.getByTestId('upcoming-roadmap-section');
  await upcomingSection.scrollIntoViewIfNeeded();
  await expect(upcomingSection).toBeVisible();
  await expect(
    upcomingSection.locator('[data-testid="upcoming-votes-grid"] article'),
  ).toHaveCount(10);
  await assertNoHorizontalOverflow(page);

  await assertModalsAndDailyFlow(page, options);

  // Goli 9:16 exact geometry
  await page.getByTestId('play-game-goli').click();
  await assertMobileNineSixteenStage(page, options.width, options.height);
  await page.getByTestId('stage-home-btn').click();
  await expect(workbench).toBeVisible();
  await assertNoHorizontalOverflow(page);

  // Gully Protocol 16:9 + non-overlapping touch controls
  await page.getByTestId('play-protocol-hero-btn').click();
  await expect(backdrop).toHaveAttribute('data-paused', 'true');
  const gpCanvasBox = await assertProtocolLandscapeStage(page);
  expect(gpCanvasBox.width).toBeLessThanOrEqual(options.width + 0.5);
  expect(gpCanvasBox.height).toBeLessThanOrEqual(options.height + 0.5);

  await expect(page.getByTestId('gp-intro-card')).toBeVisible();
  await page.getByTestId('gp-intro-skip').click();
  await expect(page.getByTestId('gp-intro-card')).toBeHidden();

  const { jumpBtn, smashBtn, jumpBox, smashBox } = await assertProtocolTouchControls(page);
  expect(jumpBox.x).toBeGreaterThanOrEqual(0);
  expect(smashBox.x + smashBox.width).toBeLessThanOrEqual(options.width + 1);
  expect(jumpBox.x + jumpBox.width).toBeLessThanOrEqual(smashBox.x + 1);
  expect(jumpBox.y + jumpBox.height).toBeLessThanOrEqual(options.height + 1);
  expect(smashBox.y + smashBox.height).toBeLessThanOrEqual(options.height + 1);
  if (options.isMobile) {
    expect(jumpBox.y).toBeGreaterThanOrEqual(gpCanvasBox.y + gpCanvasBox.height - 2);
    expect(smashBox.y).toBeGreaterThanOrEqual(gpCanvasBox.y + gpCanvasBox.height - 2);
  }
  await jumpBtn.click();
  await smashBtn.click();

  await page.getByTestId('stage-home-btn').click();
  await expect(workbench).toBeVisible();
  await expect(backdrop).toHaveAttribute('data-paused', 'false');
  await assertNoHorizontalOverflow(page);

  assertNoErrors();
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
        150,
        210,
        arc.minX + 8,
        arc.minX + 36,
        arc.maxX - 36,
        arc.maxX - 8,
      ];

      for (const power of [1.0, 0.85, 0.72]) {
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
            angles.add(base - 0.025);
            angles.add(base + 0.025);
            angles.add(base - 0.055);
            angles.add(base + 0.055);
            angles.add(base - 0.09);
            angles.add(base + 0.09);

            const mL = vec2(2 * 22.5 - t.pos.x, t.pos.y);
            const mR = vec2(2 * 337.5 - t.pos.x, t.pos.y);
            const bankL = Math.atan2(mL.y - startPos.y, mL.x - startPos.x);
            const bankR = Math.atan2(mR.y - startPos.y, mR.x - startPos.x);
            angles.add(bankL);
            angles.add(bankL - 0.028);
            angles.add(bankL + 0.028);
            angles.add(bankR);
            angles.add(bankR - 0.028);
            angles.add(bankR + 0.028);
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
    beam = nextNodes.slice(0, 6);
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
  test.setTimeout(90_000);
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installMockSupabaseRoutes(page);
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
  const desktopDialogBox = await storyDialog.boundingBox();
  expect(desktopDialogBox).not.toBeNull();
  expect(desktopDialogBox!.y + desktopDialogBox!.height).toBeLessThanOrEqual(801);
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

  // Verify Topbar & Live Gully Pulse Strip (mobile-only nav/drawer controls remain hidden on Desktop >= 1180px)
  await expect(page.getByTestId('drawer-toggle-btn')).toBeHidden();
  await expect(page.getByTestId('mobile-bottom-nav')).toBeHidden();
  await expect(page.getByTestId('mobile-pocket-strip')).toBeHidden();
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
  const laterBtnIfVisible = page.getByTestId('coffee-nudge-later-btn');
  if (await laterBtnIfVisible.isVisible()) {
    await laterBtnIfVisible.click();
    await expect(page.getByTestId('coffee-popup-nudge')).toBeHidden();
  }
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

test('Desktop (1280x800): Upcoming 90s Classics voting grid, #1 Most Wanted sort, 3D Village Milestone progress & persistence across reload', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await dismissOpeningStoryIfVisible(page);

  const roadmapSection = page.getByTestId('upcoming-roadmap-section');
  await expect(roadmapSection).toBeVisible();
  await roadmapSection.scrollIntoViewIfNeeded();

  await expect(page.getByTestId('upcoming-roadmap-kicker')).toContainText(
    'COMING SOON · BUILT BY 90s KIDS',
  );
  await expect(page.getByTestId('upcoming-votes-source')).toHaveText(/Live Votes|Local Preview/);

  // Upcoming section sits cleanly below the 4 playable street game cards in central workspace
  const [gamesGridBox, roadmapBox] = await Promise.all([
    page.locator('.wb-games-grid').boundingBox(),
    roadmapSection.boundingBox(),
  ]);
  expect(gamesGridBox).not.toBeNull();
  expect(roadmapBox).not.toBeNull();
  expect(roadmapBox!.y).toBeGreaterThanOrEqual(gamesGridBox!.y + gamesGridBox!.height - 4);

  // All 10 upcoming classic cards render in a 2-column desktop grid with #1 Most Wanted crown badge & category pills
  await expect(page.getByTestId('upcoming-filter-all')).toContainText('All (10)');
  await expect(page.getByTestId('upcoming-filter-street')).toContainText('Street Classics (6)');
  await expect(page.getByTestId('upcoming-filter-classroom')).toContainText('Classroom & Home (4)');
  await expect(page.getByTestId('upcoming-filter-all')).toHaveAttribute('aria-pressed', 'true');

  const grid = page.getByTestId('upcoming-votes-grid');
  await expect(grid.locator('article')).toHaveCount(10);
  for (const id of UPCOMING_GAME_IDS) {
    const card = page.getByTestId(`upcoming-card-${id}`);
    await expect(card).toBeVisible();
    await expect(page.getByTestId(`upcoming-category-pill-${id}`)).toBeVisible();
    await expect(page.getByTestId(`upcoming-soon-pill-${id}`)).toHaveText('COMING SOON');
    await expect(page.getByTestId(`upvote-btn-${id}`)).toBeVisible();
  }
  await expect(page.getByTestId('upcoming-crown-badge')).toHaveCount(1);

  const firstCardBox = await grid.locator('article').nth(0).boundingBox();
  const secondCardBox = await grid.locator('article').nth(1).boundingBox();
  expect(firstCardBox).not.toBeNull();
  expect(secondCardBox).not.toBeNull();
  expect(Math.abs(firstCardBox!.y - secondCardBox!.y)).toBeLessThan(8);
  expect(firstCardBox!.x + firstCardBox!.width).toBeLessThanOrEqual(secondCardBox!.x + 2);

  // Filter pill switches cleanly: All (10) -> Classroom & Home (4) -> Street Classics (6) -> All (10)
  await page.getByTestId('upcoming-filter-classroom').click();
  await expect(page.getByTestId('upcoming-filter-classroom')).toHaveAttribute('aria-pressed', 'true');
  await expect(grid.locator('article')).toHaveCount(4);
  for (const cid of UPCOMING_CLASSROOM_IDS) {
    await expect(page.getByTestId(`upcoming-card-${cid}`)).toBeVisible();
    await expect(page.getByTestId(`upcoming-category-pill-${cid}`)).toHaveText('Classroom');
  }
  await expect(page.getByTestId('upcoming-card-gully-cricket')).toHaveCount(0);

  await page.getByTestId('upcoming-filter-street').click();
  await expect(grid.locator('article')).toHaveCount(6);
  for (const sid of UPCOMING_STREET_IDS) {
    await expect(page.getByTestId(`upcoming-card-${sid}`)).toBeVisible();
    await expect(page.getByTestId(`upcoming-category-pill-${sid}`)).toHaveText('Street');
  }

  await page.getByTestId('upcoming-filter-all').click();
  await expect(grid.locator('article')).toHaveCount(10);

  // Upvote one of the 10 upcoming classics -> increments count, toggles gold Voted state, records analytics & persists across reload
  const targetVoteBtn = page.getByTestId('upvote-btn-pen-fight');
  const targetCountEl = page.getByTestId('upvote-count-pen-fight');
  const countBefore = Number((await targetCountEl.textContent()) ?? '0');

  await targetVoteBtn.click();
  await expect(targetVoteBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(targetVoteBtn).toContainText('Voted');
  await expect(targetCountEl).toHaveText(String(countBefore + 1));

  // Clear hover state so we assert resting warm gold (#facc15) voted background once transition completes
  await page.mouse.move(10, 10);
  await expect(targetVoteBtn).toHaveCSS('background-color', 'rgb(250, 204, 21)');

  // 3D Village Milestone banner + live progress bar updates immediately & pops celebratory toast
  const milestoneCard = page.getByTestId('milestone-3d-card');
  await expect(milestoneCard).toBeVisible();
  await expect(page.getByTestId('milestone-3d-title')).toContainText(
    'UNLOCK THE 3D 90s VILLAGE EXPERIENCE',
  );
  await expect(page.getByTestId('milestone-3d-copy')).toContainText('step into the classroom');
  const progressBar = page.getByTestId('milestone-3d-progressbar');
  const combinedEl = page.getByTestId('milestone-3d-combined');
  const backBtn = page.getByTestId('milestone-3d-back-btn');

  const combinedBefore = Number(
    ((await combinedEl.textContent()) ?? '0').replace(/[^0-9]/g, ''),
  );
  await backBtn.click();
  await expect(backBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(combinedEl).toHaveText((combinedBefore + 1).toLocaleString('en-US'));
  await expect(progressBar).toHaveAttribute('aria-valuenow', String(combinedBefore + 1));
  await expect(page.getByTestId('hub-toast')).toContainText(
    /Counted! Share with your 90s gang to unlock the 3D Village faster/i,
  );

  // Secondary CTA triggers clipboard/share toast
  await page.getByTestId('milestone-3d-share-btn').click();
  await expect(page.getByTestId('hub-toast')).toBeVisible();

  const events = await getAnalyticsEvents(page);
  expect(
    events.some((e) => e.name === 'upcoming_game_voted' && e.props.gameId === 'pen-fight'),
  ).toBe(true);
  expect(
    events.some((e) => e.name === 'milestone_3d_backed' && e.props.backed === true),
  ).toBe(true);

  await milestoneCard.scrollIntoViewIfNeeded();
  await page.waitForTimeout(160);
  await page.screenshot({ path: `${ARTIFACT_DIR}/upcoming-roadmap-desktop.png` });

  // Reload and confirm vote + 3D milestone progress persist cleanly
  await page.reload();
  await expect(page.getByTestId('home-workbench')).toBeVisible();
  await expect(page.getByTestId('upvote-btn-pen-fight')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('upvote-count-pen-fight')).toHaveText(
    String(countBefore + 1),
  );
  await expect(page.getByTestId('milestone-3d-back-btn')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('milestone-3d-combined')).toHaveText(
    (combinedBefore + 1).toLocaleString('en-US'),
  );

  await assertNoHorizontalOverflow(page);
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

  // Verify Village Backdrop, Story Hero artwork, 3 Episode cards, Live Pulse, slide-over drawer, mobile bottom nav, pocket strip & >= 40px CTAs on 390x844
  await assertImageLoaded(backdrop.locator('img.nostalgia-village-img'));
  await assertSlideOverDrawerBehavior(page, 390);
  await assertMobileQuickBarAndTouchTargets(page);
  await expect(page.getByTestId('live-pulse-bar')).toBeVisible();
  await expect(page.getByTestId('live-pulse-minutes-saved')).toBeVisible();
  await expect(page.getByTestId('ninety-story-section')).toBeVisible();
  await expect(page.getByTestId('protocol-hero')).toBeVisible();
  await expect(page.getByTestId('protocol-preview-scene')).toBeVisible();
  await assertImageLoaded(
    page.locator('[data-testid="protocol-preview-scene"] img.wb-hero-artwork-img'),
  );
  await expect(page.getByTestId('play-protocol-hero-btn')).toBeVisible();
  const episodesStrip = page.getByTestId('story-episodes');
  await expect(episodesStrip).toBeVisible();
  const episodesBox = await episodesStrip.boundingBox();
  expect(episodesBox).not.toBeNull();
  expect(episodesBox!.x + episodesBox!.width).toBeLessThanOrEqual(390.5);
  const carouselStyle = await episodesStrip.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      overflowX: cs.overflowX,
      scrollSnapType: cs.scrollSnapType,
    };
  });
  expect(['auto', 'scroll']).toContain(carouselStyle.overflowX);
  expect(carouselStyle.scrollSnapType).toContain('x');
  for (const stage of [1, 2, 3] as const) {
    const ep = page.getByTestId(`story-episode-${stage}`);
    await ep.scrollIntoViewIfNeeded();
    await expect(ep).toBeVisible();
    const epBox = await ep.boundingBox();
    expect(epBox).not.toBeNull();
    expect(epBox!.width).toBeLessThanOrEqual(390.5);
    expect(epBox!.x + epBox!.width).toBeLessThanOrEqual(390.5);
  }
  await page.getByTestId('story-episode-1').scrollIntoViewIfNeeded();
  await assertNoHorizontalOverflow(page);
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

  // Verify Upcoming 90s Classics 1-column stack, filter pills, Upvote toggle & 3D Milestone banner on Mobile 390x844
  const upcomingSection = page.getByTestId('upcoming-roadmap-section');
  await upcomingSection.scrollIntoViewIfNeeded();
  await expect(upcomingSection).toBeVisible();
  const mobileUpCards = upcomingSection.locator('[data-testid="upcoming-votes-grid"] article');
  await expect(mobileUpCards).toHaveCount(10);
  const [mUp0Box, mUp1Box] = await Promise.all([
    mobileUpCards.nth(0).boundingBox(),
    mobileUpCards.nth(1).boundingBox(),
  ]);
  expect(mUp0Box).not.toBeNull();
  expect(mUp1Box).not.toBeNull();
  expect(mUp1Box!.y).toBeGreaterThanOrEqual(mUp0Box!.y + mUp0Box!.height - 2);
  for (const id of UPCOMING_GAME_IDS) {
    const upCard = page.getByTestId(`upcoming-card-${id}`);
    await expect(upCard).toBeVisible();
    const upBox = await upCard.boundingBox();
    expect(upBox).not.toBeNull();
    expect(upBox!.x + upBox!.width).toBeLessThanOrEqual(390.5);
  }
  await page.getByTestId('upcoming-filter-classroom').click();
  await expect(mobileUpCards).toHaveCount(4);
  for (const cid of UPCOMING_CLASSROOM_IDS) {
    await expect(page.getByTestId(`upcoming-card-${cid}`)).toBeVisible();
  }
  await page.getByTestId('upcoming-filter-all').click();
  await expect(mobileUpCards).toHaveCount(10);
  const mobileUpvoteBtn = page.getByTestId('upvote-btn-gully-cricket');
  const mobileCountEl = page.getByTestId('upvote-count-gully-cricket');
  const mobileBeforeVotes = Number((await mobileCountEl.textContent()) ?? '0');
  await mobileUpvoteBtn.click();
  await expect(mobileUpvoteBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(mobileCountEl).toHaveText(String(mobileBeforeVotes + 1));

  const mobileMilestoneCard = page.getByTestId('milestone-3d-card');
  const mobileMilestoneBox = await mobileMilestoneCard.boundingBox();
  expect(mobileMilestoneBox).not.toBeNull();
  expect(mobileMilestoneBox!.x + mobileMilestoneBox!.width).toBeLessThanOrEqual(390.5);
  const mobileCombinedEl = page.getByTestId('milestone-3d-combined');
  const mobileCombinedBefore = Number(
    ((await mobileCombinedEl.textContent()) ?? '0').replace(/[^0-9]/g, ''),
  );
  await page.getByTestId('milestone-3d-back-btn').click();
  await expect(mobileCombinedEl).toHaveText((mobileCombinedBefore + 1).toLocaleString('en-US'));
  await assertNoHorizontalOverflow(page);
  await page.screenshot({ path: `${ARTIFACT_DIR}/upcoming-roadmap-mobile.png` });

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

  await assertModalsAndDailyFlow(page, { width: 390, height: 844, isMobile: true });

  assertNoErrors();
});

test('Small Mobile (360x800): Opening Story fit, slide-over drawer, mobile bottom nav & pocket strip, >=40px CTAs, modals, 9:16 Goli & 16:9 Gully Protocol touch controls', async ({
  page,
}) => {
  await assertResponsiveProfileSuite(page, {
    width: 360,
    height: 800,
    isMobile: true,
  });
});

test('Tablet Portrait (768x1024): Opening Story fit, slide-over drawer, 2-column workbench, modals, 9:16 Goli & 16:9 Gully Protocol touch controls', async ({
  page,
}) => {
  await assertResponsiveProfileSuite(page, {
    width: 768,
    height: 1024,
    isMobile: false,
  });
});

test('Tablet Landscape (1024x768): Opening Story fit, slide-over drawer, 2-column workbench, modals, 9:16 Goli & 16:9 Gully Protocol touch controls', async ({
  page,
}) => {
  await assertResponsiveProfileSuite(page, {
    width: 1024,
    height: 768,
    isMobile: false,
  });
});

test('Desktop (1280x800): System/Day/Night theme switcher, Live Votes Podium & Momentum, Coffee Pop-up Nudge & QR/UPI Modal', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installMockSupabaseRoutes(page);
  await page.goto('/');
  await dismissOpeningStoryIfVisible(page);

  // System theme resolves light -> day by default
  const htmlEl = page.locator('html');
  const backdrop = page.getByTestId('nostalgia-backdrop');
  await expect(htmlEl).toHaveAttribute('data-theme', 'day');
  await expect(backdrop).toHaveAttribute('data-theme', 'day');
  await expect(page.getByTestId('theme-opt-system')).toHaveAttribute('aria-pressed', 'true');

  // Toggle Night manually -> persists across reload
  await page.getByTestId('theme-opt-night').click();
  await expect(htmlEl).toHaveAttribute('data-theme', 'night');
  await expect(backdrop).toHaveAttribute('data-theme', 'night');
  expect(await page.evaluate(() => localStorage.getItem('gully_theme_pref_v1'))).toBe('night');
  await page.reload();
  await expect(htmlEl).toHaveAttribute('data-theme', 'night');
  await expect(page.getByTestId('theme-opt-night')).toHaveAttribute('aria-pressed', 'true');

  // Toggle Day, then back to System (light -> day)
  await page.getByTestId('theme-opt-day').click();
  await expect(htmlEl).toHaveAttribute('data-theme', 'day');
  await page.getByTestId('theme-opt-system').click();
  await expect(htmlEl).toHaveAttribute('data-theme', 'day');

  // Live Pulse Votes button scrolls to Upgraded Upcoming Votes Podium + Momentum UI
  const pulseVotesBtn = page.getByTestId('live-pulse-votes-btn');
  await expect(pulseVotesBtn).toBeVisible();
  await pulseVotesBtn.click();
  await expect(page.getByTestId('upcoming-podium')).toBeVisible();
  await expect(page.getByTestId('podium-slot-1')).toBeVisible();
  await expect(page.getByTestId('podium-slot-2')).toBeVisible();
  await expect(page.getByTestId('podium-slot-3')).toBeVisible();
  await expect(page.getByTestId('milestone-3d-remaining')).toBeVisible();

  // Check Desktop header coffee icon button (36x36)
  const headerCoffeeBtn = page.getByTestId('topbar-coffee-btn');
  await expect(headerCoffeeBtn).toBeVisible();
  const headerCoffeeBox = await headerCoffeeBtn.boundingBox();
  expect(headerCoffeeBox).not.toBeNull();
  expect(Math.round(headerCoffeeBox!.width)).toBe(36);
  expect(Math.round(headerCoffeeBox!.height)).toBe(36);
  expect(await headerCoffeeBtn.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
    'rgb(250, 204, 21)',
  );

  // Trigger 1 — On Arrival (3,000 ms after Opening Story closed)
  const nudge = page.getByTestId('coffee-popup-nudge');
  await expect(nudge).toBeVisible({ timeout: 5_000 });
  await expect(nudge).toHaveAttribute('data-trigger', 'arrival');
  await expect(nudge.getByTestId('coffee-nudge-heading')).toHaveText('LOVE GULLY LEGENDS?');
  await expect(nudge.getByTestId('coffee-nudge-later-btn')).toHaveText('Maybe later');
  const [openNudgeBox, laterNudgeBox] = await Promise.all([
    nudge.getByTestId('coffee-nudge-open-btn').boundingBox(),
    nudge.getByTestId('coffee-nudge-later-btn').boundingBox(),
  ]);
  expect(openNudgeBox).not.toBeNull();
  expect(laterNudgeBox).not.toBeNull();
  expect(Math.abs(openNudgeBox!.y - laterNudgeBox!.y)).toBeLessThanOrEqual(4);
  expect(openNudgeBox!.x + openNudgeBox!.width).toBeLessThanOrEqual(laterNudgeBox!.x + 1);

  // Dismiss Arrival -> hides immediately & stays hidden on Home
  await nudge.getByTestId('coffee-nudge-later-btn').click();
  await expect(nudge).toBeHidden();
  await page.getByTestId('upvote-btn-kite-fighting').click();
  await page.waitForTimeout(400);
  await expect(nudge).toBeHidden();

  // Trigger 2 — Play 2 fast Endless Goli rounds -> hidden during active gameplay -> returns Home -> pops post_game at 1.5s!
  await page.getByTestId('quick-endless').click();
  const canvas = page.getByTestId('game-canvas');
  await expect(canvas).toBeVisible();
  await expect(nudge).toBeHidden();
  const endlessBox = (await canvas.boundingBox())!;
  for (let round = 0; round < 2; round++) {
    await expect(page.getByTestId('hud-hearts')).toHaveText('♥♥♥', { timeout: 10_000 });
    for (let shot = 1; shot <= 3; shot++) {
      await performCanvasSlingshot(page, endlessBox, vec2(180, 460), vec2(205, 476));
      await expect(page.getByTestId('hud-shots')).toContainText(`SHOTS ${shot}`, { timeout: 10_000 });
      if (shot < 3) {
        const expectedHearts = '♥'.repeat(3 - shot) + '♡'.repeat(shot);
        await expect(page.getByTestId('hud-hearts')).toHaveText(expectedHearts, { timeout: 10_000 });
      }
    }
    await expect(page.getByTestId('postmatch-modal')).toBeVisible({ timeout: 10_000 });
    if (round === 0) {
      await page.getByTestId('postmatch-rematch-btn').click();
      await expect(page.getByTestId('postmatch-modal')).toBeHidden();
    } else {
      await page.getByTestId('stage-home-btn').click();
    }
  }

  await expect(nudge).toBeVisible({ timeout: 4_000 });
  await expect(nudge).toHaveAttribute('data-trigger', 'post_game');
  await expect(nudge).toContainText('Had fun reliving 1998?');
  await page.getByTestId('coffee-nudge-open-btn').click();
  await expect(nudge).toBeHidden();

  // Coffee Modal: BuyMeACoffee FIRST at top -> Amount presets & custom -> QR, 4 UPI links, Desktop hint & Copy UPI
  const modal = page.getByTestId('coffee-support-modal');
  await expect(modal).toBeVisible();
  await expect(page.getByTestId('coffee-upi-id')).toHaveText('balanp212121@oksbi');
  await expect(page.getByTestId('coffee-thankyou-banner')).toBeHidden();

  const bmacBtn = page.getByTestId('coffee-bmac-btn');
  await expect(bmacBtn).toHaveAttribute('href', 'https://buymeacoffee.com/balan007');
  await expect(bmacBtn).toHaveAttribute('target', '_blank');
  const qrCanvas = page.getByTestId('coffee-upi-qr-canvas');
  const gpayLink = page.getByTestId('coffee-upi-gpay');
  const preset199Btn = page.getByTestId('coffee-preset-199');
  const [bmacBox, preset199Box, qrBox, gpayBox] = await Promise.all([
    bmacBtn.boundingBox(),
    preset199Btn.boundingBox(),
    qrCanvas.boundingBox(),
    gpayLink.boundingBox(),
  ]);
  expect(bmacBox).not.toBeNull();
  expect(preset199Box).not.toBeNull();
  expect(qrBox).not.toBeNull();
  expect(gpayBox).not.toBeNull();
  expect(bmacBox!.y).toBeLessThan(preset199Box!.y);
  expect(bmacBox!.y).toBeLessThan(qrBox!.y);
  expect(bmacBox!.y).toBeLessThan(gpayBox!.y);

  // Switch preset from ₹99 to ₹199 -> verify all 4 UPI links update cleanly
  await expect(gpayLink).toHaveAttribute('href', /upi:\/\/pay\?pa=balanp212121@oksbi.*am=99/);
  await preset199Btn.click();
  await expect(page.getByTestId('coffee-upi-generic')).toHaveAttribute(
    'href',
    /upi:\/\/pay\?pa=balanp212121@oksbi.*am=199/,
  );
  await expect(gpayLink).toHaveAttribute('href', /upi:\/\/pay\?pa=balanp212121@oksbi.*am=199/);
  await expect(page.getByTestId('coffee-upi-phonepe')).toHaveAttribute(
    'href',
    /upi:\/\/pay\?pa=balanp212121@oksbi.*am=199/,
  );
  await expect(page.getByTestId('coffee-upi-paytm')).toHaveAttribute(
    'href',
    /upi:\/\/pay\?pa=balanp212121@oksbi.*am=199/,
  );

  const customInput = page.getByTestId('coffee-custom-amount');
  await customInput.fill('150');
  await expect(page.getByTestId('coffee-upi-generic')).toHaveAttribute(
    'href',
    /upi:\/\/pay\?pa=balanp212121@oksbi.*am=150/,
  );
  await expect(gpayLink).toHaveAttribute(
    'href',
    /upi:\/\/pay\?pa=balanp212121@oksbi.*am=150/,
  );

  await expect
    .poll(async () => (await getCanvasPixelStats(qrCanvas)).nonBgPixels)
    .toBeGreaterThan(20);

  // Desktop UPI tap reveals mobile-scanner hint & thank-you note cleanly without dead navigation
  await gpayLink.click();
  await expect(page.getByTestId('coffee-upi-desktop-hint')).toBeVisible();
  await expect(page.getByTestId('coffee-thankyou-banner')).toBeVisible();

  await page.getByTestId('coffee-copy-upi-btn').click();
  await expect(page.getByTestId('coffee-copy-toast')).toBeVisible();

  await page.getByTestId('coffee-modal-close-btn').click();
  await expect(modal).toBeHidden();
  await assertNoHorizontalOverflow(page);
  assertNoErrors();
});

test('Tablet Portrait (768x1024): Dark OS theme default, Drawer Theme Switcher, Coffee triggers & Live Podium layout', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 768, height: 1024 });
  await installMockSupabaseRoutes(page);
  await page.goto('/');
  await dismissOpeningStoryIfVisible(page);

  const htmlEl = page.locator('html');
  await expect(htmlEl).toHaveAttribute('data-theme', 'night');

  await page.getByTestId('drawer-toggle-btn').click();
  await expect(page.getByTestId('drawer-theme-switcher')).toBeVisible();
  await page.getByTestId('drawer-theme-opt-day').click();
  await expect(htmlEl).toHaveAttribute('data-theme', 'day');

  await page.getByTestId('drawer-coffee-btn').click();
  const modal = page.getByTestId('coffee-support-modal');
  await expect(modal).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();

  await expect(page.getByTestId('upcoming-podium')).toBeVisible();
  await expect(page.getByTestId('milestone-coffee-btn')).toBeVisible();
  await assertNoHorizontalOverflow(page);
  assertNoErrors();
});

test('Mobile (390x844): 1-tap theme cycle, Podium + Momentum fit, and Coffee bottom-sheet modal with scannable QR', async ({
  page,
}) => {
  const assertNoErrors = attachRuntimeErrorGuard(page);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 390, height: 844 });
  await installMockSupabaseRoutes(page);
  await page.goto('/');
  await dismissOpeningStoryIfVisible(page);

  const htmlEl = page.locator('html');
  await expect(htmlEl).toHaveAttribute('data-theme', 'night');

  // Cycle system -> day -> night
  const cycleBtn = page.getByTestId('mobile-theme-cycle-btn');
  await expect(cycleBtn).toBeVisible();
  await cycleBtn.click();
  await expect(htmlEl).toHaveAttribute('data-theme', 'day');
  await cycleBtn.click();
  await expect(htmlEl).toHaveAttribute('data-theme', 'night');

  const podium = page.getByTestId('upcoming-podium');
  await podium.scrollIntoViewIfNeeded();
  await expect(podium).toBeVisible();
  const podiumBox = await podium.boundingBox();
  expect(podiumBox).not.toBeNull();
  expect(podiumBox!.x + podiumBox!.width).toBeLessThanOrEqual(390.5);

  const milestoneCoffeeBtn = page.getByTestId('milestone-coffee-btn');
  await milestoneCoffeeBtn.scrollIntoViewIfNeeded();
  await milestoneCoffeeBtn.click();

  const modal = page.getByTestId('coffee-support-modal');
  await expect(modal).toBeVisible();
  const dialogBox = await modal.locator('.coffee-modal-dialog').boundingBox();
  expect(dialogBox).not.toBeNull();
  expect(dialogBox!.width).toBeLessThanOrEqual(390.5);
  expect(dialogBox!.height).toBeLessThanOrEqual(Math.ceil(844 * 0.91));

  // Verify Buy Me a Coffee renders ABOVE UPI presets, QR code & UPI app buttons on Mobile too
  const [mBmacBox, mPreset199Box, mQrBox, mGpayBox] = await Promise.all([
    modal.getByTestId('coffee-bmac-btn').boundingBox(),
    modal.getByTestId('coffee-preset-199').boundingBox(),
    modal.getByTestId('coffee-upi-qr-canvas').boundingBox(),
    modal.getByTestId('coffee-upi-gpay').boundingBox(),
  ]);
  expect(mBmacBox).not.toBeNull();
  expect(mPreset199Box).not.toBeNull();
  expect(mQrBox).not.toBeNull();
  expect(mGpayBox).not.toBeNull();
  expect(mBmacBox!.y).toBeLessThan(mPreset199Box!.y);
  expect(mBmacBox!.y).toBeLessThan(mQrBox!.y);
  expect(mBmacBox!.y).toBeLessThan(mGpayBox!.y);

  // Switch preset from ₹99 to ₹199 -> all 4 UPI links update dynamically
  await modal.getByTestId('coffee-preset-199').click();
  for (const id of ['coffee-upi-gpay', 'coffee-upi-phonepe', 'coffee-upi-paytm', 'coffee-upi-generic']) {
    await expect(modal.getByTestId(id)).toHaveAttribute(
      'href',
      /pa=balanp212121@oksbi.*am=199/,
    );
  }

  const qrCanvas = page.getByTestId('coffee-upi-qr-canvas');
  await expect
    .poll(async () => (await getCanvasPixelStats(qrCanvas)).nonBgPixels)
    .toBeGreaterThan(20);

  await page.getByTestId('coffee-modal-close-btn').click();
  await expect(modal).toBeHidden();

  // Header coffee icon button (38x38 on mobile) opens CoffeeSupportModal cleanly
  const mHeaderCoffeeBtn = page.getByTestId('topbar-coffee-btn');
  await expect(mHeaderCoffeeBtn).toBeVisible();
  const mHeaderCoffeeBox = await mHeaderCoffeeBtn.boundingBox();
  expect(mHeaderCoffeeBox).not.toBeNull();
  expect(Math.round(mHeaderCoffeeBox!.width)).toBe(38);
  expect(Math.round(mHeaderCoffeeBox!.height)).toBe(38);

  // Trigger 1 — On Arrival on Mobile: sits cleanly above mobile bottom nav & hides on "Maybe later"
  const mNudge = page.getByTestId('coffee-popup-nudge');
  await expect(mNudge).toBeVisible({ timeout: 5_000 });
  await expect(mNudge).toHaveAttribute('data-trigger', 'arrival');
  const [mNudgeBox, mBottomNavBox] = await Promise.all([
    mNudge.boundingBox(),
    page.getByTestId('mobile-bottom-nav').boundingBox(),
  ]);
  expect(mNudgeBox).not.toBeNull();
  expect(mBottomNavBox).not.toBeNull();
  expect(mNudgeBox!.width).toBeGreaterThanOrEqual(340);
  expect(mNudgeBox!.width).toBeLessThanOrEqual(390);
  expect(mNudgeBox!.y + mNudgeBox!.height).toBeLessThanOrEqual(mBottomNavBox!.y - 6);

  await mNudge.getByTestId('coffee-nudge-later-btn').click();
  await expect(mNudge).toBeHidden();
  const savedState = await page.evaluate(() => localStorage.getItem('gully_coffee_nudge_v2'));
  expect(savedState).toBeTruthy();

  // Trigger 2 on Mobile — launch Endless Goli -> play 2 fast rounds -> return Home -> post_game popup appears!
  await page.getByTestId('drawer-toggle-btn').click();
  await page.getByTestId('quick-endless').click();
  const mCanvas = page.getByTestId('game-canvas');
  await expect(mCanvas).toBeVisible();
  await expect(mNudge).toBeHidden();
  const mCanvasBox = (await mCanvas.boundingBox())!;
  for (let round = 0; round < 2; round++) {
    await expect(page.getByTestId('hud-hearts')).toHaveText('♥♥♥', { timeout: 10_000 });
    for (let shot = 1; shot <= 3; shot++) {
      await performCanvasSlingshot(page, mCanvasBox, vec2(180, 460), vec2(205, 476));
      await expect(page.getByTestId('hud-shots')).toContainText(`SHOTS ${shot}`, { timeout: 10_000 });
      if (shot < 3) {
        const expectedHearts = '♥'.repeat(3 - shot) + '♡'.repeat(shot);
        await expect(page.getByTestId('hud-hearts')).toHaveText(expectedHearts, { timeout: 10_000 });
      }
    }
    await expect(page.getByTestId('postmatch-modal')).toBeVisible({ timeout: 10_000 });
    if (round === 0) {
      await page.getByTestId('postmatch-rematch-btn').click();
      await expect(page.getByTestId('postmatch-modal')).toBeHidden();
    } else {
      await page.getByTestId('stage-home-btn').click();
    }
  }

  await expect(mNudge).toBeVisible({ timeout: 4_000 });
  await expect(mNudge).toHaveAttribute('data-trigger', 'post_game');
  await mNudge.getByTestId('coffee-nudge-open-btn').click();
  await expect(mNudge).toBeHidden();
  await expect(modal).toBeVisible();
  await page.getByTestId('coffee-modal-close-btn').click();
  await expect(modal).toBeHidden();

  // Also check zero horizontal overflow at 360px ultra-narrow mobile width with header coffee button
  await page.setViewportSize({ width: 360, height: 800 });
  await assertNoHorizontalOverflow(page);
  assertNoErrors();
});
