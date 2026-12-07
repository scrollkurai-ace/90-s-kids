import { analytics } from '../engine/analytics';
import {
  leaderboard,
  type LeaderboardBoardId,
  type LeaderboardEntry,
} from '../engine/leaderboard';
import { livePulse } from '../engine/livePulse';
import { themeManager, type ThemeState } from '../engine/theme';
import { upcomingVotes, type UpcomingVotesSnapshot } from '../engine/upcomingVotes';
import type {
  IAudioEngine,
  IStorageService,
  LivePulseStats,
  SaveData,
  StreetGameId,
  ThemePreference,
} from '../engine/types';
import { getDailyPuzzle, getLocalDateKey } from '../games/goli/dailyChallenge';
import { RIVALS } from '../games/goli/rivals';
import { getStrikerById } from '../games/goli/strikers';
import { escapeHtml, renderRivalAvatarSvg } from '../ui/ComicDialogue';
import { renderMarbleBadgeSvg, syncBodyScrollLock } from '../ui/MarbleLockerModal';
import { renderCoffeeCupSvg } from '../ui/CoffeeSupportModal';
import {
  computeGamesTriedCount,
  formatGamePersonalBest,
  getNextUnlockedRivalId,
  getTrendingGameLabel,
  GULLY_90S_FACTS,
  PROTOCOL_WORKBENCH_GAME,
  renderGameEmblemSvg,
  WORKBENCH_CATEGORIES,
  WORKBENCH_GAMES,
  WORKBENCH_QUICK_FILTERS,
  type WorkbenchCategoryId,
  type WorkbenchGameSpec,
  type WorkbenchQuickFilterId,
} from './gameCatalog';
import {
  buildNinetyGangShareText,
  NINETY_GOLDEN_DAYS_QUOTES,
  NINETY_LIFESTYLE_CARDS,
  NINETY_STORY_CTA_LABEL,
  NINETY_STORY_HEADING,
  NINETY_STORY_KICKER,
  NINETY_STORY_LEAD,
  NINETY_STORY_SUBHEAD,
  PROTOCOL_EPISODES,
  type StoryMoodSpec,
} from './ninetyStoryData';
import {
  getCardArtworkPath,
  renderVillageSceneFallbackSvg,
  VILLAGE_ARTWORK_PATHS,
} from './villageArtwork';
import { UpcomingRoadmap } from './UpcomingRoadmap';

export type LaunchSource = 'card' | 'command_palette' | 'shortcut' | 'recent' | 'story';

export interface HomeWorkbenchCallbacks {
  onLaunchGame: (
    gameId: StreetGameId,
    source: LaunchSource,
    options?: { mode?: 'rival' | 'daily' | 'endless'; rivalId?: string; startStage?: 1 | 2 | 3 },
  ) => void;
  onOpenLocker: () => void;
  onToggleMute: () => void;
  onToggleAmbience?: () => void;
  onReplayIntro?: () => void;
  onStoryMoodChange?: (mood: StoryMoodSpec) => void;
  onOpenCommandPalette: () => void;
  onOpenCoffeeSupport?: (source: 'utility' | 'drawer' | 'milestone' | 'header') => void;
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
  private quoteIndex = 0;
  private activeMoodId = '6:15';
  private shareTemplateIdx = 0;
  private mobileCatsExpanded = false;
  private drawerOpen = false;

  private lbFetchSeq = 0;
  private toastTimer: number | null = null;
  private quoteTimer: number | null = null;
  private pulseStats: LivePulseStats;
  private themeState: ThemeState;
  private unsubscribePulse: (() => void) | null = null;
  private unsubscribeVotes: (() => void) | null = null;
  private unsubscribeTheme: (() => void) | null = null;
  private upcomingRoadmap: UpcomingRoadmap | null = null;
  private destroyed = false;

  private readonly handleWindowKeyDown = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Escape' || !this.drawerOpen || this.destroyed) return;
    if (typeof document !== 'undefined') {
      const modalOpen = Boolean(
        document.querySelector(
          '[data-testid="command-palette"], [data-testid="opening-story-modal"], [data-testid="marble-locker-modal"], [data-testid="daily-share-modal"], [data-testid="postmatch-modal"], [data-testid="coffee-support-modal"]',
        ),
      );
      if (modalOpen) return;
    }
    ev.preventDefault();
    ev.stopPropagation();
    this.audio.playUiTap();
    this.setDrawerOpen(false);
  };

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
    this.pulseStats = livePulse.getStats();
    this.themeState = {
      preference: themeManager.getPreference(),
      effective: themeManager.getEffectiveTheme(),
    };

    this.container = document.createElement('div');
    this.container.className = 'workbench-shell';
    this.container.setAttribute('data-testid', 'home-workbench');
    this.root.appendChild(this.container);
    this.render();
    this.unsubscribePulse = livePulse.subscribe((stats) => {
      this.pulseStats = stats;
      if (!this.destroyed) {
        this.applyLivePulseStats(stats);
      }
    });
    this.unsubscribeVotes = upcomingVotes.subscribe((snap) => {
      if (!this.destroyed) {
        this.applyUpcomingVotesToPulse(snap);
      }
    });
    this.unsubscribeTheme = themeManager.subscribe((state) => {
      this.themeState = state;
      if (!this.destroyed) {
        this.applyThemeState(state);
      }
    });
    void upcomingVotes.fetchUpcomingVotes();
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.handleWindowKeyDown);
      this.quoteTimer = window.setInterval(() => {
        if (this.destroyed) return;
        this.quoteIndex = (this.quoteIndex + 1) % NINETY_GOLDEN_DAYS_QUOTES.length;
        const quoteTextEl = this.container.querySelector<HTMLElement>(
          '[data-testid="golden-days-quote-text"]',
        );
        if (quoteTextEl) {
          quoteTextEl.textContent = NINETY_GOLDEN_DAYS_QUOTES[this.quoteIndex];
        }
      }, 6500);
    }
  }

  public refresh(): void {
    if (this.destroyed) return;
    this.render();
  }

  public destroy(): void {
    this.destroyed = true;
    this.drawerOpen = false;
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.handleWindowKeyDown);
    }
    if (this.unsubscribePulse) {
      this.unsubscribePulse();
      this.unsubscribePulse = null;
    }
    if (this.unsubscribeVotes) {
      this.unsubscribeVotes();
      this.unsubscribeVotes = null;
    }
    if (this.unsubscribeTheme) {
      this.unsubscribeTheme();
      this.unsubscribeTheme = null;
    }
    if (this.upcomingRoadmap) {
      this.upcomingRoadmap.destroy();
      this.upcomingRoadmap = null;
    }
    if (this.toastTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.quoteTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.quoteTimer);
      this.quoteTimer = null;
    }
    this.container.remove();
    syncBodyScrollLock();
  }

  private getCurrentLaunchSource(): LaunchSource {
    return this.activeNav === 'recent' ? 'recent' : 'card';
  }

  private filterGames(save: SaveData): WorkbenchGameSpec[] {
    const allLookup = new Map<StreetGameId, WorkbenchGameSpec>([
      ...WORKBENCH_GAMES.map((g): [StreetGameId, WorkbenchGameSpec] => [g.id, g]),
      [PROTOCOL_WORKBENCH_GAME.id, PROTOCOL_WORKBENCH_GAME],
    ]);

    if (this.activeNav === 'recent') {
      return save.recentGames
        .map((id) => allLookup.get(id as StreetGameId))
        .filter((g): g is WorkbenchGameSpec => Boolean(g));
    }

    if (this.activeNav === 'favorites') {
      const favSet = new Set(save.favoriteGames);
      return [...WORKBENCH_GAMES, PROTOCOL_WORKBENCH_GAME].filter((g) => favSet.has(g.id));
    }

    let list = [...WORKBENCH_GAMES];
    if (this.activeCategory !== 'all') {
      list = list.filter((g) => g.categoryId === this.activeCategory);
    }
    if (this.activeChip === 'favorites') {
      const favSet = new Set(save.favoriteGames);
      list = list.filter((g) => favSet.has(g.id));
    } else if (this.activeChip === 'most-played') {
      const plays = this.pulseStats.perGame;
      list.sort((a, b) => (plays[b.id] ?? 0) - (plays[a.id] ?? 0));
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
    if (this.activeChip === 'most-played') {
      return `Most Played (${visibleCount})`;
    }
    if (this.activeChip !== 'all') {
      const chip = WORKBENCH_QUICK_FILTERS.find((f) => f.id === this.activeChip);
      return `${chip?.label ?? 'Filtered'} (${visibleCount})`;
    }
    return `All Street Games (${visibleCount})`;
  }

  private getMobileThemeMeta(pref: ThemePreference): {
    icon: string;
    label: string;
    title: string;
  } {
    if (pref === 'day') {
      return {
        icon: '☀️',
        label: 'Theme: Day (tap to switch)',
        title: 'Day Mode (4:30 PM Sun) — tap to cycle theme',
      };
    }
    if (pref === 'night') {
      return {
        icon: '🌙',
        label: 'Theme: Night (tap to switch)',
        title: 'Night Mode (6:15 PM Dusk) — tap to cycle theme',
      };
    }
    return {
      icon: '🖥️',
      label: 'Theme: Auto (tap to switch)',
      title: 'Auto Theme (follows system) — tap to cycle theme',
    };
  }

  private renderThemeSwitcher(testId: string, source: 'header' | 'drawer'): string {
    const activePref = this.themeState.preference;
    const prefix = source === 'drawer' ? 'drawer-theme-opt' : 'theme-opt';
    const options: ReadonlyArray<{ pref: ThemePreference; label: string; title: string }> = [
      { pref: 'system', label: 'Auto', title: 'Follow system appearance' },
      { pref: 'day', label: 'Day', title: '4:30 PM Golden Sun (Day Mode)' },
      { pref: 'night', label: 'Night', title: '6:15 PM Twilight Dusk (Night Mode)' },
    ];

    const buttonsHtml = options
      .map((opt) => {
        const active = activePref === opt.pref;
        return `
          <button
            type="button"
            class="wb-theme-pill ${active ? 'wb-theme-pill--active' : ''}"
            data-theme-pref="${opt.pref}"
            data-theme-source="${source}"
            data-testid="${prefix}-${opt.pref}"
            aria-pressed="${active ? 'true' : 'false'}"
            title="${escapeHtml(opt.title)}"
          >${opt.label}</button>
        `;
      })
      .join('');

    return `
      <div
        class="wb-theme-switcher"
        data-testid="${escapeHtml(testId)}"
        role="group"
        aria-label="Theme Mode"
      >
        ${buttonsHtml}
      </div>
    `;
  }

  private renderLivePulseBar(stats: LivePulseStats): string {
    const isLive = stats.source === 'live';
    const trendingLabel = getTrendingGameLabel(stats.trendingGame);
    const visitors = Math.max(0, Math.round(stats.totalVisitors));
    const onlineNow = Math.max(0, Math.round(stats.onlineNow));
    const totalRounds = Math.max(0, Math.round(stats.totalRounds));
    const minutesSaved = Math.max(0, Math.round(stats.minutesSaved ?? totalRounds * 2));
    const combinedVotes = Math.max(0, Math.round(upcomingVotes.getSnapshot().combinedVotes));

    return `
      <section class="wb-pulse-bar" data-testid="live-pulse-bar" aria-label="Live Gully Pulse">
        <div class="wb-pulse-left">
          <span
            class="wb-pulse-live-pill ${isLive ? 'wb-pulse-source--live' : 'wb-pulse-source--local'}"
            data-testid="live-pulse-source"
          >
            <span class="wb-pulse-dot" aria-hidden="true">●</span>
            <span data-pulse-source-text>${isLive ? 'LIVE' : 'LOCAL MODE'}</span>
          </span>
          <div class="wb-pulse-metrics">
            <span class="wb-pulse-metric" data-testid="live-pulse-visitors">
              <strong data-pulse-field="visitors">${visitors}</strong> Visitors
            </span>
            <span class="wb-pulse-sep" aria-hidden="true">·</span>
            <span class="wb-pulse-metric" data-testid="live-pulse-online">
              <strong data-pulse-field="online">${onlineNow}</strong> Playing Now
            </span>
            <span class="wb-pulse-sep" aria-hidden="true">·</span>
            <span class="wb-pulse-metric" data-testid="live-pulse-rounds">
              <strong data-pulse-field="rounds">${totalRounds}</strong> Rounds Played
            </span>
            <span class="wb-pulse-sep" aria-hidden="true">·</span>
            <span class="wb-pulse-metric wb-pulse-saved" data-testid="live-pulse-minutes-saved">
              <strong data-pulse-field="minutesSaved">${minutesSaved}</strong> Mins of 1998 Saved
            </span>
            <span class="wb-pulse-sep" aria-hidden="true">·</span>
            <button
              type="button"
              class="wb-pulse-metric wb-pulse-votes-btn"
              data-testid="live-pulse-votes-btn"
              title="Jump to Upcoming 90s Classics Votes"
            >
              ▲ <strong data-pulse-field="votes">${combinedVotes.toLocaleString('en-US')}</strong> Votes
            </button>
            <span class="wb-pulse-sep" aria-hidden="true">·</span>
            <span class="wb-pulse-metric wb-pulse-trending" data-testid="live-pulse-trending">
              Trending: <strong data-pulse-field="trending">${escapeHtml(trendingLabel)}</strong>
            </span>
          </div>
        </div>
      </section>
    `;
  }

  private renderProtocolPreviewScene(): string {
    return `
      <figure class="wb-hero-preview" data-testid="protocol-preview-scene" aria-hidden="true">
        <div class="wb-hero-frame-media">
          ${renderVillageSceneFallbackSvg('wb-artwork-fallback wb-hero-fallback-svg')}
          <img
            class="wb-hero-artwork-img"
            src="${escapeHtml(VILLAGE_ARTWORK_PATHS.heroStory)}"
            alt="90s kids running down a golden-hour village street"
            loading="eager"
            decoding="async"
          />
          <div class="wb-hero-scrim"></div>
          <div class="wb-hero-lamp-shimmer"></div>
          <div class="wb-hero-dust-motes">
            <span class="wb-dust-mote wb-dust-mote--1"></span>
            <span class="wb-dust-mote wb-dust-mote--2"></span>
            <span class="wb-dust-mote wb-dust-mote--3"></span>
            <span class="wb-dust-mote wb-dust-mote--4"></span>
            <span class="wb-dust-mote wb-dust-mote--5"></span>
            <span class="wb-dust-mote wb-dust-mote--6"></span>
          </div>
          <div class="wb-preview-hud">
            <span class="wb-preview-tag">1998 · 5:30 PM</span>
            <span class="wb-preview-tag wb-preview-tag--gold">16-BIT · 3 STAGES</span>
          </div>
        </div>
        <figcaption class="wb-hero-frame-caption">
          <span>CHALK LANE · GOLDEN HOUR</span>
          <span class="wb-hero-frame-stamp">GULLY KID ’98</span>
        </figcaption>
      </figure>
    `;
  }

  private renderNinetyStorySection(save: SaveData): string {
    const quote =
      NINETY_GOLDEN_DAYS_QUOTES[this.quoteIndex % NINETY_GOLDEN_DAYS_QUOTES.length];
    const protocolPlays = Math.max(
      0,
      Math.round(this.pulseStats.perGame['gully-protocol'] ?? 0),
    );
    const bestTimeSec =
      save.protocolBestTimeMs !== null
        ? `${(save.protocolBestTimeMs / 1000).toFixed(1)}s`
        : null;

    const personalBestHtml = save.protocolCleared
      ? `<span class="wb-protocol-best-badge" data-testid="protocol-best-badge">🏆 Cleared${
          bestTimeSec ? ` · ${bestTimeSec}` : ''
        }${save.protocolBestScore > 0 ? ` · ${save.protocolBestScore} pts` : ''}</span>`
      : '';

    const episodesHtml = PROTOCOL_EPISODES.map((ep) => {
      const isActive = this.activeMoodId === ep.mood.moodId;
      return `
        <article
          class="wb-story-episode ${isActive ? 'wb-story-episode--active' : ''}"
          data-testid="story-episode-${ep.stage}"
          data-episode-stage="${ep.stage}"
          data-story-mood="${escapeHtml(ep.mood.moodId)}"
          data-story-mood-label="${escapeHtml(ep.mood.moodLabel)}"
          tabindex="0"
          style="--episode-accent: ${escapeHtml(ep.accentColor)};"
        >
          <div class="wb-episode-top">
            <span class="wb-episode-num">EP ${escapeHtml(ep.episodeNumber)}</span>
            <span class="wb-episode-venue">${escapeHtml(ep.venueLabel)}</span>
          </div>
          <h3 class="wb-episode-title">${escapeHtml(ep.title)}</h3>
          <div class="wb-episode-subject">${escapeHtml(ep.highlightSubject)}</div>
          <p class="wb-episode-desc">${escapeHtml(ep.description)}</p>
          <div class="wb-episode-tip" data-testid="episode-tip-${ep.stage}">
            ${escapeHtml(ep.memoryTip)}
          </div>
          <div class="wb-episode-foot">
            <button
              type="button"
              class="wb-episode-jump-btn"
              data-testid="episode-jump-${ep.stage}"
              data-episode-jump="${ep.stage}"
            >
              ${escapeHtml(ep.ctaLabel)}
            </button>
          </div>
        </article>
      `;
    }).join('');

    const lifestyleHtml = NINETY_LIFESTYLE_CARDS.map(
      (card) => `
        <div class="wb-lifestyle-card" data-testid="lifestyle-card-${escapeHtml(card.id)}">
          <span class="wb-lifestyle-kicker">${escapeHtml(card.kicker)}</span>
          <div class="wb-lifestyle-title">${escapeHtml(card.title)}</div>
          <p class="wb-lifestyle-desc">${escapeHtml(card.description)}</p>
        </div>
      `,
    ).join('');

    return `
      <section
        class="wb-story-section"
        data-testid="ninety-story-section"
        aria-label="${escapeHtml(NINETY_STORY_HEADING)}"
      >
        <div class="wb-protocol-hero" data-testid="protocol-hero">
          <div class="wb-hero-copy-col">
            <div class="wb-story-heading-group">
              <span class="wb-story-kicker">${escapeHtml(NINETY_STORY_KICKER)}</span>
              <h1 class="wb-story-title">${escapeHtml(NINETY_STORY_HEADING)}</h1>
            </div>
            <p class="wb-hero-lead">"${escapeHtml(NINETY_STORY_LEAD)}"</p>
            <p class="wb-story-subhead">${escapeHtml(NINETY_STORY_SUBHEAD)}</p>

            <div class="wb-hero-meta-row">
              <span class="wb-hero-pill">3 Episodes · ~2 Min</span>
              <span class="wb-plays-pill" data-testid="card-plays-gully-protocol">${protocolPlays} ${
                protocolPlays === 1 ? 'play' : 'plays'
              }</span>
              ${personalBestHtml}
            </div>

            <div class="wb-golden-quote" data-testid="golden-days-quote">
              <span class="wb-golden-quote-tag">Golden Days</span>
              <span class="wb-golden-quote-text" data-testid="golden-days-quote-text">${escapeHtml(quote)}</span>
            </div>

            <div class="wb-hero-cta-row">
              <button
                type="button"
                class="wb-btn-gold wb-hero-play-btn"
                data-testid="play-protocol-hero-btn"
              >
                <span>${escapeHtml(NINETY_STORY_CTA_LABEL)}</span>
                <kbd class="keycap-badge keycap-badge--dark">0</kbd>
              </button>
              <button
                type="button"
                class="wb-btn-gold-outline wb-story-share-btn"
                data-testid="story-share-btn"
              >
                Share With Your 90s Gang
              </button>
            </div>
          </div>

          ${this.renderProtocolPreviewScene()}
        </div>

        <div class="wb-episodes-wrap">
          <div class="wb-episodes-head">
            <span class="wb-episodes-kicker">INTERACTIVE 3-EPISODE ARC</span>
            <span class="wb-episodes-hint">Hover or tap an episode to shift the 90s dusk mood</span>
          </div>
          <div class="wb-story-episodes" data-testid="story-episodes">${episodesHtml}</div>
        </div>

        <div class="wb-lifestyle-grid" data-testid="lifestyle-cards">${lifestyleHtml}</div>
      </section>
    `;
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
    const playsCount = Math.max(0, Math.round(this.pulseStats.perGame[game.id] ?? 0));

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

    const detailsLabel = game.id === 'goli' ? 'Details & Modes' : 'Details & Rules';

    return `
      <article
        class="wb-game-card ${isExpanded ? 'wb-game-card--expanded' : ''}"
        data-testid="game-card-${escapeHtml(game.id)}"
        data-game-card-id="${escapeHtml(game.id)}"
        style="--game-accent: ${escapeHtml(game.accentColor)};"
      >
        <div class="wb-card-banner" data-testid="card-banner-${escapeHtml(game.id)}">
          ${renderVillageSceneFallbackSvg('wb-artwork-fallback wb-card-artwork-fallback')}
          <img
            class="wb-card-artwork-img"
            src="${escapeHtml(getCardArtworkPath(game.id))}"
            alt="${escapeHtml(game.artworkAlt)}"
            loading="eager"
            decoding="async"
          />
          <div class="wb-card-banner-scrim" aria-hidden="true"></div>
          <div class="wb-card-banner-overlay-top">
            <span class="wb-plays-pill wb-plays-pill--overlay" data-testid="card-plays-${escapeHtml(game.id)}">${playsCount} ${
              playsCount === 1 ? 'play' : 'plays'
            }</span>
            <div class="wb-card-banner-controls">
              <kbd class="keycap-badge wb-banner-keycap" title="Shortcut ${game.shortcutKey}">${game.shortcutKey}</kbd>
              <button
                type="button"
                class="wb-fav-btn wb-fav-btn--overlay ${isFav ? 'wb-fav-btn--active' : ''}"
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
          <div class="wb-card-banner-overlay-bottom">
            <span class="wb-card-banner-caption">${escapeHtml(game.artworkCaption)}</span>
          </div>
        </div>

        <div class="wb-card-body">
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
        </div>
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
      ? 'Launch any classic from Home and your last played games will appear right here.'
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
    const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;
    const filterScrollLeft =
      this.container.querySelector<HTMLElement>('.wb-filter-row')?.scrollLeft ?? 0;
    if (this.upcomingRoadmap) {
      this.upcomingRoadmap.destroy();
      this.upcomingRoadmap = null;
    }
    this.pulseStats = livePulse.getStats();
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
      const isActive = this.activeNav === 'home' && this.activeChip === chip.id;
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
    const ambienceOn = this.audio.isEveningAmbienceOn?.() ?? false;
    this.themeState = {
      preference: themeManager.getPreference(),
      effective: themeManager.getEffectiveTheme(),
    };
    const mobileThemeMeta = this.getMobileThemeMeta(this.themeState.preference);

    this.container.innerHTML = `
      <div
        class="wb-drawer-backdrop ${this.drawerOpen ? 'wb-drawer-backdrop--open' : ''}"
        data-testid="wb-drawer-backdrop"
      ></div>
      <aside
        class="wb-rail-left ${this.drawerOpen ? 'wb-rail-left--open' : ''}"
        aria-label="Arcade Navigation"
      >
        <div class="wb-brand">
          <div class="wb-brand-row">
            <span class="wb-brand-title">GULLY LEGENDS</span>
            <span class="wb-brand-pill">90s Arcade</span>
            <button
              type="button"
              class="wb-drawer-close"
              data-testid="drawer-close-btn"
              aria-label="Close Navigation Drawer"
            >✕</button>
          </div>
          <span class="wb-brand-sub">1998 Story + 4 Street Classics</span>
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
          <button type="button" class="wb-nav-item" data-testid="quick-protocol">
            <span class="wb-nav-label">1998 Story</span>
            <span class="wb-nav-badge ${save.protocolCleared ? 'wb-nav-badge--done' : 'wb-nav-badge--gold'}">
              ${save.protocolCleared ? 'Cleared ✓' : '3 Ep'}
            </span>
          </button>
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

        <div class="wb-nav-group wb-drawer-utilities wb-drawer-utils">
          <div class="wb-nav-kicker">EXPERIENCE</div>
          ${this.renderThemeSwitcher('drawer-theme-switcher', 'drawer')}
          <button
            type="button"
            class="wb-nav-item"
            data-testid="drawer-replay-intro-btn"
          >
            <span class="wb-nav-label">📖 Replay 90s Story</span>
            <span class="wb-nav-badge">3 Beats</span>
          </button>
          <button
            type="button"
            class="wb-nav-item ${ambienceOn ? 'wb-nav-item--active' : ''}"
            data-testid="drawer-ambience-btn"
            aria-pressed="${ambienceOn ? 'true' : 'false'}"
          >
            <span class="wb-nav-label">🌙 Dusk Audio</span>
            <span class="wb-nav-badge ${ambienceOn ? 'wb-nav-badge--gold' : ''}">${ambienceOn ? 'On' : 'Off'}</span>
          </button>
          <button
            type="button"
            class="wb-nav-item wb-drawer-coffee-btn"
            data-testid="drawer-coffee-btn"
          >
            <span class="wb-nav-label">☕ Grab Me a Coffee</span>
            <span class="wb-nav-badge wb-nav-badge--gold">Support</span>
          </button>
        </div>
      </aside>

      <main class="wb-workspace">
        <header class="wb-topbar">
          <button
            type="button"
            class="wb-drawer-toggle"
            data-testid="drawer-toggle-btn"
            aria-label="Open Navigation Menu"
            aria-expanded="${this.drawerOpen ? 'true' : 'false'}"
          >☰</button>
          <div class="wb-topbar-brand" data-testid="topbar-brand">
            <span class="wb-topbar-brand-dot" aria-hidden="true"></span>
            <span>GULLY LEGENDS · 90s Arcade</span>
          </div>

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
              <span>Search games or chapters...</span>
            </span>
            <kbd class="keycap-badge">Ctrl K</kbd>
          </button>

          <button
            type="button"
            class="wb-replay-btn"
            data-testid="replay-intro-btn"
            aria-label="Replay 90s Story"
            title="Replay the 3-beat 1998 village opening story"
          >
            <span aria-hidden="true">📖</span>
            <span class="wb-replay-text">Replay 90s Story</span>
          </button>

          <span class="wb-trust-pill" data-testid="topbar-trust-cue">Zero Login · Local Progress</span>

          ${this.renderThemeSwitcher('theme-switcher', 'header')}

          <button
            type="button"
            class="wb-mobile-theme-btn"
            data-testid="mobile-theme-cycle-btn"
            aria-label="${escapeHtml(mobileThemeMeta.label)}"
            title="${escapeHtml(mobileThemeMeta.title)}"
          >
            <span data-theme-cycle-icon aria-hidden="true">${mobileThemeMeta.icon}</span>
          </button>

          <button
            type="button"
            class="wb-ambience-btn ${ambienceOn ? 'wb-ambience-btn--active' : ''}"
            data-testid="ambience-btn"
            aria-label="Toggle Dusk Audio"
            aria-pressed="${ambienceOn ? 'true' : 'false'}"
          >
            <span aria-hidden="true">🌙</span>
            <span class="wb-ambience-text">${ambienceOn ? 'Dusk Audio On' : 'Dusk Audio'}</span>
          </button>

          <button
            type="button"
            class="wb-topbar-coffee-btn"
            data-testid="topbar-coffee-btn"
            aria-label="Grab Me a Coffee"
            title="Grab Me a Coffee"
          >
            ${renderCoffeeCupSvg(18)}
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

        ${this.renderLivePulseBar(this.pulseStats)}

        ${this.activeNav === 'home' ? this.renderNinetyStorySection(save) : ''}

        <div class="wb-mobile-pocket-strip" data-testid="mobile-pocket-strip">
          <div class="wb-mobile-pocket-metrics">
            <span class="wb-mobile-pocket-stat" data-testid="mobile-pocket-coins">🪙 ${save.coins}</span>
            <span class="wb-mobile-pocket-stat" data-testid="mobile-pocket-streak">🔥 ${save.daily.streak}d</span>
          </div>
          <button
            type="button"
            class="wb-mobile-pocket-daily"
            data-testid="mobile-pocket-daily-btn"
          >
            ${dailyCleared ? 'Daily ✓' : 'Daily'}
          </button>
        </div>

        <div class="wb-section-header">
          <h2 class="wb-section-title" data-testid="wb-section-title">${escapeHtml(
            this.getSectionHeading(visibleGames.length),
          )}</h2>
          <span class="wb-kbd-tip">
            Press <kbd class="keycap-badge">0</kbd> Story · <kbd class="keycap-badge">1</kbd>–<kbd class="keycap-badge">4</kbd> Classics
          </span>
        </div>

        <section class="wb-games-grid" aria-label="Street Games Showcase">
          ${cardsHtml}
        </section>

        <div class="wb-roadmap-mount" data-testid="upcoming-roadmap-mount"></div>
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
            <span class="wb-side-title">Most Played &amp; Top Scores</span>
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
          <button type="button" class="wb-coffee-cta-btn" data-testid="coffee-support-utility-btn">
            ☕ Grab Me a Coffee
          </button>
          <p class="wb-privacy-note" data-testid="privacy-note">Zero login · Your progress stays on this device</p>
        </section>
      </aside>

      <nav class="wb-mobile-bottom-nav" data-testid="mobile-bottom-nav" aria-label="Quick Mobile Navigation">
        <button
          type="button"
          class="wb-mbnav-item ${this.activeNav === 'home' ? 'wb-mbnav-item--active' : ''}"
          data-testid="mbnav-home"
          ${this.activeNav === 'home' ? 'aria-current="page"' : ''}
        >
          <span class="wb-mbnav-icon" aria-hidden="true">🏠</span>
          <span class="wb-mbnav-label">Home</span>
        </button>
        <button
          type="button"
          class="wb-mbnav-item"
          data-testid="mbnav-story"
        >
          <span class="wb-mbnav-icon" aria-hidden="true">⚡</span>
          <span class="wb-mbnav-label">Story</span>
        </button>
        <button
          type="button"
          class="wb-mbnav-item"
          data-testid="mbnav-daily"
        >
          <span class="wb-mbnav-icon" aria-hidden="true">🎯</span>
          <span class="wb-mbnav-label">Daily</span>
        </button>
        <button
          type="button"
          class="wb-mbnav-item"
          data-testid="mbnav-locker"
        >
          <span class="wb-mbnav-icon" aria-hidden="true">🔮</span>
          <span class="wb-mbnav-label">Locker</span>
        </button>
        <button
          type="button"
          class="wb-mbnav-item"
          data-testid="mbnav-vote"
        >
          <span class="wb-mbnav-icon" aria-hidden="true">🗳️</span>
          <span class="wb-mbnav-label">Vote</span>
        </button>
      </nav>
    `;

    this.bindEvents(save);
    const roadmapMount = this.container.querySelector<HTMLElement>(
      '[data-testid="upcoming-roadmap-mount"]',
    );
    if (roadmapMount) {
      this.upcomingRoadmap = new UpcomingRoadmap(roadmapMount, this.audio, {
        onToast: (message) => this.showToast(message),
        onShare: (title, text, url, copiedToastMessage) =>
          this.shareMessage(title, text, url, copiedToastMessage),
        onOpenCoffeeSupport: (source) => this.callbacks.onOpenCoffeeSupport?.(source),
      });
    }
    void this.loadLeaderboard(this.activeLeaderboardTab);
    syncBodyScrollLock();
    const filterRow = this.container.querySelector<HTMLElement>('.wb-filter-row');
    if (filterRow && filterScrollLeft > 0) {
      filterRow.scrollLeft = filterScrollLeft;
    }
    if (typeof window !== 'undefined' && window.scrollY !== scrollY) {
      window.scrollTo(0, scrollY);
    }
  }

  private setDrawerOpen(open: boolean): void {
    this.drawerOpen = open;
    const rail = this.container.querySelector<HTMLElement>('.wb-rail-left');
    const backdrop = this.container.querySelector<HTMLElement>(
      '[data-testid="wb-drawer-backdrop"]',
    );
    const toggleBtn = this.container.querySelector<HTMLButtonElement>(
      '[data-testid="drawer-toggle-btn"]',
    );
    rail?.classList.toggle('wb-rail-left--open', open);
    backdrop?.classList.toggle('wb-drawer-backdrop--open', open);
    toggleBtn?.setAttribute('aria-expanded', open ? 'true' : 'false');
    syncBodyScrollLock();
  }

  private prefersReducedMotion(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  private scrollToTop(): void {
    if (typeof window === 'undefined') return;
    window.scrollTo({
      top: 0,
      behavior: this.prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }

  private scrollToUpcomingRoadmap(): void {
    const roadmap = this.container.querySelector<HTMLElement>(
      '[data-testid="upcoming-roadmap-section"]',
    );
    if (roadmap && typeof roadmap.scrollIntoView === 'function') {
      roadmap.scrollIntoView({
        behavior: this.prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start',
      });
    }
  }

  private bindEvents(save: SaveData): void {
    this.container
      .querySelector('[data-testid="drawer-toggle-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(!this.drawerOpen);
      });

    this.container
      .querySelector('[data-testid="drawer-close-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
      });

    this.container
      .querySelector('[data-testid="wb-drawer-backdrop"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
      });

    this.container
      .querySelector('[data-testid="drawer-replay-intro-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
        this.callbacks.onReplayIntro?.();
      });

    this.container
      .querySelector('[data-testid="drawer-ambience-btn"]')
      ?.addEventListener('click', () => {
        this.setDrawerOpen(false);
        this.callbacks.onToggleAmbience?.();
      });

    this.container
      .querySelector('[data-testid="drawer-coffee-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
        this.callbacks.onOpenCoffeeSupport?.('drawer');
      });

    this.container
      .querySelectorAll<HTMLButtonElement>('button[data-theme-pref]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const pref = btn.dataset.themePref as ThemePreference | undefined;
          const source = btn.dataset.themeSource === 'drawer' ? 'drawer' : 'header';
          if (!pref) return;
          this.audio.playUiTap();
          themeManager.setPreference(pref, source);
        });
      });

    this.container
      .querySelector('[data-testid="mobile-theme-cycle-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        themeManager.cyclePreference('mobile');
      });

    this.container
      .querySelector('[data-testid="live-pulse-votes-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.scrollToUpcomingRoadmap();
      });

    this.container
      .querySelector('[data-testid="nav-home"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
        this.activeNav = 'home';
        this.activeCategory = 'all';
        this.activeChip = 'all';
        this.render();
      });

    this.container
      .querySelector('[data-testid="nav-recent"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
        this.activeNav = 'recent';
        this.render();
      });

    this.container
      .querySelector('[data-testid="nav-favorites"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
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
      .querySelector('[data-testid="quick-protocol"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
        this.callbacks.onLaunchGame('gully-protocol', 'story', { startStage: 1 });
      });

    this.container
      .querySelector('[data-testid="play-protocol-hero-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onLaunchGame('gully-protocol', 'story', { startStage: 1 });
      });

    this.container
      .querySelector('[data-testid="quick-daily"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
        this.callbacks.onLaunchGame('goli', 'card', { mode: 'daily' });
      });

    this.container
      .querySelector('[data-testid="quick-endless"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
        this.callbacks.onLaunchGame('goli', 'card', { mode: 'endless' });
      });

    this.container
      .querySelector('[data-testid="locker-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
        this.callbacks.onOpenLocker();
      });

    this.container
      .querySelector('[data-testid="mobile-pocket-daily-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onLaunchGame('goli', 'card', { mode: 'daily' });
      });

    this.container
      .querySelector('[data-testid="mbnav-home"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
        this.activeNav = 'home';
        this.activeCategory = 'all';
        this.activeChip = 'all';
        this.render();
        this.scrollToTop();
      });

    this.container
      .querySelector('[data-testid="mbnav-story"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
        this.callbacks.onLaunchGame('gully-protocol', 'story', { startStage: 1 });
      });

    this.container
      .querySelector('[data-testid="mbnav-daily"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
        this.callbacks.onLaunchGame('goli', 'card', { mode: 'daily' });
      });

    this.container
      .querySelector('[data-testid="mbnav-locker"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
        this.callbacks.onOpenLocker();
      });

    this.container
      .querySelector('[data-testid="mbnav-vote"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.setDrawerOpen(false);
        this.scrollToUpcomingRoadmap();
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
      .querySelector('[data-testid="ambience-btn"]')
      ?.addEventListener('click', () => {
        this.callbacks.onToggleAmbience?.();
      });

    this.container
      .querySelector('[data-testid="replay-intro-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onReplayIntro?.();
      });

    this.container
      .querySelectorAll<HTMLImageElement>('.wb-hero-artwork-img, .wb-card-artwork-img')
      .forEach((img) => {
        const showFallback = (): void => {
          img.style.display = 'none';
          img.closest('.wb-hero-frame-media, .wb-card-banner')?.classList.add(
            'wb-artwork--fallback',
          );
        };
        img.addEventListener('error', showFallback);
        if (img.complete && img.naturalWidth === 0) {
          showFallback();
        }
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
          this.setDrawerOpen(false);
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
      .querySelectorAll<HTMLElement>('[data-story-mood]')
      .forEach((episodeEl) => {
        const activateEpisodeMood = (): void => {
          const moodId = episodeEl.dataset.storyMood;
          const episode = PROTOCOL_EPISODES.find((ep) => ep.mood.moodId === moodId);
          if (!episode) return;
          this.activeMoodId = episode.mood.moodId;
          this.container
            .querySelectorAll<HTMLElement>('[data-story-mood]')
            .forEach((el) => {
              el.classList.toggle(
                'wb-story-episode--active',
                el.dataset.storyMood === episode.mood.moodId,
              );
            });
          this.callbacks.onStoryMoodChange?.(episode.mood);
        };
        episodeEl.addEventListener('mouseenter', activateEpisodeMood);
        episodeEl.addEventListener('focusin', activateEpisodeMood);
        episodeEl.addEventListener('click', (e) => {
          if ((e.target as HTMLElement | null)?.closest('button[data-episode-jump]')) {
            return;
          }
          activateEpisodeMood();
        });
        episodeEl.addEventListener('keydown', (e) => {
          if ((e.target as HTMLElement | null)?.closest('button[data-episode-jump]')) {
            return;
          }
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            activateEpisodeMood();
          }
        });
      });

    this.container
      .querySelectorAll<HTMLButtonElement>('button[data-episode-jump]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const rawStage = Number(btn.dataset.episodeJump);
          const stage: 1 | 2 | 3 = rawStage === 2 ? 2 : rawStage === 3 ? 3 : 1;
          this.audio.playUiTap();
          this.callbacks.onLaunchGame('gully-protocol', 'story', { startStage: stage });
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
          } else if (gameId === 'gully-protocol') {
            this.callbacks.onLaunchGame('gully-protocol', source, { startStage: 1 });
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
        void this.shareWithGang();
      });

    this.container
      .querySelector('[data-testid="coffee-support-utility-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onOpenCoffeeSupport?.('utility');
      });

    this.container
      .querySelector('[data-testid="topbar-coffee-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onOpenCoffeeSupport?.('header');
      });

    this.container
      .querySelector('[data-testid="story-share-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        void this.shareWithGang();
      });
  }

  private async shareWithGang(): Promise<void> {
    const latestSave = this.storage.load();
    const tried = computeGamesTriedCount(latestSave);
    const liveUrl = typeof window !== 'undefined' ? window.location.href : 'https://gullylegends.app';
    const shareText = buildNinetyGangShareText(liveUrl, {
      gamesTried: tried,
      coins: latestSave.coins,
      rank: tried >= 4 ? 'Lane Captain' : tried >= 2 ? 'Chalk Runner' : 'Gully Kid',
      templateIndex: this.shareTemplateIdx,
    });
    this.shareTemplateIdx = (this.shareTemplateIdx + 1) % 3;

    await this.shareMessage(
      'GULLY LEGENDS: 90s Street Arcade',
      shareText,
      liveUrl,
      'Copied! Send it to your childhood gang',
    );
  }

  private async shareMessage(
    title: string,
    text: string,
    url: string,
    copiedToastMessage = 'Copied! Send it to your childhood gang',
  ): Promise<void> {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        const shareResult = await Promise.race([
          navigator
            .share({
              title,
              text,
              url,
            })
            .then(() => 'shared' as const),
          new Promise<'timeout'>((resolve) => {
            window.setTimeout(() => resolve('timeout'), 4000);
          }),
        ]);
        if (shareResult === 'shared') {
          this.showToast('Shared! See your 90s gang in the lane.');
          return;
        }
      } catch {
        // Fall through to clipboard copy fallback cleanly
      }
    }

    await this.copyShareText(text, copiedToastMessage);
  }

  private applyUpcomingVotesToPulse(snapshot: UpcomingVotesSnapshot): void {
    const votesEl = this.container.querySelector<HTMLElement>('[data-pulse-field="votes"]');
    if (votesEl) {
      votesEl.textContent = Math.max(0, Math.round(snapshot.combinedVotes)).toLocaleString('en-US');
    }
  }

  private applyThemeState(state: ThemeState): void {
    this.container
      .querySelectorAll<HTMLButtonElement>('button[data-theme-pref]')
      .forEach((btn) => {
        const active = btn.dataset.themePref === state.preference;
        btn.classList.toggle('wb-theme-pill--active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });

    const mobileBtn = this.container.querySelector<HTMLButtonElement>(
      '[data-testid="mobile-theme-cycle-btn"]',
    );
    if (mobileBtn) {
      const meta = this.getMobileThemeMeta(state.preference);
      mobileBtn.setAttribute('aria-label', meta.label);
      mobileBtn.setAttribute('title', meta.title);
      const iconEl = mobileBtn.querySelector<HTMLElement>('[data-theme-cycle-icon]');
      if (iconEl) {
        iconEl.textContent = meta.icon;
      }
    }
  }

  private applyLivePulseStats(stats: LivePulseStats): void {
    const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;
    const isLive = stats.source === 'live';
    const trendingLabel = getTrendingGameLabel(stats.trendingGame);
    const totalRounds = Math.max(0, Math.round(stats.totalRounds));
    const minutesSaved = Math.max(0, Math.round(stats.minutesSaved ?? totalRounds * 2));

    const visitorsEl = this.container.querySelector<HTMLElement>(
      '[data-pulse-field="visitors"]',
    );
    if (visitorsEl) {
      visitorsEl.textContent = String(Math.max(0, Math.round(stats.totalVisitors)));
    }
    const onlineEl = this.container.querySelector<HTMLElement>(
      '[data-pulse-field="online"]',
    );
    if (onlineEl) {
      onlineEl.textContent = String(Math.max(0, Math.round(stats.onlineNow)));
    }
    const roundsEl = this.container.querySelector<HTMLElement>(
      '[data-pulse-field="rounds"]',
    );
    if (roundsEl) {
      roundsEl.textContent = String(totalRounds);
    }
    const minutesSavedEl = this.container.querySelector<HTMLElement>(
      '[data-pulse-field="minutesSaved"]',
    );
    if (minutesSavedEl) {
      minutesSavedEl.textContent = String(minutesSaved);
    }
    const trendingEl = this.container.querySelector<HTMLElement>(
      '[data-pulse-field="trending"]',
    );
    if (trendingEl) {
      trendingEl.textContent = trendingLabel;
    }
    const sourceEl = this.container.querySelector<HTMLElement>(
      '[data-testid="live-pulse-source"]',
    );
    if (sourceEl) {
      const textEl = sourceEl.querySelector<HTMLElement>('[data-pulse-source-text]');
      if (textEl) {
        textEl.textContent = isLive ? 'LIVE' : 'LOCAL MODE';
      } else {
        sourceEl.textContent = isLive ? 'LIVE' : 'LOCAL MODE';
      }
      sourceEl.classList.toggle('wb-pulse-source--live', isLive);
      sourceEl.classList.toggle('wb-pulse-source--local', !isLive);
    }

    for (const gameId of [
      'gully-protocol',
      ...WORKBENCH_GAMES.map((g) => g.id),
    ] as StreetGameId[]) {
      const playsEl = this.container.querySelector<HTMLElement>(
        `[data-testid="card-plays-${gameId}"]`,
      );
      if (playsEl) {
        const count = Math.max(0, Math.round(stats.perGame[gameId] ?? 0));
        playsEl.textContent = `${count} ${count === 1 ? 'play' : 'plays'}`;
      }
    }

    if (this.activeNav === 'home' && this.activeChip === 'most-played') {
      const grid = this.container.querySelector<HTMLElement>('.wb-games-grid');
      if (grid) {
        const cards = Array.from(
          grid.querySelectorAll<HTMLElement>('[data-game-card-id]'),
        );
        if (cards.length > 1) {
          const currentOrder = cards.map((c) => c.dataset.gameCardId ?? '');
          const sorted = [...cards].sort((a, b) => {
            const aId = a.dataset.gameCardId ?? '';
            const bId = b.dataset.gameCardId ?? '';
            return (stats.perGame[bId] ?? 0) - (stats.perGame[aId] ?? 0);
          });
          const nextOrder = sorted.map((c) => c.dataset.gameCardId ?? '');
          const changed = nextOrder.some((id, idx) => id !== currentOrder[idx]);
          if (changed) {
            for (const card of sorted) {
              grid.appendChild(card);
            }
          }
        }
      }
    }

    if (typeof window !== 'undefined' && window.scrollY !== scrollY) {
      window.scrollTo(0, scrollY);
    }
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

  private async copyShareText(
    text: string,
    toastMessage = 'Copied! Send it to your childhood gang',
  ): Promise<void> {
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        copied = await Promise.race([
          navigator.clipboard
            .writeText(text)
            .then(() => true)
            .catch(() => false),
          new Promise<boolean>((resolve) => {
            window.setTimeout(() => resolve(false), 180);
          }),
        ]);
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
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

    this.showToast(toastMessage);
  }

  private showToast(message: string): void {
    this.container.querySelector('[data-testid="hub-toast"]')?.remove();
    if (this.toastTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }

    const toast = document.createElement('div');
    toast.className = 'wb-toast';
    toast.setAttribute('data-testid', 'hub-toast');
    toast.textContent = message;
    this.container.appendChild(toast);

    if (typeof window !== 'undefined') {
      this.toastTimer = window.setTimeout(() => {
        toast.remove();
        this.toastTimer = null;
      }, 2200);
    }
  }
}
