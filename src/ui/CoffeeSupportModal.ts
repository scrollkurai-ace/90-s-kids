import QRCode from 'qrcode';
import { analytics, type AnalyticsRingBuffer } from '../engine/analytics';
import type { IAudioEngine } from '../engine/types';
import { escapeHtml } from './ComicDialogue';
import { syncBodyScrollLock } from './MarbleLockerModal';

export const CREATOR_UPI_ID = 'balanp212121@oksbi';
export const CREATOR_UPI_NAME = 'Balan';
export const CREATOR_BMAC_URL = 'https://buymeacoffee.com/balan007';
export const COFFEE_MIN_AMOUNT = 10;
export const COFFEE_MAX_AMOUNT = 50000;
export const COFFEE_DEFAULT_AMOUNT = 99;

const COFFEE_TRANSACTION_NOTE = 'Support%20Gully%20Legends%2090s%20Arcade';
const COFFEE_STYLE_ID = 'gully-coffee-support-styles';

export interface CoffeePreset {
  amount: number;
  label: string;
  tag?: string;
}

export const COFFEE_PRESETS: readonly CoffeePreset[] = [
  { amount: 29, label: 'Cutting Chai' },
  { amount: 49, label: 'Filter Coffee' },
  { amount: 99, label: 'Gully Gang Treat', tag: 'Popular' },
  { amount: 199, label: '3D Village Backer' },
];

export type UpiAppId = 'gpay' | 'phonepe' | 'paytm' | 'generic';
export type CoffeeModalSource = 'utility' | 'drawer' | 'milestone' | 'nudge' | 'header';

export function renderCoffeeCupSvg(size = 18): string {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M17 8h1.5a3 3 0 0 1 0 6H17"></path>
    <path d="M4 8h13v7a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8Z"></path>
    <path d="M8 2v2.5"></path>
    <path d="M12 2v2.5"></path>
  </svg>`;
}

export interface CoffeeSupportModalOptions {
  analyticsClient?: AnalyticsRingBuffer;
  qrRenderer?: (canvas: HTMLCanvasElement, text: string) => Promise<void> | void;
  onSupportAction?: () => void;
}

export function isValidCoffeeAmount(raw: unknown): boolean {
  if (typeof raw === 'number') {
    return (
      Number.isFinite(raw) &&
      Number.isInteger(raw) &&
      raw >= COFFEE_MIN_AMOUNT &&
      raw <= COFFEE_MAX_AMOUNT
    );
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return false;
    const parsed = Number(trimmed);
    return (
      Number.isFinite(parsed) &&
      Number.isInteger(parsed) &&
      parsed >= COFFEE_MIN_AMOUNT &&
      parsed <= COFFEE_MAX_AMOUNT
    );
  }
  return false;
}

export function sanitizeCoffeeAmount(raw: unknown): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return COFFEE_DEFAULT_AMOUNT;
    return Math.min(COFFEE_MAX_AMOUNT, Math.max(COFFEE_MIN_AMOUNT, Math.round(raw)));
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return COFFEE_DEFAULT_AMOUNT;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return COFFEE_DEFAULT_AMOUNT;
    return Math.min(COFFEE_MAX_AMOUNT, Math.max(COFFEE_MIN_AMOUNT, Math.round(parsed)));
  }
  return COFFEE_DEFAULT_AMOUNT;
}

export function isMobileUpiUserAgent(userAgent?: string): boolean {
  const ua =
    userAgent !== undefined
      ? userAgent
      : typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
        ? navigator.userAgent
        : '';
  return /Android|iPhone|iPad|iPod/i.test(ua);
}

export function buildUpiAppHref(
  app: UpiAppId,
  amount: number,
  userAgent?: string,
): string {
  const safeAmount = sanitizeCoffeeAmount(amount);
  const params = `pa=${CREATOR_UPI_ID}&pn=${CREATOR_UPI_NAME}&am=${safeAmount}&cu=INR&tn=${COFFEE_TRANSACTION_NOTE}`;
  const ua =
    userAgent !== undefined
      ? userAgent
      : typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
        ? navigator.userAgent
        : '';

  if (/Android/i.test(ua)) {
    switch (app) {
      case 'gpay':
        return `intent://pay?${params}#Intent;scheme=upi;package=com.google.android.apps.nbu.paisa.user;end`;
      case 'phonepe':
        return `intent://pay?${params}#Intent;scheme=upi;package=com.phonepe.app;end`;
      case 'paytm':
        return `intent://pay?${params}#Intent;scheme=upi;package=net.one97.paytm;end`;
      case 'generic':
      default:
        return `upi://pay?${params}`;
    }
  }

  if (/iPhone|iPad|iPod/i.test(ua)) {
    switch (app) {
      case 'gpay':
        return `tez://upi/pay?${params}`;
      case 'phonepe':
        return `phonepe://pay?${params}`;
      case 'paytm':
        return `paytmmp://pay?${params}`;
      case 'generic':
      default:
        return `upi://pay?${params}`;
    }
  }

  return `upi://pay?${params}`;
}

export function buildUpiPayUri(amount: number, app: UpiAppId = 'generic'): string {
  const safeAmount = sanitizeCoffeeAmount(amount);
  const query = `pa=${CREATOR_UPI_ID}&pn=${CREATOR_UPI_NAME}&am=${safeAmount}&cu=INR&tn=${COFFEE_TRANSACTION_NOTE}`;

  switch (app) {
    case 'gpay':
      return `tez://upi/pay?${query}`;
    case 'phonepe':
      return `phonepe://pay?${query}`;
    case 'paytm':
      return `paytmmp://pay?${query}`;
    case 'generic':
    default:
      return `upi://pay?${query}`;
  }
}

const COFFEE_MODAL_CSS = `
.coffee-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 320;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: rgba(9, 9, 11, 0.72);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  overscroll-behavior: contain;
}

.coffee-modal-dialog {
  width: min(520px, 100%);
  max-height: min(90dvh, 780px);
  display: flex;
  flex-direction: column;
  background: var(--wb-surface, #18181b);
  color: var(--wb-text, #fafafa);
  border: 1px solid var(--wb-border-warm, rgba(250, 204, 21, 0.24));
  border-radius: 16px;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.48), 0 0 28px rgba(250, 204, 21, 0.12);
  overflow: hidden;
  overscroll-behavior: contain;
}

.coffee-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 18px;
  background: var(--wb-surface-alt, rgba(18, 16, 20, 0.84));
  border-bottom: 1px solid var(--wb-border, #27272a);
}

.coffee-modal-title {
  margin: 0;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: -0.01em;
  color: var(--wb-text, #fafafa);
}

.coffee-close-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  padding: 0 10px;
  border-radius: 10px;
  border: 1px solid var(--wb-border-strong, #3f3f46);
  background: var(--wb-bg, #121214);
  color: var(--wb-text-muted, #a1a1aa);
  font-size: 16px;
  font-weight: 700;
  cursor: pointer;
  touch-action: manipulation;
  flex-shrink: 0;
}

.coffee-close-btn:hover {
  color: var(--wb-text, #fafafa);
  border-color: var(--wb-gold, #facc15);
}

.coffee-modal-body {
  padding: 16px 18px 20px;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.coffee-creator-note {
  margin: 0;
  padding: 10px 12px;
  border-radius: 12px;
  background: var(--wb-surface-alt, rgba(18, 16, 20, 0.84));
  border: 1px solid var(--wb-border-warm, rgba(250, 204, 21, 0.16));
  color: var(--wb-text-muted, #a1a1aa);
  font-size: 13px;
  line-height: 1.5;
  font-style: italic;
}

.coffee-step {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.coffee-step-label {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--wb-text-dim, #71717a);
}

.coffee-presets-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.coffee-preset-btn {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 44px;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid var(--wb-border-strong, #3f3f46);
  background: var(--wb-bg, #121214);
  color: var(--wb-text, #fafafa);
  font-size: 13px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  touch-action: manipulation;
  transition: border-color 140ms ease, background 140ms ease, transform 120ms ease;
}

.coffee-preset-btn:hover {
  border-color: var(--wb-gold, #facc15);
}

.coffee-preset-btn--active {
  border-color: var(--wb-gold, #facc15);
  background: rgba(250, 204, 21, 0.14);
  box-shadow: 0 0 0 1px var(--wb-gold, #facc15) inset;
}

.coffee-preset-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.coffee-preset-amount {
  font-weight: 800;
  color: var(--wb-text, #fafafa);
}

.coffee-preset-name {
  font-size: 12px;
  color: var(--wb-text-muted, #a1a1aa);
}

.coffee-preset-tag {
  flex-shrink: 0;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--wb-gold, #facc15);
  color: #1c1917;
  font-size: 10px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.coffee-custom-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.coffee-currency-prefix {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  border-radius: 10px;
  border: 1px solid var(--wb-border-strong, #3f3f46);
  background: var(--wb-surface-alt, rgba(18, 16, 20, 0.84));
  color: var(--wb-gold-deep, #eab308);
  font-weight: 800;
  font-size: 15px;
}

.coffee-custom-input {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 44px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid var(--wb-border-strong, #3f3f46);
  background: var(--wb-bg, #121214);
  color: var(--wb-text, #fafafa);
  font-size: 15px;
  font-weight: 700;
  font-family: inherit;
  box-sizing: border-box;
}

.coffee-amount-hint {
  font-size: 12px;
  color: #f87171;
  min-height: 16px;
}

.coffee-upi-panel {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 14px;
  align-items: center;
  padding: 12px;
  border-radius: 12px;
  border: 1px solid var(--wb-border, #27272a);
  background: var(--wb-surface-alt, rgba(18, 16, 20, 0.84));
}

.coffee-qr-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.coffee-qr-frame {
  padding: 8px;
  border-radius: 12px;
  background: #ffffff;
  border: 2px solid var(--wb-border-warm, rgba(250, 204, 21, 0.35));
  display: flex;
  align-items: center;
  justify-content: center;
}

.coffee-qr-canvas {
  display: block;
  width: 156px;
  height: 156px;
  image-rendering: pixelated;
}

.coffee-qr-caption {
  font-size: 11px;
  font-weight: 600;
  color: var(--wb-text-muted, #a1a1aa);
  text-align: center;
}

.coffee-upi-apps {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.coffee-upi-app-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--wb-border-strong, #3f3f46);
  background: var(--wb-bg, #121214);
  color: var(--wb-text, #fafafa);
  font-size: 12px;
  font-weight: 700;
  text-decoration: none;
  text-align: center;
  cursor: pointer;
  touch-action: manipulation;
  box-sizing: border-box;
}

.coffee-upi-app-btn:hover {
  border-color: var(--wb-gold, #facc15);
  background: rgba(250, 204, 21, 0.12);
}

.coffee-upi-copy-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px dashed var(--wb-border-strong, #3f3f46);
  background: var(--wb-bg, #121214);
}

.coffee-upi-id {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12px;
  font-weight: 700;
  color: var(--wb-text, #fafafa);
  word-break: break-all;
}

.coffee-copy-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 44px;
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid var(--wb-border-warm, rgba(250, 204, 21, 0.32));
  background: var(--wb-surface, #18181b);
  color: var(--wb-text, #fafafa);
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  touch-action: manipulation;
}

.coffee-copy-btn:hover {
  border-color: var(--wb-gold, #facc15);
}

.coffee-copy-toast {
  font-size: 12px;
  font-weight: 700;
  color: var(--wb-green, #4ade80);
}

.coffee-divider {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--wb-text-dim, #71717a);
}

.coffee-divider::before,
.coffee-divider::after {
  content: '';
  flex: 1 1 auto;
  height: 1px;
  background: var(--wb-border, #27272a);
}

.coffee-bmac-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 46px;
  padding: 10px 16px;
  border-radius: 12px;
  background: var(--wb-gold, #facc15);
  color: #1c1917;
  font-size: 14px;
  font-weight: 800;
  text-decoration: none;
  text-align: center;
  cursor: pointer;
  touch-action: manipulation;
  box-sizing: border-box;
  box-shadow: 0 6px 18px rgba(250, 204, 21, 0.22);
}

.coffee-bmac-btn:hover {
  background: var(--wb-gold-deep, #eab308);
}

.coffee-bmac-sublabel {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.35;
  color: var(--wb-text-muted, #a1a1aa);
  text-align: center;
}

.coffee-upi-desktop-hint {
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px solid var(--wb-border-warm, rgba(250, 204, 21, 0.28));
  background: rgba(250, 204, 21, 0.1);
  color: var(--wb-text, #fafafa);
  font-size: 12px;
  line-height: 1.45;
}

.coffee-thankyou-banner {
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--wb-green, #4ade80);
  background: rgba(74, 222, 128, 0.14);
  color: var(--wb-text, #fafafa);
  font-size: 13px;
  font-weight: 700;
  text-align: center;
}

@media (max-width: 640px) {
  .coffee-modal-backdrop {
    align-items: flex-end;
    padding: max(12px, env(safe-area-inset-top, 0px)) max(8px, env(safe-area-inset-right, 0px))
      max(8px, env(safe-area-inset-bottom, 0px)) max(8px, env(safe-area-inset-left, 0px));
  }

  .coffee-modal-dialog {
    width: 100%;
    max-height: 90dvh;
    border-radius: 18px 18px 12px 12px;
  }

  .coffee-modal-body {
    padding: 14px 14px max(18px, env(safe-area-inset-bottom, 0px));
  }

  .coffee-upi-panel {
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
  }

  .coffee-upi-apps {
    width: 100%;
  }
}

@media (max-width: 400px) {
  .coffee-presets-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
`;

export function ensureCoffeeStyles(): void {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return;
  }
  const head = document.head;
  if (!head || typeof head.appendChild !== 'function') {
    return;
  }
  if (typeof document.getElementById === 'function' && document.getElementById(COFFEE_STYLE_ID)) {
    return;
  }
  const styleEl = document.createElement('style');
  if (!styleEl) return;
  styleEl.id = COFFEE_STYLE_ID;
  styleEl.textContent = COFFEE_MODAL_CSS;
  head.appendChild(styleEl);
}

export class CoffeeSupportModal {
  private readonly root: HTMLElement;
  private readonly audio: IAudioEngine;
  private readonly analyticsClient: AnalyticsRingBuffer;
  private readonly qrRenderer?: (canvas: HTMLCanvasElement, text: string) => Promise<void> | void;
  private readonly onSupportAction?: () => void;

  private backdrop: HTMLDivElement | null = null;
  private activeAmount = COFFEE_DEFAULT_AMOUNT;
  private onClose?: () => void;
  private keyListener: ((ev: KeyboardEvent) => void) | null = null;
  private copyToastTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
  private qrRenderSeq = 0;

  constructor(
    root: HTMLElement,
    audio: IAudioEngine,
    options?: CoffeeSupportModalOptions,
  ) {
    this.root = root;
    this.audio = audio;
    this.analyticsClient = options?.analyticsClient ?? analytics;
    this.qrRenderer = options?.qrRenderer;
    this.onSupportAction = options?.onSupportAction;
  }

  public isOpen(): boolean {
    return this.backdrop !== null;
  }

  public open(source: CoffeeModalSource = 'utility', onClose?: () => void): void {
    this.close();
    ensureCoffeeStyles();
    this.onClose = onClose;
    this.activeAmount = COFFEE_DEFAULT_AMOUNT;

    const backdrop = document.createElement('div');
    backdrop.className = 'coffee-modal-backdrop';
    backdrop.setAttribute('data-testid', 'coffee-support-modal');
    backdrop.setAttribute('data-scroll-lock', 'true');
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'coffee-modal-title');

    const presetsHtml = COFFEE_PRESETS.map((preset) => {
      const isSelected = preset.amount === this.activeAmount;
      return `
        <button
          type="button"
          class="coffee-preset-btn ${isSelected ? 'coffee-preset-btn--active' : ''}"
          data-testid="coffee-preset-${preset.amount}"
          data-amount="${preset.amount}"
          aria-pressed="${isSelected ? 'true' : 'false'}"
        >
          <span class="coffee-preset-copy">
            <span class="coffee-preset-amount">₹${preset.amount}</span>
            <span class="coffee-preset-name">${escapeHtml(preset.label)}</span>
          </span>
          ${preset.tag ? `<span class="coffee-preset-tag">${escapeHtml(preset.tag)}</span>` : ''}
        </button>
      `;
    }).join('');

    const genericUri = buildUpiAppHref('generic', this.activeAmount);
    const gpayUri = buildUpiAppHref('gpay', this.activeAmount);
    const phonepeUri = buildUpiAppHref('phonepe', this.activeAmount);
    const paytmUri = buildUpiAppHref('paytm', this.activeAmount);

    backdrop.innerHTML = `
      <div class="coffee-modal-dialog">
        <div class="coffee-modal-header">
          <h2 class="coffee-modal-title" id="coffee-modal-title">☕ Grab Me a Coffee — Fuel 1998</h2>
          <button
            type="button"
            class="coffee-close-btn"
            data-testid="coffee-modal-close-btn"
            aria-label="Close Support Modal"
          >✕</button>
        </div>

        <div class="coffee-modal-body">
          <p class="coffee-creator-note">
            Built solo with love to bring back our 90s village evenings—zero ads, zero login walls. Buy me a cutting chai or coffee to help build the next community-voted classic and the 3D Village!
          </p>

          <div class="coffee-step" data-testid="coffee-section-bmac">
            <span class="coffee-step-label">1. International &amp; Card Support</span>
            <a
              class="coffee-bmac-btn"
              data-testid="coffee-bmac-btn"
              href="${CREATOR_BMAC_URL}"
              target="_blank"
              rel="noopener noreferrer"
            >
              ☕ Support on buymeacoffee.com/balan007 ↗
            </a>
            <p class="coffee-bmac-sublabel" data-testid="coffee-bmac-sublabel">
              Cards, Apple Pay, Google Pay (Global) · Opens buymeacoffee.com
            </p>
          </div>

          <div class="coffee-divider">or support via UPI (India · ₹ INR)</div>

          <div class="coffee-step" data-testid="coffee-section-amount">
            <span class="coffee-step-label">2. Pick or Enter UPI Amount (₹ INR)</span>
            <div class="coffee-presets-grid">
              ${presetsHtml}
            </div>
            <div class="coffee-custom-row">
              <span class="coffee-currency-prefix" aria-hidden="true">₹</span>
              <input
                type="number"
                inputmode="numeric"
                min="${COFFEE_MIN_AMOUNT}"
                max="${COFFEE_MAX_AMOUNT}"
                step="1"
                value="${this.activeAmount}"
                class="coffee-custom-input"
                data-testid="coffee-custom-amount"
                aria-label="Custom support amount in Indian Rupees"
              />
            </div>
            <div class="coffee-amount-hint" data-testid="coffee-amount-hint" hidden></div>
          </div>

          <div class="coffee-step" data-testid="coffee-section-upi">
            <span class="coffee-step-label">3. Scan UPI QR or Tap App</span>
            <div class="coffee-upi-panel">
              <div class="coffee-qr-box">
                <div class="coffee-qr-frame">
                  <canvas
                    class="coffee-qr-canvas"
                    width="156"
                    height="156"
                    data-testid="coffee-upi-qr-canvas"
                    aria-label="Dynamic UPI QR Code for ${CREATOR_UPI_NAME}"
                  ></canvas>
                </div>
                <span class="coffee-qr-caption" data-testid="coffee-qr-amount-label">
                  ₹${this.activeAmount} · ${CREATOR_UPI_NAME}
                </span>
              </div>

              <div class="coffee-upi-apps">
                <a
                  class="coffee-upi-app-btn"
                  data-testid="coffee-upi-gpay"
                  data-upi-app="gpay"
                  href="${escapeHtml(gpayUri)}"
                >Google Pay</a>
                <a
                  class="coffee-upi-app-btn"
                  data-testid="coffee-upi-phonepe"
                  data-upi-app="phonepe"
                  href="${escapeHtml(phonepeUri)}"
                >PhonePe</a>
                <a
                  class="coffee-upi-app-btn"
                  data-testid="coffee-upi-paytm"
                  data-upi-app="paytm"
                  href="${escapeHtml(paytmUri)}"
                >Paytm</a>
                <a
                  class="coffee-upi-app-btn"
                  data-testid="coffee-upi-generic"
                  data-upi-app="generic"
                  href="${escapeHtml(genericUri)}"
                >BHIM / Any UPI App</a>
              </div>
            </div>

            <div class="coffee-upi-desktop-hint" data-testid="coffee-upi-desktop-hint" hidden>
              UPI app links open on mobile — scan the QR code above with Google Pay, PhonePe, or Paytm on your phone, or copy ${CREATOR_UPI_ID}!
            </div>

            <div class="coffee-upi-copy-row">
              <code class="coffee-upi-id" data-testid="coffee-upi-id">${CREATOR_UPI_ID}</code>
              <button type="button" class="coffee-copy-btn" data-testid="coffee-copy-upi-btn">
                Copy UPI ID
              </button>
            </div>
            <div class="coffee-copy-toast" data-testid="coffee-copy-toast" hidden>
              Copied ${CREATOR_UPI_ID}!
            </div>
          </div>

          <div class="coffee-thankyou-banner" data-testid="coffee-thankyou-banner" hidden>
            Thank you for keeping 1998 alive! 💛
          </div>
        </div>
      </div>
    `;

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) {
        this.audio.playUiTap();
        const cb = this.onClose;
        this.close();
        cb?.();
      }
    });

    const closeBtn = backdrop.querySelector<HTMLButtonElement>('[data-testid="coffee-modal-close-btn"]');
    closeBtn?.addEventListener('click', () => {
      this.audio.playUiTap();
      const cb = this.onClose;
      this.close();
      cb?.();
    });

    const customInput = backdrop.querySelector<HTMLInputElement>('[data-testid="coffee-custom-amount"]');
    const presetButtons = backdrop.querySelectorAll<HTMLButtonElement>('[data-amount]');

    presetButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const amount = sanitizeCoffeeAmount(Number(btn.dataset.amount));
        this.audio.playUiTap();
        if (customInput) {
          customInput.value = String(amount);
        }
        this.applyAmount(amount, true);
      });
    });

    customInput?.addEventListener('input', () => {
      const raw = customInput.value.trim();
      const valid = isValidCoffeeAmount(raw);
      const sanitized = sanitizeCoffeeAmount(raw);
      this.applyAmount(sanitized, valid, raw);
    });

    const upiAppLinks = backdrop.querySelectorAll<HTMLAnchorElement>('[data-upi-app]');
    const desktopHintEl = backdrop.querySelector<HTMLDivElement>(
      '[data-testid="coffee-upi-desktop-hint"]',
    );
    upiAppLinks.forEach((link) => {
      link.addEventListener('click', (ev) => {
        const app = (link.dataset.upiApp as UpiAppId | undefined) ?? 'generic';
        if (!isMobileUpiUserAgent()) {
          ev.preventDefault();
          if (desktopHintEl) {
            desktopHintEl.hidden = false;
          }
        }
        this.audio.playUiTap();
        this.analyticsClient.trackEvent('coffee_upi_selected', {
          app,
          amount: this.activeAmount,
        });
        this.onSupportAction?.();
        this.revealThankYou();
      });
    });

    const copyBtn = backdrop.querySelector<HTMLButtonElement>('[data-testid="coffee-copy-upi-btn"]');
    copyBtn?.addEventListener('click', () => {
      this.audio.playUiTap();
      void this.copyUpiId();
    });

    const bmacBtn = backdrop.querySelector<HTMLAnchorElement>('[data-testid="coffee-bmac-btn"]');
    bmacBtn?.addEventListener('click', () => {
      this.audio.playUiTap();
      this.analyticsClient.trackEvent('coffee_bmac_clicked', {
        amount: this.activeAmount,
      });
      this.onSupportAction?.();
      this.revealThankYou();
    });

    this.keyListener = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        this.audio.playUiTap();
        const cb = this.onClose;
        this.close();
        cb?.();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.keyListener);
    }

    this.backdrop = backdrop;
    this.root.appendChild(backdrop);
    syncBodyScrollLock();
    this.analyticsClient.trackEvent('coffee_modal_opened', { source });
    void this.renderQrCode();
  }

  private applyAmount(amount: number, isValid: boolean, rawInput?: string): void {
    if (!this.backdrop) return;
    this.activeAmount = amount;

    const presetButtons = this.backdrop.querySelectorAll<HTMLButtonElement>('[data-amount]');
    presetButtons.forEach((btn) => {
      const btnAmount = Number(btn.dataset.amount);
      const active = isValid && btnAmount === amount;
      btn.classList?.toggle('coffee-preset-btn--active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    const hintEl = this.backdrop.querySelector<HTMLDivElement>('[data-testid="coffee-amount-hint"]');
    if (hintEl) {
      if (isValid) {
        hintEl.hidden = true;
        hintEl.textContent = '';
      } else {
        hintEl.hidden = false;
        const numeric = Number(rawInput ?? '');
        hintEl.textContent =
          Number.isFinite(numeric) && numeric > COFFEE_MAX_AMOUNT
            ? `Maximum ₹${COFFEE_MAX_AMOUNT.toLocaleString('en-IN')} per UPI support.`
            : `Minimum ₹${COFFEE_MIN_AMOUNT} to generate a valid UPI link.`;
      }
    }

    const qrLabel = this.backdrop.querySelector<HTMLElement>('[data-testid="coffee-qr-amount-label"]');
    if (qrLabel) {
      qrLabel.textContent = `₹${amount} · ${CREATOR_UPI_NAME}`;
    }

    const upiAppLinks = this.backdrop.querySelectorAll<HTMLAnchorElement>('[data-upi-app]');
    upiAppLinks.forEach((link) => {
      const app = (link.dataset.upiApp as UpiAppId | undefined) ?? 'generic';
      link.setAttribute('href', buildUpiAppHref(app, amount));
    });

    void this.renderQrCode();
  }

  private async renderQrCode(): Promise<void> {
    if (!this.backdrop) return;
    const canvas = this.backdrop.querySelector<HTMLCanvasElement>(
      '[data-testid="coffee-upi-qr-canvas"]',
    );
    if (!canvas) return;

    const uri = buildUpiPayUri(this.activeAmount, 'generic');
    canvas.setAttribute('data-qr-uri', uri);
    const seq = ++this.qrRenderSeq;

    try {
      if (this.qrRenderer) {
        await this.qrRenderer(canvas, uri);
      } else {
        await QRCode.toCanvas(canvas, uri, {
          width: 156,
          margin: 2,
          errorCorrectionLevel: 'M',
          color: {
            dark: '#121214',
            light: '#ffffff',
          },
        });
      }
      if (seq !== this.qrRenderSeq || !this.backdrop) return;
    } catch {
      // In headless/JSDOM test runtimes without 2D canvas context, data-qr-uri remains synced cleanly.
    }
  }

  private async copyUpiId(): Promise<void> {
    let copied = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(CREATOR_UPI_ID);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = CREATOR_UPI_ID;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        copied = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
        textarea.remove();
      } catch {
        copied = false;
      }
    }

    this.analyticsClient.trackEvent('coffee_upi_copied', {
      amount: this.activeAmount,
    });
    this.revealThankYou();

    const toast = this.backdrop?.querySelector<HTMLDivElement>('[data-testid="coffee-copy-toast"]');
    if (toast) {
      toast.textContent = copied ? `Copied ${CREATOR_UPI_ID}!` : `UPI ID: ${CREATOR_UPI_ID}`;
      toast.hidden = false;
      if (this.copyToastTimer !== null) {
        globalThis.clearTimeout(this.copyToastTimer);
      }
      this.copyToastTimer = globalThis.setTimeout(() => {
        if (toast.isConnected) {
          toast.hidden = true;
        }
        this.copyToastTimer = null;
      }, 2600);
    }
  }

  private revealThankYou(): void {
    const banner = this.backdrop?.querySelector<HTMLDivElement>(
      '[data-testid="coffee-thankyou-banner"]',
    );
    if (banner) {
      banner.hidden = false;
    }
  }

  public close(): void {
    if (this.copyToastTimer !== null) {
      globalThis.clearTimeout(this.copyToastTimer);
      this.copyToastTimer = null;
    }
    if (this.keyListener) {
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', this.keyListener);
      }
      this.keyListener = null;
    }
    if (this.backdrop) {
      this.backdrop.remove();
      this.backdrop = null;
    }
    this.onClose = undefined;
    syncBodyScrollLock();
  }

  public destroy(): void {
    this.close();
  }
}
