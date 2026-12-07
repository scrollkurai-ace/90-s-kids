import { analytics } from '../engine/analytics';
import {
  computeUpcomingTotalGameVotes,
  getSortedUpcomingGames,
  getTopWantedPodium,
  MILESTONE_3D_GOAL,
  MILESTONE_3D_ID,
  UPCOMING_GAMES,
  type RankedUpcomingGame,
  type UpcomingGameCategory,
  type UpcomingGameId,
  type UpcomingVoteId,
  type UpcomingVotesClient,
  type UpcomingVotesSnapshot,
  upcomingVotes,
} from '../engine/upcomingVotes';
import type { IAudioEngine } from '../engine/types';
import { escapeHtml } from '../ui/ComicDialogue';

export interface UpcomingRoadmapCallbacks {
  onToast: (message: string) => void;
  onShare: (
    title: string,
    text: string,
    url: string,
    copiedToastMessage?: string,
  ) => Promise<void>;
  onOpenCoffeeSupport?: (source: 'milestone') => void;
}

export type UpcomingFilterId = 'all' | UpcomingGameCategory;

export function renderUpcomingEmblemSvg(gameId: UpcomingGameId, size = 40): string {
  switch (gameId) {
    case 'gully-cricket':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#18181b" stroke="#27272a" stroke-width="1.5"/>
        <line x1="20" y1="15" x2="20" y2="26" stroke="#a16207" stroke-width="1.6" stroke-linecap="round"/>
        <line x1="23.5" y1="15" x2="23.5" y2="26" stroke="#ca8a04" stroke-width="1.6" stroke-linecap="round"/>
        <line x1="27" y1="15" x2="27" y2="26" stroke="#a16207" stroke-width="1.6" stroke-linecap="round"/>
        <line x1="19" y1="15" x2="28" y2="15" stroke="#fde047" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M6 24 L10.5 19.5 L12.5 21.5 L8 26 Z" fill="#a16207"/>
        <polygon points="10,18 19,7 22,10 13,21" fill="#facc15" stroke="#121214" stroke-width="1"/>
        <circle cx="9.5" cy="9.5" r="3.6" fill="#a3e635" stroke="#121214" stroke-width="1"/>
        <path d="M7.2 8.2 Q9.5 10.5 11.8 8.2" fill="none" stroke="#fef9c3" stroke-width="0.9"/>
      </svg>`;
    case 'nondi-stapoo':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#18181b" stroke="#27272a" stroke-width="1.5"/>
        <rect x="11.5" y="5" width="9" height="5.5" rx="1" fill="none" stroke="#facc15" stroke-width="1.3"/>
        <rect x="7" y="11" width="8.5" height="5.5" rx="1" fill="none" stroke="#fde68a" stroke-width="1.3"/>
        <rect x="16.5" y="11" width="8.5" height="5.5" rx="1" fill="none" stroke="#fde68a" stroke-width="1.3"/>
        <rect x="11.5" y="17" width="9" height="5.5" rx="1" fill="none" stroke="#facc15" stroke-width="1.3"/>
        <rect x="11.5" y="23" width="9" height="4.5" rx="1" fill="none" stroke="#fb923c" stroke-width="1.3"/>
        <ellipse cx="20.7" cy="13.8" rx="2.6" ry="1.8" fill="#ea580c" stroke="#121214" stroke-width="0.8"/>
      </svg>`;
    case 'kite-fighting':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#18181b" stroke="#27272a" stroke-width="1.5"/>
        <polygon points="17,5 25,13 17,21 9,13" fill="#facc15" stroke="#121214" stroke-width="1.1"/>
        <polygon points="17,5 25,13 17,13" fill="#fb923c"/>
        <line x1="17" y1="5" x2="17" y2="21" stroke="#121214" stroke-width="1"/>
        <path d="M9.5 12.5 Q17 8 24.5 12.5" fill="none" stroke="#121214" stroke-width="1"/>
        <polygon points="17,21 14,25.5 20,25.5" fill="#f87171"/>
        <path d="M17 21 Q11 25 6.5 27.5" fill="none" stroke="#fde68a" stroke-width="1.2" stroke-dasharray="2.5 2"/>
      </svg>`;
    case 'five-stones':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#18181b" stroke="#27272a" stroke-width="1.5"/>
        <path d="M5 24 Q16 19 27 24" fill="none" stroke="#facc15" stroke-width="1.2" stroke-dasharray="3 2" opacity="0.6"/>
        <ellipse cx="16" cy="9" rx="3.2" ry="2.6" fill="#facc15" stroke="#121214" stroke-width="1"/>
        <ellipse cx="9.5" cy="21" rx="3.1" ry="2.3" fill="#d6c8a8" stroke="#121214" stroke-width="1"/>
        <ellipse cx="14.2" cy="18.2" rx="2.9" ry="2.2" fill="#fb923c" stroke="#121214" stroke-width="1"/>
        <ellipse cx="19" cy="21.5" rx="3.2" ry="2.3" fill="#fde68a" stroke="#121214" stroke-width="1"/>
        <ellipse cx="23.4" cy="18" rx="2.8" ry="2.1" fill="#a8a29e" stroke="#121214" stroke-width="1"/>
      </svg>`;
    case 'cycle-tyre':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#18181b" stroke="#27272a" stroke-width="1.5"/>
        <circle cx="18" cy="16" r="9" fill="none" stroke="#fb923c" stroke-width="3.2"/>
        <circle cx="18" cy="16" r="9" fill="none" stroke="#27272a" stroke-width="1.6" stroke-dasharray="2 2"/>
        <circle cx="18" cy="16" r="5.5" fill="none" stroke="#facc15" stroke-width="1" opacity="0.7"/>
        <line x1="6" y1="25" x2="17" y2="14" stroke="#fde68a" stroke-width="2.2" stroke-linecap="round"/>
        <line x1="5.5" y1="26.5" x2="26.5" y2="26.5" stroke="#78350f" stroke-width="1.6" stroke-linecap="round"/>
      </svg>`;
    case 'chupan-chupai':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#18181b" stroke="#27272a" stroke-width="1.5"/>
        <circle cx="24" cy="8" r="5" fill="#facc15" opacity="0.22"/>
        <circle cx="24" cy="8" r="2" fill="#fef08a"/>
        <rect x="6" y="13" width="11" height="12" rx="2" fill="#3f3f46" stroke="#facc15" stroke-opacity="0.45" stroke-width="1"/>
        <line x1="6" y1="16.5" x2="17" y2="16.5" stroke="#27272a" stroke-width="1"/>
        <line x1="6" y1="20.5" x2="17" y2="20.5" stroke="#27272a" stroke-width="1"/>
        <circle cx="20.5" cy="17.5" r="2.2" fill="#facc15"/>
        <path d="M18 25 C18 21.5, 23 21.5, 23 25" fill="#fb923c"/>
        <circle cx="24.5" cy="24.5" r="1.2" fill="#fde68a"/>
        <circle cx="27" cy="22.8" r="1" fill="#fde68a"/>
      </svg>`;
    case 'pen-fight':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#18181b" stroke="#27272a" stroke-width="1.5"/>
        <!-- Wooden desk edge -->
        <rect x="5" y="22.5" width="22" height="4" rx="1" fill="#78350f" stroke="#451a03" stroke-width="0.9"/>
        <!-- Blue/gold click pen & metallic pen clashing -->
        <polygon points="7,17 20,9 21.8,11.6 8.8,19.6" fill="#38bdf8" stroke="#121214" stroke-width="0.9"/>
        <polygon points="20,9 23.8,8.5 21.8,11.6" fill="#fde047"/>
        <polygon points="25,18 12,10 10.2,12.6 23.2,20.6" fill="#fb923c" stroke="#121214" stroke-width="0.9"/>
        <polygon points="12,10 8.2,9.5 10.2,12.6" fill="#fafafa"/>
        <!-- Collision spark lines -->
        <line x1="16" y1="6.5" x2="16" y2="9" stroke="#facc15" stroke-width="1.3" stroke-linecap="round"/>
        <line x1="13.5" y1="7.5" x2="14.7" y2="9.6" stroke="#fde68a" stroke-width="1.1" stroke-linecap="round"/>
        <line x1="18.5" y1="7.5" x2="17.3" y2="9.6" stroke="#fde68a" stroke-width="1.1" stroke-linecap="round"/>
      </svg>`;
    case 'rock-paper-scissors':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#18181b" stroke="#27272a" stroke-width="1.5"/>
        <!-- Golden Rock Fist (left) -->
        <rect x="6" y="13.5" width="8.5" height="7.5" rx="2.6" fill="#facc15" stroke="#121214" stroke-width="1"/>
        <line x1="8.2" y1="13.5" x2="8.2" y2="17" stroke="#121214" stroke-width="0.9"/>
        <line x1="10.8" y1="13.5" x2="10.8" y2="17" stroke="#121214" stroke-width="0.9"/>
        <!-- Open Scissors/Paper Clash Gesture (right) -->
        <rect x="17.5" y="14" width="7.5" height="7.2" rx="2.2" fill="#fb923c" stroke="#121214" stroke-width="1"/>
        <line x1="19" y1="14.5" x2="17.5" y2="8.2" stroke="#fde68a" stroke-width="2.1" stroke-linecap="round"/>
        <line x1="22.8" y1="14.5" x2="24.5" y2="8.2" stroke="#fde68a" stroke-width="2.1" stroke-linecap="round"/>
        <!-- Clash burst center -->
        <circle cx="16" cy="23.5" r="1.5" fill="#4ade80"/>
        <line x1="14.5" y1="10" x2="16.5" y2="11.5" stroke="#facc15" stroke-width="1.2" stroke-linecap="round"/>
      </svg>`;
    case 'snake-water-gun':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#18181b" stroke="#27272a" stroke-width="1.5"/>
        <!-- Serpent curve -->
        <path d="M7.5 23 C7.5 17, 13.5 18, 12.5 12 C12 9, 15.5 7.5, 17 9.5" fill="none" stroke="#4ade80" stroke-width="2.5" stroke-linecap="round"/>
        <circle cx="17.2" cy="9.5" r="1.2" fill="#fef08a"/>
        <!-- Water droplet -->
        <path d="M23.5 7.5 C23.5 7.5 26.5 11.2 26.5 13 C26.5 14.7 25.1 16 23.5 16 C21.9 16 20.5 14.7 20.5 13 C20.5 11.2 23.5 7.5 23.5 7.5 Z" fill="#38bdf8" stroke="#121214" stroke-width="0.9"/>
        <!-- Retro squirt gun -->
        <rect x="14" y="18.5" width="11.5" height="4.2" rx="1.4" fill="#facc15" stroke="#121214" stroke-width="0.9"/>
        <rect x="15.5" y="22.5" width="3.5" height="4.2" rx="1" fill="#fb923c" stroke="#121214" stroke-width="0.8"/>
      </svg>`;
    case 'snake-and-ladder':
      return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#18181b" stroke="#27272a" stroke-width="1.5"/>
        <!-- Checkered board grid -->
        <rect x="6.5" y="6.5" width="19" height="19" rx="2" fill="#27272a" stroke="#facc15" stroke-opacity="0.4" stroke-width="1"/>
        <rect x="7.5" y="7.5" width="5.5" height="5.5" fill="#fb923c" opacity="0.35"/>
        <rect x="19" y="7.5" width="5.5" height="5.5" fill="#facc15" opacity="0.3"/>
        <rect x="13.2" y="13.2" width="5.5" height="5.5" fill="#facc15" opacity="0.28"/>
        <rect x="7.5" y="19" width="5.5" height="5.5" fill="#4ade80" opacity="0.28"/>
        <!-- Diagonal ladder -->
        <line x1="9.5" y1="24" x2="15" y2="8.5" stroke="#fde047" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="13.5" y1="24" x2="19" y2="8.5" stroke="#fde047" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="11.2" y1="19" x2="15.2" y2="19" stroke="#fde047" stroke-width="1.2"/>
        <line x1="12.7" y1="14.5" x2="16.7" y2="14.5" stroke="#fde047" stroke-width="1.2"/>
        <!-- Winding snake & die -->
        <path d="M23.5 11.5 C20 13.5, 25.5 17, 21.5 20.5 C19.5 22, 22 24.5, 24 24" fill="none" stroke="#4ade80" stroke-width="2" stroke-linecap="round"/>
        <rect x="19.5" y="6.5" width="6.5" height="6.5" rx="1.2" fill="#fafafa" stroke="#121214" stroke-width="0.9"/>
        <circle cx="22.7" cy="9.7" r="1" fill="#121214"/>
      </svg>`;
  }
}

export function buildMilestone3dShareText(
  liveUrl: string,
  combinedVotes: number,
  goal: number,
): string {
  const safeCombined = Math.max(0, Math.round(combinedVotes));
  const safeGoal = Math.max(1, Math.round(goal));
  return (
    `We're at ${safeCombined.toLocaleString('en-US')}/${safeGoal.toLocaleString('en-US')} community votes ` +
    `to unlock the full 3D Explorable 90s Village Experience in GULLY LEGENDS! ` +
    `Add your vote and pick the next 90s street or classroom classic: ${liveUrl}`
  );
}

export class UpcomingRoadmap {
  private readonly mountEl: HTMLElement;
  private readonly audio: IAudioEngine;
  private readonly callbacks: UpcomingRoadmapCallbacks;
  private readonly client: UpcomingVotesClient;
  private readonly root: HTMLElement;

  private activeFilter: UpcomingFilterId = 'all';
  private unsubscribe: (() => void) | null = null;
  private popTimer: number | null = null;
  private poppingId: UpcomingVoteId | null = null;
  private snapshot: UpcomingVotesSnapshot;
  private destroyed = false;

  constructor(
    mountEl: HTMLElement,
    audio: IAudioEngine,
    callbacks: UpcomingRoadmapCallbacks,
    client: UpcomingVotesClient = upcomingVotes,
  ) {
    this.mountEl = mountEl;
    this.audio = audio;
    this.callbacks = callbacks;
    this.client = client;
    this.snapshot = this.client.getSnapshot();

    this.root = document.createElement('section');
    this.root.className = 'wb-upcoming-section';
    this.root.setAttribute('data-testid', 'upcoming-roadmap-section');
    this.root.setAttribute('aria-label', 'Upcoming 90s Classics Community Votes');
    this.mountEl.appendChild(this.root);

    this.render(this.snapshot);
    this.unsubscribe = this.client.subscribe((next) => {
      this.snapshot = next;
      if (!this.destroyed) {
        this.render(next);
      }
    });
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    if (this.popTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.popTimer);
      this.popTimer = null;
    }
    this.root.remove();
  }

  private renderRankBadge(game: RankedUpcomingGame): string {
    if (game.globalRank === 1) {
      return `<span class="wb-crown-pill wb-rank-badge wb-rank-badge--gold" data-testid="upcoming-crown-badge"><span aria-hidden="true">👑</span> #1 Leading</span>`;
    }
    if (game.globalRank === 2 || game.globalRank === 3) {
      return `<span class="wb-rank-badge wb-rank-badge--hot" data-testid="upcoming-rank-badge-${escapeHtml(game.id)}">#${game.globalRank} <span aria-hidden="true">🔥</span> Hot</span>`;
    }
    return `<span class="wb-rank-badge" data-testid="upcoming-rank-badge-${escapeHtml(game.id)}">#${game.globalRank}</span>`;
  }

  private renderPodium(snapshot: UpcomingVotesSnapshot): string {
    const podium = getTopWantedPodium(snapshot, 3);
    const totalGameVotes = computeUpcomingTotalGameVotes(snapshot);
    const medalConfig = [
      { medal: '🥇', tierClass: 'wb-podium-slot--gold' },
      { medal: '🥈', tierClass: 'wb-podium-slot--silver' },
      { medal: '🥉', tierClass: 'wb-podium-slot--bronze' },
    ];

    const slotsHtml = podium
      .map((entry, idx) => {
        const tier = medalConfig[idx] ?? medalConfig[2];
        const shareBarWidth = Math.max(6, entry.sharePct);
        return `
          <div
            class="wb-podium-slot ${tier.tierClass}"
            data-testid="podium-slot-${idx + 1}"
            data-podium-game="${escapeHtml(entry.id)}"
          >
            <button
              type="button"
              class="wb-podium-jump"
              data-podium-jump="${escapeHtml(entry.id)}"
              title="Jump to ${escapeHtml(entry.title)}"
            >
              <span class="wb-podium-top">
                <span class="wb-podium-rank">
                  <span aria-hidden="true">${tier.medal}</span> #${entry.rank}
                </span>
                <span class="wb-podium-votes">${entry.votes.toLocaleString('en-US')} votes</span>
              </span>
              <span class="wb-podium-title">${escapeHtml(entry.title)}</span>
              <span class="wb-podium-share-wrap">
                <span class="wb-podium-share-bar" aria-hidden="true">
                  <span class="wb-podium-share-fill" style="width: ${shareBarWidth}%;"></span>
                </span>
                <span class="wb-podium-share-pct">${entry.sharePct}%</span>
              </span>
            </button>
            <button
              type="button"
              class="wb-podium-vote-btn ${entry.voted ? 'wb-podium-vote-btn--voted' : ''}"
              data-testid="podium-vote-btn-${idx + 1}"
              data-podium-vote="${escapeHtml(entry.id)}"
              aria-pressed="${entry.voted ? 'true' : 'false'}"
              aria-label="${entry.voted ? `Remove vote for ${entry.title}` : `Quick upvote ${entry.title}`}"
            >
              ▲ ${entry.voted ? 'Voted' : '+1'}
            </button>
          </div>
        `;
      })
      .join('');

    return `
      <section
        class="wb-votes-podium"
        data-testid="upcoming-podium"
        aria-label="Top 3 Most Wanted 90s Classics"
      >
        <div class="wb-podium-head">
          <span class="wb-podium-kicker">🔥 TOP 3 MOST WANTED</span>
          <span class="wb-podium-total">${totalGameVotes.toLocaleString('en-US')} game votes cast</span>
        </div>
        <div class="wb-podium-grid">
          ${slotsHtml}
        </div>
      </section>
    `;
  }

  private render(snapshot: UpcomingVotesSnapshot): void {
    const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;
    const filterScrollLeft =
      this.root.querySelector<HTMLElement>('.wb-upcoming-filters')?.scrollLeft ?? 0;
    const focusedVoteId =
      typeof document !== 'undefined' &&
      document.activeElement instanceof HTMLElement &&
      this.root.contains(document.activeElement)
        ? (document.activeElement.getAttribute('data-upcoming-vote') ??
            document.activeElement.getAttribute('data-upcoming-filter') ??
            document.activeElement.getAttribute('data-testid'))
        : null;

    const totalCount = UPCOMING_GAMES.length;
    const streetCount = UPCOMING_GAMES.filter((g) => g.category === 'street').length;
    const classroomCount = UPCOMING_GAMES.filter((g) => g.category === 'classroom').length;

    const filterTabs: Array<{ id: UpcomingFilterId; label: string }> = [
      { id: 'all', label: `All (${totalCount})` },
      { id: 'street', label: `Street Classics (${streetCount})` },
      { id: 'classroom', label: `Classroom & Home (${classroomCount})` },
    ];

    const filtersHtml = filterTabs
      .map((tab) => {
        const isActive = this.activeFilter === tab.id;
        return `
          <button
            type="button"
            class="wb-chip wb-upcoming-filter-chip ${isActive ? 'wb-chip--active' : ''}"
            data-testid="upcoming-filter-${tab.id}"
            data-upcoming-filter="${tab.id}"
            aria-pressed="${isActive ? 'true' : 'false'}"
          >${escapeHtml(tab.label)}</button>
        `;
      })
      .join('');

    const games = getSortedUpcomingGames(snapshot, this.activeFilter);
    const isLive = snapshot.source === 'live';
    const goal = Math.max(1, snapshot.milestoneGoal || MILESTONE_3D_GOAL);
    const combined = Math.max(0, Math.round(snapshot.combinedVotes));
    const milestoneDirect = Math.max(0, Math.round(snapshot.milestoneVotes));
    const remainingVotes = Math.max(0, goal - combined);
    const remainingText =
      remainingVotes === 0
        ? 'Milestone Unlocked! 🎉'
        : `${remainingVotes.toLocaleString('en-US')} more votes needed to unlock`;
    const pctExact = Math.min(100, (combined / goal) * 100);
    const pctRounded = Math.round(pctExact);
    const backed3d = snapshot.votedIds.includes(MILESTONE_3D_ID);

    const cardsHtml = games
      .map((game) => {
        const isPop = this.poppingId === game.id;
        const showSpark = isPop && game.voted;
        const momentumWidth = Math.max(8, Math.min(100, Math.round(game.leaderRatioPct)));
        return `
          <article
            class="wb-upcoming-card ${game.isMostWanted ? 'wb-upcoming-card--leader' : ''}"
            data-testid="upcoming-card-${escapeHtml(game.id)}"
            data-upcoming-game="${escapeHtml(game.id)}"
            data-upcoming-category="${escapeHtml(game.category)}"
            data-most-wanted="${game.isMostWanted ? 'true' : 'false'}"
            style="--upcoming-accent: ${escapeHtml(game.accentColor)};"
          >
            <div class="wb-upcoming-card-top">
              <div class="wb-upcoming-emblem">${renderUpcomingEmblemSvg(game.id, 40)}</div>
              <div class="wb-upcoming-pills">
                ${this.renderRankBadge(game)}
                <span
                  class="wb-upcoming-cat-pill wb-upcoming-cat-pill--${escapeHtml(game.category)}"
                  data-testid="upcoming-category-pill-${escapeHtml(game.id)}"
                >${escapeHtml(game.categoryLabel)}</span>
                <span class="wb-soon-pill" data-testid="upcoming-soon-pill-${escapeHtml(game.id)}">COMING SOON</span>
              </div>
            </div>

            <div class="wb-upcoming-copy">
              <div class="wb-upcoming-title-row">
                <h3 class="wb-upcoming-title">${escapeHtml(game.title)}</h3>
                <span class="wb-upcoming-alias">${escapeHtml(game.localAlias)}</span>
              </div>
              <p class="wb-upcoming-memory">${escapeHtml(game.memoryLine)}</p>
            </div>

            <div class="wb-upcoming-momentum">
              <div class="wb-upcoming-momentum-meta">
                <span class="wb-upcoming-momentum-live">
                  <span class="wb-votes-source-dot" aria-hidden="true">●</span>
                  <span>${isLive ? 'Live' : 'Local'}</span>
                </span>
                <span class="wb-upcoming-momentum-pct">${Math.round(game.leaderRatioPct)}% of #1</span>
              </div>
              <div class="wb-upcoming-momentum-track" aria-hidden="true">
                <div class="wb-upcoming-momentum-fill" style="width: ${momentumWidth}%;"></div>
              </div>
            </div>

            <div class="wb-upcoming-actions">
              <button
                type="button"
                class="wb-upvote-btn ${game.voted ? 'wb-upvote-btn--voted' : ''} ${
                  isPop ? 'wb-upvote-btn--pop' : ''
                }"
                data-testid="upvote-btn-${escapeHtml(game.id)}"
                data-upcoming-vote="${escapeHtml(game.id)}"
                aria-pressed="${game.voted ? 'true' : 'false'}"
                aria-label="${game.voted ? `Remove vote for ${game.title}` : `Upvote ${game.title}`}"
              >
                <span class="wb-upvote-left">
                  <span class="wb-upvote-arrow" aria-hidden="true">▲</span>
                  <span class="wb-upvote-label">${game.voted ? 'Voted' : 'Upvote'}</span>
                </span>
                <span class="wb-upvote-count" data-testid="upvote-count-${escapeHtml(game.id)}">${game.votes}</span>
                ${
                  showSpark
                    ? `<span class="wb-vote-spark" data-testid="vote-spark-${escapeHtml(game.id)}" aria-hidden="true">+1</span>`
                    : ''
                }
              </button>
            </div>
          </article>
        `;
      })
      .join('');

    this.root.innerHTML = `
      <div class="wb-upcoming-header">
        <div class="wb-upcoming-heading-col">
          <span class="wb-upcoming-kicker" data-testid="upcoming-roadmap-kicker">COMING SOON · BUILT BY 90s KIDS</span>
          <h2 class="wb-upcoming-heading" data-testid="upcoming-roadmap-heading">Vote What You Want to Experience Next</h2>
          <p class="wb-upcoming-sub">Vote for the childhood game you want to experience next. The top-voted classic enters development first.</p>
        </div>
        <span
          class="wb-votes-source ${isLive ? 'wb-votes-source--live' : 'wb-votes-source--local'}"
          data-testid="upcoming-votes-source"
        >
          <span class="wb-votes-source-dot" aria-hidden="true">●</span>
          <span>${escapeHtml(snapshot.sourceLabel)}</span>
        </span>
      </div>

      ${this.renderPodium(snapshot)}

      <div class="wb-upcoming-filters" data-testid="upcoming-filter-row" role="toolbar" aria-label="Upcoming Game Category Filters">
        ${filtersHtml}
      </div>

      <div class="wb-upcoming-grid" data-testid="upcoming-votes-grid">
        ${cardsHtml}
      </div>

      <article class="wb-milestone-card" data-testid="milestone-3d-card" aria-label="3D Village Community Milestone">
        <div class="wb-milestone-horizon" aria-hidden="true"></div>
        <div class="wb-milestone-content">
          <div class="wb-milestone-head-row">
            <span class="wb-milestone-kicker">COMMUNITY MILESTONE · 3D VILLAGE EXPANSION</span>
            <span class="wb-milestone-goal-pill">${pctRounded}% Unlocked</span>
          </div>

          <h3 class="wb-milestone-title" data-testid="milestone-3d-title">UNLOCK THE 3D 90s VILLAGE EXPERIENCE</h3>
          <p class="wb-milestone-copy" data-testid="milestone-3d-copy">
            Love reliving 1998? If our 90s gang shows strong response and crosses our community milestone,
            we will build a full <strong>3D Explorable 90s Village Experience</strong> — walk the terracotta lane,
            step into the classroom, and play classics in real-time 3D.
          </p>

          <div class="wb-milestone-progress-wrap">
            <div class="wb-milestone-stats-row">
              <span class="wb-milestone-votes-text" data-testid="milestone-3d-progress-label">
                <strong data-testid="milestone-3d-combined">${combined.toLocaleString('en-US')}</strong> / ${goal.toLocaleString('en-US')} Community Votes
              </span>
              <span class="wb-milestone-direct-tag" data-testid="milestone-3d-direct-count">
                <strong data-testid="milestone-3d-count">${milestoneDirect.toLocaleString('en-US')}</strong> direct 3D backers
              </span>
            </div>
            <div
              class="wb-milestone-track"
              role="progressbar"
              data-testid="milestone-3d-progressbar"
              aria-label="Community votes toward 3D 90s Village Experience milestone"
              aria-valuemin="0"
              aria-valuemax="${goal}"
              aria-valuenow="${combined}"
            >
              <div class="wb-milestone-fill wb-milestone-fill--shimmer" style="width: ${pctExact.toFixed(2)}%;"></div>
            </div>
            <div class="wb-milestone-remaining" data-testid="milestone-3d-remaining">${escapeHtml(remainingText)}</div>
          </div>

          <div class="wb-milestone-actions">
            <button
              type="button"
              class="wb-btn-gold wb-milestone-back-btn ${
                backed3d ? 'wb-milestone-back-btn--active' : ''
              } ${this.poppingId === MILESTONE_3D_ID ? 'wb-upvote-btn--pop' : ''}"
              data-testid="milestone-3d-back-btn"
              data-upcoming-vote="${MILESTONE_3D_ID}"
              aria-pressed="${backed3d ? 'true' : 'false'}"
            >
              <span>${backed3d ? '▲ Backed 3D Experience ✓' : '▲ Back the 3D Experience'}</span>
              <span class="wb-milestone-btn-pill">${milestoneDirect}</span>
            </button>
            <button
              type="button"
              class="wb-btn-gold-outline wb-milestone-share-btn"
              data-testid="milestone-3d-share-btn"
            >
              Share to Unlock Faster
            </button>
            <button
              type="button"
              class="wb-coffee-pill-btn"
              data-testid="milestone-coffee-btn"
            >
              ☕ Grab Me a Coffee — Fuel the 3D Village
            </button>
          </div>
        </div>
      </article>
    `;

    this.bindEvents();
    const filtersEl = this.root.querySelector<HTMLElement>('.wb-upcoming-filters');
    if (filtersEl && filterScrollLeft > 0) {
      filtersEl.scrollLeft = filterScrollLeft;
    }
    if (focusedVoteId) {
      const nextFocusTarget =
        this.root.querySelector<HTMLElement>(`[data-upcoming-vote="${focusedVoteId}"]`) ??
        this.root.querySelector<HTMLElement>(`[data-upcoming-filter="${focusedVoteId}"]`) ??
        this.root.querySelector<HTMLElement>(`[data-testid="${focusedVoteId}"]`);
      nextFocusTarget?.focus({ preventScroll: true });
    }
    if (typeof window !== 'undefined' && window.scrollY !== scrollY) {
      window.scrollTo(0, scrollY);
    }
  }

  private focusGameCard(gameId: UpcomingGameId): void {
    if (this.activeFilter !== 'all') {
      const inCurrentFilter = UPCOMING_GAMES.some(
        (g) => g.id === gameId && g.category === this.activeFilter,
      );
      if (!inCurrentFilter) {
        this.activeFilter = 'all';
        this.render(this.snapshot);
      }
    }
    const card = this.root.querySelector<HTMLElement>(`[data-testid="upcoming-card-${gameId}"]`);
    if (card && typeof card.scrollIntoView === 'function') {
      const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      card.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
    }
    const upvoteBtn = this.root.querySelector<HTMLElement>(`[data-testid="upvote-btn-${gameId}"]`);
    upvoteBtn?.focus({ preventScroll: true });
  }

  private bindEvents(): void {
    this.root
      .querySelectorAll<HTMLButtonElement>('button[data-podium-jump]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const gameId = btn.dataset.podiumJump as UpcomingGameId | undefined;
          if (!gameId) return;
          this.audio.playUiTap();
          this.focusGameCard(gameId);
        });
      });

    this.root
      .querySelectorAll<HTMLButtonElement>('button[data-podium-vote]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const gameId = btn.dataset.podiumVote as UpcomingVoteId | undefined;
          if (!gameId) return;
          void this.handleVoteClick(gameId);
        });
      });

    this.root
      .querySelectorAll<HTMLButtonElement>('button[data-upcoming-filter]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextFilter = btn.dataset.upcomingFilter as UpcomingFilterId | undefined;
          if (!nextFilter || nextFilter === this.activeFilter) return;
          this.audio.playUiTap();
          this.activeFilter = nextFilter;
          this.render(this.snapshot);
        });
      });

    this.root
      .querySelectorAll<HTMLButtonElement>('button[data-upcoming-vote]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const rawId = btn.dataset.upcomingVote as UpcomingVoteId | undefined;
          if (!rawId) return;
          void this.handleVoteClick(rawId);
        });
      });

    this.root
      .querySelector<HTMLButtonElement>('[data-testid="milestone-3d-share-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        const liveUrl =
          typeof window !== 'undefined' ? window.location.href : 'https://gullylegends.app';
        const snap = this.client.getSnapshot();
        const text = buildMilestone3dShareText(
          liveUrl,
          snap.combinedVotes,
          snap.milestoneGoal,
        );
        void this.callbacks.onShare(
          'GULLY LEGENDS · Unlock the 3D 90s Village Experience',
          text,
          liveUrl,
          'Copied! Share with your 90s gang to unlock the 3D Village faster',
        );
      });

    this.root
      .querySelector<HTMLButtonElement>('[data-testid="milestone-coffee-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onOpenCoffeeSupport?.('milestone');
      });
  }

  private triggerPop(id: UpcomingVoteId): void {
    this.poppingId = id;
    if (this.popTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.popTimer);
      this.popTimer = null;
    }
    if (typeof window !== 'undefined') {
      this.popTimer = window.setTimeout(() => {
        this.poppingId = null;
        this.popTimer = null;
        if (!this.destroyed) {
          this.root
            .querySelectorAll('.wb-upvote-btn--pop')
            .forEach((el) => el.classList.remove('wb-upvote-btn--pop'));
          this.root
            .querySelectorAll('.wb-vote-spark')
            .forEach((el) => el.remove());
        }
      }, 420);
    }
  }

  private async handleVoteClick(voteId: UpcomingVoteId): Promise<void> {
    const before = this.client.getSnapshot();
    const willVote = !before.votedIds.includes(voteId);

    this.triggerPop(voteId);
    if (willVote) {
      if (this.audio.playComboChime) {
        this.audio.playComboChime(voteId === MILESTONE_3D_ID ? 3 : 1);
      } else {
        this.audio.playUiTap();
      }
    } else {
      this.audio.playUiTap();
    }

    const result = await this.client.toggleUpcomingVote(voteId);
    if (this.destroyed) {
      return;
    }

    if (result.reverted) {
      this.callbacks.onToast('Could not save vote right now — please try again.');
      return;
    }

    if (
      result.voted === true &&
      !result.reverted &&
      typeof window !== 'undefined' &&
      typeof window.dispatchEvent === 'function' &&
      typeof CustomEvent === 'function'
    ) {
      window.dispatchEvent(
        new CustomEvent('gully:upcoming-voted', {
          detail: { voteId, totalVotes: result.snapshot.combinedVotes },
        }),
      );
    }

    if (voteId === MILESTONE_3D_ID) {
      analytics.trackEvent('milestone_3d_backed', {
        backed: result.voted,
        milestoneVotes: result.snapshot.milestoneVotes,
        combinedVotes: result.snapshot.combinedVotes,
        goal: result.snapshot.milestoneGoal,
        source: result.snapshot.source,
      });
      if (result.voted) {
        this.callbacks.onToast(
          'Counted! Share with your 90s gang to unlock the 3D Village faster',
        );
      }
      return;
    }

    analytics.trackEvent('upcoming_game_voted', {
      gameId: voteId,
      voted: result.voted,
      votes: result.snapshot.counts[voteId],
      source: result.snapshot.source,
    });
  }
}
