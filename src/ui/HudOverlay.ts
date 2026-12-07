import type { IStorageService } from '../engine/types';
import { getStrikerById } from '../games/goli/strikers';
import type { MatchSnapshot } from '../games/goli/types';
import type { GoliOverlayCallbacks } from './contracts';
import { escapeHtml } from './ComicDialogue';
import { renderMarbleBadgeSvg } from './MarbleLockerModal';

const TACTILE_OVERLAY_STYLE_ID = 'gully-tactile-overlay-styles';

const TACTILE_OVERLAY_CSS = `
.goli-hud-bar {
  background: rgba(20, 18, 22, 0.9);
  border: 1.5px solid #d97706;
  border-radius: 8px;
  box-shadow:
    0 4px 12px rgba(0, 0, 0, 0.55),
    inset 0 1px 0 rgba(250, 204, 21, 0.25);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
}

.goli-hud .pixel-btn--sm {
  white-space: nowrap;
  flex-shrink: 0;
}

.goli-hud .hud-score-box {
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.04em;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}

.goli-hud .hud-score-you,
.goli-hud .hud-score-rival {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.goli-hud .hud-hearts {
  white-space: nowrap;
  flex-shrink: 0;
}

.goli-hud .hud-daily-title {
  color: #facc15;
}

.goli-hud .hud-substrip {
  min-width: 0;
  max-width: 100%;
  flex-wrap: nowrap;
}

.goli-hud .hud-pill {
  background: rgba(20, 18, 22, 0.9);
  border: 1.5px solid rgba(217, 119, 6, 0.62);
  border-radius: 6px;
  color: #fafafa;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  max-width: 100%;
  box-shadow:
    0 2px 6px rgba(0, 0, 0, 0.45),
    inset 0 1px 0 rgba(250, 204, 21, 0.16);
  transition: border-color 140ms ease, background-color 140ms ease, transform 120ms ease;
}

.goli-hud .hud-pill--turn-player {
  border-color: #4ade80;
  background: rgba(16, 28, 22, 0.9);
  color: #bbf7d0;
}

.goli-hud .hud-pill--turn-ai {
  border-color: #d97706;
  color: #fde68a;
}

.goli-hud .hud-pill--combo {
  background: linear-gradient(180deg, #facc15 0%, #d97706 100%);
  border-color: #fef08a;
  color: #121214;
  box-shadow:
    0 2px 8px rgba(250, 204, 21, 0.35),
    inset 0 1px 0 rgba(255, 255, 255, 0.45);
}

.goli-hud .hud-pill--sudden-death {
  background: linear-gradient(90deg, #7f1d1d 0%, #b45309 50%, #7f1d1d 100%);
  border-color: #facc15;
  color: #fef3c7;
}

.goli-hud .pixel-btn,
.arcade-modal .pixel-btn {
  border-radius: 6px;
  border-width: 1.5px;
  transition: transform 90ms ease, box-shadow 90ms ease, filter 120ms ease, border-color 140ms ease;
  box-shadow:
    0 3px 0 rgba(10, 9, 12, 0.9),
    inset 0 1px 0 rgba(255, 255, 255, 0.34);
}

.goli-hud .pixel-btn--sm,
.arcade-modal .pixel-btn--sm {
  box-shadow:
    0 2px 0 rgba(10, 9, 12, 0.88),
    inset 0 1px 0 rgba(255, 255, 255, 0.3);
}

.goli-hud .pixel-btn:active:not(:disabled),
.arcade-modal .pixel-btn:active:not(:disabled) {
  transform: translateY(2px);
  box-shadow:
    0 1px 0 rgba(10, 9, 12, 0.9),
    inset 0 1px 0 rgba(255, 255, 255, 0.22);
}

.goli-hud .pixel-btn--amber,
.arcade-modal .pixel-btn--amber {
  background: linear-gradient(180deg, #fde047 0%, #facc15 48%, #d97706 100%);
  border-color: #92400e;
  color: #121214;
}

.goli-hud .pixel-btn--dark,
.arcade-modal .pixel-btn--dark {
  background: linear-gradient(180deg, #27272a 0%, #18181b 100%);
  border-color: rgba(217, 119, 6, 0.58);
  color: #fafafa;
}

.goli-hud .pixel-btn--green,
.arcade-modal .pixel-btn--green {
  background: linear-gradient(180deg, #4ade80 0%, #16a34a 100%);
  border-color: #14532d;
  color: #052e16;
}

.goli-hud .pixel-btn--terracotta,
.arcade-modal .pixel-btn--terracotta {
  background: linear-gradient(180deg, #ea580c 0%, #c2410c 100%);
  border-color: #7c2d12;
  color: #fef3c7;
}

.arcade-modal-backdrop {
  background: rgba(12, 11, 14, 0.84);
  backdrop-filter: blur(5px);
  -webkit-backdrop-filter: blur(5px);
}

.arcade-modal {
  background: linear-gradient(180deg, rgba(24, 22, 27, 0.96) 0%, rgba(20, 18, 22, 0.96) 100%);
  border: 2px solid #d97706;
  border-radius: 10px;
  box-shadow:
    0 16px 40px rgba(0, 0, 0, 0.78),
    0 0 0 1px rgba(250, 204, 21, 0.32) inset,
    inset 0 2px 0 rgba(250, 204, 21, 0.22);
}

.arcade-modal .modal-header {
  background: rgba(16, 15, 18, 0.94);
  border-bottom: 1.5px solid rgba(217, 119, 6, 0.52);
}

.arcade-modal .modal-title {
  color: #facc15;
  text-shadow: 0 1px 0 rgba(0, 0, 0, 0.75);
}

.arcade-modal .postmatch-banner {
  border-radius: 8px;
  border-width: 1.5px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14);
}

.arcade-modal .postmatch-banner--win {
  background: linear-gradient(180deg, rgba(34, 197, 94, 0.2) 0%, rgba(20, 83, 45, 0.28) 100%);
  border-color: rgba(74, 222, 128, 0.65);
}

.arcade-modal .postmatch-banner--lose {
  background: linear-gradient(180deg, rgba(248, 113, 113, 0.2) 0%, rgba(127, 29, 29, 0.28) 100%);
  border-color: rgba(248, 113, 113, 0.62);
}

.arcade-modal .postmatch-sub {
  color: #fde68a;
}

.arcade-modal .reward-chip {
  background: rgba(20, 18, 22, 0.92);
  border: 1.5px solid #d97706;
  border-radius: 6px;
  color: #facc15;
  box-shadow:
    0 2px 8px rgba(0, 0, 0, 0.42),
    inset 0 1px 0 rgba(250, 204, 21, 0.2);
}

.arcade-modal .stat-cell {
  background: rgba(16, 15, 18, 0.88);
  border: 1.5px solid rgba(217, 119, 6, 0.4);
  border-radius: 6px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
}

.arcade-modal .stat-cell-label {
  color: #a1a1aa;
}

.arcade-modal .stat-cell-val {
  color: #fafafa;
  font-variant-numeric: tabular-nums;
}

.arcade-modal .leaderboard-panel {
  background: rgba(16, 15, 18, 0.88);
  border: 1.5px solid rgba(217, 119, 6, 0.45);
  border-radius: 8px;
}

.arcade-modal .lb-head {
  color: #facc15;
}

.arcade-modal .lb-input {
  background: #121214;
  border: 1.5px solid rgba(217, 119, 6, 0.5);
  border-radius: 5px;
  color: #fafafa;
}

.arcade-modal .lb-input:focus {
  border-color: #facc15;
}

.arcade-modal .lb-row {
  border-radius: 4px;
  padding: 3px 6px;
  background: rgba(255, 255, 255, 0.03);
}

.arcade-modal .lb-row--player {
  background: rgba(250, 204, 21, 0.14);
  border: 1px solid rgba(250, 204, 21, 0.35);
}

.arcade-modal .share-card-pre {
  background: #121214;
  border: 1.5px solid #facc15;
  border-radius: 8px;
  color: #fef3c7;
  box-shadow: inset 0 2px 10px rgba(0, 0, 0, 0.5);
}

.arcade-toast {
  background: rgba(20, 18, 22, 0.96);
  border: 1.5px solid #facc15;
  border-radius: 6px;
  color: #facc15;
}

@media (max-width: 767px) {
  .goli-hud-top {
    padding: 4px 5px 0;
    gap: 3px;
  }

  .goli-hud-bar {
    padding: 3px 5px;
    gap: 4px;
  }

  .goli-hud .pixel-btn--sm {
    padding: 4px 7px;
    font-size: 9.5px;
    min-height: 28px;
  }

  .goli-hud .hud-score-box {
    font-size: 10px;
    gap: 4px;
  }

  .goli-hud .hud-pill {
    font-size: 8.5px;
    padding: 2px 6px;
  }

  .arcade-modal-backdrop {
    align-items: flex-end;
    padding: 8px max(8px, env(safe-area-inset-right, 0px))
      max(12px, env(safe-area-inset-bottom, 0px)) max(8px, env(safe-area-inset-left, 0px));
  }

  .arcade-modal {
    width: 100%;
    max-width: 420px;
    max-height: min(90dvh, 94%);
    overflow-y: auto;
    overscroll-behavior: contain;
    touch-action: pan-y;
    -webkit-overflow-scrolling: touch;
    padding-bottom: env(safe-area-inset-bottom, 0px);
    border-radius: 12px 12px 10px 10px;
  }

  .arcade-modal .pixel-btn:not(.pixel-btn--sm) {
    min-height: 44px;
  }

  .arcade-modal .pixel-btn--sm {
    min-height: 34px;
  }
}

@media (max-width: 420px) {
  .goli-hud-top {
    padding: 4px 4px 0;
    gap: 3px;
  }

  .goli-hud-bar {
    padding: 3px 4px;
    gap: 3px;
  }

  .goli-hud .pixel-btn--sm {
    padding: 4px 6px;
    font-size: 9px;
    letter-spacing: 0.03em;
  }

  .goli-hud .hud-score-box {
    font-size: 9.5px;
    gap: 3px;
  }

  .goli-hud .hud-hearts {
    font-size: 10.5px;
    letter-spacing: 1px;
  }

  .goli-hud .hud-substrip {
    gap: 3px;
    padding: 0;
  }

  .goli-hud .hud-pill {
    font-size: 8px;
    padding: 2px 5px;
    letter-spacing: 0.03em;
  }

  .goli-hud .hud-pill--sudden-death {
    font-size: 8.5px;
    padding: 2px 6px;
  }

  .arcade-modal .modal-header {
    padding: 8px 10px;
  }

  .arcade-modal .modal-body {
    padding: 9px;
    gap: 8px;
  }

  .arcade-modal .postmatch-stats-grid {
    gap: 4px;
  }
}
`;

export function ensureTactileOverlayStyles(): void {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return;
  }
  const head = document.head;
  if (!head || typeof head.appendChild !== 'function') {
    return;
  }
  if (typeof document.getElementById === 'function' && document.getElementById(TACTILE_OVERLAY_STYLE_ID)) {
    return;
  }
  const styleEl = document.createElement('style');
  if (!styleEl) return;
  styleEl.id = TACTILE_OVERLAY_STYLE_ID;
  styleEl.textContent = TACTILE_OVERLAY_CSS;
  head.appendChild(styleEl);
}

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
    ensureTactileOverlayStyles();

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
