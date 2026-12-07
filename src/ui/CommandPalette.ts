import type { IAudioEngine } from '../engine/types';
import { escapeHtml } from './ComicDialogue';
import { ensureModalSheetStyles, syncBodyScrollLock } from './MarbleLockerModal';

export interface CommandPaletteAction {
  id: string;
  title: string;
  subtitle: string;
  category: string;
  shortcut?: string;
  keywords?: string[];
  run: () => void;
}

function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/[-_:·'’]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export class CommandPalette {
  private readonly root: HTMLElement;
  private readonly audio: IAudioEngine;
  private readonly getActions: () => CommandPaletteAction[];

  private backdrop: HTMLDivElement | null = null;
  private inputEl: HTMLInputElement | null = null;
  private listEl: HTMLDivElement | null = null;
  private countEl: HTMLSpanElement | null = null;

  private allActions: CommandPaletteAction[] = [];
  private filteredActions: CommandPaletteAction[] = [];
  private activeIndex = 0;
  private previousFocus: HTMLElement | null = null;
  private keyListener: ((ev: KeyboardEvent) => void) | null = null;

  constructor(
    root: HTMLElement,
    audio: IAudioEngine,
    getActions: () => CommandPaletteAction[],
  ) {
    this.root = root;
    this.audio = audio;
    this.getActions = getActions;
  }

  public isOpen(): boolean {
    return this.backdrop !== null;
  }

  public toggle(): void {
    if (this.isOpen()) {
      this.audio.playUiTap();
      this.close();
    } else {
      this.audio.playUiTap();
      this.open();
    }
  }

  public open(): void {
    if (this.isOpen()) {
      this.inputEl?.focus();
      this.inputEl?.select();
      return;
    }

    ensureModalSheetStyles();
    this.previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.allActions = this.getActions();
    this.filteredActions = [...this.allActions];
    this.activeIndex = 0;

    const backdrop = document.createElement('div');
    backdrop.className = 'cmd-palette-backdrop';
    backdrop.setAttribute('data-testid', 'command-palette');
    backdrop.setAttribute('data-scroll-lock', 'true');

    backdrop.innerHTML = `
      <div class="cmd-palette-dialog" role="dialog" aria-modal="true" aria-label="Command Palette">
        <div class="cmd-palette-search-row">
          <svg class="cmd-palette-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input
            type="text"
            class="cmd-palette-input"
            data-testid="palette-search-input"
            placeholder="Search Gully Protocol: 1998, episodes, 90s games, rivals, or modes..."
            autocomplete="off"
            spellcheck="false"
            aria-label="Search commands"
            aria-autocomplete="list"
          />
          <kbd class="keycap-badge">Esc</kbd>
          <button
            type="button"
            class="cmd-palette-close-btn"
            data-testid="palette-close-btn"
            aria-label="Close Search"
          >✕</button>
        </div>
        <div class="cmd-palette-meta-bar">
          <span class="cmd-palette-meta-label">QUICK LAUNCH · 1998 STORY &amp; CLASSICS</span>
          <span class="cmd-palette-meta-count" data-testid="palette-count"></span>
        </div>
        <div class="cmd-palette-list" role="listbox" data-testid="palette-action-list"></div>
        <div class="cmd-palette-footer">
          <span class="cmd-palette-hint"><kbd class="keycap-badge">↑</kbd> <kbd class="keycap-badge">↓</kbd> Navigate</span>
          <span class="cmd-palette-hint"><kbd class="keycap-badge">Enter</kbd> Launch</span>
          <span class="cmd-palette-hint"><kbd class="keycap-badge">Esc</kbd> Close</span>
        </div>
      </div>
    `;

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) {
        this.audio.playUiTap();
        this.close();
      }
    });

    this.backdrop = backdrop;
    backdrop
      .querySelector<HTMLButtonElement>('[data-testid="palette-close-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.close();
      });
    this.inputEl = backdrop.querySelector<HTMLInputElement>(
      '[data-testid="palette-search-input"]',
    );
    this.listEl = backdrop.querySelector<HTMLDivElement>(
      '[data-testid="palette-action-list"]',
    );
    this.countEl = backdrop.querySelector<HTMLSpanElement>(
      '[data-testid="palette-count"]',
    );

    this.inputEl?.addEventListener('input', () => {
      this.applyFilter(this.inputEl?.value ?? '');
    });

    this.keyListener = (ev: KeyboardEvent) => {
      if (!this.isOpen()) return;

      const isCmdK = (ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k';
      if (isCmdK) {
        return;
      }

      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this.audio.playUiTap();
        this.close();
        return;
      }

      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        ev.stopPropagation();
        this.moveSelection(1);
        return;
      }

      if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        ev.stopPropagation();
        this.moveSelection(-1);
        return;
      }

      if (ev.key === 'Enter') {
        ev.preventDefault();
        ev.stopPropagation();
        this.executeActive();
        return;
      }

      if (
        !ev.ctrlKey &&
        !ev.metaKey &&
        !ev.altKey &&
        (ev.key === '/' ||
          ev.key === '0' ||
          ev.key === '1' ||
          ev.key === '2' ||
          ev.key === '3' ||
          ev.key === '4')
      ) {
        ev.stopPropagation();
      }
    };
    window.addEventListener('keydown', this.keyListener, true);

    this.root.appendChild(backdrop);
    syncBodyScrollLock();
    this.renderList();
    this.inputEl?.focus();
  }

  public close(): void {
    this.closeInternal(true);
  }

  public destroy(): void {
    this.closeInternal(false);
  }

  private closeInternal(restoreFocus: boolean): void {
    if (this.keyListener) {
      window.removeEventListener('keydown', this.keyListener, true);
      this.keyListener = null;
    }
    if (this.backdrop) {
      this.backdrop.remove();
      this.backdrop = null;
    }
    syncBodyScrollLock();
    this.inputEl = null;
    this.listEl = null;
    this.countEl = null;

    if (restoreFocus && this.previousFocus && this.previousFocus.isConnected) {
      this.previousFocus.focus();
    }
    this.previousFocus = null;
  }

  private applyFilter(rawQuery: string): void {
    const query = rawQuery.trim().toLowerCase();
    const normQuery = normalizeSearchText(rawQuery);
    if (!query) {
      this.filteredActions = [...this.allActions];
    } else {
      const terms = query.split(/\s+/).filter(Boolean);
      const matched = this.allActions.filter((action) => {
        const rawHaystack = [
          action.id,
          action.title,
          action.subtitle,
          action.category,
          action.shortcut ?? '',
          ...(action.keywords ?? []),
        ]
          .join(' ')
          .toLowerCase();
        const normHaystack = normalizeSearchText(rawHaystack);

        return terms.every((term) => {
          const normTerm = normalizeSearchText(term);
          return (
            rawHaystack.includes(term) ||
            (normTerm.length > 0 && normHaystack.includes(normTerm))
          );
        });
      });

      const scoreAction = (action: CommandPaletteAction): number => {
        const title = action.title.toLowerCase();
        const normTitle = normalizeSearchText(title);
        const category = action.category.toLowerCase();
        const subtitle = normalizeSearchText(action.subtitle);
        if (title.startsWith(query) || (normQuery && normTitle.startsWith(normQuery))) return 0;
        if (title.includes(query) || (normQuery && normTitle.includes(normQuery))) return 1;
        if (
          category.includes(query) ||
          subtitle.includes(query) ||
          (normQuery && subtitle.includes(normQuery))
        ) {
          return 2;
        }
        return 3;
      };

      matched.sort((a, b) => scoreAction(a) - scoreAction(b));
      this.filteredActions = matched;
    }

    this.activeIndex = 0;
    this.renderList();
  }

  private moveSelection(delta: number): void {
    if (this.filteredActions.length === 0) return;
    const len = this.filteredActions.length;
    this.activeIndex = (this.activeIndex + delta + len) % len;
    this.syncActiveSelection(true);
  }

  private syncActiveSelection(scrollIntoView: boolean): void {
    if (!this.listEl) return;
    const items = this.listEl.querySelectorAll<HTMLButtonElement>('[data-action-index]');
    items.forEach((item) => {
      const idx = Number(item.dataset.actionIndex);
      const isSelected = idx === this.activeIndex;
      item.classList.toggle('cmd-palette-item--active', isSelected);
      item.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      if (isSelected) {
        if (this.inputEl && item.id) {
          this.inputEl.setAttribute('aria-activedescendant', item.id);
        }
        if (scrollIntoView && typeof item.scrollIntoView === 'function') {
          item.scrollIntoView({ block: 'nearest' });
        }
      }
    });
  }

  private executeActive(): void {
    const action = this.filteredActions[this.activeIndex];
    if (!action) return;
    this.audio.playUiTap();
    this.closeInternal(false);
    action.run();
  }

  private renderList(): void {
    if (!this.listEl) return;

    if (this.countEl) {
      this.countEl.textContent = `${this.filteredActions.length} ${
        this.filteredActions.length === 1 ? 'result' : 'results'
      }`;
    }

    if (this.filteredActions.length === 0) {
      this.listEl.innerHTML = `
        <div class="cmd-palette-empty" data-testid="palette-empty">
          No 1998 episodes, street games, rivals, or modes match that search.
        </div>
      `;
      this.inputEl?.removeAttribute('aria-activedescendant');
      return;
    }

    this.listEl.innerHTML = this.filteredActions
      .map((action, idx) => {
        const isActive = idx === this.activeIndex;
        const catLower = action.category.toLowerCase();
        const isStoryCat =
          catLower.includes('story') ||
          catLower.includes('episode') ||
          action.id.includes('gully-protocol') ||
          action.id.includes('episode');
        const optionId = `cmd-opt-${action.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
        const shortcutHtml = action.shortcut
          ? `<kbd class="keycap-badge">${escapeHtml(action.shortcut)}</kbd>`
          : '';
        return `
          <button
            type="button"
            id="${optionId}"
            role="option"
            aria-selected="${isActive ? 'true' : 'false'}"
            class="cmd-palette-item ${isActive ? 'cmd-palette-item--active' : ''} ${
              isStoryCat ? 'cmd-palette-item--story' : ''
            }"
            data-action-index="${idx}"
            data-testid="palette-action-${escapeHtml(action.id)}"
          >
            <span class="cmd-palette-item-cat ${
              isStoryCat ? 'cmd-palette-item-cat--story' : ''
            }">${escapeHtml(action.category)}</span>
            <span class="cmd-palette-item-copy">
              <span class="cmd-palette-item-title">${escapeHtml(action.title)}</span>
              <span class="cmd-palette-item-sub">${escapeHtml(action.subtitle)}</span>
            </span>
            ${shortcutHtml}
          </button>
        `;
      })
      .join('');

    const activeOption = this.listEl.querySelector<HTMLButtonElement>(
      `[data-action-index="${this.activeIndex}"]`,
    );
    if (this.inputEl && activeOption?.id) {
      this.inputEl.setAttribute('aria-activedescendant', activeOption.id);
    }

    this.listEl
      .querySelectorAll<HTMLButtonElement>('[data-action-index]')
      .forEach((btn) => {
        btn.addEventListener('mouseenter', () => {
          const idx = Number(btn.dataset.actionIndex);
          if (Number.isFinite(idx) && idx !== this.activeIndex) {
            this.activeIndex = idx;
            this.syncActiveSelection(false);
          }
        });
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.actionIndex);
          const action = this.filteredActions[idx];
          if (!action) return;
          this.audio.playUiTap();
          this.closeInternal(false);
          action.run();
        });
      });
  }
}
