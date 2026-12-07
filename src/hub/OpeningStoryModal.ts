import type { IAudioEngine, IStorageService } from '../engine/types';
import { escapeHtml } from '../ui/ComicDialogue';
import { syncBodyScrollLock } from '../ui/MarbleLockerModal';
import { OPENING_STORY_BEATS } from './ninetyStoryData';
import { renderVillageSceneFallbackSvg } from './villageArtwork';

export interface OpeningStoryModalCallbacks {
  onPlayStory: () => void;
  onExploreGames: () => void;
  onSkipToStreet: () => void;
  onToggleAmbience?: () => void;
  onBeatChange?: (beatIndex: number) => void;
}

const OPENING_STORY_STYLE_ID = 'opening-story-styles';

const OPENING_STORY_SCOPED_CSS = `
.os-backdrop {
  position: fixed;
  inset: 0;
  z-index: 230;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: radial-gradient(
    ellipse 85% 80% at 50% 42%,
    rgba(20, 16, 22, 0.82) 0%,
    rgba(12, 11, 14, 0.94) 100%
  );
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  overscroll-behavior: contain;
  animation: os-backdrop-in 240ms ease-out;
}

@keyframes os-backdrop-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

.os-dialog {
  width: 100%;
  max-width: 640px;
  max-height: calc(100dvh - 24px);
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: linear-gradient(180deg, rgba(24, 24, 27, 0.96) 0%, rgba(20, 18, 22, 0.98) 100%);
  border: 1px solid rgba(250, 204, 21, 0.28);
  border-radius: 16px;
  box-shadow:
    0 24px 64px rgba(0, 0, 0, 0.68),
    0 0 0 1px rgba(250, 204, 21, 0.08) inset;
  color: #fafafa;
  outline: none;
  touch-action: pan-y;
  animation: os-dialog-in 260ms cubic-bezier(0.2, 1.15, 0.4, 1);
}

@keyframes os-dialog-in {
  from {
    opacity: 0;
    transform: translateY(10px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.os-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(250, 204, 21, 0.14);
  background: rgba(18, 16, 20, 0.72);
}

.os-brand-tag {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #facc15;
}

.os-brand-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: #facc15;
  box-shadow: 0 0 10px rgba(250, 204, 21, 0.75);
}

.os-header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.os-ambience-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid #3f3f46;
  background: #18181b;
  color: #e4e4e7;
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1.2;
  transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;
}

.os-ambience-btn:hover {
  border-color: rgba(250, 204, 21, 0.45);
  color: #fafafa;
}

.os-ambience-btn--active {
  border-color: rgba(250, 204, 21, 0.55);
  background: rgba(250, 204, 21, 0.14);
  color: #facc15;
}

.os-skip-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid rgba(250, 204, 21, 0.34);
  background: rgba(250, 204, 21, 0.08);
  color: #fde68a;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.2;
  transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
}

.os-skip-btn:hover {
  background: rgba(250, 204, 21, 0.18);
  border-color: #facc15;
  color: #facc15;
}

.os-artwork-wrap {
  padding: 14px 16px 0;
}

.os-artwork-frame {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 12px;
  overflow: hidden;
  background: #141216;
  border: 1px solid rgba(250, 204, 21, 0.22);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
}

.os-art-slide {
  position: absolute;
  inset: 0;
  opacity: 0;
  transform: scale(1.025);
  transition: opacity 420ms ease, transform 520ms ease;
  pointer-events: none;
}

.os-art-slide--active {
  opacity: 1;
  transform: scale(1);
}

.os-art-fallback {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  transition: opacity 240ms ease;
}

.os-art-fallback-svg {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.os-art-img {
  position: relative;
  z-index: 1;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.os-art-dusk-overlay {
  position: absolute;
  inset: 0;
  z-index: 2;
  pointer-events: none;
  background:
    radial-gradient(circle at 65% 25%, rgba(250, 204, 21, 0.18) 0%, transparent 55%),
    linear-gradient(180deg, rgba(14, 12, 16, 0.12) 0%, rgba(14, 12, 16, 0.08) 55%, rgba(20, 18, 22, 0.72) 100%);
}

.os-time-pill {
  position: absolute;
  top: 10px;
  left: 10px;
  z-index: 3;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(18, 18, 20, 0.84);
  border: 1px solid rgba(250, 204, 21, 0.42);
  color: #facc15;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.04em;
}

.os-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px 16px 12px;
}

.os-beat-kicker {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #facc15;
}

.os-beat-title {
  margin: 0;
  font-size: 20px;
  font-weight: 800;
  line-height: 1.25;
  letter-spacing: -0.01em;
  color: #fafafa;
}

.os-beat-narrative {
  margin: 0;
  font-size: 14px;
  line-height: 1.56;
  color: #d4d4d8;
}

.os-footer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 16px 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  background: rgba(18, 16, 20, 0.56);
}

.os-nav-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.os-dots {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.os-dot {
  width: 10px;
  height: 10px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid rgba(250, 204, 21, 0.4);
  background: #27272a;
  transition: width 180ms ease, background-color 180ms ease, border-color 180ms ease;
}

.os-dot:hover {
  border-color: #facc15;
  background: rgba(250, 204, 21, 0.45);
}

.os-dot--active {
  width: 26px;
  border-color: #facc15;
  background: #facc15;
}

.os-prev-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 38px;
  padding: 8px 13px;
  border-radius: 9px;
  border: 1px solid #3f3f46;
  background: #18181b;
  color: #e4e4e7;
  font-size: 12.5px;
  font-weight: 700;
  transition: border-color 140ms ease, background-color 140ms ease, opacity 140ms ease;
}

.os-prev-btn:hover:not(:disabled) {
  border-color: #71717a;
  background: #27272a;
}

.os-prev-btn:disabled {
  opacity: 0.38;
  cursor: default;
}

.os-next-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 38px;
  padding: 8px 16px;
  border-radius: 9px;
  background: #facc15;
  border: 1px solid #eab308;
  color: #121214;
  font-size: 13px;
  font-weight: 800;
  box-shadow: 0 6px 18px rgba(250, 204, 21, 0.22);
  transition: transform 110ms ease, background-color 140ms ease;
}

.os-next-btn:hover {
  background: #fde047;
  transform: translateY(-1px);
}

.os-next-btn[hidden] {
  display: none;
}

.os-kbd-hint {
  font-size: 11px;
  color: #71717a;
  font-weight: 600;
}

.os-final-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
}

.os-final-actions[hidden] {
  display: none;
}

.os-explore-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 40px;
  padding: 9px 14px;
  border-radius: 10px;
  border: 1px solid #3f3f46;
  background: #18181b;
  color: #e4e4e7;
  font-size: 12.5px;
  font-weight: 700;
  transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;
}

.os-explore-btn:hover {
  border-color: rgba(250, 204, 21, 0.45);
  background: #202024;
  color: #fafafa;
}

.os-play-story-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 40px;
  padding: 9px 18px;
  border-radius: 10px;
  background: #facc15;
  border: 1px solid #eab308;
  color: #121214;
  font-size: 13px;
  font-weight: 800;
  box-shadow: 0 6px 22px rgba(250, 204, 21, 0.26);
  transition: transform 110ms ease, background-color 140ms ease;
}

.os-play-story-btn:hover {
  background: #fde047;
  transform: translateY(-1px);
}

.os-ambience-btn:focus-visible,
.os-skip-btn:focus-visible,
.os-dot:focus-visible,
.os-prev-btn:focus-visible,
.os-next-btn:focus-visible,
.os-explore-btn:focus-visible,
.os-play-story-btn:focus-visible {
  outline: 2px solid #facc15;
  outline-offset: 2px;
}

@media (max-height: 760px) {
  .os-backdrop {
    padding: max(8px, env(safe-area-inset-top, 0px)) max(12px, env(safe-area-inset-right, 0px))
      max(8px, env(safe-area-inset-bottom, 0px)) max(12px, env(safe-area-inset-left, 0px));
  }

  .os-dialog {
    max-height: calc(100dvh - 16px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
  }

  .os-header {
    padding: 8px 14px;
    flex-shrink: 0;
  }

  .os-artwork-wrap {
    padding: 8px 14px 0;
    flex-shrink: 0;
  }

  .os-artwork-frame {
    max-height: 30dvh;
  }

  .os-body {
    padding: 8px 14px 8px;
    gap: 4px;
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
  }

  .os-beat-title {
    font-size: 17px;
    line-height: 1.22;
  }

  .os-beat-narrative {
    font-size: 13px;
    line-height: 1.42;
  }

  .os-footer {
    position: sticky;
    bottom: 0;
    z-index: 4;
    flex-shrink: 0;
    padding: 8px 14px max(10px, env(safe-area-inset-bottom, 0px));
    gap: 8px;
    background: rgba(18, 16, 20, 0.96);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
  }

  .os-prev-btn,
  .os-next-btn,
  .os-explore-btn,
  .os-play-story-btn {
    min-height: 44px;
  }
}

@media (max-width: 767px) {
  .os-backdrop {
    padding: max(8px, env(safe-area-inset-top, 0px)) max(10px, env(safe-area-inset-right, 0px))
      max(8px, env(safe-area-inset-bottom, 0px)) max(10px, env(safe-area-inset-left, 0px));
  }

  .os-dialog {
    max-height: calc(100dvh - 16px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
    border-radius: 14px;
  }

  .os-header {
    padding: 8px 12px;
    gap: 6px;
    flex-shrink: 0;
  }

  .os-brand-tag {
    font-size: 10px;
  }

  .os-ambience-btn,
  .os-skip-btn {
    min-height: 40px;
    padding: 6px 10px;
  }

  .os-artwork-wrap {
    padding: 8px 12px 0;
    flex-shrink: 0;
  }

  .os-artwork-frame {
    max-height: 30dvh;
  }

  .os-body {
    padding: 10px 12px 8px;
    gap: 5px;
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
  }

  .os-beat-title {
    font-size: 17px;
    line-height: 1.22;
  }

  .os-beat-narrative {
    font-size: 13px;
    line-height: 1.44;
  }

  .os-footer {
    position: sticky;
    bottom: 0;
    z-index: 4;
    flex-shrink: 0;
    padding: 10px 12px max(10px, env(safe-area-inset-bottom, 0px));
    gap: 8px;
    background: rgba(18, 16, 20, 0.96);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
  }

  .os-prev-btn,
  .os-next-btn,
  .os-explore-btn,
  .os-play-story-btn {
    min-height: 44px;
  }

  .os-kbd-hint {
    display: none;
  }

  .os-final-actions {
    flex-direction: column-reverse;
    align-items: stretch;
    gap: 8px;
  }

  .os-play-story-btn,
  .os-explore-btn {
    width: 100%;
  }
}

@media (max-width: 767px) and (max-height: 620px) {
  .os-artwork-frame {
    max-height: 24dvh;
  }
}

@media (prefers-reduced-motion: reduce) {
  .os-backdrop,
  .os-dialog,
  .os-art-slide {
    animation: none !important;
    transition: none !important;
  }
}
`;

function clampBeatIndex(index: number): number {
  const max = Math.max(0, OPENING_STORY_BEATS.length - 1);
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(max, Math.round(index)));
}

function ensureOpeningStoryStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(OPENING_STORY_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = OPENING_STORY_STYLE_ID;
  style.textContent = OPENING_STORY_SCOPED_CSS;
  document.head.appendChild(style);
}

export class OpeningStoryModal {
  private readonly root: HTMLElement;
  private readonly storage: IStorageService;
  private readonly audio: IAudioEngine;
  private readonly callbacks: OpeningStoryModalCallbacks;

  private backdrop: HTMLDivElement | null = null;
  private dialog: HTMLDivElement | null = null;
  private currentBeat = 0;
  private openState = false;
  private previouslyFocused: HTMLElement | null = null;

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.openState) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.audio.playUiTap();
      this.close(true);
      this.callbacks.onSkipToStreet();
      return;
    }

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (this.currentBeat < OPENING_STORY_BEATS.length - 1) {
        this.audio.playUiTap();
        this.goToBeat(this.currentBeat + 1);
      }
      return;
    }

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (this.currentBeat > 0) {
        this.audio.playUiTap();
        this.goToBeat(this.currentBeat - 1);
      }
      return;
    }

    if (e.key === ' ' || e.key === 'Spacebar') {
      const targetEl = e.target instanceof HTMLElement ? e.target : null;
      const focusedButton = targetEl?.closest('button');
      if (focusedButton && focusedButton.dataset.testid !== 'intro-next-btn') {
        // Allow Space to activate whichever other button currently holds focus
        return;
      }
      if (this.currentBeat < OPENING_STORY_BEATS.length - 1) {
        e.preventDefault();
        this.audio.playUiTap();
        this.goToBeat(this.currentBeat + 1);
      }
    }
  };

  constructor(
    root: HTMLElement,
    storage: IStorageService,
    audio: IAudioEngine,
    callbacks: OpeningStoryModalCallbacks,
  ) {
    this.root = root;
    this.storage = storage;
    this.audio = audio;
    this.callbacks = callbacks;
  }

  open(initialBeat = 0): void {
    const nextBeat = clampBeatIndex(initialBeat);
    if (this.openState && this.backdrop && this.backdrop.isConnected) {
      this.goToBeat(nextBeat);
      return;
    }

    ensureOpeningStoryStyles();
    this.previouslyFocused =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    this.currentBeat = nextBeat;
    this.openState = true;

    const backdrop = document.createElement('div');
    backdrop.className = 'os-backdrop';
    backdrop.setAttribute('data-testid', 'opening-story-modal');
    backdrop.setAttribute('data-scroll-lock', 'true');
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'os-beat-title');

    backdrop.innerHTML = this.renderModalMarkup(this.currentBeat);

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) {
        this.audio.playUiTap();
        this.close(true);
        this.callbacks.onSkipToStreet();
      }
    });

    this.backdrop = backdrop;
    this.dialog = backdrop.querySelector<HTMLDivElement>('.os-dialog');
    this.bindControls();
    this.root.appendChild(backdrop);
    syncBodyScrollLock();
    this.syncAmbienceButton();

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.handleKeyDown);
    }

    this.dialog?.focus({ preventScroll: true });
    this.callbacks.onBeatChange?.(this.currentBeat);
  }

  close(markSeen = true): void {
    if (markSeen && this.openState) {
      this.storage.markIntroStorySeen();
    }
    this.openState = false;

    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.handleKeyDown);
    }

    if (this.backdrop) {
      this.backdrop.remove();
      this.backdrop = null;
    }
    this.dialog = null;
    syncBodyScrollLock();

    if (this.previouslyFocused && this.previouslyFocused.isConnected) {
      this.previouslyFocused.focus({ preventScroll: true });
    }
    this.previouslyFocused = null;
  }

  isOpen(): boolean {
    return this.openState && this.backdrop !== null && this.backdrop.isConnected;
  }

  destroy(): void {
    this.close(false);
    if (typeof document !== 'undefined' && !document.querySelector('[data-testid="opening-story-modal"]')) {
      document.getElementById(OPENING_STORY_STYLE_ID)?.remove();
    }
  }

  private renderModalMarkup(activeBeatIndex: number): string {
    const beat = OPENING_STORY_BEATS[activeBeatIndex] ?? OPENING_STORY_BEATS[0];
    const isFirst = activeBeatIndex === 0;
    const isLast = activeBeatIndex === OPENING_STORY_BEATS.length - 1;
    const ambienceOn = this.audio.isEveningAmbienceOn?.() ?? false;

    const slidesHtml = OPENING_STORY_BEATS.map(
      (b, idx) => `
        <div
          class="os-art-slide ${idx === activeBeatIndex ? 'os-art-slide--active' : ''}"
          data-slide-index="${idx}"
          aria-hidden="${idx === activeBeatIndex ? 'false' : 'true'}"
        >
          <div class="os-art-fallback">
            ${renderVillageSceneFallbackSvg('os-art-fallback-svg')}
          </div>
          <img
            class="os-art-img"
            src="${escapeHtml(b.artworkPath)}"
            alt="${escapeHtml(b.artworkAlt)}"
            loading="eager"
            decoding="async"
          >
        </div>
      `,
    ).join('');

    const dotsHtml = OPENING_STORY_BEATS.map((b, idx) => {
      const active = idx === activeBeatIndex;
      return `
        <button
          type="button"
          class="os-dot ${active ? 'os-dot--active' : ''}"
          data-testid="intro-dot-${idx}"
          data-dot-index="${idx}"
          role="tab"
          aria-selected="${active ? 'true' : 'false'}"
          aria-label="Memory ${b.beatNumber}: ${escapeHtml(b.timeLabel)}"
        ></button>
      `;
    }).join('');

    return `
      <div class="os-dialog" data-beat="${beat.beatNumber}" tabindex="-1">
        <header class="os-header">
          <div class="os-brand-tag">
            <span class="os-brand-dot" aria-hidden="true"></span>
            <span>1998 · Before the Streetlights Hum</span>
          </div>
          <div class="os-header-actions">
            <button
              type="button"
              class="os-ambience-btn ${ambienceOn ? 'os-ambience-btn--active' : ''}"
              data-testid="intro-ambience-btn"
              aria-pressed="${ambienceOn ? 'true' : 'false'}"
            >
              <span aria-hidden="true">🌙</span>
              <span data-role="ambience-label">${ambienceOn ? '90s Dusk Audio · On' : '90s Dusk Audio'}</span>
            </button>
            <button
              type="button"
              class="os-skip-btn"
              data-testid="intro-skip-btn"
            >
              Skip to Street →
            </button>
          </div>
        </header>

        <div class="os-artwork-wrap">
          <div class="os-artwork-frame">
            ${slidesHtml}
            <div class="os-art-dusk-overlay"></div>
            <span class="os-time-pill" data-testid="intro-time-pill">${escapeHtml(beat.timeLabel)}</span>
          </div>
        </div>

        <div class="os-body">
          <div class="os-beat-kicker" data-testid="intro-beat-kicker">${escapeHtml(beat.kicker)}</div>
          <h2 class="os-beat-title" id="os-beat-title" data-testid="intro-beat-title">${escapeHtml(
            beat.headline,
          )}</h2>
          <p class="os-beat-narrative" data-testid="intro-beat-narrative">${escapeHtml(
            beat.narrative,
          )}</p>
        </div>

        <footer class="os-footer">
          <div class="os-nav-row">
            <button
              type="button"
              class="os-prev-btn"
              data-testid="intro-prev-btn"
              ${isFirst ? 'disabled' : ''}
            >
              ← Back
            </button>

            <div class="os-dots" role="tablist" aria-label="Story Memories">
              ${dotsHtml}
            </div>

            <button
              type="button"
              class="os-next-btn"
              data-testid="intro-next-btn"
              ${isLast ? 'hidden' : ''}
            >
              Next Memory →
            </button>
            ${
              isLast
                ? '<span class="os-kbd-hint" data-role="beat-final-hint">Final Memory · 3 / 3</span>'
                : '<span class="os-kbd-hint" data-role="beat-final-hint" hidden>Final Memory · 3 / 3</span>'
            }
          </div>

          <div class="os-final-actions" data-role="final-actions" ${isLast ? '' : 'hidden'}>
            <button
              type="button"
              class="os-explore-btn"
              data-testid="intro-explore-btn"
            >
              Explore All 4 Village Games
            </button>
            <button
              type="button"
              class="os-play-story-btn"
              data-testid="intro-play-story-btn"
            >
              Play the 1998 Story ▶
            </button>
          </div>
        </footer>
      </div>
    `;
  }

  private bindControls(): void {
    if (!this.backdrop) return;

    // Graceful SVG fallback whenever any artwork image fails to load, and hide fallback once decoded
    this.backdrop.querySelectorAll<HTMLImageElement>('.os-art-img').forEach((img) => {
      const fallback = img.parentElement?.querySelector<HTMLElement>('.os-art-fallback');
      img.addEventListener('load', () => {
        if (fallback) fallback.style.opacity = '0';
      });
      img.addEventListener('error', () => {
        img.style.display = 'none';
        if (fallback) fallback.style.opacity = '1';
      });
      if (img.complete && img.naturalWidth > 0 && fallback) {
        fallback.style.opacity = '0';
      }
    });

    this.backdrop
      .querySelector<HTMLButtonElement>('[data-testid="intro-skip-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.close(true);
        this.callbacks.onSkipToStreet();
      });

    this.backdrop
      .querySelector<HTMLButtonElement>('[data-testid="intro-ambience-btn"]')
      ?.addEventListener('click', () => {
        if (this.callbacks.onToggleAmbience) {
          this.callbacks.onToggleAmbience();
        } else {
          this.audio.unlock();
          this.audio.toggleEveningAmbience?.();
          this.audio.playUiTap();
        }
        this.syncAmbienceButton();
        queueMicrotask(() => {
          if (this.openState) {
            this.syncAmbienceButton();
          }
        });
      });

    this.backdrop
      .querySelector<HTMLButtonElement>('[data-testid="intro-prev-btn"]')
      ?.addEventListener('click', () => {
        if (this.currentBeat <= 0) return;
        this.audio.playUiTap();
        this.goToBeat(this.currentBeat - 1);
      });

    this.backdrop
      .querySelector<HTMLButtonElement>('[data-testid="intro-next-btn"]')
      ?.addEventListener('click', () => {
        if (this.currentBeat >= OPENING_STORY_BEATS.length - 1) return;
        this.audio.playUiTap();
        this.goToBeat(this.currentBeat + 1);
      });

    this.backdrop.querySelectorAll<HTMLButtonElement>('[data-dot-index]').forEach((dotBtn) => {
      dotBtn.addEventListener('click', () => {
        const idx = Number(dotBtn.dataset.dotIndex);
        if (!Number.isFinite(idx) || idx === this.currentBeat) return;
        this.audio.playUiTap();
        this.goToBeat(idx);
      });
    });

    this.backdrop
      .querySelector<HTMLButtonElement>('[data-testid="intro-play-story-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.close(true);
        this.callbacks.onPlayStory();
      });

    this.backdrop
      .querySelector<HTMLButtonElement>('[data-testid="intro-explore-btn"]')
      ?.addEventListener('click', () => {
        this.audio.playUiTap();
        this.close(true);
        this.callbacks.onExploreGames();
      });

    let swipeStart: { x: number; y: number } | null = null;

    const handleSwipeEnd = (endX: number, endY: number): void => {
      if (!this.openState || !swipeStart) return;
      const dx = endX - swipeStart.x;
      const dy = endY - swipeStart.y;
      swipeStart = null;
      if (Math.abs(dx) <= 45 || Math.abs(dx) <= Math.abs(dy) * 1.15) return;
      if (dx < 0 && this.currentBeat < OPENING_STORY_BEATS.length - 1) {
        this.audio.playUiTap();
        this.goToBeat(this.currentBeat + 1);
      } else if (dx > 0 && this.currentBeat > 0) {
        this.audio.playUiTap();
        this.goToBeat(this.currentBeat - 1);
      }
    };

    this.dialog?.addEventListener(
      'touchstart',
      (ev: TouchEvent) => {
        if (ev.touches.length !== 1) {
          swipeStart = null;
          return;
        }
        const touch = ev.touches[0];
        swipeStart = { x: touch.clientX, y: touch.clientY };
      },
      { passive: true },
    );

    this.dialog?.addEventListener(
      'touchend',
      (ev: TouchEvent) => {
        const touch = ev.changedTouches[0];
        if (!touch) return;
        handleSwipeEnd(touch.clientX, touch.clientY);
      },
      { passive: true },
    );

    this.dialog?.addEventListener('touchcancel', () => {
      swipeStart = null;
    });

    this.dialog?.addEventListener('pointerdown', (ev: PointerEvent) => {
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      swipeStart = { x: ev.clientX, y: ev.clientY };
    });

    this.dialog?.addEventListener('pointerup', (ev: PointerEvent) => {
      handleSwipeEnd(ev.clientX, ev.clientY);
    });

    this.dialog?.addEventListener('pointercancel', () => {
      swipeStart = null;
    });
  }

  private goToBeat(index: number): void {
    const nextBeat = clampBeatIndex(index);
    const activeEl =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    this.currentBeat = nextBeat;
    this.updateBeatView(nextBeat);

    // Keep keyboard focus inside visible controls when Next/Prev disables or hides
    if (this.backdrop && activeEl) {
      if (nextBeat === OPENING_STORY_BEATS.length - 1 && activeEl.dataset.testid === 'intro-next-btn') {
        this.backdrop
          .querySelector<HTMLButtonElement>('[data-testid="intro-play-story-btn"]')
          ?.focus({ preventScroll: true });
      } else if (nextBeat === 0 && activeEl.dataset.testid === 'intro-prev-btn') {
        this.backdrop
          .querySelector<HTMLButtonElement>('[data-testid="intro-next-btn"]')
          ?.focus({ preventScroll: true });
      }
    }

    this.callbacks.onBeatChange?.(nextBeat);
  }

  private updateBeatView(activeBeatIndex: number): void {
    if (!this.backdrop) return;
    const beat = OPENING_STORY_BEATS[activeBeatIndex] ?? OPENING_STORY_BEATS[0];
    const isFirst = activeBeatIndex === 0;
    const isLast = activeBeatIndex === OPENING_STORY_BEATS.length - 1;

    this.dialog?.setAttribute('data-beat', String(beat.beatNumber));

    this.backdrop.querySelectorAll<HTMLElement>('.os-art-slide').forEach((slide) => {
      const idx = Number(slide.dataset.slideIndex);
      const active = idx === activeBeatIndex;
      slide.classList.toggle('os-art-slide--active', active);
      slide.setAttribute('aria-hidden', active ? 'false' : 'true');
    });

    const timePill = this.backdrop.querySelector<HTMLElement>('[data-testid="intro-time-pill"]');
    if (timePill) timePill.textContent = beat.timeLabel;

    const kicker = this.backdrop.querySelector<HTMLElement>('[data-testid="intro-beat-kicker"]');
    if (kicker) kicker.textContent = beat.kicker;

    const title = this.backdrop.querySelector<HTMLElement>('[data-testid="intro-beat-title"]');
    if (title) title.textContent = beat.headline;

    const narrative = this.backdrop.querySelector<HTMLElement>(
      '[data-testid="intro-beat-narrative"]',
    );
    if (narrative) narrative.textContent = beat.narrative;

    this.backdrop.querySelectorAll<HTMLButtonElement>('[data-dot-index]').forEach((dotBtn) => {
      const idx = Number(dotBtn.dataset.dotIndex);
      const active = idx === activeBeatIndex;
      dotBtn.classList.toggle('os-dot--active', active);
      dotBtn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    const prevBtn = this.backdrop.querySelector<HTMLButtonElement>('[data-testid="intro-prev-btn"]');
    if (prevBtn) prevBtn.disabled = isFirst;

    const nextBtn = this.backdrop.querySelector<HTMLButtonElement>('[data-testid="intro-next-btn"]');
    if (nextBtn) nextBtn.hidden = isLast;

    const finalHint = this.backdrop.querySelector<HTMLElement>('[data-role="beat-final-hint"]');
    if (finalHint) finalHint.hidden = !isLast;

    const finalActions = this.backdrop.querySelector<HTMLElement>('[data-role="final-actions"]');
    if (finalActions) finalActions.hidden = !isLast;
  }

  private syncAmbienceButton(): void {
    if (!this.backdrop) return;
    const btn = this.backdrop.querySelector<HTMLButtonElement>(
      '[data-testid="intro-ambience-btn"]',
    );
    if (!btn) return;
    const on = this.audio.isEveningAmbienceOn?.() ?? false;
    btn.classList.toggle('os-ambience-btn--active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    const label = btn.querySelector<HTMLElement>('[data-role="ambience-label"]');
    if (label) {
      label.textContent = on ? '90s Dusk Audio · On' : '90s Dusk Audio';
    }
  }
}
