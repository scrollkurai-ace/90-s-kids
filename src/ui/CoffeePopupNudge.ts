import { analytics, type AnalyticsRingBuffer } from '../engine/analytics';
import type { IAudioEngine } from '../engine/types';
import { renderCoffeeCupSvg } from './CoffeeSupportModal';

export const COFFEE_NUDGE_STORAGE_KEY = 'gully_coffee_nudge_v2';
export const COFFEE_NUDGE_ARRIVAL_DELAY_MS = 3_000;
export const COFFEE_NUDGE_POST_GAME_DELAY_MS = 1_500;
export const COFFEE_NUDGE_LONG_PLAY_MS = 30_000;
export const COFFEE_NUDGE_ELAPSED_RETRIGGER_MS = 150_000;
export const COFFEE_NUDGE_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const COFFEE_NUDGE_SUPPORT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
export const COFFEE_NUDGE_MAX_SESSION_POPUPS = 3;

const COFFEE_NUDGE_STYLE_ID = 'gully-coffee-nudge-styles';

export type CoffeeNudgeTrigger =
  | 'arrival'
  | 'post_game'
  | 'round_complete'
  | 'upcoming_vote'
  | 'browse_timer';

export interface CoffeeNudgePersistedState {
  lastDismissedAt: number;
  roundsSinceLastDismiss: number;
  supportedOrOpenedAt: number;
}

export interface CoffeeNudgeEligibilityState {
  nowMs: number;
  cooldownUntilMs: number;
  sessionDismissed: boolean;
  isGameplayActive: boolean;
  isModalOpen: boolean;
  isAlreadyVisible: boolean;
}

export interface CoffeeNudgeScheduleDecision {
  shouldSchedule: boolean;
  trigger: 'arrival' | 'post_game' | null;
  delayMs: number;
}

export interface CoffeePopupNudgeOptions {
  onOpenSupport: () => void;
  isGameplayActive: () => boolean;
  isModalOpen: () => boolean;
  analyticsClient?: AnalyticsRingBuffer;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  nowFn?: () => number;
}

export function shouldShowCoffeeNudge(state: CoffeeNudgeEligibilityState): boolean {
  if (state.sessionDismissed) return false;
  if (state.isGameplayActive) return false;
  if (state.isModalOpen) return false;
  if (state.isAlreadyVisible) return false;
  if (!Number.isFinite(state.nowMs)) return false;
  if (Number.isFinite(state.cooldownUntilMs) && state.nowMs < state.cooldownUntilMs) {
    return false;
  }
  return true;
}

export function isSupporterSuppressed(
  persisted: CoffeeNudgePersistedState,
  nowMs: number,
): boolean {
  if (!Number.isFinite(nowMs) || persisted.supportedOrOpenedAt <= 0) {
    return false;
  }
  return nowMs - persisted.supportedOrOpenedAt < COFFEE_NUDGE_SUPPORT_COOLDOWN_MS;
}

export function isPostGameRetriggerReady(
  persisted: CoffeeNudgePersistedState,
  nowMs: number,
): boolean {
  if (persisted.roundsSinceLastDismiss >= 2) {
    return true;
  }
  if (
    persisted.lastDismissedAt > 0 &&
    persisted.roundsSinceLastDismiss >= 1 &&
    Number.isFinite(nowMs) &&
    nowMs - persisted.lastDismissedAt >= COFFEE_NUDGE_ELAPSED_RETRIGGER_MS
  ) {
    return true;
  }
  return false;
}

export function evaluateCoffeeNudgeSchedule(params: {
  persisted: CoffeeNudgePersistedState;
  nowMs: number;
  sessionShownCount: number;
  arrivalDismissedThisSession: boolean;
  isGameplayActive: boolean;
  isModalOpen: boolean;
  isAlreadyVisible: boolean;
}): CoffeeNudgeScheduleDecision {
  const {
    persisted,
    nowMs,
    sessionShownCount,
    arrivalDismissedThisSession,
    isGameplayActive,
    isModalOpen,
    isAlreadyVisible,
  } = params;

  if (
    !Number.isFinite(nowMs) ||
    isGameplayActive ||
    isModalOpen ||
    isAlreadyVisible ||
    sessionShownCount >= COFFEE_NUDGE_MAX_SESSION_POPUPS ||
    isSupporterSuppressed(persisted, nowMs)
  ) {
    return { shouldSchedule: false, trigger: null, delayMs: 0 };
  }

  if (isPostGameRetriggerReady(persisted, nowMs)) {
    return {
      shouldSchedule: true,
      trigger: 'post_game',
      delayMs: COFFEE_NUDGE_POST_GAME_DELAY_MS,
    };
  }

  const dismissedRecently =
    persisted.lastDismissedAt > 0 && nowMs - persisted.lastDismissedAt < COFFEE_NUDGE_COOLDOWN_MS;

  if (!arrivalDismissedThisSession && !dismissedRecently && sessionShownCount === 0) {
    return {
      shouldSchedule: true,
      trigger: 'arrival',
      delayMs: COFFEE_NUDGE_ARRIVAL_DELAY_MS,
    };
  }

  return { shouldSchedule: false, trigger: null, delayMs: 0 };
}

const COFFEE_NUDGE_CSS = `
@keyframes coffee-nudge-enter {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.coffee-nudge-card {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 160;
  width: 340px;
  max-width: calc(100vw - 32px);
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  border-radius: 16px;
  background: #18181b;
  color: #fafafa;
  border: 1px solid rgba(250, 204, 21, 0.24);
  box-shadow: 0 20px 44px rgba(0, 0, 0, 0.48), 0 0 24px rgba(250, 204, 21, 0.12);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  box-sizing: border-box;
  animation: coffee-nudge-enter 220ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

:root[data-theme='day'] .coffee-nudge-card {
  background: #fffbf5;
  color: #1c1917;
  border-color: rgba(180, 83, 9, 0.22);
  box-shadow: 0 18px 40px rgba(68, 38, 12, 0.16), 0 0 0 1px rgba(234, 179, 8, 0.18);
}

.coffee-nudge-top {
  display: flex;
  align-items: flex-start;
  gap: 11px;
}

.coffee-nudge-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  min-width: 44px;
  min-height: 44px;
  border-radius: 12px;
  background: var(--wb-gold, #facc15);
  color: #1c1917;
  box-shadow: 0 4px 12px rgba(250, 204, 21, 0.26);
  flex-shrink: 0;
}

.coffee-nudge-text {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.coffee-nudge-heading {
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: #fafafa;
  line-height: 1.25;
}

:root[data-theme='day'] .coffee-nudge-heading {
  color: #1c1917;
}

.coffee-nudge-copy {
  margin: 0;
  font-size: 12px;
  line-height: 1.42;
  font-weight: 500;
  color: #a1a1aa;
}

:root[data-theme='day'] .coffee-nudge-copy {
  color: #57534e;
}

.coffee-nudge-dismiss {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  min-width: 32px;
  min-height: 32px;
  margin: -4px -4px 0 0;
  border-radius: 9px;
  border: 1px solid #27272a;
  background: rgba(18, 18, 20, 0.72);
  color: #a1a1aa;
  font-size: 15px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  touch-action: manipulation;
  flex-shrink: 0;
}

.coffee-nudge-dismiss:hover {
  color: #fafafa;
  border-color: var(--wb-gold, #facc15);
}

:root[data-theme='day'] .coffee-nudge-dismiss {
  border-color: rgba(180, 83, 9, 0.22);
  background: rgba(247, 239, 226, 0.9);
  color: #57534e;
}

:root[data-theme='day'] .coffee-nudge-dismiss:hover {
  color: #1c1917;
  border-color: #eab308;
}

.coffee-nudge-actions {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 8px;
}

.coffee-nudge-open-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  min-height: 44px;
  padding: 9px 12px;
  border-radius: 10px;
  border: none;
  background: var(--wb-gold, #facc15);
  color: #1c1917;
  font-size: 12.5px;
  font-weight: 800;
  cursor: pointer;
  touch-action: manipulation;
  white-space: nowrap;
}

.coffee-nudge-open-btn:hover {
  background: var(--wb-gold-deep, #eab308);
}

.coffee-nudge-later-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 44px;
  padding: 9px 10px;
  border-radius: 10px;
  border: 1px solid #3f3f46;
  background: #121214;
  color: #d4d4d8;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  touch-action: manipulation;
  white-space: nowrap;
}

.coffee-nudge-later-btn:hover {
  border-color: rgba(250, 204, 21, 0.55);
  color: #fafafa;
}

:root[data-theme='day'] .coffee-nudge-later-btn {
  background: #f3e7d5;
  border-color: rgba(146, 64, 14, 0.25);
  color: #44403c;
}

:root[data-theme='day'] .coffee-nudge-later-btn:hover {
  background: #efe2cd;
  color: #1c1917;
}

@media (max-width: 767px) {
  @keyframes coffee-nudge-enter {
    from {
      opacity: 0;
      transform: translate(-50%, 12px);
    }
    to {
      opacity: 1;
      transform: translate(-50%, 0);
    }
  }

  .coffee-nudge-card {
    left: 50%;
    right: auto;
    transform: translateX(-50%);
    bottom: calc(74px + env(safe-area-inset-bottom, 0px));
    width: min(92vw, 390px);
    max-width: calc(100vw - 16px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .coffee-nudge-card {
    animation: none;
  }
}
`;

export function ensureCoffeeNudgeStyles(): void {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return;
  }
  const head = document.head;
  if (!head || typeof head.appendChild !== 'function') {
    return;
  }
  if (
    typeof document.getElementById === 'function' &&
    document.getElementById(COFFEE_NUDGE_STYLE_ID)
  ) {
    return;
  }
  const styleEl = document.createElement('style');
  if (!styleEl) return;
  styleEl.id = COFFEE_NUDGE_STYLE_ID;
  styleEl.textContent = COFFEE_NUDGE_CSS;
  head.appendChild(styleEl);
}

export class CoffeePopupNudge {
  private readonly root: HTMLElement;
  private readonly audio: IAudioEngine;
  private readonly onOpenSupport: () => void;
  private readonly isGameplayActive: () => boolean;
  private readonly isModalOpen: () => boolean;
  private readonly analyticsClient: AnalyticsRingBuffer;
  private readonly storage?: Pick<Storage, 'getItem' | 'setItem'>;
  private readonly nowFn: () => number;

  private cardEl: HTMLDivElement | null = null;
  private sessionDismissed = false;
  private arrivalDismissedThisSession = false;
  private sessionShownCount = 0;
  private scheduleTimerId: ReturnType<typeof globalThis.setTimeout> | null = null;
  private currentGameStartedAt: number | null = null;
  private roundsCompletedInCurrentGame = 0;
  private destroyed = false;

  constructor(
    root: HTMLElement,
    audio: IAudioEngine,
    options: CoffeePopupNudgeOptions,
  ) {
    this.root = root;
    this.audio = audio;
    this.onOpenSupport = options.onOpenSupport;
    this.isGameplayActive = options.isGameplayActive;
    this.isModalOpen = options.isModalOpen;
    this.analyticsClient = options.analyticsClient ?? analytics;
    this.storage = options.storage;
    this.nowFn = options.nowFn ?? (() => Date.now());
  }

  public isVisible(): boolean {
    return this.cardEl !== null && this.cardEl.isConnected !== false;
  }

  public isSessionDismissed(): boolean {
    return this.sessionDismissed;
  }

  public canShowNow(): boolean {
    return !this.destroyed && !this.isGameplayActive() && !this.isModalOpen() && !this.isVisible();
  }

  public getSessionShownCount(): number {
    return this.sessionShownCount;
  }

  public getPersistedState(): CoffeeNudgePersistedState {
    const fallback: CoffeeNudgePersistedState = {
      lastDismissedAt: 0,
      roundsSinceLastDismiss: 0,
      supportedOrOpenedAt: 0,
    };
    const store = this.getStorage();
    if (!store) return fallback;
    try {
      const raw = store.getItem(COFFEE_NUDGE_STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<CoffeeNudgePersistedState>;
      return {
        lastDismissedAt:
          typeof parsed.lastDismissedAt === 'number' && Number.isFinite(parsed.lastDismissedAt)
            ? parsed.lastDismissedAt
            : 0,
        roundsSinceLastDismiss:
          typeof parsed.roundsSinceLastDismiss === 'number' &&
          Number.isFinite(parsed.roundsSinceLastDismiss)
            ? Math.max(0, Math.floor(parsed.roundsSinceLastDismiss))
            : 0,
        supportedOrOpenedAt:
          typeof parsed.supportedOrOpenedAt === 'number' &&
          Number.isFinite(parsed.supportedOrOpenedAt)
            ? parsed.supportedOrOpenedAt
            : 0,
      };
    } catch {
      return fallback;
    }
  }

  public clearPendingTimer(): void {
    if (this.scheduleTimerId !== null) {
      globalThis.clearTimeout(this.scheduleTimerId);
      this.scheduleTimerId = null;
    }
  }

  public notifyGameLaunched(): void {
    this.clearPendingTimer();
    this.hide();
    this.currentGameStartedAt = this.nowFn();
    this.roundsCompletedInCurrentGame = 0;
  }

  public notifyRoundCompleted(): void {
    this.roundsCompletedInCurrentGame += 1;
    const state = this.getPersistedState();
    this.writePersistedState({
      ...state,
      roundsSinceLastDismiss: state.roundsSinceLastDismiss + 1,
    });
  }

  public notifyReturnedHomeFromGame(): void {
    const nowMs = this.nowFn();
    const elapsedMs =
      this.currentGameStartedAt !== null ? Math.max(0, nowMs - this.currentGameStartedAt) : 0;
    if (this.roundsCompletedInCurrentGame === 0 && elapsedMs >= COFFEE_NUDGE_LONG_PLAY_MS) {
      const state = this.getPersistedState();
      this.writePersistedState({
        ...state,
        roundsSinceLastDismiss: state.roundsSinceLastDismiss + 1,
      });
    }
    this.currentGameStartedAt = null;
    this.roundsCompletedInCurrentGame = 0;
    this.notifyHomeLanded();
  }

  public notifyHomeLanded(): void {
    if (this.destroyed) return;
    this.clearPendingTimer();

    const nowMs = this.nowFn();
    const persisted = this.getPersistedState();
    const decision = evaluateCoffeeNudgeSchedule({
      persisted,
      nowMs,
      sessionShownCount: this.sessionShownCount,
      arrivalDismissedThisSession: this.arrivalDismissedThisSession,
      isGameplayActive: this.isGameplayActive(),
      isModalOpen: this.isModalOpen(),
      isAlreadyVisible: this.isVisible(),
    });

    if (!decision.shouldSchedule || !decision.trigger) {
      return;
    }

    const trigger = decision.trigger;
    this.scheduleTimerId = globalThis.setTimeout(() => {
      this.scheduleTimerId = null;
      if (!this.canShowNow()) {
        return;
      }
      const latest = this.getPersistedState();
      const currentNow = this.nowFn();
      if (
        this.sessionShownCount >= COFFEE_NUDGE_MAX_SESSION_POPUPS ||
        isSupporterSuppressed(latest, currentNow)
      ) {
        return;
      }
      this.show(trigger);
    }, decision.delayMs);
  }

  public markSupportedOrOpened(): void {
    this.clearPendingTimer();
    this.hide();
    const nowMs = this.nowFn();
    const state = this.getPersistedState();
    this.sessionDismissed = true;
    this.arrivalDismissedThisSession = true;
    this.writePersistedState({
      ...state,
      lastDismissedAt: nowMs,
      roundsSinceLastDismiss: 0,
      supportedOrOpenedAt: nowMs,
    });
  }

  public show(trigger: CoffeeNudgeTrigger): boolean {
    const nowMs = this.nowFn();
    const persisted = this.getPersistedState();

    if (
      !this.canShowNow() ||
      this.sessionShownCount >= COFFEE_NUDGE_MAX_SESSION_POPUPS ||
      isSupporterSuppressed(persisted, nowMs)
    ) {
      return false;
    }

    if (trigger === 'browse_timer' || trigger === 'upcoming_vote') {
      if (this.sessionDismissed) return false;
    }

    ensureCoffeeNudgeStyles();
    this.clearPendingTimer();
    this.hide();

    const copyText =
      trigger === 'post_game' || trigger === 'round_complete'
        ? 'Had fun reliving 1998? ☕ Grab me a coffee to help build the next community-voted classic!'
        : 'Support me via UPI or Buy Me a Coffee so I can keep 1998 free forever. No sign-up, no ads.';

    const card = document.createElement('div');
    card.className = 'coffee-nudge-card';
    card.setAttribute('data-testid', 'coffee-popup-nudge');
    card.setAttribute('data-trigger', trigger);
    card.setAttribute('role', 'region');
    card.setAttribute('aria-label', 'Support Gully Legends');

    card.innerHTML = `
      <div class="coffee-nudge-top">
        <div class="coffee-nudge-badge" aria-hidden="true">${renderCoffeeCupSvg(22)}</div>
        <div class="coffee-nudge-text">
          <div class="coffee-nudge-heading" data-testid="coffee-nudge-heading">LOVE GULLY LEGENDS?</div>
          <p class="coffee-nudge-copy">${copyText}</p>
        </div>
        <button
          type="button"
          class="coffee-nudge-dismiss"
          data-testid="coffee-nudge-dismiss-btn"
          aria-label="Dismiss coffee support reminder"
        >×</button>
      </div>
      <div class="coffee-nudge-actions">
        <button
          type="button"
          class="coffee-nudge-open-btn"
          data-testid="coffee-nudge-open-btn"
        >
          ${renderCoffeeCupSvg(16)}
          <span>Grab me a coffee</span>
        </button>
        <button
          type="button"
          class="coffee-nudge-later-btn"
          data-testid="coffee-nudge-later-btn"
        >Maybe later</button>
      </div>
    `;

    const dismissHandler = (): void => {
      this.audio.playUiTap();
      this.recordDismissal();
      this.hide();
    };

    const dismissBtn = card.querySelector<HTMLButtonElement>(
      '[data-testid="coffee-nudge-dismiss-btn"]',
    );
    dismissBtn?.addEventListener('click', dismissHandler);

    const laterBtn = card.querySelector<HTMLButtonElement>(
      '[data-testid="coffee-nudge-later-btn"]',
    );
    laterBtn?.addEventListener('click', dismissHandler);

    const openBtn = card.querySelector<HTMLButtonElement>('[data-testid="coffee-nudge-open-btn"]');
    openBtn?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.markSupportedOrOpened();
      this.onOpenSupport();
    });

    this.sessionShownCount += 1;
    this.cardEl = card;
    this.root.appendChild(card);

    const analyticsTrigger: 'round_complete' | 'upcoming_vote' | 'browse_timer' =
      trigger === 'post_game'
        ? 'round_complete'
        : trigger === 'arrival'
          ? 'browse_timer'
          : trigger;
    this.analyticsClient.trackEvent('coffee_popup_shown', { trigger: analyticsTrigger });
    return true;
  }

  public hide(): void {
    if (this.cardEl) {
      this.cardEl.remove();
      this.cardEl = null;
    }
  }

  public destroy(): void {
    this.destroyed = true;
    this.clearPendingTimer();
    this.hide();
  }

  private recordDismissal(): void {
    this.clearPendingTimer();
    this.sessionDismissed = true;
    this.arrivalDismissedThisSession = true;
    const nowMs = this.nowFn();
    const state = this.getPersistedState();
    this.writePersistedState({
      ...state,
      lastDismissedAt: nowMs,
      roundsSinceLastDismiss: 0,
    });
  }

  private getStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
    if (this.storage) return this.storage;
    try {
      const ls = (globalThis as { localStorage?: Storage }).localStorage;
      if (ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function') {
        return ls;
      }
    } catch {
      return null;
    }
    return null;
  }

  private writePersistedState(next: CoffeeNudgePersistedState): void {
    const store = this.getStorage();
    if (!store) return;
    try {
      store.setItem(COFFEE_NUDGE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage write failure in restricted modes
    }
  }
}
