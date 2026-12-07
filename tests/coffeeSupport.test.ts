import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsRingBuffer } from '../src/engine/analytics';
import type { IAudioEngine } from '../src/engine/types';
import {
  COFFEE_NUDGE_ARRIVAL_DELAY_MS,
  COFFEE_NUDGE_COOLDOWN_MS,
  COFFEE_NUDGE_ELAPSED_RETRIGGER_MS,
  COFFEE_NUDGE_LONG_PLAY_MS,
  COFFEE_NUDGE_MAX_SESSION_POPUPS,
  COFFEE_NUDGE_POST_GAME_DELAY_MS,
  COFFEE_NUDGE_STORAGE_KEY,
  COFFEE_NUDGE_SUPPORT_COOLDOWN_MS,
  CoffeePopupNudge,
  evaluateCoffeeNudgeSchedule,
  isPostGameRetriggerReady,
  isSupporterSuppressed,
  shouldShowCoffeeNudge,
} from '../src/ui/CoffeePopupNudge';
import {
  buildUpiAppHref,
  buildUpiPayUri,
  COFFEE_MAX_AMOUNT,
  COFFEE_MIN_AMOUNT,
  COFFEE_PRESETS,
  CoffeeSupportModal,
  CREATOR_BMAC_URL,
  CREATOR_UPI_ID,
  CREATOR_UPI_NAME,
  isMobileUpiUserAgent,
  isValidCoffeeAmount,
  sanitizeCoffeeAmount,
} from '../src/ui/CoffeeSupportModal';

class FakeClassList {
  private readonly set = new Set<string>();
  public toggle(token: string, force?: boolean): boolean {
    if (force === undefined) {
      if (this.set.has(token)) {
        this.set.delete(token);
        return false;
      }
      this.set.add(token);
      return true;
    }
    if (force) {
      this.set.add(token);
      return true;
    }
    this.set.delete(token);
    return false;
  }
  public contains(token: string): boolean {
    return this.set.has(token);
  }
  public add(...tokens: string[]): void {
    tokens.forEach((t) => this.set.add(t));
  }
  public remove(...tokens: string[]): void {
    tokens.forEach((t) => this.set.delete(t));
  }
  public setFromString(raw: string): void {
    this.set.clear();
    raw
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((t) => this.set.add(t));
  }
}

function toCamelCase(attr: string): string {
  return attr.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

class FakeElement {
  public readonly tagName: string;
  public id = '';
  public hidden = false;
  public value = '';
  public style: Record<string, string> = {};
  public readonly classList = new FakeClassList();
  public readonly attributes = new Map<string, string>();
  public readonly dataset: Record<string, string> = {};
  public readonly children: FakeElement[] = [];
  public parentNode: FakeElement | null = null;
  private text = '';
  private readonly listeners = new Map<string, Array<(ev: unknown) => void>>();

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }

  public get isConnected(): boolean {
    let cur: FakeElement | null = this;
    while (cur) {
      if (cur.tagName === 'DOCUMENT' || cur.tagName === 'BODY' || cur.tagName === 'HEAD') {
        return true;
      }
      cur = cur.parentNode;
    }
    return false;
  }

  public get className(): string {
    return this.getAttribute('class') ?? '';
  }

  public set className(val: string) {
    this.setAttribute('class', val);
  }

  public get textContent(): string {
    if (this.children.length === 0) return this.text;
    return this.text + this.children.map((c) => c.textContent).join('');
  }

  public set textContent(val: string) {
    this.text = val;
    this.children.length = 0;
  }

  public set innerHTML(html: string) {
    this.children.length = 0;
    this.text = '';
    const stack: FakeElement[] = [this];
    const tokenRegex = /<\/?([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
    let match: RegExpExecArray | null;
    while ((match = tokenRegex.exec(html)) !== null) {
      if (match[3] !== undefined) {
        const decoded = match[3].replace(/\s+/g, ' ');
        if (decoded.trim()) {
          const current = stack[stack.length - 1];
          current.text += current.text ? ` ${decoded.trim()}` : decoded.trim();
        }
        continue;
      }
      const fullTag = match[0];
      const tag = match[1].toLowerCase();
      const attrRaw = match[2] ?? '';
      if (fullTag.startsWith('</')) {
        if (stack.length > 1) {
          stack.pop();
        }
        continue;
      }
      const el = new FakeElement(tag);
      const attrRegex = /([a-zA-Z0-9:-]+)(?:="([^"]*)")?/g;
      let attrMatch: RegExpExecArray | null;
      while ((attrMatch = attrRegex.exec(attrRaw)) !== null) {
        const name = attrMatch[1];
        if (name === '/') continue;
        const val = (attrMatch[2] ?? '')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'");
        el.setAttribute(name, val);
      }
      stack[stack.length - 1].appendChild(el);
      const selfClosing = attrRaw.trimEnd().endsWith('/') || tag === 'input';
      if (!selfClosing) {
        stack.push(el);
      }
    }
  }

  public appendChild(child: FakeElement): FakeElement {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  public remove(): void {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) {
      this.parentNode.children.splice(idx, 1);
    }
    this.parentNode = null;
  }

  public setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
    if (name === 'id') this.id = value;
    if (name === 'class') this.classList.setFromString(value);
    if (name === 'hidden') this.hidden = true;
    if (name === 'value') this.value = value;
    if (name.startsWith('data-')) {
      this.dataset[toCamelCase(name.slice(5))] = value;
    }
  }

  public getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  public addEventListener(type: string, cb: (ev: unknown) => void): void {
    const arr = this.listeners.get(type) ?? [];
    arr.push(cb);
    this.listeners.set(type, arr);
  }

  public dispatchEvent(ev: { type: string; target?: unknown; preventDefault?: () => void; stopPropagation?: () => void }): void {
    const arr = this.listeners.get(ev.type) ?? [];
    const payload = { target: this, preventDefault: () => {}, stopPropagation: () => {}, ...ev };
    for (const cb of [...arr]) {
      cb(payload);
    }
  }

  public click(): void {
    this.dispatchEvent({ type: 'click', target: this });
  }

  public focus(): void {}
  public select(): void {}

  public matchesSelectorPart(part: string): boolean {
    const attrMatches = [...part.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)];
    if (attrMatches.length > 0) {
      for (const m of attrMatches) {
        const key = m[1];
        const expected = m[2];
        const actual = this.getAttribute(key);
        if (actual === null) return false;
        if (expected !== undefined && actual !== expected) return false;
      }
      return true;
    }
    if (part.startsWith('.')) {
      return this.classList.contains(part.slice(1));
    }
    if (part.startsWith('#')) {
      return this.id === part.slice(1);
    }
    return this.tagName === part.toUpperCase();
  }

  public querySelectorAll<T extends FakeElement = FakeElement>(selector: string): T[] {
    const selectors = selector.split(',').map((s) => s.trim()).filter(Boolean);
    const out: T[] = [];
    const visit = (node: FakeElement): void => {
      for (const child of node.children) {
        if (selectors.some((sel) => child.matchesSelectorPart(sel))) {
          out.push(child as T);
        }
        visit(child);
      }
    };
    visit(this);
    return out;
  }

  public querySelector<T extends FakeElement = FakeElement>(selector: string): T | null {
    return this.querySelectorAll<T>(selector)[0] ?? null;
  }
}

function createFakeDom() {
  const head = new FakeElement('head');
  const body = new FakeElement('body');
  const app = new FakeElement('div');
  app.id = 'app';
  body.appendChild(app);

  const windowListeners = new Map<string, Array<(ev: unknown) => void>>();
  const fakeWindow = {
    addEventListener(type: string, cb: (ev: unknown) => void) {
      const list = windowListeners.get(type) ?? [];
      list.push(cb);
      windowListeners.set(type, list);
    },
    removeEventListener(type: string, cb: (ev: unknown) => void) {
      const list = windowListeners.get(type) ?? [];
      windowListeners.set(
        type,
        list.filter((fn) => fn !== cb),
      );
    },
    dispatchKeyDown(key: string) {
      const list = windowListeners.get('keydown') ?? [];
      const ev = {
        key,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        stopImmediatePropagation: vi.fn(),
      };
      for (const fn of [...list]) {
        fn(ev);
      }
    },
  };

  const fakeDocument = {
    head,
    body,
    createElement: (tag: string) => new FakeElement(tag),
    getElementById: (id: string) => {
      if (id === 'app') return app;
      return head.querySelector(`#${id}`) ?? body.querySelector(`#${id}`);
    },
    querySelector: (selector: string) => body.querySelector(selector) ?? head.querySelector(selector),
    querySelectorAll: (selector: string) => [
      ...head.querySelectorAll(selector),
      ...body.querySelectorAll(selector),
    ],
  };

  return { fakeDocument, fakeWindow, head, body, app };
}

function createStubAudio(): IAudioEngine {
  return {
    unlock: vi.fn(),
    setMuted: vi.fn(),
    isMuted: () => false,
    playMarbleClack: vi.fn(),
    playObstacleHit: vi.fn(),
    playChalkScrape: vi.fn(),
    playFlickLaunch: vi.fn(),
    playRingExit: vi.fn(),
    playScratchFoul: vi.fn(),
    playSuddenDeathHeartbeat: vi.fn(),
    playVictoryFanfare: vi.fn(),
    playDefeatTone: vi.fn(),
    playUiTap: vi.fn(),
    playStoneShatter: vi.fn(),
    playStoneStack: vi.fn(),
    playWoodCrack: vi.fn(),
    playTopSpinHum: vi.fn(),
    playMetalClash: vi.fn(),
    playWhoosh: vi.fn(),
  };
}

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: vi.fn((key: string) => map.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      map.set(key, value);
    }),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('CoffeeSupport pure constants, validation & UPI URI builders', () => {
  it('exposes exact creator payment constants and presets', () => {
    expect(CREATOR_UPI_ID).toBe('balanp212121@oksbi');
    expect(CREATOR_UPI_NAME).toBe('Balan');
    expect(CREATOR_BMAC_URL).toBe('https://buymeacoffee.com/balan007');
    expect(COFFEE_MIN_AMOUNT).toBe(10);
    expect(COFFEE_MAX_AMOUNT).toBe(50000);
    expect(COFFEE_PRESETS).toEqual([
      { amount: 29, label: 'Cutting Chai' },
      { amount: 49, label: 'Filter Coffee' },
      { amount: 99, label: 'Gully Gang Treat', tag: 'Popular' },
      { amount: 199, label: '3D Village Backer' },
    ]);
  });

  it('validates and sanitizes coffee amounts across bounds, floats, and invalid inputs', () => {
    expect(isValidCoffeeAmount(10)).toBe(true);
    expect(isValidCoffeeAmount(99)).toBe(true);
    expect(isValidCoffeeAmount(50000)).toBe(true);
    expect(isValidCoffeeAmount('250')).toBe(true);
    expect(isValidCoffeeAmount(9)).toBe(false);
    expect(isValidCoffeeAmount(50001)).toBe(false);
    expect(isValidCoffeeAmount(49.5)).toBe(false);
    expect(isValidCoffeeAmount('99.5')).toBe(false);
    expect(isValidCoffeeAmount('')).toBe(false);
    expect(isValidCoffeeAmount('abc')).toBe(false);

    expect(sanitizeCoffeeAmount(5)).toBe(10);
    expect(sanitizeCoffeeAmount(0)).toBe(10);
    expect(sanitizeCoffeeAmount(-25)).toBe(10);
    expect(sanitizeCoffeeAmount(49.6)).toBe(50);
    expect(sanitizeCoffeeAmount('199')).toBe(199);
    expect(sanitizeCoffeeAmount(99999)).toBe(50000);
    expect(sanitizeCoffeeAmount('')).toBe(99);
    expect(sanitizeCoffeeAmount('bad')).toBe(99);
    expect(sanitizeCoffeeAmount(NaN)).toBe(99);
    expect(sanitizeCoffeeAmount(null)).toBe(99);
  });

  it('builds exact UPI deep-link URIs across generic, gpay, phonepe, and paytm', () => {
    const expectedQuery =
      'pa=balanp212121@oksbi&pn=Balan&am=99&cu=INR&tn=Support%20Gully%20Legends%2090s%20Arcade';

    expect(buildUpiPayUri(99)).toBe(`upi://pay?${expectedQuery}`);
    expect(buildUpiPayUri(99, 'generic')).toBe(`upi://pay?${expectedQuery}`);
    expect(buildUpiPayUri(99, 'gpay')).toBe(`tez://upi/pay?${expectedQuery}`);
    expect(buildUpiPayUri(99, 'phonepe')).toBe(`phonepe://pay?${expectedQuery}`);
    expect(buildUpiPayUri(99, 'paytm')).toBe(`paytmmp://pay?${expectedQuery}`);

    const customQuery =
      'pa=balanp212121@oksbi&pn=Balan&am=250&cu=INR&tn=Support%20Gully%20Legends%2090s%20Arcade';
    expect(buildUpiPayUri(250, 'gpay')).toBe(`tez://upi/pay?${customQuery}`);
    expect(buildUpiPayUri(3, 'generic')).toBe(
      'upi://pay?pa=balanp212121@oksbi&pn=Balan&am=10&cu=INR&tn=Support%20Gully%20Legends%2090s%20Arcade',
    );
  });

  it('routes buildUpiAppHref by OS: Android intents, iOS schemes, and Desktop universal UPI fallback', () => {
    const q99 =
      'pa=balanp212121@oksbi&pn=Balan&am=99&cu=INR&tn=Support%20Gully%20Legends%2090s%20Arcade';
    const q199 =
      'pa=balanp212121@oksbi&pn=Balan&am=199&cu=INR&tn=Support%20Gully%20Legends%2090s%20Arcade';

    const androidUa =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36';
    const iosUa =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
    const desktopUa =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36';

    expect(isMobileUpiUserAgent(androidUa)).toBe(true);
    expect(isMobileUpiUserAgent(iosUa)).toBe(true);
    expect(isMobileUpiUserAgent(desktopUa)).toBe(false);

    // Android Chrome intent:// deep links with exact packages
    expect(buildUpiAppHref('gpay', 99, androidUa)).toBe(
      `intent://pay?${q99}#Intent;scheme=upi;package=com.google.android.apps.nbu.paisa.user;end`,
    );
    expect(buildUpiAppHref('phonepe', 99, androidUa)).toBe(
      `intent://pay?${q99}#Intent;scheme=upi;package=com.phonepe.app;end`,
    );
    expect(buildUpiAppHref('paytm', 99, androidUa)).toBe(
      `intent://pay?${q99}#Intent;scheme=upi;package=net.one97.paytm;end`,
    );
    expect(buildUpiAppHref('generic', 99, androidUa)).toBe(`upi://pay?${q99}`);

    // iOS custom schemes
    expect(buildUpiAppHref('gpay', 199, iosUa)).toBe(`tez://upi/pay?${q199}`);
    expect(buildUpiAppHref('phonepe', 199, iosUa)).toBe(`phonepe://pay?${q199}`);
    expect(buildUpiAppHref('paytm', 199, iosUa)).toBe(`paytmmp://pay?${q199}`);
    expect(buildUpiAppHref('generic', 199, iosUa)).toBe(`upi://pay?${q199}`);

    // Desktop universal UPI URI
    expect(buildUpiAppHref('gpay', 199, desktopUa)).toBe(`upi://pay?${q199}`);
    expect(buildUpiAppHref('phonepe', 199, desktopUa)).toBe(`upi://pay?${q199}`);
    expect(buildUpiAppHref('paytm', 199, desktopUa)).toBe(`upi://pay?${q199}`);
    expect(buildUpiAppHref('generic', 199, desktopUa)).toBe(`upi://pay?${q199}`);
  });
});

describe('CoffeeSupportModal DOM hierarchy, QR updates, OS UPI routing, Copy & Analytics', () => {
  it('places Buy Me a Coffee first above UPI presets/QR/apps, updates links live, and handles Desktop vs Mobile clicks cleanly', async () => {
    const { fakeDocument, fakeWindow, body, app } = createFakeDom();
    vi.stubGlobal('document', fakeDocument);
    vi.stubGlobal('window', fakeWindow);

    const desktopUa =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36';
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { userAgent: desktopUa, clipboard: { writeText } });

    const audio = createStubAudio();
    const analyticsClient = new AnalyticsRingBuffer();
    const qrCalls: string[] = [];
    const modal = new CoffeeSupportModal(app as unknown as HTMLElement, audio, {
      analyticsClient,
      qrRenderer: (_canvas, uri) => {
        qrCalls.push(uri);
      },
    });

    modal.open('utility');

    const dialog = app.querySelector('[data-testid="coffee-support-modal"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute('data-scroll-lock')).toBe('true');
    expect(dialog?.getAttribute('role')).toBe('dialog');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(body.classList.contains('wb-scroll-locked')).toBe(true);

    // Hierarchy: Buy Me a Coffee section appears first, followed by Amount presets, then UPI QR/apps
    const modalBody = dialog!.querySelector('.coffee-modal-body')!;
    const sectionOrder = modalBody.children
      .map((c) => c.getAttribute('data-testid'))
      .filter((id): id is string => Boolean(id && id.startsWith('coffee-section-')));
    expect(sectionOrder).toEqual([
      'coffee-section-bmac',
      'coffee-section-amount',
      'coffee-section-upi',
    ]);

    // Default ₹99 preset active & initial QR rendered
    const preset99 = dialog!.querySelector('[data-testid="coffee-preset-99"]');
    expect(preset99?.classList.contains('coffee-preset-btn--active')).toBe(true);
    expect(qrCalls[0]).toBe(buildUpiAppHref('generic', 99, desktopUa));

    const qrCanvas = dialog!.querySelector('[data-testid="coffee-upi-qr-canvas"]');
    expect(qrCanvas?.getAttribute('data-qr-uri')).toBe(buildUpiAppHref('generic', 99, desktopUa));

    // Switching to ₹199 preset updates UPI links and QR
    const preset199 = dialog!.querySelector('[data-testid="coffee-preset-199"]');
    preset199?.click();

    const gpayBtn = dialog!.querySelector('[data-testid="coffee-upi-gpay"]');
    const phonepeBtn = dialog!.querySelector('[data-testid="coffee-upi-phonepe"]');
    const paytmBtn = dialog!.querySelector('[data-testid="coffee-upi-paytm"]');
    const genericBtn = dialog!.querySelector('[data-testid="coffee-upi-generic"]');
    expect(gpayBtn?.getAttribute('href')).toBe(buildUpiAppHref('gpay', 199, desktopUa));
    expect(phonepeBtn?.getAttribute('href')).toBe(buildUpiAppHref('phonepe', 199, desktopUa));
    expect(paytmBtn?.getAttribute('href')).toBe(buildUpiAppHref('paytm', 199, desktopUa));
    expect(genericBtn?.getAttribute('href')).toBe(buildUpiAppHref('generic', 199, desktopUa));
    expect(qrCalls[qrCalls.length - 1]).toBe(buildUpiAppHref('generic', 199, desktopUa));

    // Typing custom amount updates links & QR, and < 10 reveals inline hint
    const customInput = dialog!.querySelector('[data-testid="coffee-custom-amount"]')!;
    const hintEl = dialog!.querySelector('[data-testid="coffee-amount-hint"]')!;
    customInput.value = '5';
    customInput.dispatchEvent({ type: 'input' });
    expect(hintEl.hidden).toBe(false);
    expect(genericBtn?.getAttribute('href')).toBe(buildUpiAppHref('generic', 10, desktopUa));

    customInput.value = '350';
    customInput.dispatchEvent({ type: 'input' });
    expect(hintEl.hidden).toBe(true);
    expect(gpayBtn?.getAttribute('href')).toBe(buildUpiAppHref('gpay', 350, desktopUa));
    expect(qrCalls[qrCalls.length - 1]).toBe(buildUpiAppHref('generic', 350, desktopUa));

    // Thank-you banner and desktop hint start hidden until an action occurs
    const thankYou = dialog!.querySelector('[data-testid="coffee-thankyou-banner"]')!;
    const desktopHint = dialog!.querySelector('[data-testid="coffee-upi-desktop-hint"]')!;
    expect(thankYou.hidden).toBe(true);
    expect(desktopHint.hidden).toBe(true);

    // Desktop click on UPI link prevents dead-link launch, shows desktop helper + thank-you banner
    const desktopPreventDefault = vi.fn();
    gpayBtn?.dispatchEvent({ type: 'click', preventDefault: desktopPreventDefault });
    expect(desktopPreventDefault).toHaveBeenCalledTimes(1);
    expect(desktopHint.hidden).toBe(false);
    expect(desktopHint.textContent).toContain('UPI app links open on mobile');
    expect(thankYou.hidden).toBe(false);

    // Copy UPI ID copies balanp212121@oksbi and shows inline toast
    const copyBtn = dialog!.querySelector('[data-testid="coffee-copy-upi-btn"]')!;
    copyBtn.click();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith('balanp212121@oksbi');
    const copyToast = dialog!.querySelector('[data-testid="coffee-copy-toast"]')!;
    expect(copyToast.hidden).toBe(false);
    expect(copyToast.textContent).toContain('Copied balanp212121@oksbi!');

    // Buy Me a Coffee anchor attributes & tracking
    const bmacBtn = dialog!.querySelector('[data-testid="coffee-bmac-btn"]')!;
    expect(bmacBtn.getAttribute('href')).toBe('https://buymeacoffee.com/balan007');
    expect(bmacBtn.getAttribute('target')).toBe('_blank');
    expect(bmacBtn.getAttribute('rel')).toBe('noopener noreferrer');
    bmacBtn.click();

    const events = analyticsClient.getRecentEvents();
    expect(events.map((e) => e.name)).toEqual([
      'coffee_modal_opened',
      'coffee_upi_selected',
      'coffee_upi_copied',
      'coffee_bmac_clicked',
    ]);
    expect(events[0].props).toEqual({ source: 'utility' });
    expect(events[1].props).toEqual({ app: 'gpay', amount: 350 });
    expect(events[2].props).toEqual({ amount: 350 });
    expect(events[3].props).toEqual({ amount: 350 });

    // Mobile UA does NOT preventDefault() when tapping UPI deep links
    const androidUa =
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36';
    vi.stubGlobal('navigator', { userAgent: androidUa, clipboard: { writeText } });
    modal.open('header');
    const mobileDialog = app.querySelector('[data-testid="coffee-support-modal"]')!;
    const androidGpay = mobileDialog.querySelector('[data-testid="coffee-upi-gpay"]')!;
    expect(androidGpay.getAttribute('href')).toBe(buildUpiAppHref('gpay', 99, androidUa));
    const mobilePreventDefault = vi.fn();
    androidGpay.dispatchEvent({ type: 'click', preventDefault: mobilePreventDefault });
    expect(mobilePreventDefault).not.toHaveBeenCalled();

    // Escape closes modal and restores body scroll lock
    fakeWindow.dispatchKeyDown('Escape');
    expect(app.querySelector('[data-testid="coffee-support-modal"]')).toBeNull();
    expect(body.classList.contains('wb-scroll-locked')).toBe(false);
  });
});

describe('CoffeePopupNudge two-stage arrival, post-game & supporter controller', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('enforces pure schedule, cooldown, post-game, and supporter rules cleanly', () => {
    expect(
      shouldShowCoffeeNudge({
        nowMs: 1000,
        cooldownUntilMs: 0,
        sessionDismissed: false,
        isGameplayActive: false,
        isModalOpen: false,
        isAlreadyVisible: false,
      }),
    ).toBe(true);

    expect(
      shouldShowCoffeeNudge({
        nowMs: 1000,
        cooldownUntilMs: 2000,
        sessionDismissed: false,
        isGameplayActive: false,
        isModalOpen: false,
        isAlreadyVisible: false,
      }),
    ).toBe(false);

    const now = 1_700_000_000_000;
    expect(
      evaluateCoffeeNudgeSchedule({
        persisted: { lastDismissedAt: 0, roundsSinceLastDismiss: 0, supportedOrOpenedAt: 0 },
        nowMs: now,
        sessionShownCount: 0,
        arrivalDismissedThisSession: false,
        isGameplayActive: false,
        isModalOpen: false,
        isAlreadyVisible: false,
      }),
    ).toEqual({ shouldSchedule: true, trigger: 'arrival', delayMs: COFFEE_NUDGE_ARRIVAL_DELAY_MS });

    expect(
      isPostGameRetriggerReady(
        { lastDismissedAt: now, roundsSinceLastDismiss: 2, supportedOrOpenedAt: 0 },
        now + 1000,
      ),
    ).toBe(true);

    expect(
      isPostGameRetriggerReady(
        { lastDismissedAt: now, roundsSinceLastDismiss: 1, supportedOrOpenedAt: 0 },
        now + COFFEE_NUDGE_ELAPSED_RETRIGGER_MS,
      ),
    ).toBe(true);

    expect(
      isSupporterSuppressed(
        { lastDismissedAt: now, roundsSinceLastDismiss: 5, supportedOrOpenedAt: now },
        now + COFFEE_NUDGE_SUPPORT_COOLDOWN_MS - 1000,
      ),
    ).toBe(true);

    expect(
      isSupporterSuppressed(
        { lastDismissedAt: now, roundsSinceLastDismiss: 5, supportedOrOpenedAt: now },
        now + COFFEE_NUDGE_SUPPORT_COOLDOWN_MS + 1,
      ),
    ).toBe(false);
  });

  it('triggers arrival after 3s on Home (only when Story/Game/Modals are closed), stays hidden after Maybe later, and re-triggers 1.5s after playing 2 rounds', () => {
    vi.useFakeTimers();
    const { fakeDocument, app } = createFakeDom();
    vi.stubGlobal('document', fakeDocument);

    const audio = createStubAudio();
    const store = createMemoryStorage();
    const analyticsClient = new AnalyticsRingBuffer();
    let nowMs = 1_700_000_000_000;
    let gameplayActive = false;
    let modalOpen = true; // Simulate OpeningStoryModal open at boot
    const onOpenSupport = vi.fn();

    const nudge = new CoffeePopupNudge(app as unknown as HTMLElement, audio, {
      onOpenSupport,
      isGameplayActive: () => gameplayActive,
      isModalOpen: () => modalOpen,
      analyticsClient,
      storage: store,
      nowFn: () => nowMs,
    });

    // Does NOT schedule or fire while OpeningStory or a game is active
    nudge.notifyHomeLanded();
    vi.advanceTimersByTime(COFFEE_NUDGE_ARRIVAL_DELAY_MS + 500);
    expect(app.querySelector('[data-testid="coffee-popup-nudge"]')).toBeNull();

    // OpeningStory closes -> starts 3,000 ms Arrival timer
    modalOpen = false;
    nudge.notifyHomeLanded();
    vi.advanceTimersByTime(COFFEE_NUDGE_ARRIVAL_DELAY_MS - 100);
    expect(app.querySelector('[data-testid="coffee-popup-nudge"]')).toBeNull();

    vi.advanceTimersByTime(150);
    const arrivalCard = app.querySelector('[data-testid="coffee-popup-nudge"]');
    expect(arrivalCard).not.toBeNull();
    expect(arrivalCard!.getAttribute('data-trigger')).toBe('arrival');
    expect(arrivalCard!.querySelector('[data-testid="coffee-nudge-heading"]')?.textContent).toContain(
      'LOVE GULLY LEGENDS?',
    );
    expect(arrivalCard!.querySelector('[data-testid="coffee-nudge-open-btn"]')?.textContent).toContain(
      'Grab me a coffee',
    );
    expect(arrivalCard!.querySelector('[data-testid="coffee-nudge-later-btn"]')?.textContent).toContain(
      'Maybe later',
    );

    // Clicking "Maybe later" hides immediately and does NOT re-trigger on same screen
    arrivalCard!.querySelector('[data-testid="coffee-nudge-later-btn"]')!.click();
    expect(app.querySelector('[data-testid="coffee-popup-nudge"]')).toBeNull();
    expect(store.setItem).toHaveBeenCalledWith(COFFEE_NUDGE_STORAGE_KEY, expect.any(String));
    nudge.notifyHomeLanded();
    vi.advanceTimersByTime(10_000);
    expect(app.querySelector('[data-testid="coffee-popup-nudge"]')).toBeNull();

    // Playing 1 round only (< 2.5 min elapsed) does NOT re-trigger yet
    gameplayActive = true;
    nudge.notifyGameLaunched();
    nowMs += 5_000;
    nudge.notifyRoundCompleted();
    gameplayActive = false;
    nudge.notifyReturnedHomeFromGame();
    vi.advanceTimersByTime(COFFEE_NUDGE_POST_GAME_DELAY_MS + 500);
    expect(app.querySelector('[data-testid="coffee-popup-nudge"]')).toBeNull();

    // Completing 2nd round -> returning Home triggers post_game popup after 1,500 ms!
    gameplayActive = true;
    nudge.notifyGameLaunched();
    nowMs += 5_000;
    nudge.notifyRoundCompleted();
    gameplayActive = false;
    nudge.notifyReturnedHomeFromGame();
    vi.advanceTimersByTime(COFFEE_NUDGE_POST_GAME_DELAY_MS - 100);
    expect(app.querySelector('[data-testid="coffee-popup-nudge"]')).toBeNull();

    vi.advanceTimersByTime(150);
    const postGameCard = app.querySelector('[data-testid="coffee-popup-nudge"]');
    expect(postGameCard).not.toBeNull();
    expect(postGameCard!.getAttribute('data-trigger')).toBe('post_game');
    expect(postGameCard!.querySelector('.coffee-nudge-copy')?.textContent).toContain(
      'Had fun reliving 1998?',
    );

    // Clicking "Grab me a coffee" opens modal and suppresses further popups for 7 days
    postGameCard!.querySelector('[data-testid="coffee-nudge-open-btn"]')!.click();
    expect(onOpenSupport).toHaveBeenCalledTimes(1);
    expect(app.querySelector('[data-testid="coffee-popup-nudge"]')).toBeNull();

    const savedAfterSupport = JSON.parse(store.map.get(COFFEE_NUDGE_STORAGE_KEY)!);
    expect(savedAfterSupport.supportedOrOpenedAt).toBe(nowMs);

    // Even playing 2 more rounds within 7 days does NOT pop again automatically
    gameplayActive = true;
    nudge.notifyGameLaunched();
    nudge.notifyRoundCompleted();
    nudge.notifyRoundCompleted();
    gameplayActive = false;
    nudge.notifyReturnedHomeFromGame();
    vi.advanceTimersByTime(COFFEE_NUDGE_POST_GAME_DELAY_MS + 500);
    expect(app.querySelector('[data-testid="coffee-popup-nudge"]')).toBeNull();
  });

  it('re-triggers after 2.5 minutes elapsed + >= 30s play session without round_complete and respects 3-popup session cap', () => {
    vi.useFakeTimers();
    const { fakeDocument, app } = createFakeDom();
    vi.stubGlobal('document', fakeDocument);

    const audio = createStubAudio();
    const store = createMemoryStorage();
    let nowMs = 1_700_000_000_000;
    let gameplayActive = false;

    const nudge = new CoffeePopupNudge(app as unknown as HTMLElement, audio, {
      onOpenSupport: () => {},
      isGameplayActive: () => gameplayActive,
      isModalOpen: () => false,
      storage: store,
      nowFn: () => nowMs,
    });

    // 1st popup: Arrival
    nudge.notifyHomeLanded();
    vi.advanceTimersByTime(COFFEE_NUDGE_ARRIVAL_DELAY_MS);
    expect(nudge.getSessionShownCount()).toBe(1);
    app.querySelector('[data-testid="coffee-nudge-dismiss-btn"]')!.click();

    // Advance 2.5 minutes and play >= 30s without completing a round
    nowMs += COFFEE_NUDGE_ELAPSED_RETRIGGER_MS;
    gameplayActive = true;
    nudge.notifyGameLaunched();
    nowMs += COFFEE_NUDGE_LONG_PLAY_MS + 1000;
    gameplayActive = false;
    nudge.notifyReturnedHomeFromGame();
    vi.advanceTimersByTime(COFFEE_NUDGE_POST_GAME_DELAY_MS);
    expect(nudge.getSessionShownCount()).toBe(2);
    expect(app.querySelector('[data-testid="coffee-popup-nudge"]')?.getAttribute('data-trigger')).toBe(
      'post_game',
    );
    app.querySelector('[data-testid="coffee-nudge-later-btn"]')!.click();

    // 3rd popup (hits session cap of 3)
    gameplayActive = true;
    nudge.notifyGameLaunched();
    nudge.notifyRoundCompleted();
    nudge.notifyRoundCompleted();
    gameplayActive = false;
    nudge.notifyReturnedHomeFromGame();
    vi.advanceTimersByTime(COFFEE_NUDGE_POST_GAME_DELAY_MS);
    expect(nudge.getSessionShownCount()).toBe(COFFEE_NUDGE_MAX_SESSION_POPUPS);
    app.querySelector('[data-testid="coffee-nudge-later-btn"]')!.click();

    // 4th attempt in same session is blocked by session cap (3)
    gameplayActive = true;
    nudge.notifyGameLaunched();
    nudge.notifyRoundCompleted();
    nudge.notifyRoundCompleted();
    gameplayActive = false;
    nudge.notifyReturnedHomeFromGame();
    vi.advanceTimersByTime(COFFEE_NUDGE_POST_GAME_DELAY_MS + 5_000);
    expect(nudge.getSessionShownCount()).toBe(COFFEE_NUDGE_MAX_SESSION_POPUPS);
    expect(app.querySelector('[data-testid="coffee-popup-nudge"]')).toBeNull();

    // Supporter callback inside CoffeeSupportModal also suppresses further automatic popups
    const modal = new CoffeeSupportModal(app as unknown as HTMLElement, audio, {
      onSupportAction: () => nudge.markSupportedOrOpened(),
    });
    modal.open('header');
    app.querySelector('[data-testid="coffee-bmac-btn"]')!.click();
    const persisted = JSON.parse(store.map.get(COFFEE_NUDGE_STORAGE_KEY)!);
    expect(persisted.supportedOrOpenedAt).toBe(nowMs);
    expect(COFFEE_NUDGE_COOLDOWN_MS).toBeGreaterThan(0);
  });
});
