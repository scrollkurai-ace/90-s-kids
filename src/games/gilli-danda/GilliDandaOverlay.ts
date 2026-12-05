import { analytics as defaultAnalytics, type AnalyticsRingBuffer } from '../../engine/analytics';
import { leaderboard, type LeaderboardEntry } from '../../engine/leaderboard';
import type { IAudioEngine, IStorageService } from '../../engine/types';
import { ensureTactileOverlayStyles } from '../../ui/HudOverlay';
import { buildGilliShareText } from './rules';
import type { GilliDandaState, GilliHudSnapshot } from './types';

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface GilliOverlayCallbacks {
  onBackToMap: () => void;
  onRestart: () => void;
  onToggleMute: () => void;
  onPlayAgain: () => void;
}

export interface IGilliDandaOverlay {
  updateHud(snapshot: GilliHudSnapshot, muted: boolean): void;
  showPostRun(state: GilliDandaState, prevBestDandas: number): void;
  hidePostRun(): void;
  destroy(): void;
}

export class GilliDandaOverlay implements IGilliDandaOverlay {
  private readonly parent: HTMLElement;
  private readonly callbacks: GilliOverlayCallbacks;
  private readonly audio: IAudioEngine;
  private readonly storage: IStorageService;
  private readonly analyticsBuf: AnalyticsRingBuffer;

  private readonly hudRoot: HTMLDivElement;
  private readonly scoreEl: HTMLDivElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly attemptEl: HTMLSpanElement;
  private readonly comboEl: HTMLSpanElement;
  private readonly bestEl: HTMLSpanElement;

  private postModalBackdrop: HTMLDivElement | null = null;
  private shareModalBackdrop: HTMLDivElement | null = null;
  private toastTimer: number | null = null;
  private lastScoreHtml = '';
  private lastAttemptText = '';
  private lastComboText = '';
  private lastComboClass = '';
  private lastBestText = '';
  private lastMuted: boolean | null = null;
  private destroyed = false;

  constructor(
    parent: HTMLElement,
    callbacks: GilliOverlayCallbacks,
    audio: IAudioEngine,
    storage: IStorageService,
    analyticsBuf: AnalyticsRingBuffer = defaultAnalytics,
  ) {
    this.parent = parent;
    this.callbacks = callbacks;
    this.audio = audio;
    this.storage = storage;
    this.analyticsBuf = analyticsBuf;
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
            <span class="hud-score-you">DANDAS 0</span>
          </div>
          <button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" data-testid="hud-restart-btn" aria-label="Restart Round" title="Restart">
            ↻
          </button>
          <button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" data-testid="hud-mute-btn" aria-label="Toggle Sound" aria-pressed="false">
            🔊
          </button>
        </div>
        <div class="hud-substrip">
          <span class="hud-pill hud-pill--turn-player" data-testid="hud-attempt">TRY 1/3</span>
          <span class="hud-pill" data-testid="hud-combo">COMBO x1</span>
          <span class="hud-pill" data-testid="hud-best">BEST 0D</span>
        </div>
      </div>
    `;

    this.scoreEl = this.hudRoot.querySelector<HTMLDivElement>(
      '[data-testid="hud-score"]',
    )!;
    this.muteBtn = this.hudRoot.querySelector<HTMLButtonElement>(
      '[data-testid="hud-mute-btn"]',
    )!;
    this.attemptEl = this.hudRoot.querySelector<HTMLSpanElement>(
      '[data-testid="hud-attempt"]',
    )!;
    this.comboEl = this.hudRoot.querySelector<HTMLSpanElement>(
      '[data-testid="hud-combo"]',
    )!;
    this.bestEl = this.hudRoot.querySelector<HTMLSpanElement>(
      '[data-testid="hud-best"]',
    )!;

    this.hudRoot
      .querySelector('[data-testid="hud-back-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onBackToMap();
      });
    this.hudRoot
      .querySelector('[data-testid="hud-restart-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onRestart();
      });
    this.muteBtn.addEventListener('click', () => {
      this.callbacks.onToggleMute();
    });

    this.parent.appendChild(this.hudRoot);
  }

  public updateHud(snapshot: GilliHudSnapshot, muted: boolean): void {
    if (this.destroyed) return;
    if (this.lastMuted !== muted) {
      this.lastMuted = muted;
      this.muteBtn.textContent = muted ? '🔇' : '🔊';
      this.muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    }

    const scoreHtml =
      snapshot.phase === 'flight' && snapshot.liveDandas > 0
        ? `<span class="hud-score-you">${snapshot.totalDandas}D</span>
           <span class="hud-score-sep">+</span>
           <span class="hud-daily-title">${snapshot.liveDandas * snapshot.currentMultiplier}D FLYING</span>`
        : `<span class="hud-score-you">DANDAS ${snapshot.totalDandas}</span>`;

    if (scoreHtml !== this.lastScoreHtml) {
      this.lastScoreHtml = scoreHtml;
      this.scoreEl.innerHTML = scoreHtml;
    }

    const attemptText =
      snapshot.phase === 'round-end'
        ? `DONE ${snapshot.maxAttempts}/${snapshot.maxAttempts}`
        : `TRY ${snapshot.attemptIndex}/${snapshot.maxAttempts}`;
    if (attemptText !== this.lastAttemptText) {
      this.lastAttemptText = attemptText;
      this.attemptEl.textContent = attemptText;
    }

    const comboText = `COMBO x${snapshot.currentMultiplier}`;
    if (comboText !== this.lastComboText) {
      this.lastComboText = comboText;
      this.comboEl.textContent = comboText;
    }

    const comboClass =
      snapshot.currentMultiplier >= 2 ? 'hud-pill hud-pill--combo' : 'hud-pill';
    if (comboClass !== this.lastComboClass) {
      this.lastComboClass = comboClass;
      this.comboEl.className = comboClass;
    }

    const bestText = `BEST ${snapshot.bestShotDandas}D`;
    if (bestText !== this.lastBestText) {
      this.lastBestText = bestText;
      this.bestEl.textContent = bestText;
    }
  }

  public showPostRun(state: GilliDandaState, prevBestDandas: number): void {
    this.hidePostRun();
    if (this.destroyed) return;

    const save = this.storage.load();
    const isNewRecord =
      state.totalDandas > 0 && state.totalDandas > prevBestDandas;
    const isWin = state.totalDandas > 0;

    const headline = isNewRecord
      ? 'NEW DANDA RECORD!'
      : isWin
        ? 'GULLY SLUGGER!'
        : 'CAUGHT & DROPPED!';
    const subline = `3 Attempts • Best Shot ${state.bestShotDandas}D • Max x${state.bestCombo}`;

    const coinsChip =
      state.coinsEarned > 0
        ? `<span class="reward-chip" data-testid="postmatch-coins">+${state.coinsEarned} COINS 🪙</span>`
        : `<span class="reward-chip" data-testid="postmatch-coins">🪙 ${save.coins} COINS</span>`;

    const attemptSummaryRow = state.attempts
      .map((att) => {
        const val =
          att.outcome === 'caught-out'
            ? 'OUT'
            : att.outcome === 'dropped' || att.outcome === 'whiff'
              ? '0D'
              : `${att.shotDandas}D`;
        return `
          <div class="stat-cell">
            <div class="stat-cell-label">TRY ${att.attemptNumber}</div>
            <div class="stat-cell-val">${escapeHtml(val)}</div>
          </div>
        `;
      })
      .join('');

    const backdrop = document.createElement('div');
    backdrop.className = 'arcade-modal-backdrop';
    backdrop.setAttribute('data-testid', 'postmatch-modal');

    backdrop.innerHTML = `
      <div class="arcade-modal" role="dialog" aria-modal="true" aria-label="Gilli Danda Result">
        <div class="modal-header">
          <span class="modal-title">GILLI DANDA RESULT</span>
          <span style="font-size:10px;font-weight:900;color:#facc15;letter-spacing:0.06em;">3 TRIES</span>
        </div>
        <div class="modal-body">
          <div class="postmatch-banner ${isWin ? 'postmatch-banner--win' : 'postmatch-banner--lose'}">
            <div class="postmatch-headline" data-testid="postmatch-headline">${escapeHtml(headline)}</div>
            <div class="postmatch-sub">${escapeHtml(subline)}</div>
          </div>

          <div class="postmatch-rewards">
            ${coinsChip}
            <span class="reward-chip">🏆 BEST ${save.gilliBestDandas}D</span>
          </div>

          <div class="postmatch-stats-grid">
            <div class="stat-cell">
              <div class="stat-cell-label">TOTAL</div>
              <div class="stat-cell-val">${state.totalDandas}D</div>
            </div>
            <div class="stat-cell">
              <div class="stat-cell-label">BEST SHOT</div>
              <div class="stat-cell-val">${state.bestShotDandas}D</div>
            </div>
            <div class="stat-cell">
              <div class="stat-cell-label">MAX COMBO</div>
              <div class="stat-cell-val">x${state.bestCombo}</div>
            </div>
          </div>

          <div class="postmatch-stats-grid">
            ${attemptSummaryRow}
          </div>

          <div class="leaderboard-panel" data-testid="leaderboard-panel">
            <div class="lb-head">
              <span>GILLI DANDA LEADERBOARD</span>
              <span class="lb-your-score">SCORE: ${state.totalDandas}</span>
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
              SHARE DISTANCE 📤
            </button>
            <div class="postmatch-actions-row">
              <button type="button" class="pixel-btn pixel-btn--amber" data-testid="postmatch-rematch-btn">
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

    backdrop
      .querySelector('[data-testid="postmatch-share-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.openShareModal(state);
      });

    backdrop
      .querySelector('[data-testid="postmatch-rematch-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.analyticsBuf.trackEvent('rematch_clicked', {
          mode: 'gilli-danda',
          rivalId: null,
          gameId: 'gilli-danda',
        });
        this.callbacks.onPlayAgain();
      });

    backdrop
      .querySelector('[data-testid="postmatch-map-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.callbacks.onBackToMap();
      });

    this.parent.appendChild(backdrop);
    this.postModalBackdrop = backdrop;

    const lbListEl = backdrop.querySelector<HTMLDivElement>(
      '[data-testid="lb-list"]',
    );
    const nickInput = backdrop.querySelector<HTMLInputElement>(
      '[data-testid="lb-nickname-input"]',
    );
    const submitBtn = backdrop.querySelector<HTMLButtonElement>(
      '[data-testid="lb-submit-btn"]',
    );

    const renderEntries = (entries: LeaderboardEntry[]): void => {
      if (!lbListEl || !this.postModalBackdrop || this.destroyed) return;
      lbListEl.innerHTML = entries
        .map(
          (entry, idx) => `
          <div class="lb-row ${entry.isPlayer ? 'lb-row--player' : ''}">
            <span class="lb-rank">#${idx + 1}</span>
            <span class="lb-nick">${escapeHtml(entry.nickname)}</span>
            <span class="lb-val">${entry.score}D</span>
          </div>
        `,
        )
        .join('');
    };

    void leaderboard
      .getTopScores('gilli-danda', undefined, 5)
      .then(renderEntries);

    submitBtn?.addEventListener('click', () => {
      this.audio.playUiTap();
      const rawNick = nickInput?.value ?? save.nickname;
      const updatedSave = this.storage.setNickname(rawNick);
      if (nickInput) nickInput.value = updatedSave.nickname;
      submitBtn.disabled = true;
      submitBtn.textContent = 'POSTED ✓';
      void leaderboard
        .submitScore('gilli-danda', {
          nickname: updatedSave.nickname,
          score: state.totalDandas,
        })
        .then(renderEntries);
    });
  }

  private openShareModal(state: GilliDandaState): void {
    this.closeShareModal();
    if (this.destroyed) return;

    const shareText = buildGilliShareText(state);
    const backdrop = document.createElement('div');
    backdrop.className = 'arcade-modal-backdrop arcade-modal-backdrop--top';
    backdrop.setAttribute('data-testid', 'daily-share-modal');

    backdrop.innerHTML = `
      <div class="arcade-modal" role="dialog" aria-modal="true" aria-label="Gilli Danda Distance Share">
        <div class="modal-header">
          <span class="modal-title">GILLI DANDA SHARE</span>
          <button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" data-testid="close-share-btn">CLOSE</button>
        </div>
        <div class="modal-body">
          <div class="postmatch-stats-grid">
            <div class="stat-cell">
              <div class="stat-cell-label">TOTAL</div>
              <div class="stat-cell-val">${state.totalDandas}D</div>
            </div>
            <div class="stat-cell">
              <div class="stat-cell-label">BEST SHOT</div>
              <div class="stat-cell-val">${state.bestShotDandas}D</div>
            </div>
            <div class="stat-cell">
              <div class="stat-cell-label">COMBO</div>
              <div class="stat-cell-val">x${state.bestCombo}</div>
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

    backdrop
      .querySelector('[data-testid="close-share-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.closeShareModal();
      });

    backdrop
      .querySelector('[data-testid="copy-share-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        void this.copyToClipboard(shareText);
      });

    this.parent.appendChild(backdrop);
    this.shareModalBackdrop = backdrop;
  }

  private async copyToClipboard(text: string): Promise<void> {
    let copied = false;
    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === 'function'
      ) {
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

    this.showShareToast(
      copied ? 'COPIED TO CLIPBOARD!' : 'SELECT TEXT ABOVE TO COPY',
    );
  }

  private showShareToast(message: string): void {
    const existing = this.shareModalBackdrop?.querySelector(
      '[data-testid="share-toast"]',
    );
    existing?.remove();
    if (this.toastTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }

    if (!this.shareModalBackdrop || typeof document === 'undefined') return;
    const toast = document.createElement('div');
    toast.className = 'arcade-toast';
    toast.setAttribute('data-testid', 'share-toast');
    toast.textContent = message;
    this.shareModalBackdrop.appendChild(toast);

    if (typeof window !== 'undefined') {
      this.toastTimer = window.setTimeout(() => {
        if (!this.destroyed) {
          toast.remove();
        }
        this.toastTimer = null;
      }, 1800);
    }
  }

  private closeShareModal(): void {
    if (this.toastTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.shareModalBackdrop) {
      this.shareModalBackdrop.remove();
      this.shareModalBackdrop = null;
    }
  }

  public hidePostRun(): void {
    this.closeShareModal();
    if (this.postModalBackdrop) {
      this.postModalBackdrop.remove();
      this.postModalBackdrop = null;
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.hidePostRun();
    this.hudRoot.remove();
  }
}
