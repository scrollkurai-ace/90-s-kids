import type { IAudioEngine, IStorageService, MarbleVisualStyle } from '../engine/types';
import { STRIKERS } from '../games/goli/strikers';
import { escapeHtml } from './ComicDialogue';

const MODAL_SHEET_STYLE_ID = 'gully-modal-sheet-styles';

const MODAL_SHEET_CSS = `
.arcade-modal-backdrop,
.cmd-palette-backdrop {
  overscroll-behavior: contain;
}

.arcade-modal--sheet {
  overscroll-behavior: contain;
}

.cmd-palette-close-btn {
  display: none;
}

@media (max-width: 767px) {
  .arcade-modal-backdrop {
    align-items: flex-end;
    padding: max(10px, env(safe-area-inset-top, 0px)) max(8px, env(safe-area-inset-right, 0px))
      max(8px, env(safe-area-inset-bottom, 0px)) max(8px, env(safe-area-inset-left, 0px));
    overscroll-behavior: contain;
  }

  #arcade-screen .arcade-modal-backdrop,
  .game-stage .arcade-modal-backdrop {
    align-items: flex-end;
    padding: 8px 8px max(8px, env(safe-area-inset-bottom, 0px));
  }

  .arcade-modal.arcade-modal--sheet {
    width: 100%;
    max-width: 460px;
    max-height: min(90dvh, 100%);
    border-radius: 14px 14px 10px 10px;
    overscroll-behavior: contain;
  }

  .arcade-modal.arcade-modal--sheet .modal-header {
    padding: 10px 12px;
  }

  .arcade-modal.arcade-modal--sheet .modal-body {
    max-height: calc(90dvh - 56px);
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    padding-bottom: max(14px, env(safe-area-inset-bottom, 0px));
  }

  .arcade-modal.arcade-modal--sheet .pixel-btn,
  .arcade-modal.arcade-modal--sheet .pixel-btn--sm {
    min-height: 44px;
    padding: 8px 12px;
  }

  .arcade-modal.arcade-modal--sheet .lb-input {
    min-height: 44px;
    font-size: 13px;
  }

  .cmd-palette-backdrop {
    align-items: flex-end;
    padding: max(12px, env(safe-area-inset-top, 0px)) max(8px, env(safe-area-inset-right, 0px))
      max(8px, env(safe-area-inset-bottom, 0px)) max(8px, env(safe-area-inset-left, 0px));
    overscroll-behavior: contain;
  }

  .cmd-palette-dialog {
    max-width: 100%;
    max-height: 90dvh;
    border-radius: 14px 14px 10px 10px;
    overscroll-behavior: contain;
  }

  .cmd-palette-list {
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    padding-bottom: max(10px, env(safe-area-inset-bottom, 0px));
  }

  .cmd-palette-item {
    min-height: 44px;
    padding: 10px 12px;
  }

  .cmd-palette-close-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 44px;
    padding: 0 10px;
    border-radius: 8px;
    border: 1px solid var(--wb-border-strong, #3f3f46);
    background: var(--wb-bg, #121214);
    color: var(--wb-text-muted, #a1a1aa);
    font-size: 13px;
    font-weight: 700;
    flex-shrink: 0;
  }

  .cmd-palette-footer {
    display: none;
  }
}
`;

export function ensureModalSheetStyles(): void {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return;
  }
  const head = document.head;
  if (!head || typeof head.appendChild !== 'function') {
    return;
  }
  if (
    typeof document.getElementById === 'function' &&
    document.getElementById(MODAL_SHEET_STYLE_ID)
  ) {
    return;
  }
  const styleEl = document.createElement('style');
  if (!styleEl) return;
  styleEl.id = MODAL_SHEET_STYLE_ID;
  styleEl.textContent = MODAL_SHEET_CSS;
  head.appendChild(styleEl);
}

export function syncBodyScrollLock(): void {
  if (
    typeof document === 'undefined' ||
    !document.body ||
    typeof document.querySelector !== 'function'
  ) {
    return;
  }
  const locked = Boolean(
    document.querySelector(
      '.wb-rail-left--open, .play-stage-viewport, [data-scroll-lock="true"]',
    ),
  );
  document.body.classList?.toggle('wb-scroll-locked', locked);
}

let badgeIdCounter = 0;

export function renderMarbleBadgeSvg(
  visual: MarbleVisualStyle,
  size = 36,
  uid?: string,
): string {
  badgeIdCounter += 1;
  const safeUid = (uid ?? `mb-${badgeIdCounter}`).replace(/[^a-zA-Z0-9_-]/g, '');
  const gradId = `g-${safeUid}-${badgeIdCounter}`;

  let patternLayer = '';
  switch (visual.pattern) {
    case 'catseye':
      patternLayer = `
        <path d="M9 22 C13 11, 19 11, 23 22 C19 17, 13 17, 9 22 Z" fill="${visual.swirlColor}" opacity="0.92"/>
        <path d="M12 9 C16 15, 16 18, 21 23" stroke="${visual.secondaryColor}" stroke-width="2" fill="none" opacity="0.55"/>
      `;
      break;
    case 'swirl':
      patternLayer = `
        <path d="M6 17 C11 8, 21 24, 26 15" stroke="${visual.swirlColor}" stroke-width="3.2" stroke-linecap="round" fill="none" opacity="0.9"/>
        <path d="M8 22 C14 14, 18 18, 24 10" stroke="${visual.secondaryColor}" stroke-width="2.2" stroke-linecap="round" fill="none" opacity="0.65"/>
      `;
      break;
    case 'metallic':
      patternLayer = `
        <ellipse cx="16" cy="16" rx="11" ry="11" fill="none" stroke="${visual.swirlColor}" stroke-width="1.5" opacity="0.6"/>
        <path d="M7 18 L24 9" stroke="${visual.sheenColor}" stroke-width="2.5" stroke-linecap="round" opacity="0.72"/>
      `;
      break;
    case 'gold':
      patternLayer = `
        <polygon points="16,8 18,14 24,14 19,18 21,24 16,20 11,24 13,18 8,14 14,14" fill="${visual.swirlColor}" opacity="0.75"/>
      `;
      break;
    case 'soda':
      patternLayer = `
        <circle cx="19" cy="19" r="2.2" fill="${visual.swirlColor}" opacity="0.88"/>
        <circle cx="13" cy="21" r="1.4" fill="${visual.swirlColor}" opacity="0.82"/>
        <circle cx="21" cy="13" r="1.2" fill="${visual.sheenColor}" opacity="0.85"/>
        <path d="M7 16 Q16 11 25 16" stroke="${visual.secondaryColor}" stroke-width="2" fill="none" opacity="0.45"/>
      `;
      break;
    case 'solid':
    default:
      patternLayer = `
        <circle cx="20" cy="20" r="2" fill="${visual.swirlColor}" opacity="0.45"/>
        <circle cx="12" cy="19" r="1.3" fill="${visual.swirlColor}" opacity="0.4"/>
      `;
      break;
  }

  return `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true" style="display:block;flex-shrink:0;">
    <defs>
      <radialGradient id="${gradId}" cx="35%" cy="30%" r="70%">
        <stop offset="0%" stop-color="${visual.sheenColor}"/>
        <stop offset="42%" stop-color="${visual.baseColor}"/>
        <stop offset="100%" stop-color="${visual.secondaryColor}"/>
      </radialGradient>
    </defs>
    <circle cx="16" cy="16" r="14" fill="#170d1b"/>
    <circle cx="16" cy="16" r="12.2" fill="url(#${gradId})"/>
    ${patternLayer}
    <path d="M8 22 A11 11 0 0 0 24 22 A11 11 0 0 1 8 22 Z" fill="#120915" opacity="0.28"/>
    <ellipse cx="11.5" cy="10.5" rx="3.4" ry="2.1" transform="rotate(-32 11.5 10.5)" fill="${visual.sheenColor}" opacity="0.9"/>
    <circle cx="14.8" cy="8.2" r="1.1" fill="${visual.sheenColor}" opacity="0.85"/>
  </svg>`;
}

function renderMeterPips(label: string, value: number, modifierClass = ''): string {
  const filled = Math.max(1, Math.min(5, Math.round(value / 20)));
  let pips = '';
  for (let i = 0; i < 5; i += 1) {
    const on = i < filled;
    const activeCls = on ? `meter-pip--on ${modifierClass}` : '';
    pips += `<span class="meter-pip ${activeCls}"></span>`;
  }
  return `
    <div class="meter-box">
      <span class="meter-label">${escapeHtml(label)} ${value}</span>
      <div class="meter-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${value}">
        ${pips}
      </div>
    </div>
  `;
}

export class MarbleLockerModal {
  private readonly root: HTMLElement;
  private readonly storage: IStorageService;
  private readonly audio: IAudioEngine;
  private backdrop: HTMLDivElement | null = null;
  private onChange?: () => void;
  private onClose?: () => void;
  private keyListener: ((ev: KeyboardEvent) => void) | null = null;

  constructor(root: HTMLElement, storage: IStorageService, audio: IAudioEngine) {
    this.root = root;
    this.storage = storage;
    this.audio = audio;
  }

  public open(onChange?: () => void, onClose?: () => void): void {
    this.close();
    ensureModalSheetStyles();
    this.onChange = onChange;
    this.onClose = onClose;

    const backdrop = document.createElement('div');
    backdrop.className = 'arcade-modal-backdrop arcade-modal-backdrop--top';
    backdrop.setAttribute('data-testid', 'marble-locker-modal');
    backdrop.setAttribute('data-scroll-lock', 'true');

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) {
        this.audio.playUiTap();
        this.close();
        this.onClose?.();
      }
    });

    this.keyListener = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        this.audio.playUiTap();
        this.close();
        this.onClose?.();
      }
    };
    window.addEventListener('keydown', this.keyListener);

    this.backdrop = backdrop;
    this.root.appendChild(backdrop);
    syncBodyScrollLock();
    this.renderContents();
  }

  private renderContents(): void {
    if (!this.backdrop) return;
    const save = this.storage.load();
    const unlockedSet = new Set(save.strikers.unlockedIds);
    const equippedId = save.strikers.selectedId;

    const cardsHtml = STRIKERS.map((striker) => {
      const unlocked = unlockedSet.has(striker.id) || striker.cost === 0;
      const equipped = equippedId === striker.id;
      const canAfford = save.coins >= striker.cost;

      let buttonHtml: string;
      if (equipped) {
        buttonHtml = `<button type="button" class="pixel-btn pixel-btn--green pixel-btn--sm" disabled data-testid="striker-action-${escapeHtml(striker.id)}">EQUIPPED ✓</button>`;
      } else if (unlocked) {
        buttonHtml = `<button type="button" class="pixel-btn pixel-btn--amber pixel-btn--sm" data-action="equip" data-striker-id="${escapeHtml(striker.id)}" data-testid="striker-action-${escapeHtml(striker.id)}">EQUIP</button>`;
      } else if (canAfford) {
        buttonHtml = `<button type="button" class="pixel-btn pixel-btn--terracotta pixel-btn--sm" data-action="unlock" data-striker-id="${escapeHtml(striker.id)}" data-cost="${striker.cost}" data-testid="striker-action-${escapeHtml(striker.id)}">UNLOCK ${striker.cost}c</button>`;
      } else {
        buttonHtml = `<button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" disabled data-testid="striker-action-${escapeHtml(striker.id)}">NEED ${striker.cost}c</button>`;
      }

      return `
        <div class="striker-card ${equipped ? 'striker-card--equipped' : ''}" data-testid="striker-card-${escapeHtml(striker.id)}">
          <div class="striker-top">
            ${renderMarbleBadgeSvg(striker.visual, 40, `locker-${striker.id}`)}
            <div class="striker-meta">
              <div class="striker-name">${escapeHtml(striker.name)}</div>
              <div class="striker-sub">${escapeHtml(striker.subtitle)}</div>
            </div>
            ${buttonHtml}
          </div>
          <div class="striker-bars">
            ${renderMeterPips('MASS', striker.stats.mass)}
            ${renderMeterPips('BOUNCE', striker.stats.bounce, 'meter-pip--bounce')}
            ${renderMeterPips('GLIDE', striker.stats.glide, 'meter-pip--glide')}
          </div>
        </div>
      `;
    }).join('');

    this.backdrop.innerHTML = `
      <div class="arcade-modal arcade-modal--sheet" role="dialog" aria-modal="true" aria-label="Marble Locker">
        <div class="modal-header">
          <span class="modal-title">MARBLE LOCKER</span>
          <div style="display:flex;align-items:center;gap:6px;">
            <span class="hub-stat-pill hub-stat-pill--coins" data-testid="locker-coins">🪙 ${save.coins}</span>
            <button type="button" class="pixel-btn pixel-btn--dark pixel-btn--sm" data-testid="locker-close-btn">DONE</button>
          </div>
        </div>
        <div class="modal-body">
          <div class="locker-list">
            ${cardsHtml}
          </div>
        </div>
      </div>
    `;

    const closeBtn = this.backdrop.querySelector<HTMLButtonElement>('[data-testid="locker-close-btn"]');
    closeBtn?.addEventListener('click', () => {
      this.audio.playUiTap();
      const cb = this.onClose;
      this.close();
      cb?.();
    });

    const actionButtons = this.backdrop.querySelectorAll<HTMLButtonElement>('button[data-action]');
    actionButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        const id = btn.dataset.strikerId;
        if (!id) return;

        if (action === 'equip') {
          this.audio.playUiTap();
          this.storage.selectStriker(id);
          window.dispatchEvent(new CustomEvent('gully:striker-changed'));
          this.renderContents();
          this.onChange?.();
        } else if (action === 'unlock') {
          const cost = Number(btn.dataset.cost ?? '0');
          const res = this.storage.unlockStriker(id, cost);
          if (res.success) {
            this.storage.selectStriker(id);
            this.audio.playRingExit(2, false, false);
            window.dispatchEvent(new CustomEvent('gully:striker-changed'));
            this.renderContents();
            this.onChange?.();
          } else {
            this.audio.playScratchFoul();
          }
        }
      });
    });
  }

  public close(): void {
    if (this.keyListener) {
      window.removeEventListener('keydown', this.keyListener);
      this.keyListener = null;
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
