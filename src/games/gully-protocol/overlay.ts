import type { IAudioEngine } from '../../engine/types';
import { buildProtocolShareText, formatProtocolTime } from './rules';
import { CLEAR_COINS_REWARD, type ProtocolHudSnapshot, type StageNumber } from './types';

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export interface GullyProtocolOverlayCallbacks {
  onSkipIntro: () => void;
  onJump: () => void;
  onSmash: () => void;
  onRetryStage: () => void;
  onPlayAgain: () => void;
  onExitHome: () => void;
}

export interface ReportCardPayload {
  timeMs: number;
  score: number;
  scrollBotsSmashed: number;
  iceSticksGrabbed: number;
  coinsAwarded: number;
}

export interface IGullyProtocolOverlay {
  getCanvasMount(): HTMLElement;
  updateLayoutMode(portrait: boolean): void;
  updateHud(snapshot: ProtocolHudSnapshot): void;
  showIntroCard(): void;
  hideIntroCard(): void;
  showGameOver(stage: StageNumber, score: number): void;
  hideGameOver(): void;
  showReportCard(payload: ReportCardPayload): void;
  hideReportCard(): void;
  destroy(): void;
}

function renderIntroIllustrationSvg(): string {
  return `<svg width="82" height="60" viewBox="0 0 82 60" aria-hidden="true" style="flex-shrink:0;">
    <rect width="82" height="60" rx="5" fill="#141216" stroke="#d97706" stroke-width="1.5"/>
    <polygon points="0,34 18,22 36,34" fill="#7c2d12"/>
    <rect x="3" y="34" width="30" height="12" fill="#431a16"/>
    <circle cx="70" cy="14" r="14" fill="rgba(250,204,21,0.16)"/>
    <circle cx="70" cy="14" r="2.5" fill="#fef08a"/>
    <rect x="0" y="46" width="82" height="14" fill="#27272a"/>
    <rect x="13" y="17" width="12" height="10" fill="#b45309"/>
    <rect x="12" y="15" width="14" height="4" fill="#121214"/>
    <rect x="12" y="19" width="14" height="3" fill="#ef4444"/>
    <rect x="7" y="19" width="5" height="2" fill="#ef4444"/>
    <rect x="11" y="27" width="15" height="10" fill="#facc15"/>
    <rect x="11" y="31" width="15" height="3" fill="#ea580c"/>
    <rect x="12" y="37" width="13" height="6" fill="#1e293b"/>
    <rect x="23" y="26" width="17" height="4" fill="#d97706"/>
    <rect x="36" y="26" width="3" height="4" fill="#ef4444"/>
    <rect x="52" y="19" width="21" height="19" fill="#27272a" stroke="#f87171" stroke-width="1.5"/>
    <rect x="55" y="22" width="15" height="10" fill="#09090b"/>
    <rect x="57" y="25" width="3" height="3" fill="#f87171"/>
    <rect x="63" y="25" width="3" height="3" fill="#f87171"/>
    <rect x="61" y="12" width="2" height="7" fill="#a1a1aa"/>
    <rect x="59" y="9" width="6" height="4" fill="#facc15"/>
  </svg>`;
}

export class GullyProtocolOverlay implements IGullyProtocolOverlay {
  private readonly root: HTMLElement;
  private readonly callbacks: GullyProtocolOverlayCallbacks;
  private readonly audio: IAudioEngine;

  private readonly stageArea: HTMLElement;
  private readonly canvasWrap: HTMLElement;
  private readonly stageEl: HTMLElement | null;
  private readonly heartsEl: HTMLElement | null;
  private readonly scoreEl: HTMLElement | null;
  private readonly timerEl: HTMLElement | null;
  private readonly jumpBtn: HTMLButtonElement | null;
  private readonly smashBtn: HTMLButtonElement | null;

  private introCardEl: HTMLElement | null = null;
  private gameOverEl: HTMLElement | null = null;
  private reportCardEl: HTMLElement | null = null;
  private toastTimer: number | null = null;
  private lastHudStage = '';
  private lastHudHearts = '';
  private lastHudScore = '';
  private lastHudTimer = '';
  private suppressJumpClickUntil = 0;
  private suppressSmashClickUntil = 0;
  private destroyed = false;

  constructor(
    root: HTMLElement,
    callbacks: GullyProtocolOverlayCallbacks,
    audio: IAudioEngine,
  ) {
    this.root = root;
    this.callbacks = callbacks;
    this.audio = audio;

    this.root.innerHTML = `
      <div class="gp-hud-bar">
        <div class="gp-hud-group">
          <span class="gp-hud-pill gp-hud-pill--stage" data-testid="gp-hud-stage">EP 1 · 4:30 PM</span>
          <span class="gp-hud-pill gp-hud-pill--hearts" data-testid="gp-hud-hearts" aria-label="3 of 3 hearts">♥♥♥</span>
        </div>
        <div class="gp-hud-group">
          <span class="gp-hud-pill gp-hud-pill--score" data-testid="gp-hud-score">SCORE 0</span>
          <span class="gp-hud-pill gp-hud-pill--timer" data-testid="gp-hud-timer">00:00.0</span>
        </div>
      </div>
      <div class="gp-stage-area">
        <div class="gp-canvas-wrap"></div>
      </div>
      <div class="gp-controls-bar">
        <button type="button" class="gp-thumb-btn gp-thumb-btn--jump" data-testid="gp-btn-jump" aria-label="Jump">
          <span>JUMP</span>
          <span class="gp-thumb-sub">▲ / SPACE</span>
        </button>
        <button type="button" class="gp-thumb-btn gp-thumb-btn--smash" data-testid="gp-btn-smash" aria-label="Danda Stick Smash">
          <span>SMASH</span>
          <span class="gp-thumb-sub">DANDA / X</span>
        </button>
      </div>
    `;

    this.stageArea =
      this.root.querySelector?.<HTMLElement>('.gp-stage-area') ?? this.root;
    this.canvasWrap =
      this.root.querySelector?.<HTMLElement>('.gp-canvas-wrap') ?? this.stageArea;
    this.stageEl =
      this.root.querySelector?.<HTMLElement>('[data-testid="gp-hud-stage"]') ??
      null;
    this.heartsEl =
      this.root.querySelector?.<HTMLElement>('[data-testid="gp-hud-hearts"]') ??
      null;
    this.scoreEl =
      this.root.querySelector?.<HTMLElement>('[data-testid="gp-hud-score"]') ??
      null;
    this.timerEl =
      this.root.querySelector?.<HTMLElement>('[data-testid="gp-hud-timer"]') ??
      null;
    this.jumpBtn =
      this.root.querySelector?.<HTMLButtonElement>('[data-testid="gp-btn-jump"]') ??
      null;
    this.smashBtn =
      this.root.querySelector?.<HTMLButtonElement>('[data-testid="gp-btn-smash"]') ??
      null;

    if (this.jumpBtn) {
      if (this.jumpBtn.style) {
        this.jumpBtn.style.touchAction = 'none';
      }
      const releaseJumpPressed = (): void => {
        this.jumpBtn?.classList?.toggle?.('gp-thumb-btn--pressed', false);
      };
      this.jumpBtn.addEventListener('pointerdown', (e) => {
        if (this.destroyed) return;
        e.preventDefault?.();
        e.stopPropagation?.();
        this.jumpBtn?.classList?.toggle?.('gp-thumb-btn--pressed', true);
        this.suppressJumpClickUntil = Date.now() + 400;
        this.callbacks.onJump();
      });
      this.jumpBtn.addEventListener('pointerup', releaseJumpPressed);
      this.jumpBtn.addEventListener('pointercancel', releaseJumpPressed);
      this.jumpBtn.addEventListener('pointerleave', releaseJumpPressed);
      this.jumpBtn.addEventListener('click', (e) => {
        if (this.destroyed) return;
        e.stopPropagation?.();
        if (Date.now() <= this.suppressJumpClickUntil) return;
        this.callbacks.onJump();
      });
    }

    if (this.smashBtn) {
      if (this.smashBtn.style) {
        this.smashBtn.style.touchAction = 'none';
      }
      const releaseSmashPressed = (): void => {
        this.smashBtn?.classList?.toggle?.('gp-thumb-btn--pressed', false);
      };
      this.smashBtn.addEventListener('pointerdown', (e) => {
        if (this.destroyed) return;
        e.preventDefault?.();
        e.stopPropagation?.();
        this.smashBtn?.classList?.toggle?.('gp-thumb-btn--pressed', true);
        this.suppressSmashClickUntil = Date.now() + 400;
        this.callbacks.onSmash();
      });
      this.smashBtn.addEventListener('pointerup', releaseSmashPressed);
      this.smashBtn.addEventListener('pointercancel', releaseSmashPressed);
      this.smashBtn.addEventListener('pointerleave', releaseSmashPressed);
      this.smashBtn.addEventListener('click', (e) => {
        if (this.destroyed) return;
        e.stopPropagation?.();
        if (Date.now() <= this.suppressSmashClickUntil) return;
        this.callbacks.onSmash();
      });
    }
  }

  public getCanvasMount(): HTMLElement {
    return this.canvasWrap;
  }

  public updateLayoutMode(portrait: boolean): void {
    if (this.destroyed || !this.root.classList) return;
    this.root.classList.toggle('gp-layout--portrait', portrait);
    this.root.classList.toggle('gp-layout--landscape', !portrait);
  }

  public updateHud(snapshot: ProtocolHudSnapshot): void {
    if (this.destroyed) return;

    const stageText = snapshot.bossActive
      ? `EP ${snapshot.stage} · BOSS ${snapshot.bossHits}/${snapshot.bossMaxHits}`
      : `EP ${snapshot.stage} · ${snapshot.timeLabel}`;
    if (stageText !== this.lastHudStage && this.stageEl) {
      this.lastHudStage = stageText;
      this.stageEl.textContent = stageText;
    }

    const fullHearts = '♥'.repeat(Math.max(0, snapshot.hearts));
    const emptyHearts = '♡'.repeat(
      Math.max(0, snapshot.maxHearts - snapshot.hearts),
    );
    const heartsText = `${fullHearts}${emptyHearts}`;
    if (heartsText !== this.lastHudHearts && this.heartsEl) {
      this.lastHudHearts = heartsText;
      this.heartsEl.textContent = heartsText;
      this.heartsEl.setAttribute(
        'aria-label',
        `${snapshot.hearts} of ${snapshot.maxHearts} hearts`,
      );
    }

    const scoreText =
      snapshot.sugarRushTimer > 0
        ? `SCORE ${snapshot.score} · RUSH ${snapshot.sugarRushTimer.toFixed(1)}s`
        : `SCORE ${snapshot.score}`;
    if (scoreText !== this.lastHudScore && this.scoreEl) {
      this.lastHudScore = scoreText;
      this.scoreEl.textContent = scoreText;
    }

    const timerText = formatProtocolTime(snapshot.runTimeMs);
    if (timerText !== this.lastHudTimer && this.timerEl) {
      this.lastHudTimer = timerText;
      this.timerEl.textContent = timerText;
    }
  }

  public showIntroCard(): void {
    this.hideIntroCard();
    if (this.destroyed || typeof document === 'undefined') return;

    const backdrop = document.createElement('div');
    backdrop.className = 'gp-modal-backdrop';
    backdrop.setAttribute('data-testid', 'gp-intro-card');
    backdrop.innerHTML = `
      <div class="gp-card" role="dialog" aria-modal="true" aria-label="Gully Protocol 1998 Intro">
        <div class="gp-card-kicker">
          <span>GULLY PROTOCOL: 1998</span>
          <span>3-STAGE STORY</span>
        </div>
        <h2 class="gp-card-title">Every Game Needs a Hero</h2>
        <div class="gp-comic-panel">
          ${renderIntroIllustrationSvg()}
          <p class="gp-comic-copy">
            1998, 5:30 PM. Rogue Scroll Bots are erasing Summer Vacation. Take back the street before the 6:30 PM streetlights flicker on!
          </p>
        </div>
        <button type="button" class="gp-btn gp-btn--gold" data-testid="gp-intro-skip">
          START RUN ▶
        </button>
        <div class="gp-skip-hint">TAP / CLICK / SPACE TO SKIP</div>
      </div>
    `;

    backdrop.addEventListener('click', (e) => {
      e.stopPropagation?.();
      this.audio.playUiTap();
      this.callbacks.onSkipIntro();
    });
    backdrop
      .querySelector('[data-testid="gp-intro-skip"]')
      ?.addEventListener('click', (e) => {
        e.stopPropagation?.();
        this.audio.playUiTap();
        this.callbacks.onSkipIntro();
      });

    this.root.appendChild(backdrop);
    this.introCardEl = backdrop;
  }

  public hideIntroCard(): void {
    if (this.introCardEl) {
      this.introCardEl.remove?.();
      this.introCardEl = null;
    }
  }

  public showGameOver(stage: StageNumber, score: number): void {
    this.hideGameOver();
    if (this.destroyed || typeof document === 'undefined') return;

    const backdrop = document.createElement('div');
    backdrop.className = 'gp-modal-backdrop';
    backdrop.setAttribute('data-testid', 'gp-gameover-modal');
    backdrop.innerHTML = `
      <div class="gp-card gp-card--danger" role="dialog" aria-modal="true" aria-label="Stage Failed">
        <div class="gp-card-kicker">
          <span>STAGE ${stage} · SIGNAL LOST</span>
          <span>0/3 HEARTS</span>
        </div>
        <h2 class="gp-card-title">CAUGHT BY SCROLL BOTS!</h2>
        <div class="gp-stat-cell">
          <div class="gp-stat-label">RUN SCORE</div>
          <div class="gp-stat-val">${Math.max(0, Math.round(score))}</div>
        </div>
        <div class="gp-actions-row">
          <button type="button" class="gp-btn gp-btn--gold" data-testid="gp-retry-btn">
            RETRY STAGE
          </button>
          <button type="button" class="gp-btn gp-btn--dark" data-testid="gp-home-btn">
            HOME
          </button>
        </div>
      </div>
    `;

    backdrop
      .querySelector('[data-testid="gp-retry-btn"]')
      ?.addEventListener('click', (e) => {
        e.stopPropagation?.();
        this.audio.playUiTap();
        this.callbacks.onRetryStage();
      });
    backdrop
      .querySelector('[data-testid="gp-home-btn"]')
      ?.addEventListener('click', (e) => {
        e.stopPropagation?.();
        this.audio.playUiTap();
        this.callbacks.onExitHome();
      });

    this.root.appendChild(backdrop);
    this.gameOverEl = backdrop;
  }

  public hideGameOver(): void {
    if (this.gameOverEl) {
      this.gameOverEl.remove?.();
      this.gameOverEl = null;
    }
  }

  public showReportCard(payload: ReportCardPayload): void {
    this.hideReportCard();
    if (this.destroyed || typeof document === 'undefined') return;

    const timeStr = formatProtocolTime(payload.timeMs);
    const coinsText = `+${payload.coinsAwarded || CLEAR_COINS_REWARD} STREET COINS`;

    const backdrop = document.createElement('div');
    backdrop.className = 'gp-modal-backdrop';
    backdrop.setAttribute('data-testid', 'gp-report-card');
    backdrop.innerHTML = `
      <div class="gp-card" role="dialog" aria-modal="true" aria-label="1998 Street Report Card">
        <div class="gp-card-kicker">
          <span>SUMMER VACATION SAVED!</span>
          <span>CURFEW BELL UNPLUGGED</span>
        </div>
        <h2 class="gp-card-title">1998 Street Report Card</h2>
        <span class="gp-reward-pill" data-testid="gp-report-coins">${escapeHtml(coinsText)}</span>
        <div class="gp-stats-grid">
          <div class="gp-stat-cell">
            <div class="gp-stat-label">Clear Time</div>
            <div class="gp-stat-val" data-testid="gp-stat-time">${escapeHtml(timeStr)}</div>
          </div>
          <div class="gp-stat-cell">
            <div class="gp-stat-label">Scroll Bots Smashed</div>
            <div class="gp-stat-val" data-testid="gp-stat-bots">${payload.scrollBotsSmashed}</div>
          </div>
          <div class="gp-stat-cell">
            <div class="gp-stat-label">Orange Ice-Sticks Grabbed</div>
            <div class="gp-stat-val" data-testid="gp-stat-icesticks">${payload.iceSticksGrabbed}</div>
          </div>
          <div class="gp-stat-cell">
            <div class="gp-stat-label">Total Score</div>
            <div class="gp-stat-val" data-testid="gp-stat-score">${payload.score}</div>
          </div>
        </div>
        <div class="gp-actions">
          <button type="button" class="gp-btn gp-btn--orange" data-testid="gp-share-btn">
            Share Report Card
          </button>
          <div class="gp-actions-row">
            <button type="button" class="gp-btn gp-btn--gold" data-testid="gp-play-again-btn">
              Play Again
            </button>
            <button type="button" class="gp-btn gp-btn--dark" data-testid="gp-explore-btn">
              Explore Street Games
            </button>
          </div>
          <div class="gp-toast" data-testid="gp-share-toast" aria-live="polite"></div>
        </div>
      </div>
    `;

    const shareText = buildProtocolShareText({
      timeMs: payload.timeMs,
      score: payload.score,
      scrollBotsSmashed: payload.scrollBotsSmashed,
      iceSticksGrabbed: payload.iceSticksGrabbed,
      cleared: true,
    });

    backdrop
      .querySelector('[data-testid="gp-share-btn"]')
      ?.addEventListener('click', (e) => {
        e.stopPropagation?.();
        this.audio.playUiTap();
        void this.handleShare(shareText);
      });
    backdrop
      .querySelector('[data-testid="gp-play-again-btn"]')
      ?.addEventListener('click', (e) => {
        e.stopPropagation?.();
        this.audio.playUiTap();
        this.callbacks.onPlayAgain();
      });
    backdrop
      .querySelector('[data-testid="gp-explore-btn"]')
      ?.addEventListener('click', (e) => {
        e.stopPropagation?.();
        this.audio.playUiTap();
        this.callbacks.onExitHome();
      });

    this.root.appendChild(backdrop);
    this.reportCardEl = backdrop;
  }

  public hideReportCard(): void {
    if (this.toastTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout?.(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.reportCardEl) {
      this.reportCardEl.remove?.();
      this.reportCardEl = null;
    }
  }

  private async handleShare(shareText: string): Promise<void> {
    const nav =
      typeof navigator !== 'undefined' ? navigator : undefined;
    if (nav && typeof nav.share === 'function') {
      try {
        await nav.share({
          title: 'GULLY PROTOCOL: 1998 — Street Report Card',
          text: shareText,
          url: typeof window !== 'undefined' ? window.location?.href : undefined,
        });
        this.showToast('Report Card shared!');
        return;
      } catch (err) {
        const errName = (err as { name?: string } | null)?.name;
        if (errName === 'AbortError') {
          return;
        }
      }
    }

    let copied = false;
    if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
      try {
        copied = await Promise.race([
          nav.clipboard
            .writeText(shareText)
            .then(() => true)
            .catch(() => false),
          new Promise<boolean>((resolve) => {
            if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
              window.setTimeout(() => resolve(false), 180);
            } else {
              resolve(false);
            }
          }),
        ]);
      } catch {
        copied = false;
      }
    }

    if (!copied && typeof document !== 'undefined' && typeof document.createElement === 'function') {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = shareText;
        textarea.setAttribute?.('readonly', 'true');
        if (textarea.style) {
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';
        }
        document.body?.appendChild?.(textarea);
        textarea.select?.();
        copied = Boolean(document.execCommand?.('copy'));
        textarea.remove?.();
      } catch {
        copied = false;
      }
    }

    this.showToast(
      copied ? 'Report Card copied to clipboard!' : 'Ready to share!',
    );
  }

  private showToast(message: string): void {
    if (this.destroyed || !this.reportCardEl) return;
    const toast = this.reportCardEl.querySelector<HTMLElement>(
      '[data-testid="gp-share-toast"]',
    );
    if (!toast) return;
    toast.textContent = message;

    if (this.toastTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout?.(this.toastTimer);
      this.toastTimer = null;
    }
    if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
      this.toastTimer = window.setTimeout(() => {
        if (!this.destroyed && toast) {
          toast.textContent = '';
        }
        this.toastTimer = null;
      }, 2200);
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.jumpBtn?.classList?.toggle?.('gp-thumb-btn--pressed', false);
    this.smashBtn?.classList?.toggle?.('gp-thumb-btn--pressed', false);
    this.hideIntroCard();
    this.hideGameOver();
    this.hideReportCard();
  }
}
