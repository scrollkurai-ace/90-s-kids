import { analytics, type AnalyticsRingBuffer } from '../../engine/analytics';
import { leaderboard, type LeaderboardEntry } from '../../engine/leaderboard';
import type { IAudioEngine, IStorageService } from '../../engine/types';
import { ensureTactileOverlayStyles } from '../../ui/HudOverlay';
import { buildBambaramShareText } from './rules';
import type { BambaramSnapshot } from './types';

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface BambaramOverlayCallbacks {
  onBackToMap: () => void;
  onRestart: () => void;
  onToggleMute: () => void;
}

export interface IBambaramOverlays {
  updateHud(snapshot: BambaramSnapshot, muted: boolean): void;
  showEndOfRun(snapshot: BambaramSnapshot, bestKO: number, bestWave: number): void;
  hideEndOfRun(): void;
  destroy(): void;
}

export type BambaramOverlayFactory = (
  parent: HTMLElement,
  callbacks: BambaramOverlayCallbacks,
  audio: IAudioEngine,
  storage: IStorageService,
  analyticsBuf: AnalyticsRingBuffer,
) => IBambaramOverlays;

export class BambaramOverlays implements IBambaramOverlays {
  private readonly parent: HTMLElement;
  private readonly callbacks: BambaramOverlayCallbacks;
  private readonly audio: IAudioEngine;
  private readonly storage: IStorageService;
  private readonly analyticsBuf: AnalyticsRingBuffer;

  private readonly hudRoot: HTMLDivElement;
  private readonly scoreEl: HTMLDivElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly waveEl: HTMLSpanElement;
  private readonly rpmEl: HTMLSpanElement;
  private readonly kosEl: HTMLSpanElement;

  private postMatchBackdrop: HTMLDivElement | null = null;
  private shareBackdrop: HTMLDivElement | null = null;
  private toastTimer: number | null = null;
  private destroyed = false;

  constructor(
    parent: HTMLElement,
    callbacks: BambaramOverlayCallbacks,
    audio: IAudioEngine,
    storage: IStorageService,
    analyticsBuf: AnalyticsRingBuffer = analytics,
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
            <span class="hud-score-you">BAMBARAM</span>
            <span class="hud-score-sep">•</span>
            <span class="hud-score-rival">0 KO</span>
          </div>
          <button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" data-testid="hud-restart-btn" aria-label="Restart Bambaram" title="Restart">
            ↻
          </button>
          <button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" data-testid="hud-mute-btn" aria-label="Toggle Sound">
            🔊
          </button>
        </div>
        <div class="hud-substrip">
          <span class="hud-pill hud-pill--turn-player" data-testid="hud-wave">WAVE 1</span>
          <span class="hud-pill" data-testid="hud-rpm">RPM 0%</span>
          <span class="hud-pill" data-testid="hud-kos">KO 0</span>
        </div>
      </div>
    `;

    this.scoreEl = this.hudRoot.querySelector<HTMLDivElement>('[data-testid="hud-score"]')!;
    this.muteBtn = this.hudRoot.querySelector<HTMLButtonElement>('[data-testid="hud-mute-btn"]')!;
    this.waveEl = this.hudRoot.querySelector<HTMLSpanElement>('[data-testid="hud-wave"]')!;
    this.rpmEl = this.hudRoot.querySelector<HTMLSpanElement>('[data-testid="hud-rpm"]')!;
    this.kosEl = this.hudRoot.querySelector<HTMLSpanElement>('[data-testid="hud-kos"]')!;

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

    this.parent.appendChild(this.hudRoot);
  }

  public updateHud(snapshot: BambaramSnapshot, muted: boolean): void {
    if (this.destroyed) return;
    this.muteBtn.textContent = muted ? '🔇' : '🔊';
    this.muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');

    this.scoreEl.innerHTML = `
      <span class="hud-score-you">KO ${snapshot.koCount}</span>
      <span class="hud-score-sep">•</span>
      <span style="color:#facc15;">🪙 ${snapshot.coinsEarned}</span>
    `;

    this.waveEl.textContent = `WAVE ${snapshot.wave}`;
    this.kosEl.textContent =
      snapshot.phase === 'whip-launch'
        ? `${snapshot.rivalsRemaining} TOPS`
        : `KO ${snapshot.koCount} • ${snapshot.rivalsRemaining} LEFT`;

    const rpm = snapshot.playerRpm;
    const barColor = snapshot.isTurbo
      ? '#facc15'
      : snapshot.isWobbling
        ? '#f87171'
        : '#4ade80';
    const rpmTag =
      snapshot.phase === 'whip-launch'
        ? 'CORD READY'
        : snapshot.isTurbo
          ? `TURBO ${rpm}%`
          : snapshot.isWobbling
            ? `WOBBLE ${rpm}%`
            : `RPM ${rpm}%`;

    this.rpmEl.style.borderColor = snapshot.isWobbling
      ? '#f87171'
      : snapshot.isTurbo
        ? '#facc15'
        : 'rgba(217, 119, 6, 0.62)';
    this.rpmEl.innerHTML = `
      <span>${rpmTag}</span>
      <span style="display:inline-block;width:30px;height:6px;background:#121214;border:1px solid #d97706;border-radius:3px;overflow:hidden;">
        <span style="display:block;height:100%;width:${rpm}%;background:${barColor};transition:width 80ms linear,background-color 120ms ease;"></span>
      </span>
    `;
  }

  public showEndOfRun(
    snapshot: BambaramSnapshot,
    bestKO: number,
    bestWave: number,
  ): void {
    this.hideEndOfRun();
    if (this.destroyed) return;

    const save = this.storage.load();
    const isRecord = snapshot.koCount > 0 && snapshot.koCount >= bestKO;
    const isSpinOut = snapshot.lossReason === 'spin-out';
    const headline = isRecord
      ? 'NEW ARENA RECORD!'
      : isSpinOut
        ? 'SPIN OUT!'
        : 'RING OUT!';
    const subline = isSpinOut
      ? 'Your Bambaram lost spin in the chalk ring!'
      : 'Knocked out of the chalk arena!';

    const bannerCls = snapshot.wave > 1 || snapshot.koCount >= 2
      ? 'postmatch-banner--win'
      : 'postmatch-banner--lose';

    const coinsChip =
      snapshot.coinsEarned > 0
        ? `<span class="reward-chip" data-testid="postmatch-coins">+${snapshot.coinsEarned} COINS 🪙</span>`
        : `<span class="reward-chip" data-testid="postmatch-coins">🪙 ${save.coins} COINS</span>`;

    const shareText = buildBambaramShareText({
      wave: snapshot.wave,
      koCount: snapshot.koCount,
      bestKO,
      coinsEarned: snapshot.coinsEarned,
      lossReason: snapshot.lossReason,
    });

    const backdrop = document.createElement('div');
    backdrop.className = 'arcade-modal-backdrop';
    backdrop.setAttribute('data-testid', 'postmatch-modal');

    backdrop.innerHTML = `
      <div class="arcade-modal" role="dialog" aria-modal="true" aria-label="Bambaram Run Result">
        <div class="modal-header">
          <span class="modal-title">BAMBARAM ARENA</span>
          <span style="font-size:10px;font-weight:900;color:#facc15;letter-spacing:0.06em;">
            BEST W${bestWave} • ${bestKO} KO
          </span>
        </div>
        <div class="modal-body">
          <div class="postmatch-banner ${bannerCls}">
            <div class="postmatch-headline" data-testid="postmatch-headline">${escapeHtml(headline)}</div>
            <div class="postmatch-sub">${escapeHtml(subline)}</div>
          </div>

          <div class="postmatch-rewards">
            ${coinsChip}
          </div>

          <div class="postmatch-stats-grid">
            <div class="stat-cell">
              <div class="stat-cell-label">WAVE</div>
              <div class="stat-cell-val">${snapshot.wave}</div>
            </div>
            <div class="stat-cell">
              <div class="stat-cell-label">KOs</div>
              <div class="stat-cell-val">${snapshot.koCount}</div>
            </div>
            <div class="stat-cell">
              <div class="stat-cell-label">BEST KOs</div>
              <div class="stat-cell-val">${bestKO}</div>
            </div>
          </div>

          <div class="leaderboard-panel" data-testid="leaderboard-panel">
            <div class="lb-head">
              <span>BAMBARAM LEADERBOARD</span>
              <span class="lb-your-score">KOs: ${snapshot.koCount}</span>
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

    backdrop.querySelector('[data-testid="postmatch-share-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.openShareModal(snapshot, bestKO, shareText);
    });

    backdrop.querySelector('[data-testid="postmatch-rematch-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.analyticsBuf.trackEvent('rematch_clicked', {
        mode: 'bambaram',
        rivalId: null,
        gameId: 'bambaram',
      });
      this.callbacks.onRestart();
    });

    backdrop.querySelector('[data-testid="postmatch-map-btn"]')?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.callbacks.onBackToMap();
    });

    this.parent.appendChild(backdrop);
    this.postMatchBackdrop = backdrop;

    const lbListEl = backdrop.querySelector<HTMLDivElement>('[data-testid="lb-list"]');
    const nickInput = backdrop.querySelector<HTMLInputElement>('[data-testid="lb-nickname-input"]');
    const submitBtn = backdrop.querySelector<HTMLButtonElement>('[data-testid="lb-submit-btn"]');

    const renderEntries = (entries: LeaderboardEntry[]): void => {
      if (!lbListEl || !this.postMatchBackdrop || this.destroyed) return;
      lbListEl.innerHTML = entries
        .map(
          (entry, idx) => `
          <div class="lb-row ${entry.isPlayer ? 'lb-row--player' : ''}">
            <span class="lb-rank">#${idx + 1}</span>
            <span class="lb-nick">${escapeHtml(entry.nickname)}</span>
            <span class="lb-val">${entry.score} KO</span>
          </div>
        `,
        )
        .join('');
    };

    void leaderboard.getTopScores('bambaram', undefined, 5).then(renderEntries);

    submitBtn?.addEventListener('click', () => {
      this.audio.playUiTap();
      const rawNick = nickInput?.value ?? save.nickname;
      const updatedSave = this.storage.setNickname(rawNick);
      if (nickInput) nickInput.value = updatedSave.nickname;
      submitBtn.disabled = true;
      submitBtn.textContent = 'POSTED ✓';
      void leaderboard
        .submitScore('bambaram', {
          nickname: updatedSave.nickname,
          score: snapshot.koCount,
        })
        .then(renderEntries);
    });
  }

  private openShareModal(
    snapshot: BambaramSnapshot,
    bestKO: number,
    shareText: string,
  ): void {
    this.closeShareModal();
    if (this.destroyed) return;

    const backdrop = document.createElement('div');
    backdrop.className = 'arcade-modal-backdrop arcade-modal-backdrop--top';
    backdrop.setAttribute('data-testid', 'daily-share-modal');

    backdrop.innerHTML = `
      <div class="arcade-modal" role="dialog" aria-modal="true" aria-label="Bambaram Arena Share">
        <div class="modal-header">
          <span class="modal-title">BAMBARAM SHARE</span>
          <button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" data-testid="close-share-btn">CLOSE</button>
        </div>
        <div class="modal-body">
          <div class="postmatch-stats-grid">
            <div class="stat-cell">
              <div class="stat-cell-label">WAVE</div>
              <div class="stat-cell-val">${snapshot.wave}</div>
            </div>
            <div class="stat-cell">
              <div class="stat-cell-label">KOs</div>
              <div class="stat-cell-val">${snapshot.koCount}</div>
            </div>
            <div class="stat-cell">
              <div class="stat-cell-label">COINS</div>
              <div class="stat-cell-val">+${snapshot.coinsEarned} 🪙</div>
            </div>
          </div>

          <pre class="share-card-pre" data-testid="daily-share-text">${escapeHtml(shareText)}</pre>

          <div class="postmatch-actions">
            <button type="button" class="pixel-btn pixel-btn--green" data-testid="copy-share-btn">
              COPY SHARE CARD
            </button>
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:10px;color:var(--chalk-muted);">
              <span>BEST RECORD: ${bestKO} KOs</span>
              <span>TAP TO COPY &amp; FLEX</span>
            </div>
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

    this.parent.appendChild(backdrop);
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

    if (!copied) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', 'true');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand('copy');
        textarea.remove();
      } catch {
        copied = false;
      }
    }

    this.showToast(copied ? 'COPIED TO CLIPBOARD!' : 'SELECT TEXT ABOVE TO COPY');
  }

  private showToast(message: string): void {
    this.shareBackdrop?.querySelector('[data-testid="share-toast"]')?.remove();
    if (
      this.toastTimer !== null &&
      typeof window !== 'undefined' &&
      typeof window.clearTimeout === 'function'
    ) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (!this.shareBackdrop || typeof document === 'undefined') return;
    const toast = document.createElement('div');
    toast.className = 'arcade-toast';
    toast.setAttribute('data-testid', 'share-toast');
    toast.textContent = message;
    this.shareBackdrop.appendChild(toast);
    if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
      this.toastTimer = window.setTimeout(() => {
        toast.remove();
        this.toastTimer = null;
      }, 1800);
    }
  }

  private closeShareModal(): void {
    if (
      this.toastTimer !== null &&
      typeof window !== 'undefined' &&
      typeof window.clearTimeout === 'function'
    ) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.shareBackdrop) {
      this.shareBackdrop.remove();
      this.shareBackdrop = null;
    }
  }

  public hideEndOfRun(): void {
    this.closeShareModal();
    if (this.postMatchBackdrop) {
      this.postMatchBackdrop.remove();
      this.postMatchBackdrop = null;
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.hideEndOfRun();
    this.hudRoot.remove();
  }
}

export const createBambaramOverlays: BambaramOverlayFactory = (
  parent,
  callbacks,
  audio,
  storage,
  analyticsBuf,
) => new BambaramOverlays(parent, callbacks, audio, storage, analyticsBuf);
