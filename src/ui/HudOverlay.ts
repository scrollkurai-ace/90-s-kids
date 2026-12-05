import type { IStorageService } from '../engine/types';
import { getStrikerById } from '../games/goli/strikers';
import type { MatchSnapshot } from '../games/goli/types';
import type { GoliOverlayCallbacks } from './contracts';
import { escapeHtml } from './ComicDialogue';
import { renderMarbleBadgeSvg } from './MarbleLockerModal';

export class HudOverlay {
  private readonly root: HTMLDivElement;
  private readonly callbacks: GoliOverlayCallbacks;
  private readonly storage: IStorageService;

  private scoreEl!: HTMLDivElement;
  private muteBtn!: HTMLButtonElement;
  private lockerBtn!: HTMLButtonElement;
  private subStripEl!: HTMLDivElement;
  private suddenDeathEl!: HTMLDivElement;
  private lastStrikerId = '';
  private lastMode: 'rival' | 'daily' | 'endless' | '' = '';
  private readonly onStrikerChanged = (): void => {
    this.refreshEquippedIcon();
  };

  constructor(
    parent: HTMLElement,
    callbacks: GoliOverlayCallbacks,
    storage: IStorageService,
  ) {
    this.callbacks = callbacks;
    this.storage = storage;

    this.root = document.createElement('div');
    this.root.className = 'goli-hud';

    this.root.innerHTML = `
      <div class="goli-hud-top">
        <div class="goli-hud-bar">
          <button type="button" class="pixel-btn pixel-btn--amber pixel-btn--sm" data-testid="hud-back-btn" aria-label="Neighborhood Map">
            ◀ MAP
          </button>
          <button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" data-testid="hud-locker-btn" aria-label="Marble Locker" title="Marble Locker" style="padding:3px 5px;"></button>
          <div class="hud-score-box" data-testid="hud-score"></div>
          <button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" data-testid="hud-restart-btn" aria-label="Restart Match" title="Restart">
            ↻
          </button>
          <button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" data-testid="hud-mute-btn" aria-label="Toggle Sound">
            🔊
          </button>
        </div>
        <div class="hud-substrip"></div>
        <div class="hud-pill hud-pill--sudden-death" style="display:none;" data-testid="hud-sudden-death">
          ⚡ SUDDEN DEATH: GOLDEN RAJA (+2) ⚡
        </div>
      </div>
    `;

    this.scoreEl = this.root.querySelector<HTMLDivElement>('[data-testid="hud-score"]')!;
    this.muteBtn = this.root.querySelector<HTMLButtonElement>('[data-testid="hud-mute-btn"]')!;
    this.lockerBtn = this.root.querySelector<HTMLButtonElement>('[data-testid="hud-locker-btn"]')!;
    this.subStripEl = this.root.querySelector<HTMLDivElement>('.hud-substrip')!;
    this.suddenDeathEl = this.root.querySelector<HTMLDivElement>('[data-testid="hud-sudden-death"]')!;

    this.root.querySelector('[data-testid="hud-back-btn"]')?.addEventListener('click', () => {
      this.callbacks.onBackToMap();
    });
    this.root.querySelector('[data-testid="hud-restart-btn"]')?.addEventListener('click', () => {
      this.callbacks.onRestart();
    });
    this.muteBtn.addEventListener('click', () => {
      this.callbacks.onToggleMute();
    });
    this.lockerBtn.addEventListener('click', () => {
      this.callbacks.onOpenLocker();
    });

    this.refreshEquippedIcon();
    window.addEventListener('gully:striker-changed', this.onStrikerChanged);
    parent.appendChild(this.root);
  }

  private refreshEquippedIcon(
    mode: 'rival' | 'daily' | 'endless' = this.lastMode || 'rival',
  ): void {
    const selectedId =
      mode === 'daily' ? 'classic-kanche' : this.storage.load().strikers.selectedId;
    if (
      selectedId === this.lastStrikerId &&
      mode === this.lastMode &&
      this.lockerBtn.innerHTML !== ''
    ) {
      return;
    }
    this.lastStrikerId = selectedId;
    this.lastMode = mode;
    const striker = getStrikerById(selectedId);
    this.lockerBtn.innerHTML = renderMarbleBadgeSvg(striker.visual, 18, `hud-${striker.id}`);
    this.lockerBtn.disabled = mode === 'daily';
    this.lockerBtn.title =
      mode === 'daily'
        ? 'Classic Kanche locked for Daily fairness'
        : 'Marble Locker';
  }

  public update(snapshot: MatchSnapshot, muted: boolean): void {
    this.refreshEquippedIcon(snapshot.mode);

    this.muteBtn.textContent = muted ? '🔇' : '🔊';
    this.muteBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');

    if (snapshot.mode === 'daily') {
      const title = snapshot.dailyTitle ?? 'DAILY TRICK SHOT';
      this.scoreEl.innerHTML = `<span class="hud-daily-title">${escapeHtml(title)}</span>`;
    } else if (snapshot.mode === 'endless') {
      const hearts = snapshot.endlessHearts ?? 3;
      const maxHearts = snapshot.endlessMaxHearts ?? 3;
      const heartsText = '♥'.repeat(hearts) + '♡'.repeat(Math.max(0, maxHearts - hearts));
      const streak = snapshot.endlessStreak ?? 0;
      this.scoreEl.innerHTML = `
        <span class="hud-score-you">STREAK ${streak}</span>
        <span class="hud-score-sep">•</span>
        <span class="hud-hearts" data-testid="hud-hearts" aria-label="${hearts} of ${maxHearts} hearts">${heartsText}</span>
      `;
    } else {
      const rivalName = snapshot.rival?.name.toUpperCase() ?? 'RIVAL';
      this.scoreEl.innerHTML = `
        <span class="hud-score-you">YOU ${snapshot.playerScore}</span>
        <span class="hud-score-sep">:</span>
        <span class="hud-score-rival">${snapshot.aiScore} ${escapeHtml(rivalName)}</span>
      `;
    }

    const isPlayerTurn = snapshot.turn === 'player';
    const turnText =
      snapshot.phase === 'match-end'
        ? 'MATCH OVER'
        : snapshot.mode === 'daily'
          ? 'TRICK SHOT'
          : snapshot.mode === 'endless'
            ? `ROUND ${(snapshot.endlessStreak ?? 0) + 1}`
            : isPlayerTurn
              ? 'YOUR SHOT'
              : `${(snapshot.rival?.name ?? 'RIVAL').toUpperCase()} AIMING`;

    const turnCls = isPlayerTurn ? 'hud-pill--turn-player' : 'hud-pill--turn-ai';

    const shotsBadge =
      snapshot.mode === 'daily'
        ? `SHOTS ${snapshot.dailyShotsLeft ?? 0}/${snapshot.dailyMaxShots ?? 3}`
        : snapshot.mode === 'endless'
          ? `BEST ${snapshot.bestEndlessStreak ?? 0} • SHOTS ${snapshot.playerShots}`
          : `SHOTS ${snapshot.playerShots} • PAR ${snapshot.parShots}`;

    const comboBadge =
      snapshot.combo >= 2
        ? `<span class="hud-pill hud-pill--combo">COMBO x${snapshot.combo}</span>`
        : '';

    this.subStripEl.innerHTML = `
      <span class="hud-pill ${turnCls}" data-testid="hud-turn">${escapeHtml(turnText)}</span>
      ${comboBadge}
      <span class="hud-pill" data-testid="hud-shots">${escapeHtml(shotsBadge)}</span>
    `;

    const showSd = snapshot.isSuddenDeath || snapshot.phase === 'sudden-death-banner';
    this.suddenDeathEl.style.display = showSd ? 'inline-flex' : 'none';
  }

  public destroy(): void {
    window.removeEventListener('gully:striker-changed', this.onStrikerChanged);
    this.root.remove();
  }
}
