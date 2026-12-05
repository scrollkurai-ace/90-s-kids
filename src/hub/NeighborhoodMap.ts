import { trackEvent } from '../engine/analytics';
import type { IAudioEngine, IStorageService } from '../engine/types';
import { getDailyPuzzle, getLocalDateKey } from '../games/goli/dailyChallenge';
import { RIVALS } from '../games/goli/rivals';
import { getStrikerById } from '../games/goli/strikers';
import type { StreetGameModule } from '../games/gameRegistry';
import { escapeHtml, renderRivalAvatarSvg } from '../ui/ComicDialogue';
import { renderMarbleBadgeSvg } from '../ui/MarbleLockerModal';
import { COMING_SOON_GAMES, PHASE2_TEASERS } from './gameCatalog';

export interface NeighborhoodMapCallbacks {
  onStartRival: (rivalId: string) => void;
  onStartDaily: () => void;
  onStartEndless: () => void;
  onOpenLocker: () => void;
  onToggleMute: () => void;
}

function renderPhase2IconSvg(gameId: string): string {
  if (gameId === 'lagori') {
    return `<svg width="32" height="28" viewBox="0 0 32 28" shape-rendering="crispEdges" aria-hidden="true">
      <rect x="6" y="22" width="20" height="4" fill="#d96b43" stroke="#120915" stroke-width="1"/>
      <rect x="7" y="18" width="18" height="4" fill="#f5b971" stroke="#120915" stroke-width="1"/>
      <rect x="8" y="14" width="16" height="4" fill="#c95b37" stroke="#120915" stroke-width="1"/>
      <rect x="9" y="10" width="14" height="4" fill="#e6a35c" stroke="#120915" stroke-width="1"/>
      <rect x="11" y="6" width="10" height="4" fill="#d96b43" stroke="#120915" stroke-width="1"/>
      <rect x="12" y="3" width="8" height="3" fill="#ffe2a6" stroke="#120915" stroke-width="1"/>
      <circle cx="26" cy="8" r="3" fill="#38b764" stroke="#120915" stroke-width="1"/>
    </svg>`;
  }
  if (gameId === 'gilli-danda') {
    return `<svg width="32" height="28" viewBox="0 0 32 28" shape-rendering="crispEdges" aria-hidden="true">
      <line x1="6" y1="22" x2="26" y2="8" stroke="#120915" stroke-width="5" stroke-linecap="round"/>
      <line x1="6" y1="22" x2="26" y2="8" stroke="#f5b971" stroke-width="3" stroke-linecap="round"/>
      <polygon points="10,7 19,10 17,13 8,10" fill="#d96b43" stroke="#120915" stroke-width="1"/>
      <rect x="18" y="21" width="10" height="4" fill="#4b2d3f" stroke="#120915" stroke-width="1"/>
    </svg>`;
  }
  return `<svg width="32" height="28" viewBox="0 0 32 28" shape-rendering="crispEdges" aria-hidden="true">
    <ellipse cx="16" cy="23" rx="10" ry="3" fill="none" stroke="#38b764" stroke-width="1.5" stroke-dasharray="3 2"/>
    <polygon points="9,9 23,9 19,20 13,20" fill="#d96b43" stroke="#120915" stroke-width="1.2"/>
    <rect x="10" y="11" width="12" height="3" fill="#f5b971"/>
    <rect x="15" y="4" width="2" height="5" fill="#fff3d6" stroke="#120915" stroke-width="0.8"/>
    <line x1="16" y1="20" x2="16" y2="24" stroke="#ffe2a6" stroke-width="2"/>
  </svg>`;
}

export class NeighborhoodMap {
  private readonly root: HTMLElement;
  private readonly storage: IStorageService;
  private readonly audio: IAudioEngine;
  private readonly callbacks: NeighborhoodMapCallbacks;
  private readonly container: HTMLDivElement;
  private toastTimer: number | null = null;
  private previewBackdrop: HTMLDivElement | null = null;

  constructor(
    root: HTMLElement,
    storage: IStorageService,
    audio: IAudioEngine,
    callbacks: NeighborhoodMapCallbacks,
  ) {
    this.root = root;
    this.storage = storage;
    this.audio = audio;
    this.callbacks = callbacks;

    this.container = document.createElement('div');
    this.container.className = 'hub-map';
    this.container.setAttribute('data-testid', 'neighborhood-map');
    this.root.appendChild(this.container);
    this.render();
  }

  public refresh(): void {
    this.render();
  }

  private render(): void {
    const save = this.storage.load();
    const dateKey = getLocalDateKey();
    const dailyPuzzle = getDailyPuzzle(dateKey);
    const dailyCleared = Boolean(save.daily.history[dateKey]);
    const equippedStriker = getStrikerById(save.strikers.selectedId);
    const sortedRivals = [...RIVALS].sort((a, b) => a.order - b.order);

    let highestUnbeatenOrder = -1;
    const rivalMeta = sortedRivals.map((rival, idx) => {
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
      return { rival, unlocked, stars, won, prevName: prev?.name ?? '' };
    });

    const rivalsHtml = rivalMeta
      .map(({ rival, unlocked, stars, prevName }) => {
        const isNext = unlocked && rival.order === highestUnbeatenOrder;
        const isBoss = rival.forceRajaShowdown;
        const cls = [
          'rival-card',
          !unlocked ? 'rival-card--locked' : '',
          isNext ? 'rival-card--next' : '',
          isBoss ? 'rival-card--boss' : '',
        ]
          .filter(Boolean)
          .join(' ');

        const starsHtml = [0, 1, 2]
          .map(
            (i) =>
              `<span class="${i < stars ? 'star-glyph--on' : 'star-glyph--off'}">★</span>`,
          )
          .join('');

        const rightMeta = unlocked
          ? `<span class="rival-reward-tag">+${rival.coinReward}c • PAR ${rival.parShots}</span>`
          : `<span class="rival-lock-tag">🔒 BEAT ${escapeHtml(prevName.toUpperCase())}</span>`;

        return `
          <button
            type="button"
            class="${cls}"
            data-testid="rival-card-${rival.order}"
            data-rival-id="${escapeHtml(rival.id)}"
            data-unlocked="${unlocked ? 'true' : 'false'}"
            data-prev-name="${escapeHtml(prevName)}"
          >
            <div class="rival-portrait-box">
              ${renderRivalAvatarSvg(rival.avatarPalette, rival.order)}
              <span class="rival-order-tag">#${rival.order}</span>
            </div>
            <div class="rival-info">
              <div class="rival-name-row">
                <span class="rival-name">${escapeHtml(rival.name)}</span>
                <span class="rival-diff-pill">${escapeHtml(rival.difficultyLabel)}</span>
              </div>
              <span class="rival-sub">${escapeHtml(rival.nickname)} • ${escapeHtml(rival.title)}</span>
            </div>
            <div class="rival-right">
              <div class="rival-stars" aria-label="${stars} of 3 stars">${starsHtml}</div>
              ${rightMeta}
            </div>
          </button>
        `;
      })
      .join('');

    const cornersHtml = COMING_SOON_GAMES.map((game) => {
      const voted = save.votedGames.includes(game.id);
      return `
        <button
          type="button"
          class="corner-card ${voted ? 'corner-card--voted' : ''}"
          data-testid="coming-soon-${escapeHtml(game.id)}"
          data-coming-soon-id="${escapeHtml(game.id)}"
        >
          ${renderPhase2IconSvg(game.id)}
          <span class="corner-title">${escapeHtml(game.title)}</span>
          <span class="corner-badge">${voted ? 'VOTED ✓' : escapeHtml(game.badge)}</span>
        </button>
      `;
    }).join('');

    this.container.innerHTML = `
      <div class="hub-skyline" aria-hidden="true"></div>

      <header class="hub-topbar">
        <div class="hub-brand">
          <span class="hub-brand-title">GULLY LEGENDS</span>
          <span class="hub-brand-sub">90s STREET ARCADE</span>
        </div>
        <div class="hub-top-actions">
          <span class="hub-stat-pill hub-stat-pill--coins" data-testid="hub-coins" title="Coins">
            🪙 ${save.coins}
          </span>
          <span class="hub-stat-pill hub-stat-pill--streak" data-testid="hub-streak" title="Daily Streak">
            🔥 ${save.daily.streak}
          </span>
          <button type="button" class="pixel-btn pixel-btn--amber pixel-btn--sm" data-testid="locker-btn">
            LOCKER
          </button>
          <button
            type="button"
            class="pixel-btn pixel-btn--dark pixel-btn--sm"
            data-testid="mute-btn"
            aria-label="Toggle Sound"
            aria-pressed="${save.muted ? 'true' : 'false'}"
          >
            ${save.muted ? '🔇' : '🔊'}
          </button>
        </div>
      </header>

      <main class="hub-body">
        <button type="button" class="daily-board-btn" data-testid="daily-challenge-btn">
          <div class="daily-board-left">
            <span class="daily-board-kicker">
              📌 DAILY STREET CHALLENGE #${dailyPuzzle.puzzleNumber}
            </span>
            <span class="daily-board-title">${escapeHtml(dailyPuzzle.title)}</span>
            <span class="daily-board-meta">
              ${escapeHtml(dateKey)} • ${dailyPuzzle.maxShots} SHOTS • ${escapeHtml(dailyPuzzle.subtitle)}
            </span>
          </div>
          <span class="daily-board-cta ${dailyCleared ? 'daily-board-cta--done' : ''}">
            ${dailyCleared ? 'CLEARED ✓' : 'PLAY!'}
          </span>
        </button>

        <button type="button" class="endless-board-btn" data-testid="endless-mode-btn">
          <div class="daily-board-left">
            <span class="endless-board-kicker">
              ♾️ ENDLESS GULLY STREAK
            </span>
            <span class="daily-board-title">3 HEARTS • RISING COINS</span>
            <span class="daily-board-meta">
              BEST STREAK: ${save.bestEndlessStreak} BOARDS • CLEAR BOARDS TO ESCALATE
            </span>
          </div>
          <span class="daily-board-cta endless-board-cta">
            STREAK!
          </span>
        </button>

        <div class="hub-section-head">
          <span>GOLI (KANCHE) RIVAL LADDER</span>
          <span>5 CHALLENGERS</span>
        </div>

        <section class="rival-ladder" aria-label="Rival Ladder">
          ${rivalsHtml}
        </section>

        <div class="hub-section-head">
          <span>GULLY STREET CORNERS</span>
          <span>PHASE 2</span>
        </div>

        <section class="phase2-grid" aria-label="Upcoming Street Games">
          ${cornersHtml}
        </section>
      </main>

      <footer class="hub-footer">
        <div class="hub-equipped">
          ${renderMarbleBadgeSvg(equippedStriker.visual, 24, `hub-eq-${equippedStriker.id}`)}
          <div class="hub-equipped-label">
            <span class="hub-equipped-kicker">EQUIPPED STRIKER</span>
            <span class="hub-equipped-name" data-testid="hub-equipped-name">${escapeHtml(equippedStriker.name)}</span>
          </div>
        </div>
        <button type="button" class="pixel-btn pixel-btn--terracotta pixel-btn--sm" data-testid="hub-switch-striker-btn">
          CHANGE
        </button>
      </footer>
    `;

    this.bindEvents();
  }

  private bindEvents(): void {
    this.container
      .querySelector('[data-testid="locker-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onOpenLocker();
      });

    this.container
      .querySelector('[data-testid="hub-switch-striker-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onOpenLocker();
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
        this.callbacks.onStartDaily();
      });

    this.container
      .querySelector('[data-testid="endless-mode-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onStartEndless();
      });

    this.container
      .querySelectorAll<HTMLButtonElement>('button[data-rival-id]')
      .forEach((card) => {
        card.addEventListener('click', () => {
          const rivalId = card.dataset.rivalId;
          const unlocked = card.dataset.unlocked === 'true';
          const prevName = card.dataset.prevName || 'previous rival';
          if (!rivalId) return;
          if (!unlocked) {
            this.audio.playScratchFoul();
            this.showToast(`BEAT ${prevName.toUpperCase()} TO UNLOCK!`);
            return;
          }
          this.audio.playUiTap();
          this.callbacks.onStartRival(rivalId);
        });
      });

    this.container
      .querySelectorAll<HTMLButtonElement>('button[data-coming-soon-id]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const gameId = btn.dataset.comingSoonId;
          const game = COMING_SOON_GAMES.find((g) => g.id === gameId);
          if (!game) return;
          this.audio.playUiTap();
          const analyticsId: 'lagori' | 'gilli_danda' | 'bambaram' =
            game.id === 'gilli-danda'
              ? 'gilli_danda'
              : game.id === 'bambaram'
                ? 'bambaram'
                : 'lagori';
          trackEvent('locked_game_clicked', { gameId: analyticsId });
          this.storage.recordGameVote(game.id);
          btn.classList.add('corner-card--voted');
          const badge = btn.querySelector('.corner-badge');
          if (badge) badge.textContent = 'VOTED ✓';
          this.openComingSoonModal(game);
          this.showToast('Vote Recorded! Coming Soon');
        });
      });
  }

  private openComingSoonModal(game: StreetGameModule): void {
    this.closeComingSoonModal();
    const teaser = PHASE2_TEASERS[game.id];
    const backdrop = document.createElement('div');
    backdrop.className = 'arcade-modal-backdrop';
    backdrop.setAttribute('data-testid', 'coming-soon-modal');

    backdrop.innerHTML = `
      <div class="arcade-modal" role="dialog" aria-modal="true" aria-label="${escapeHtml(game.title)} Preview">
        <div class="modal-header">
          <span class="modal-title">${escapeHtml(game.title)}</span>
          <span class="corner-badge">${escapeHtml(game.badge)}</span>
        </div>
        <div class="modal-body" style="align-items:center;text-align:center;">
          <div style="padding:10px 16px;background:#1b1020;border:2px solid var(--ink-shadow);border-radius:6px;">
            ${renderPhase2IconSvg(game.id)}
          </div>
          <div style="font-size:12px;font-weight:900;color:var(--amber-bright);">
            ${escapeHtml(game.subtitle)}
          </div>
          <div style="font-size:9px;font-weight:900;color:var(--win-green);letter-spacing:0.08em;">
            ${escapeHtml(teaser?.mechanicTag ?? 'COMING IN PHASE 2')}
          </div>
          <p style="margin:0;font-size:11px;line-height:1.4;color:var(--chalk);">
            ${escapeHtml(teaser?.description ?? 'New 90s gully street game arriving soon in Phase 2!')}
          </p>
          <button type="button" class="pixel-btn pixel-btn--amber" style="width:100%;" data-testid="coming-soon-close">
            BACK TO CHOWK
          </button>
        </div>
      </div>
    `;

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) {
        this.audio.playUiTap();
        this.closeComingSoonModal();
      }
    });
    backdrop
      .querySelector('[data-testid="coming-soon-close"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.closeComingSoonModal();
      });

    this.container.appendChild(backdrop);
    this.previewBackdrop = backdrop;
  }

  private closeComingSoonModal(): void {
    if (this.previewBackdrop) {
      this.previewBackdrop.remove();
      this.previewBackdrop = null;
    }
  }

  private showToast(message: string): void {
    this.container.querySelector('[data-testid="hub-toast"]')?.remove();
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    const toast = document.createElement('div');
    toast.className = 'arcade-toast';
    toast.setAttribute('data-testid', 'hub-toast');
    toast.textContent = message;
    this.container.appendChild(toast);

    this.toastTimer = window.setTimeout(() => {
      toast.remove();
      this.toastTimer = null;
    }, 1800);
  }

  public destroy(): void {
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.closeComingSoonModal();
    this.container.remove();
  }
}
