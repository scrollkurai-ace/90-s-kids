import type { IAudioEngine } from '../engine/types';
import { escapeHtml } from './ComicDialogue';
import { ensureModalSheetStyles, syncBodyScrollLock } from './MarbleLockerModal';

export interface DailyShareParams {
  shareText: string;
  streak: number;
  bestStreak: number;
  dateKey: string;
  shotsUsed: number;
  maxShots: number;
  mode?: 'daily' | 'endless';
}

export class DailyShareModal {
  private readonly root: HTMLElement;
  private readonly audio: IAudioEngine;
  private backdrop: HTMLDivElement | null = null;
  private toastTimer: number | null = null;
  private keyListener: ((ev: KeyboardEvent) => void) | null = null;

  constructor(root: HTMLElement, audio: IAudioEngine) {
    this.root = root;
    this.audio = audio;
  }

  public open(params: DailyShareParams, onClose?: () => void): void {
    this.close();
    ensureModalSheetStyles();

    const isEndless = params.mode === 'endless';
    const backdrop = document.createElement('div');
    backdrop.className = 'arcade-modal-backdrop arcade-modal-backdrop--top';
    backdrop.setAttribute('data-testid', 'daily-share-modal');
    backdrop.setAttribute('data-scroll-lock', 'true');

    const statCellsHtml = isEndless
      ? `
          <div class="stat-cell">
            <div class="stat-cell-label">MODE</div>
            <div class="stat-cell-val">ENDLESS</div>
          </div>
          <div class="stat-cell">
            <div class="stat-cell-label">STREAK</div>
            <div class="stat-cell-val">${params.streak} 🔥</div>
          </div>
          <div class="stat-cell">
            <div class="stat-cell-label">BEST</div>
            <div class="stat-cell-val">${params.bestStreak} 🏆</div>
          </div>
      `
      : `
          <div class="stat-cell">
            <div class="stat-cell-label">DATE</div>
            <div class="stat-cell-val">${escapeHtml(params.dateKey)}</div>
          </div>
          <div class="stat-cell">
            <div class="stat-cell-label">STREAK</div>
            <div class="stat-cell-val">${params.streak} 🔥</div>
          </div>
          <div class="stat-cell">
            <div class="stat-cell-label">SHOTS</div>
            <div class="stat-cell-val">${params.shotsUsed}/${params.maxShots}</div>
          </div>
      `;

    backdrop.innerHTML = `
      <div class="arcade-modal arcade-modal--sheet" role="dialog" aria-modal="true" aria-label="${isEndless ? 'Endless Gully Streak Share' : 'Daily Street Challenge Share'}">
        <div class="modal-header">
          <span class="modal-title">${isEndless ? 'ENDLESS STREAK SHARE' : 'DAILY CHALLENGE SHARE'}</span>
          <button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" data-testid="close-share-btn">CLOSE</button>
        </div>
        <div class="modal-body">
          <div class="postmatch-stats-grid">
            ${statCellsHtml}
          </div>

          <pre class="share-card-pre" data-testid="daily-share-text">${escapeHtml(params.shareText)}</pre>

          <div class="postmatch-actions">
            <button type="button" class="pixel-btn pixel-btn--green" data-testid="copy-share-btn">
              COPY SHARE CARD
            </button>
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:10px;color:var(--chalk-muted);">
              <span>BEST STREAK: ${params.bestStreak} ${isEndless ? 'BOARDS' : 'DAYS'}</span>
              <span>TAP TO COPY &amp; FLEX</span>
            </div>
          </div>
        </div>
      </div>
    `;

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) {
        this.audio.playUiTap();
        this.close();
        onClose?.();
      }
    });

    const closeBtn = backdrop.querySelector<HTMLButtonElement>('[data-testid="close-share-btn"]');
    closeBtn?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.close();
      onClose?.();
    });

    const copyBtn = backdrop.querySelector<HTMLButtonElement>('[data-testid="copy-share-btn"]');
    copyBtn?.addEventListener('click', () => {
      this.audio.playUiTap();
      void this.copyToClipboard(params.shareText);
    });

    this.keyListener = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this.audio.playUiTap();
        this.close();
        onClose?.();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.keyListener);
    }

    this.root.appendChild(backdrop);
    this.backdrop = backdrop;
    syncBodyScrollLock();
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
    const existing = this.backdrop?.querySelector('[data-testid="share-toast"]');
    existing?.remove();
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }

    if (!this.backdrop) return;
    const toast = document.createElement('div');
    toast.className = 'arcade-toast';
    toast.setAttribute('data-testid', 'share-toast');
    toast.textContent = message;
    this.backdrop.appendChild(toast);

    this.toastTimer = window.setTimeout(() => {
      toast.remove();
      this.toastTimer = null;
    }, 1800);
  }

  public close(): void {
    if (this.keyListener) {
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', this.keyListener);
      }
      this.keyListener = null;
    }
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.backdrop) {
      this.backdrop.remove();
      this.backdrop = null;
    }
    syncBodyScrollLock();
  }

  public destroy(): void {
    this.close();
  }
}
