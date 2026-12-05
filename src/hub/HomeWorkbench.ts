import { analytics } from '../engine/analytics';
import {
  leaderboard,
  type LeaderboardBoardId,
  type LeaderboardEntry,
} from '../engine/leaderboard';
import type {
  IAudioEngine,
  IStorageService,
  SaveData,
  StreetGameId,
} from '../engine/types';
import { getDailyPuzzle, getLocalDateKey } from '../games/goli/dailyChallenge';
import { RIVALS } from '../games/goli/rivals';
import { getStrikerById } from '../games/goli/strikers';
import { escapeHtml, renderRivalAvatarSvg } from '../ui/ComicDialogue';
import { renderMarbleBadgeSvg } from '../ui/MarbleLockerModal';
import {
  computeGamesTriedCount,
  formatGamePersonalBest,
  getNextUnlockedRivalId,
  GULLY_90S_FACTS,
  renderGameEmblemSvg,
  WORKBENCH_CATEGORIES,
  WORKBENCH_GAMES,
  WORKBENCH_QUICK_FILTERS,
  type WorkbenchCategoryId,
  type WorkbenchGameSpec,
  type WorkbenchQuickFilterId,
} from './gameCatalog';

export type LaunchSource = 'card' | 'command_palette' | 'shortcut' | 'recent';

export interface HomeWorkbenchCallbacks {
  onLaunchGame: (
    gameId: StreetGameId,
    source: LaunchSource,
    options?: { mode?: 'rival' | 'daily' | 'endless'; rivalId?: string },
  ) => void;
  onOpenLocker: () => void;
  onToggleMute: () => void;
  onOpenCommandPalette: () => void;
}

type PrimaryNavId = 'home' | 'recent' | 'favorites';

const LEADERBOARD_TABS: ReadonlyArray<{
  id: LeaderboardBoardId;
  label: string;
  unit: string;
}> = [
  { id: 'daily', label: 'Daily', unit: 'pts' },
  { id: 'endless', label: 'Endless', unit: '🔥' },
  { id: 'lagori', label: 'Lagori', unit: 'pts' },
  { id: 'gilli-danda', label: 'Gilli', unit: 'D' },
  { id: 'bambaram', label: 'Bambaram', unit: 'KO' },
];

export class HomeWorkbench {
  private readonly root: HTMLElement;
  private readonly storage: IStorageService;
  private readonly audio: IAudioEngine;
  private readonly callbacks: HomeWorkbenchCallbacks;
  private readonly container: HTMLDivElement;

  private activeNav: PrimaryNavId = 'home';
  private activeCategory: WorkbenchCategoryId = 'all';
  private activeChip: WorkbenchQuickFilterId = 'all';
  private activeLeaderboardTab: LeaderboardBoardId = 'daily';
  private expandedGames = new Set<StreetGameId>();
  private factIndex = 0;
  private mobileCatsExpanded = false;

  private lbFetchSeq = 0;
  private toastTimer: number | null = null;
  private destroyed = false;

  constructor(
    root: HTMLElement,
    storage: IStorageService,
    audio: IAudioEngine,
    callbacks: HomeWorkbenchCallbacks,
  ) {
    this.root = root;
    this.storage = storage;
    this.audio = audio;
    this.callbacks = callbacks;

    this.container = document.createElement('div');
    this.container.className = 'workbench-shell';
    this.container.setAttribute('data-testid', 'home-workbench');
    this.root.appendChild(this.container);
    this.render();
  }

  public refresh(): void {
    if (this.destroyed) return;
    this.render();
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.container.remove();
  }

  private getCurrentLaunchSource(): LaunchSource {
    return this.activeNav === 'recent' ? 'recent' : 'card';
  }

  private filterGames(save: SaveData): WorkbenchGameSpec[] {
    if (this.activeNav === 'recent') {
      const byId = new Map(WORKBENCH_GAMES.map((g) => [g.id, g]));
      return save.recentGames
        .map((id) => byId.get(id as StreetGameId))
        .filter((g): g is WorkbenchGameSpec => Boolean(g));
    }

    if (this.activeNav === 'favorites') {
      const favSet = new Set(save.favoriteGames);
      return WORKBENCH_GAMES.filter((g) => favSet.has(g.id));
    }

    let list = [...WORKBENCH_GAMES];
    if (this.activeCategory !== 'all') {
      list = list.filter((g) => g.categoryId === this.activeCategory);
    }
    if (this.activeChip === 'favorites') {
      const favSet = new Set(save.favoriteGames);
      list = list.filter((g) => favSet.has(g.id));
    } else if (this.activeChip !== 'all') {
      const chip = this.activeChip;
      list = list.filter((g) => g.filters.includes(chip));
    }
    return list;
  }

  private getSectionHeading(visibleCount: number): string {
    if (this.activeNav === 'recent') {
      return `Recently Played (${visibleCount})`;
    }
    if (this.activeNav === 'favorites' || this.activeChip === 'favorites') {
      return `Favorite Classics (${visibleCount})`;
    }
    if (this.activeCategory !== 'all') {
      const cat = WORKBENCH_CATEGORIES.find((c) => c.id === this.activeCategory);
      return `${cat?.label ?? 'Street Games'} (${visibleCount})`;
    }
    if (this.activeChip !== 'all') {
      const chip = WORKBENCH_QUICK_FILTERS.find((f) => f.id === this.activeChip);
      return `${chip?.label ?? 'Filtered'} (${visibleCount})`;
    }
    return `All Street Games (${visibleCount})`;
  }

  private renderGoliDetails(save: SaveData): string {
    const sortedRivals = [...RIVALS].sort((a, b) => a.order - b.order);
    let highestUnbeatenOrder = -1;

    const rivalRows = sortedRivals
      .map((rival, idx) => {
        const prev = idx > 0 ? sortedRivals[idx - 1] : null;
        const prevProg = prev ? save.rivals[prev.id] : null;
        const unlocked =
          rival.order === 1 ||
          Boolean(prevProg && (prevProg.wins > 0 || prevProg.stars > 0));
        const progress = save.rivals[rival.id];
        const stars = progress?.stars ?? 0;
        const won = (progress?.wins ?? 0) > 0;
        if (unlocked && !won && highestUnbeatenOrder === -1) {
          highestUnbeatenOrder = rival.order;
        }
        const isNext = unlocked && rival.order === highestUnbeatenOrder;

        const starsHtml = [0, 1, 2]
          .map(
            (i) =>
              `<span class="${i < stars ? 'wb-star--on' : 'wb-star--off'}">★</span>`,
          )
          .join('');

        const metaBadge = unlocked
          ? `<span class="wb-rival-reward">+${rival.coinReward}c · Par ${rival.parShots}</span>`
          : `<span class="wb-rival-lock">Beat ${escapeHtml(prev?.name ?? 'previous')}</span>`;

        return `
          <button
            type="button"
            class="wb-rival-row ${!unlocked ? 'wb-rival-row--locked' : ''} ${
              isNext ? 'wb-rival-row--next' : ''
            }"
            data-testid="rival-card-${rival.order}"
            data-rival-id="${escapeHtml(rival.id)}"
            data-unlocked="${unlocked ? 'true' : 'false'}"
            data-prev-name="${escapeHtml(prev?.name ?? '')}"
          >
            <span class="wb-rival-avatar">
              ${renderRivalAvatarSvg(rival.avatarPalette, rival.order)}
            </span>
            <span class="wb-rival-info">
              <span class="wb-rival-top">
                <span class="wb-rival-name">#${rival.order} ${escapeHtml(rival.name)}</span>
                <span class="wb-rival-diff">${escapeHtml(rival.difficultyLabel)}</span>
              </span>
              <span class="wb-rival-sub">${escapeHtml(rival.nickname)} · ${escapeHtml(rival.title)}</span>
            </span>
            <span class="wb-rival-right">
              <span class="wb-rival-stars" aria-label="${stars} of 3 stars">${starsHtml}</span>
              ${metaBadge}
            </span>
          </button>
        `;
      })
      .join('');

    const equipped = getStrikerById(save.strikers.selectedId);

    return `
      <div class="wb-details-drawer" data-testid="details-panel-goli">
        <div class="wb-details-subhead">
          <span>Goli Rivals Ladder (1–5)</span>
          <button type="button" class="wb-inline-link" data-testid="goli-detail-locker">
            Striker: ${escapeHtml(equipped.name)} · Swap
          </button>
        </div>
        <div class="wb-rivals-list">${rivalRows}</div>
        <div class="wb-details-modes">
          <button type="button" class="wb-btn-outline wb-btn-sm" data-testid="goli-detail-daily">
            Daily Trick-Shot
          </button>
          <button type="button" class="wb-btn-outline wb-btn-sm" data-testid="goli-detail-endless">
            Endless Streak (${save.bestEndlessStreak} best)
          </button>
        </div>
      </div>
    `;
  }

  private renderStandardDetails(game: WorkbenchGameSpec, save: SaveData): string {
    const rulesHtml = game.rulesSummary
      .map((line) => `<li>${escapeHtml(line)}</li>`)
      .join('');

    return `
      <div class="wb-details-drawer" data-testid="details-panel-${escapeHtml(game.id)}">
        <div class="wb-details-subhead">
          <span>Street Rules & Scoring</span>
          <span class="wb-details-best">${escapeHtml(formatGamePersonalBest(game.id, save))}</span>
        </div>
        <ul class="wb-rules-list">${rulesHtml}</ul>
      </div>
    `;
  }

  private renderGameCard(game: WorkbenchGameSpec, save: SaveData): string {
    const isFav = save.favoriteGames.includes(game.id);
    const isExpanded = this.expandedGames.has(game.id);
    const bestLabel = formatGamePersonalBest(game.id, save);

    const stepsHtml = game.howItWorks
      .map(
        (step) => `
          <div class="wb-step">
            <span class="wb-step-num">${escapeHtml(step.step)}</span>
            <div class="wb-step-copy">
              <div class="wb-step-title">${escapeHtml(step.title)}</div>
              <div class="wb-step-detail">${escapeHtml(step.detail)}</div>
            </div>
          </div>
        `,
      )
      .join('');

    const pillsHtml = game.controlPills
      .map((pill) => `<span class="wb-control-pill">${escapeHtml(pill)}</span>`)
      .join('');

    const detailsDrawer = isExpanded
      ? game.id === 'goli'
        ? this.renderGoliDetails(save)
        : this.renderStandardDetails(game, save)
      : '';

    const detailsLabel = game.id === 'goli' ? 'Rules & Rivals' : 'Rules & Tips';

    return `
      <article
        class="wb-game-card ${isExpanded ? 'wb-game-card--expanded' : ''}"
        data-testid="game-card-${escapeHtml(game.id)}"
        style="--game-accent: ${escapeHtml(game.accentColor)};"
      >
        <div class="wb-card-head">
          <div class="wb-card-identity">
            <div class="wb-card-emblem">${renderGameEmblemSvg(game.id, 44)}</div>
            <div class="wb-card-titles">
              <div class="wb-card-title-row">
                <h3 class="wb-game-title">${escapeHtml(game.title)}</h3>
                <span class="wb-game-alias">${escapeHtml(game.localAlias)}</span>
              </div>
              <div class="wb-card-badges">
                <span class="wb-cat-pill">${escapeHtml(game.categoryLabel)}</span>
                <span class="wb-best-pill" data-testid="record-${escapeHtml(game.id)}">${escapeHtml(bestLabel)}</span>
              </div>
            </div>
          </div>
          <div class="wb-card-head-right">
            <kbd class="keycap-badge" title="Shortcut ${game.shortcutKey}">${game.shortcutKey}</kbd>
            <button
              type="button"
              class="wb-fav-btn ${isFav ? 'wb-fav-btn--active' : ''}"
              data-testid="fav-btn-${escapeHtml(game.id)}"
              data-fav-game="${escapeHtml(game.id)}"
              aria-pressed="${isFav ? 'true' : 'false'}"
              aria-label="${isFav ? `Unfavorite ${game.title}` : `Favorite ${game.title}`}"
              title="${isFav ? 'Remove from Favorites' : 'Save to Favorites'}"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="${isFav ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
              </svg>
            </button>
          </div>
        </div>

        <div class="wb-memory-box">
          <span class="wb-memory-kicker">90s Real-World Memory</span>
          <p class="wb-memory-text">${escapeHtml(game.memoryLine)}</p>
        </div>

        <div class="wb-howto-block">
          <span class="wb-howto-kicker">How It Works</span>
          <div class="wb-steps">${stepsHtml}</div>
        </div>

        <div class="wb-card-controls">${pillsHtml}</div>

        <div class="wb-card-actions">
          <button
            type="button"
            class="wb-btn-gold wb-play-btn"
            data-testid="play-game-${escapeHtml(game.id)}"
            data-play-game="${escapeHtml(game.id)}"
          >
            Play Now
          </button>
          <button
            type="button"
            class="wb-btn-ghost wb-details-btn"
            data-testid="details-btn-${escapeHtml(game.id)}"
            data-details-game="${escapeHtml(game.id)}"
            aria-expanded="${isExpanded ? 'true' : 'false'}"
          >
            ${detailsLabel}
            <span class="wb-chevron ${isExpanded ? 'wb-chevron--up' : ''}" aria-hidden="true">▾</span>
          </button>
        </div>

        ${detailsDrawer}
      </article>
    `;
  }

  private renderEmptyState(): string {
    const isRecent = this.activeNav === 'recent';
    const isFav = this.activeNav === 'favorites' || this.activeChip === 'favorites';

    const title = isRecent
      ? 'No recently played games yet'
      : isFav
        ? 'No favorite street games pinned yet'
        : 'No matching street games';
    const sub = isRecent
      ? 'Launch any classic from Home and your last 4 games will appear right here.'
      : isFav
        ? 'Tap the ★ star on any game card to pin your go-to 90s favorites.'
        : 'Clear a filter chip or switch categories to see all 4 classics.';

    return `
      <div class="wb-empty-state" data-testid="wb-empty-state">
        <div class="wb-empty-title">${title}</div>
        <p class="wb-empty-sub">${sub}</p>
        <button type="button" class="wb-btn-gold wb-btn-sm" data-testid="wb-reset-filters-btn">
          Browse All 4 Games
        </button>
      </div>
    `;
  }

  private render(): void {
    const scrollY = window.scrollY;
    const save = this.storage.load();
    const dateKey = getLocalDateKey();
    const dailyPuzzle = getDailyPuzzle(dateKey);
    const dailyCleared = Boolean(save.daily.history[dateKey]);
    const equippedStriker = getStrikerById(save.strikers.selectedId);
    const unlockedCount = save.strikers.unlockedIds.length;
    const triedCount = computeGamesTriedCount(save);
    const triedPct = Math.round((triedCount / WORKBENCH_GAMES.length) * 100);

    const visibleGames = this.filterGames(save);
    const cardsHtml =
      visibleGames.length > 0
        ? visibleGames.map((g) => this.renderGameCard(g, save)).join('')
        : this.renderEmptyState();

    const categoriesHtml = WORKBENCH_CATEGORIES.map((cat) => {
      const isActive = this.activeNav === 'home' && this.activeCategory === cat.id;
      return `
        <button
          type="button"
          class="wb-nav-item ${isActive ? 'wb-nav-item--active' : ''}"
          data-category-id="${escapeHtml(cat.id)}"
          data-testid="cat-${escapeHtml(cat.id)}"
        >
          <span class="wb-nav-label">${escapeHtml(cat.label)}</span>
          <span class="wb-nav-count">${cat.count}</span>
        </button>
      `;
    }).join('');

    const filterChipsHtml = WORKBENCH_QUICK_FILTERS.map((chip) => {
      const isActive =
        this.activeNav === 'home' && this.activeChip === chip.id;
      return `
        <button
          type="button"
          class="wb-chip ${isActive ? 'wb-chip--active' : ''}"
          data-filter-chip="${escapeHtml(chip.id)}"
          data-testid="filter-chip-${escapeHtml(chip.id)}"
          aria-pressed="${isActive ? 'true' : 'false'}"
        >
          ${escapeHtml(chip.label)}
        </button>
      `;
    }).join('');

    const lbTabsHtml = LEADERBOARD_TABS.map((tab) => {
      const active = tab.id === this.activeLeaderboardTab;
      return `
        <button
          type="button"
          class="wb-lb-tab ${active ? 'wb-lb-tab--active' : ''}"
          data-lb-tab="${escapeHtml(tab.id)}"
          data-testid="lb-tab-${escapeHtml(tab.id)}"
          aria-selected="${active ? 'true' : 'false'}"
        >
          ${escapeHtml(tab.label)}
        </button>
      `;
    }).join('');

    const fact = GULLY_90S_FACTS[this.factIndex % GULLY_90S_FACTS.length];

    this.container.innerHTML = `
      <aside class="wb-rail-left" aria-label="Arcade Navigation">
        <div class="wb-brand">
          <div class="wb-brand-row">
            <span class="wb-brand-title">GULLY LEGENDS</span>
            <span class="wb-brand-pill">90s Edition</span>
          </div>
          <span class="wb-brand-sub">4 Classic Street Games · Pocket Workbench</span>
        </div>

        <nav class="wb-nav-group" aria-label="Primary Navigation">
          <div class="wb-nav-kicker">LIBRARY</div>
          <button
            type="button"
            class="wb-nav-item ${this.activeNav === 'home' ? 'wb-nav-item--active' : ''}"
            data-testid="nav-home"
          >
            <span class="wb-nav-label">Home</span>
            <span class="wb-nav-count">${WORKBENCH_GAMES.length}</span>
          </button>
          <button
            type="button"
            class="wb-nav-item ${this.activeNav === 'recent' ? 'wb-nav-item--active' : ''}"
            data-testid="nav-recent"
          >
            <span class="wb-nav-label">Recent</span>
            <span class="wb-nav-count" data-testid="nav-recent-count">${save.recentGames.length}</span>
          </button>
          <button
            type="button"
            class="wb-nav-item ${this.activeNav === 'favorites' ? 'wb-nav-item--active' : ''}"
            data-testid="nav-favorites"
          >
            <span class="wb-nav-label">Favorites</span>
            <span class="wb-nav-count" data-testid="nav-favorites-count">${save.favoriteGames.length}</span>
          </button>
        </nav>

        <div class="wb-nav-group">
          <div class="wb-nav-kicker">QUICK MODES</div>
          <button type="button" class="wb-nav-item" data-testid="quick-daily">
            <span class="wb-nav-label">Daily Trick-Shot</span>
            <span class="wb-nav-badge ${dailyCleared ? 'wb-nav-badge--done' : 'wb-nav-badge--gold'}">
              ${dailyCleared ? 'Cleared ✓' : `${save.daily.streak}d 🔥`}
            </span>
          </button>
          <button type="button" class="wb-nav-item" data-testid="quick-endless">
            <span class="wb-nav-label">Endless Streak</span>
            <span class="wb-nav-badge">${save.bestEndlessStreak} best</span>
          </button>
          <button type="button" class="wb-nav-item" data-testid="locker-btn">
            <span class="wb-nav-label">Marble Locker</span>
            <span class="wb-nav-badge">${unlockedCount}/6</span>
          </button>
        </div>

        <div class="wb-nav-group wb-nav-group--categories ${
          this.mobileCatsExpanded ? 'wb-nav-group--open' : ''
        }">
          <div class="wb-nav-kicker-row">
            <span class="wb-nav-kicker">CATEGORIES</span>
            <button
              type="button"
              class="wb-mobile-cats-toggle"
              data-testid="mobile-cats-toggle"
              aria-expanded="${this.mobileCatsExpanded ? 'true' : 'false'}"
            >
              ${this.mobileCatsExpanded ? 'Hide ▴' : 'Filter ▾'}
            </button>
          </div>
          <div class="wb-categories-list">${categoriesHtml}</div>
        </div>
      </aside>

      <main class="wb-workspace">
        <header class="wb-topbar">
          <button
            type="button"
            class="wb-search-btn"
            data-testid="cmd-palette-trigger"
          >
            <span class="wb-search-left">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              </svg>
              <span>Search games, rivals, modes...</span>
            </span>
            <kbd class="keycap-badge">Ctrl K</kbd>
          </button>

          <button
            type="button"
            class="wb-mute-btn"
            data-testid="mute-btn"
            aria-label="Toggle Sound"
            aria-pressed="${save.muted ? 'true' : 'false'}"
          >
            <span>${save.muted ? '🔇' : '🔊'}</span>
            <span class="wb-mute-text">${save.muted ? 'Muted' : 'Sound'}</span>
          </button>
        </header>

        <div class="wb-filter-row" role="toolbar" aria-label="Quick Filters">
          ${filterChipsHtml}
        </div>

        <section class="wb-hero-strip" aria-label="90s Street Arcade Intro">
          <p class="wb-hero-copy">
            Remember 4 PM summer streets before screens? Pick a classic, check how it's played, and jump straight in.
          </p>
          <span class="wb-local-pill">Runs locally · Nothing leaves this device</span>
        </section>

        <div class="wb-section-header">
          <h2 class="wb-section-title" data-testid="wb-section-title">${escapeHtml(
            this.getSectionHeading(visibleGames.length),
          )}</h2>
          <span class="wb-kbd-tip">
            Press <kbd class="keycap-badge">1</kbd>–<kbd class="keycap-badge">4</kbd> to play
          </span>
        </div>

        <section class="wb-games-grid" aria-label="Street Games Showcase">
          ${cardsHtml}
        </section>
      </main>

      <aside class="wb-rail-right" aria-label="Player Pocket and Leaderboards">
        <section class="wb-side-card wb-pocket-card">
          <div class="wb-side-head">
            <span class="wb-side-title">Player Pocket</span>
            <span class="wb-nick-tag">${escapeHtml(save.nickname)}</span>
          </div>
          <div class="wb-pocket-stats">
            <div class="wb-stat-block">
              <span class="wb-stat-label">Street Coins</span>
              <span class="wb-stat-val wb-stat-val--gold" data-testid="hub-coins">🪙 ${save.coins}</span>
            </div>
            <div class="wb-stat-block">
              <span class="wb-stat-label">Games Tried</span>
              <span class="wb-stat-val">${triedCount}/4</span>
            </div>
          </div>
          <div class="wb-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="4" aria-valuenow="${triedCount}">
            <div class="wb-progress-fill" style="width: ${triedPct}%"></div>
          </div>
          <div class="wb-equipped-row">
            ${renderMarbleBadgeSvg(equippedStriker.visual, 26, `wb-eq-${equippedStriker.id}`)}
            <div class="wb-equipped-meta">
              <span class="wb-equipped-kicker">Equipped Striker</span>
              <span class="wb-equipped-name" data-testid="hub-equipped-name">${escapeHtml(equippedStriker.name)}</span>
            </div>
          </div>
          <button type="button" class="wb-btn-outline" data-testid="pocket-locker-btn">
            Open Marble Locker (${unlockedCount}/6)
          </button>
        </section>

        <section class="wb-side-card wb-daily-card">
          <div class="wb-side-head">
            <span class="wb-daily-kicker">DAILY CHALLENGE #${dailyPuzzle.puzzleNumber}</span>
            <span class="wb-streak-pill" data-testid="hub-streak" title="Daily Streak">🔥 ${save.daily.streak}</span>
          </div>
          <div class="wb-daily-title">${escapeHtml(dailyPuzzle.title)}</div>
          <div class="wb-daily-meta">${escapeHtml(dateKey)} · ${dailyPuzzle.maxShots} shots · ${escapeHtml(dailyPuzzle.subtitle)}</div>
          <button type="button" class="wb-btn-gold wb-daily-cta" data-testid="daily-challenge-btn">
            ${dailyCleared ? "Cleared Today ✓ · Play Again" : "Play Today's Trick-Shot"}
          </button>
        </section>

        <section class="wb-side-card wb-lb-card">
          <div class="wb-side-head">
            <span class="wb-side-title">Live Top Scores</span>
            <span class="wb-side-muted">Top 5</span>
          </div>
          <div class="wb-lb-tabs" role="tablist" aria-label="Leaderboard Switcher">
            ${lbTabsHtml}
          </div>
          <div class="wb-lb-list" data-testid="hub-lb-list">
            <div class="wb-lb-loading">Loading scores...</div>
          </div>
        </section>

        <section class="wb-side-card wb-reminder-card">
          <div class="wb-side-head">
            <span class="wb-side-title">90s Gully Memory</span>
            <button type="button" class="wb-inline-link" data-testid="next-fact-btn">↻ Next</button>
          </div>
          <p class="wb-fact-text" data-testid="gully-fact-text">${escapeHtml(fact)}</p>
          <button type="button" class="wb-btn-gold-outline" data-testid="share-gang-btn">
            Share With Your 90s Gang
          </button>
          <p class="wb-privacy-note">Runs 100% locally in your browser · Zero login</p>
        </section>
      </aside>
    `;

    this.bindEvents(save);
    void this.loadLeaderboard(this.activeLeaderboardTab);
    if (window.scrollY !== scrollY) {
      window.scrollTo(0, scrollY);
    }
  }

  private bindEvents(save: SaveData): void {
    this.container
      .querySelector('[data-testid="nav-home"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.activeNav = 'home';
        this.activeCategory = 'all';
        this.activeChip = 'all';
        this.render();
      });

    this.container
      .querySelector('[data-testid="nav-recent"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.activeNav = 'recent';
        this.render();
      });

    this.container
      .querySelector('[data-testid="nav-favorites"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.activeNav = 'favorites';
        this.render();
      });

    this.container
      .querySelector('[data-testid="mobile-cats-toggle"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.mobileCatsExpanded = !this.mobileCatsExpanded;
        this.render();
      });

    this.container
      .querySelector('[data-testid="quick-daily"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onLaunchGame('goli', 'card', { mode: 'daily' });
      });

    this.container
      .querySelector('[data-testid="quick-endless"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onLaunchGame('goli', 'card', { mode: 'endless' });
      });

    this.container
      .querySelector('[data-testid="locker-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onOpenLocker();
      });

    this.container
      .querySelector('[data-testid="pocket-locker-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onOpenLocker();
      });

    this.container
      .querySelector('[data-testid="goli-detail-locker"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onOpenLocker();
      });

    this.container
      .querySelector('[data-testid="cmd-palette-trigger"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onOpenCommandPalette();
      });

    this.container
      .querySelector('[data-testid="mute-btn"]')
      ?.addEventListener('click', () => {
        this.callbacks.onToggleMute();
      });

    this.container
      .querySelector('[data-testid="daily-challenge-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onLaunchGame('goli', 'card', { mode: 'daily' });
      });

    this.container
      .querySelector('[data-testid="goli-detail-daily"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onLaunchGame('goli', this.getCurrentLaunchSource(), {
          mode: 'daily',
        });
      });

    this.container
      .querySelector('[data-testid="goli-detail-endless"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onLaunchGame('goli', this.getCurrentLaunchSource(), {
          mode: 'endless',
        });
      });

    this.container
      .querySelector('[data-testid="wb-reset-filters-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.activeNav = 'home';
        this.activeCategory = 'all';
        this.activeChip = 'all';
        this.render();
      });

    this.container
      .querySelectorAll<HTMLButtonElement>('button[data-category-id]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const catId = btn.dataset.categoryId as WorkbenchCategoryId | undefined;
          if (!catId) return;
          this.audio.playUiTap();
          this.activeNav = 'home';
          this.activeCategory = catId;
          this.activeChip = 'all';
          this.render();
        });
      });

    this.container
      .querySelectorAll<HTMLButtonElement>('button[data-filter-chip]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const chipId = btn.dataset.filterChip as WorkbenchQuickFilterId | undefined;
          if (!chipId) return;
          this.audio.playUiTap();
          this.activeNav = 'home';
          this.activeChip = chipId;
          this.render();
        });
      });

    this.container
      .querySelectorAll<HTMLButtonElement>('button[data-fav-game]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const gameId = btn.dataset.favGame as StreetGameId | undefined;
          if (!gameId) return;
          this.audio.playUiTap();
          const { favorited } = this.storage.toggleFavoriteGame(gameId);
          analytics.trackEvent('game_favorited', { gameId, favorited });
          this.render();
        });
      });

    this.container
      .querySelectorAll<HTMLButtonElement>('button[data-play-game]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const gameId = btn.dataset.playGame as StreetGameId | undefined;
          if (!gameId) return;
          this.audio.playUiTap();
          const source = this.getCurrentLaunchSource();
          if (gameId === 'goli') {
            this.callbacks.onLaunchGame('goli', source, {
              mode: 'rival',
              rivalId: getNextUnlockedRivalId(save),
            });
          } else {
            this.callbacks.onLaunchGame(gameId, source);
          }
        });
      });

    this.container
      .querySelectorAll<HTMLButtonElement>('button[data-details-game]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const gameId = btn.dataset.detailsGame as StreetGameId | undefined;
          if (!gameId) return;
          this.audio.playUiTap();
          if (this.expandedGames.has(gameId)) {
            this.expandedGames.delete(gameId);
          } else {
            this.expandedGames.add(gameId);
          }
          this.render();
        });
      });

    this.container
      .querySelectorAll<HTMLButtonElement>('button[data-rival-id]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const rivalId = btn.dataset.rivalId;
          const unlocked = btn.dataset.unlocked === 'true';
          const prevName = btn.dataset.prevName || 'previous rival';
          if (!rivalId) return;
          if (!unlocked) {
            this.audio.playScratchFoul();
            this.showToast(`Beat ${prevName} to unlock!`);
            return;
          }
          this.audio.playUiTap();
          this.callbacks.onLaunchGame('goli', this.getCurrentLaunchSource(), {
            mode: 'rival',
            rivalId,
          });
        });
      });

    this.container
      .querySelectorAll<HTMLButtonElement>('button[data-lb-tab]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const boardId = btn.dataset.lbTab as LeaderboardBoardId | undefined;
          if (!boardId || boardId === this.activeLeaderboardTab) return;
          this.audio.playUiTap();
          this.activeLeaderboardTab = boardId;
          this.container
            .querySelectorAll<HTMLButtonElement>('button[data-lb-tab]')
            .forEach((tabBtn) => {
              const selected = tabBtn.dataset.lbTab === boardId;
              tabBtn.classList.toggle('wb-lb-tab--active', selected);
              tabBtn.setAttribute('aria-selected', selected ? 'true' : 'false');
            });
          void this.loadLeaderboard(boardId);
        });
      });

    this.container
      .querySelector('[data-testid="next-fact-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.factIndex = (this.factIndex + 1) % GULLY_90S_FACTS.length;
        const factEl = this.container.querySelector('[data-testid="gully-fact-text"]');
        if (factEl) {
          factEl.textContent = GULLY_90S_FACTS[this.factIndex];
        }
      });

    this.container
      .querySelector('[data-testid="share-gang-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        const latestSave = this.storage.load();
        const tried = computeGamesTriedCount(latestSave);
        const shareMsg = [
          'GULLY LEGENDS: 90s Street Arcade',
          `Play Goli (Kanche), Seven Stones (Lagori), Gilli Danda & Bambaram right in your browser!`,
          `My Stats: ${tried}/4 classics tried | ${latestSave.coins} Coins | ${latestSave.daily.streak}d Daily Streak`,
          'Zero login, 100% local. Challenge your 90s gang!',
        ].join('\n');
        void this.copyShareText(shareMsg);
      });
  }

  private async loadLeaderboard(boardId: LeaderboardBoardId): Promise<void> {
    const seq = ++this.lbFetchSeq;
    const listEl = this.container.querySelector<HTMLDivElement>(
      '[data-testid="hub-lb-list"]',
    );
    if (listEl) {
      listEl.innerHTML = '<div class="wb-lb-loading">Loading scores...</div>';
    }

    const dateKey = boardId === 'daily' ? getLocalDateKey() : undefined;
    let entries: LeaderboardEntry[] = [];
    try {
      entries = await leaderboard.getTopScores(boardId, dateKey, 5);
    } catch {
      entries = [];
    }

    if (this.destroyed || seq !== this.lbFetchSeq || boardId !== this.activeLeaderboardTab) {
      return;
    }

    const targetEl = this.container.querySelector<HTMLDivElement>(
      '[data-testid="hub-lb-list"]',
    );
    if (!targetEl) return;

    if (entries.length === 0) {
      targetEl.innerHTML = '<div class="wb-lb-loading">No scores posted yet.</div>';
      return;
    }

    const unit = LEADERBOARD_TABS.find((t) => t.id === boardId)?.unit ?? '';
    targetEl.innerHTML = entries
      .map(
        (entry, idx) => `
          <div class="wb-lb-row ${entry.isPlayer ? 'wb-lb-row--player' : ''}">
            <span class="wb-lb-rank">#${idx + 1}</span>
            <span class="wb-lb-nick">${escapeHtml(entry.nickname)}</span>
            <span class="wb-lb-val">${entry.score}${unit ? ` ${escapeHtml(unit)}` : ''}</span>
          </div>
        `,
      )
      .join('');
  }

  private async copyShareText(text: string): Promise<void> {
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', 'true');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
      textarea.remove();
    }

    this.showToast(
      copied ? 'Copied! Share it with your 90s gang.' : 'Ready to share with your 90s gang!',
    );
  }

  private showToast(message: string): void {
    this.container.querySelector('[data-testid="hub-toast"]')?.remove();
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }

    const toast = document.createElement('div');
    toast.className = 'wb-toast';
    toast.setAttribute('data-testid', 'hub-toast');
    toast.textContent = message;
    this.container.appendChild(toast);

    this.toastTimer = window.setTimeout(() => {
      toast.remove();
      this.toastTimer = null;
    }, 2200);
  }
}
