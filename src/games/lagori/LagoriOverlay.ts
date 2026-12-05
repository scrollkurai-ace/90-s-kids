import type { AnalyticsRingBuffer } from '../../engine/analytics';
import { leaderboard, type LeaderboardEntry } from '../../engine/leaderboard';
import type { IAudioEngine, IStorageService } from '../../engine/types';
import { escapeHtml } from '../../ui/ComicDialogue';
import { ensureTactileOverlayStyles } from '../../ui/HudOverlay';
import { buildLagoriShareText } from './rules';
import { TOTAL_STONES, type LagoriSnapshot } from './types';

export interface LagoriOverlayCallbacks {
  onBackToMap: () => void;
  onRestart: () => void;
  onToggleMute: () => void;
}

export interface ILagoriOverlay {
  updateHud(snapshot: LagoriSnapshot, muted: boolean): void;
  showPostMatch(snapshot: LagoriSnapshot): void;
  hidePostMatch(): void;
  destroy(): void;
}

export class LagoriOverlay implements ILagoriOverlay {
  private readonly root: HTMLElement;
  private readonly callbacks: LagoriOverlayCallbacks;
  private readonly audio: IAudioEngine;
  private readonly storage: IStorageService;
  private readonly analytics: AnalyticsRingBuffer;

  private hudRoot!: HTMLDivElement;
  private scoreEl!: HTMLDivElement;
  private muteBtn!: HTMLButtonElement;
  private heartsEl!: HTMLSpanElement;
  private waveEl!: HTMLSpanElement;
  private stonesEl!: HTMLSpanElement;

  private modalBackdrop: HTMLDivElement | null = null;
  private shareBackdrop: HTMLDivElement | null = null;
  private toastTimer: number | null = null;
  private lastHudKey = '';
  private destroyed = false;

  constructor(
    root: HTMLElement,
    callbacks: LagoriOverlayCallbacks,
    audio: IAudioEngine,
    storage: IStorageService,
    analyticsClient: AnalyticsRingBuffer,
  ) {
    this.root = root;
    this.callbacks = callbacks;
    this.audio = audio;
    this.storage = storage;
    this.analytics = analyticsClient;
    ensureTactileOverlayStyles();

    this.hudRoot = document.createElement('div');
    this.hudRoot.className = 'goli-hud';
    this.hudRoot.innerHTML = `
      <div class="goli-hud-top">
        <div class="goli-hud-bar">
          <button type="button" class="pixel-btn pixel-btn--amber pixel-btn--sm" data-testid="hud-back-btn" aria-label="Home">
            ◀ HOME
          </button>
          <div class="hud-score-box" data-testid="hud-score">
            <span class="hud-score-you">SCORE 0</span>
          </div>
          <button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" data-testid="hud-restart-btn" aria-label="Restart Lagori" title="Restart">
            ↻
          </button>
          <button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" data-testid="hud-mute-btn" aria-label="Toggle Sound">
            🔊
          </button>
        </div>
        <div class="hud-substrip">
          <span class="hud-pill hud-hearts" data-testid="hud-hearts" aria-label="3 of 3 hearts">♥♥♥</span>
          <span class="hud-pill" data-testid="hud-wave">WAVE 1 • 3 THROWS</span>
          <span class="hud-pill" data-testid="hud-stones">STONES 0/7</span>
        </div>
      </div>
    `;

    this.scoreEl = this.hudRoot.querySelector<HTMLDivElement>('[data-testid="hud-score"]')!;
    this.muteBtn = this.hudRoot.querySelector<HTMLButtonElement>('[data-testid="hud-mute-btn"]')!;
    this.heartsEl = this.hudRoot.querySelector<HTMLSpanElement>('[data-testid="hud-hearts"]')!;
    this.waveEl = this.hudRoot.querySelector<HTMLSpanElement>('[data-testid="hud-wave"]')!;
    this.stonesEl = this.hudRoot.querySelector<HTMLSpanElement>('[data-testid="hud-stones"]')!;

    this.hudRoot.querySelector('[data-testid="hud-back-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.callbacks.onBackToMap();
    });
    this.hudRoot.querySelector('[data-testid="hud-restart-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.callbacks.onRestart();
    });
    this.muteBtn.addEventListener('click', () => {
      this.callbacks.onToggleMute();
    });

    this.root.appendChild(this.hudRoot);
  }

  public updateHud(snapshot: LagoriSnapshot, muted: boolean): void {
    if (this.destroyed) return;
    const key = [
      snapshot.phase,
      snapshot.wave,
      snapshot.score,
      snapshot.hearts,
      snapshot.throwsLeft,
      snapshot.stonesStacked,
      snapshot.holdingStone ? 1 : 0,
      muted ? 1 : 0,
    ].join('|');

    if (key === this.lastHudKey) return;
    this.lastHudKey = key;

    this.muteBtn.textContent = muted ? '🔇' : '🔊';
    this.muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');

    const phaseTag =
      snapshot.phase === 'restack'
        ? 'DODGE!'
        : snapshot.phase === 'wave-clear'
          ? 'LAGORI!'
          : snapshot.phase === 'game-over'
            ? 'GAME OVER'
            : `${snapshot.throwsLeft} THROW${snapshot.throwsLeft === 1 ? '' : 'S'}`;

    this.scoreEl.innerHTML = `
      <span class="hud-score-you">SCORE ${snapshot.score}</span>
      <span class="hud-score-sep">•</span>
      <span class="hud-daily-title">${escapeHtml(phaseTag)}</span>
    `;

    const heartsText =
      '♥'.repeat(snapshot.hearts) +
      '♡'.repeat(Math.max(0, snapshot.maxHearts - snapshot.hearts));
    this.heartsEl.textContent = heartsText;
    this.heartsEl.setAttribute(
      'aria-label',
      `${snapshot.hearts} of ${snapshot.maxHearts} hearts`,
    );

    this.waveEl.textContent = `WAVE ${snapshot.wave}`;

    if (snapshot.phase === 'restack') {
      this.stonesEl.className = snapshot.holdingStone
        ? 'hud-pill hud-pill--turn-player'
        : 'hud-pill hud-pill--combo';
      this.stonesEl.textContent = snapshot.holdingStone
        ? `CARRYING • ${snapshot.stonesStacked}/${TOTAL_STONES}`
        : `STONES ${snapshot.stonesStacked}/${TOTAL_STONES}`;
    } else {
      this.stonesEl.className = 'hud-pill';
      this.stonesEl.textContent = `STONES ${snapshot.stonesStacked}/${TOTAL_STONES}`;
    }
  }

  public showPostMatch(snapshot: LagoriSnapshot): void {
    this.hidePostMatch();
    if (this.destroyed) return;

    const save = this.storage.load();
    const wonAtLeastOne = snapshot.wavesCleared > 0;
    const headline = wonAtLeastOne ? 'LAGORI CHAMPION!' : 'STACK SHATTERED!';
    const subline = `Reached Wave ${snapshot.bestWaveReached} • ${snapshot.wavesCleared} ${snapshot.wavesCleared === 1 ? 'Wave' : 'Waves'} Cleared`;
    const bannerClass = wonAtLeastOne ? 'postmatch-banner--win' : 'postmatch-banner--lose';

    const coinsChip =
      snapshot.coinsEarned > 0
        ? `<span class="reward-chip" data-testid="postmatch-coins">+${snapshot.coinsEarned} COINS 🪙</span>`
        : `<span class="reward-chip" data-testid="postmatch-coins">🪙 ${save.coins} COINS</span>`;

    const backdrop = document.createElement('div');
    backdrop.className = 'arcade-modal-backdrop';
    backdrop.setAttribute('data-testid', 'postmatch-modal');

    backdrop.innerHTML = `
      <div class="arcade-modal" role="dialog" aria-modal="true" aria-label="Seven Stones Run Summary">
        <div class="modal-header">
          <span class="modal-title">SEVEN STONES (LAGORI)</span>
          <span style="font-size:10px;font-weight:900;color:#facc15;letter-spacing:0.06em;">WAVE ${snapshot.bestWaveReached}</span>
        </div>
        <div class="modal-body">
          <div class="postmatch-banner ${bannerClass}">
            <div class="postmatch-headline" data-testid="postmatch-headline">${escapeHtml(headline)}</div>
            <div class="postmatch-sub">${escapeHtml(subline)}</div>
          </div>

          <div class="postmatch-rewards">
            ${coinsChip}
          </div>

          <div class="postmatch-stats-grid">
            <div class="stat-cell">
              <div class="stat-cell-label">SCORE</div>
              <div class="stat-cell-val">${snapshot.score}</div>
            </div>
            <div class="stat-cell">
              <div class="stat-cell-label">BEST WAVE</div>
              <div class="stat-cell-val">W${Math.max(save.lagoriBestWave, snapshot.bestWaveReached)}</div>
            </div>
            <div class="stat-cell">
              <div class="stat-cell-label">CLOSE CALLS</div>
              <div class="stat-cell-val">${snapshot.closeCalls}</div>
            </div>
          </div>

          <div class="leaderboard-panel" data-testid="leaderboard-panel">
            <div class="lb-head">
              <span>LAGORI LEADERBOARD</span>
              <span class="lb-your-score">SCORE: ${snapshot.score}</span>
            </div>
            <div class="lb-submit-row">
              <input
                type="text"
                class="lb-input"
                maxlength="12"
                value="${escapeHtml(save.nickname)}"
                placeholder="NICKNAME"
                aria-label="Arcade Nickname"
                data-testid="lb-nickname-input"
              />
              <button type="button" class="pixel-btn pixel-btn--green pixel-btn--sm" data-testid="lb-submit-btn">
                SUBMIT
              </button>
            </div>
            <div class="lb-list" data-testid="lb-list">
              <div class="lb-loading">LOADING SCORES...</div>
            </div>
          </div>

          <div class="postmatch-actions">
            <button type="button" class="pixel-btn pixel-btn--amber" data-testid="postmatch-share-btn">
              SHARE RESULT 📤
            </button>
            <div class="postmatch-actions-row">
              <button type="button" class="pixel-btn pixel-btn--green" data-testid="postmatch-rematch-btn">
                PLAY AGAIN
              </button>
              <button type="button" class="pixel-btn pixel-btn--dark" data-testid="postmatch-map-btn">
                HOME
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    backdrop.querySelector('[data-testid="postmatch-share-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.openShareModal(snapshot);
    });

    backdrop.querySelector('[data-testid="postmatch-rematch-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.analytics.trackEvent('rematch_clicked', {
        mode: 'lagori',
        rivalId: null,
        gameId: 'lagori',
      });
      this.callbacks.onRestart();
    });

    backdrop.querySelector('[data-testid="postmatch-map-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.callbacks.onBackToMap();
    });

    this.root.appendChild(backdrop);
    this.modalBackdrop = backdrop;

    // Wire leaderboard
    const lbListEl = backdrop.querySelector<HTMLDivElement>('[data-testid="lb-list"]');
    const nickInput = backdrop.querySelector<HTMLInputElement>('[data-testid="lb-nickname-input"]');
    const submitBtn = backdrop.querySelector<HTMLButtonElement>('[data-testid="lb-submit-btn"]');

    const renderEntries = (entries: LeaderboardEntry[]) => {
      if (!lbListEl || !this.modalBackdrop || this.destroyed) return;
      lbListEl.innerHTML = entries
        .map(
          (entry, idx) => `
          <div class="lb-row ${entry.isPlayer ? 'lb-row--player' : ''}">
            <span class="lb-rank">#${idx + 1}</span>
            <span class="lb-nick">${escapeHtml(entry.nickname)}</span>
            <span class="lb-val">${entry.score}</span>
          </div>
        `,
        )
        .join('');
    };

    void leaderboard.getTopScores('lagori', undefined, 5).then(renderEntries);

    submitBtn?.addEventListener('click', () => {
      this.audio.playUiTap();
      const rawNick = nickInput?.value ?? save.nickname;
      const updatedSave = this.storage.setNickname(rawNick);
      if (nickInput) nickInput.value = updatedSave.nickname;
      submitBtn.disabled = true;
      submitBtn.textContent = 'POSTED ✓';
      void leaderboard
        .submitScore('lagori', {
          nickname: updatedSave.nickname,
          score: snapshot.score,
        })
        .then(renderEntries);
    });
  }

  public openShareModal(snapshot: LagoriSnapshot): void {
    this.closeShareModal();
    if (this.destroyed) return;

    const shareText = buildLagoriShareText(snapshot);
    const backdrop = document.createElement('div');
    backdrop.className = 'arcade-modal-backdrop arcade-modal-backdrop--top';
    backdrop.setAttribute('data-testid', 'daily-share-modal');

    backdrop.innerHTML = `
      <div class="arcade-modal" role="dialog" aria-modal="true" aria-label="Seven Stones Share Card">
        <div class="modal-header">
          <span class="modal-title">LAGORI SHARE CARD</span>
          <button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" data-testid="close-share-btn">CLOSE</button>
        </div>
        <div class="modal-body">
          <div class="postmatch-stats-grid">
            <div class="stat-cell">
              <div class="stat-cell-label">WAVE</div>
              <div class="stat-cell-val">W${snapshot.bestWaveReached}</div>
            </div>
            <div class="stat-cell">
              <div class="stat-cell-label">SCORE</div>
              <div class="stat-cell-val">${snapshot.score}</div>
            </div>
            <div class="stat-cell">
              <div class="stat-cell-label">COINS</div>
              <div class="stat-cell-val">+${snapshot.coinsEarned}</div>
            </div>
          </div>

          <pre class="share-card-pre" data-testid="daily-share-text">${escapeHtml(shareText)}</pre>

          <div class="postmatch-actions">
            <button type="button" class="pixel-btn pixel-btn--green" data-testid="copy-share-btn">
              COPY SHARE CARD
            </button>
          </div>
        </div>
      </div>
    `;

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) {
        this.audio.playUiTap();
        this.closeShareModal();
      }
    });

    backdrop.querySelector('[data-testid="close-share-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.closeShareModal();
    });

    backdrop.querySelector('[data-testid="copy-share-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      void this.copyToClipboard(shareText);
    });

    this.root.appendChild(backdrop);
    this.shareBackdrop = backdrop;
  }

  private async copyToClipboard(text: string): Promise<void> {
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        copied = true;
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

    this.showToast(copied ? 'COPIED TO CLIPBOARD!' : 'SELECT TEXT ABOVE TO COPY');
  }

  private showToast(message: string): void {
    const existing = this.shareBackdrop?.querySelector('[data-testid="share-toast"]');
    existing?.remove();
    if (this.toastTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (!this.shareBackdrop) return;
    const toast = document.createElement('div');
    toast.className = 'arcade-toast';
    toast.setAttribute('data-testid', 'share-toast');
    toast.textContent = message;
    this.shareBackdrop.appendChild(toast);

    if (typeof window !== 'undefined') {
      this.toastTimer = window.setTimeout(() => {
        toast.remove();
        this.toastTimer = null;
      }, 1800);
    }
  }

  public closeShareModal(): void {
    if (this.toastTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.shareBackdrop) {
      this.shareBackdrop.remove();
      this.shareBackdrop = null;
    }
  }

  public hidePostMatch(): void {
    this.closeShareModal();
    if (this.modalBackdrop) {
      this.modalBackdrop.remove();
      this.modalBackdrop = null;
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.hidePostMatch();
    this.hudRoot.remove();
  }
}
