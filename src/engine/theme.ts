import { analytics } from './analytics';
import type { EffectiveTheme, ThemePreference } from './types';

export const THEME_STORAGE_KEY = 'gully_theme_pref_v1';

export const DAY_THEME_COLOR = '#f6ead8';
export const NIGHT_THEME_COLOR = '#121214';

export type ThemeChangeSource = 'header' | 'drawer' | 'mobile' | 'system';

export interface ThemeState {
  preference: ThemePreference;
  effective: EffectiveTheme;
}

export interface ThemeManagerOptions {
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  matchMediaFn?: (query: string) => MediaQueryList;
  doc?: Document;
}

const PREFERS_LIGHT_QUERY = '(prefers-color-scheme: light)';

function parseThemePreference(raw: unknown): ThemePreference {
  if (raw === 'day' || raw === 'night' || raw === 'system') {
    return raw;
  }
  return 'system';
}

function getDefaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | undefined {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted runtimes
  }
  return undefined;
}

export class ThemeManager {
  private readonly storage?: Pick<Storage, 'getItem' | 'setItem'>;
  private readonly matchMediaFn?: (query: string) => MediaQueryList;
  private readonly doc?: Document;

  private preference: ThemePreference = 'system';
  private effective: EffectiveTheme = 'night';
  private initialized = false;
  private mediaQuery: MediaQueryList | null = null;
  private readonly listeners = new Set<(state: ThemeState) => void>();

  private readonly onSystemThemeChange = (event?: Partial<MediaQueryListEvent>): void => {
    if (this.preference !== 'system') {
      return;
    }
    const nextEffective: EffectiveTheme =
      event && typeof event.matches === 'boolean'
        ? event.matches
          ? 'day'
          : 'night'
        : this.resolveEffective('system');

    if (nextEffective === this.effective) {
      return;
    }

    this.effective = nextEffective;
    this.applyToDocument();
    this.notifyListeners();
    analytics.trackEvent('theme_changed', {
      preference: 'system',
      effective: nextEffective,
      source: 'system',
    });
  };

  constructor(options?: ThemeManagerOptions) {
    this.storage = options?.storage ?? getDefaultStorage();
    this.matchMediaFn =
      options?.matchMediaFn ??
      (typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia.bind(window)
        : undefined);
    this.doc = options?.doc ?? (typeof document !== 'undefined' ? document : undefined);

    this.preference = this.readStoredPreference();
    this.effective = this.resolveEffective(this.preference);
  }

  public resolveEffective(pref: ThemePreference): EffectiveTheme {
    if (pref === 'day') return 'day';
    if (pref === 'night') return 'night';

    try {
      const mql = this.queryColorScheme();
      if (mql && typeof mql.matches === 'boolean') {
        return mql.matches ? 'day' : 'night';
      }
    } catch {
      // Fallback to night if matchMedia fails
    }
    return 'night';
  }

  public init(): ThemeState {
    this.preference = this.readStoredPreference();
    this.effective = this.resolveEffective(this.preference);
    this.applyToDocument();

    if (!this.initialized) {
      this.initialized = true;
      const mql = this.queryColorScheme();
      if (mql) {
        this.mediaQuery = mql;
        if (typeof mql.addEventListener === 'function') {
          mql.addEventListener('change', this.onSystemThemeChange);
        } else if (typeof mql.addListener === 'function') {
          mql.addListener(this.onSystemThemeChange);
        }
      }
    }

    return this.getState();
  }

  public getPreference(): ThemePreference {
    return this.preference;
  }

  public getEffectiveTheme(): EffectiveTheme {
    return this.effective;
  }

  public getState(): ThemeState {
    return {
      preference: this.preference,
      effective: this.effective,
    };
  }

  public setPreference(
    pref: ThemePreference,
    source: ThemeChangeSource = 'header',
  ): ThemeState {
    const normalized = parseThemePreference(pref);
    this.preference = normalized;
    this.effective = this.resolveEffective(normalized);
    this.writeStoredPreference(normalized);
    this.applyToDocument();
    this.notifyListeners();

    analytics.trackEvent('theme_changed', {
      preference: normalized,
      effective: this.effective,
      source,
    });

    return this.getState();
  }

  public cyclePreference(source: 'header' | 'drawer' | 'mobile' = 'mobile'): ThemeState {
    const next: ThemePreference =
      this.preference === 'system'
        ? 'day'
        : this.preference === 'day'
          ? 'night'
          : 'system';
    return this.setPreference(next, source);
  }

  public subscribe(listener: (state: ThemeState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public destroy(): void {
    if (this.mediaQuery) {
      try {
        if (typeof this.mediaQuery.removeEventListener === 'function') {
          this.mediaQuery.removeEventListener('change', this.onSystemThemeChange);
        } else if (typeof this.mediaQuery.removeListener === 'function') {
          this.mediaQuery.removeListener(this.onSystemThemeChange);
        }
      } catch {
        // Ignore listener cleanup errors
      }
      this.mediaQuery = null;
    }
    this.initialized = false;
    this.listeners.clear();
  }

  private queryColorScheme(): MediaQueryList | null {
    if (!this.matchMediaFn) {
      return null;
    }
    try {
      return this.matchMediaFn(PREFERS_LIGHT_QUERY);
    } catch {
      return null;
    }
  }

  private readStoredPreference(): ThemePreference {
    if (!this.storage) {
      return 'system';
    }
    try {
      return parseThemePreference(this.storage.getItem(THEME_STORAGE_KEY));
    } catch {
      return 'system';
    }
  }

  private writeStoredPreference(pref: ThemePreference): void {
    if (!this.storage) {
      return;
    }
    try {
      this.storage.setItem(THEME_STORAGE_KEY, pref);
    } catch {
      // Ignore storage quota or security errors
    }
  }

  private applyToDocument(): void {
    if (!this.doc) {
      return;
    }
    try {
      if (this.doc.documentElement && typeof this.doc.documentElement.setAttribute === 'function') {
        this.doc.documentElement.setAttribute('data-theme', this.effective);
      }
      const themeMeta =
        typeof this.doc.querySelector === 'function'
          ? this.doc.querySelector('meta[name="theme-color"]')
          : null;
      if (themeMeta && typeof themeMeta.setAttribute === 'function') {
        themeMeta.setAttribute(
          'content',
          this.effective === 'day' ? DAY_THEME_COLOR : NIGHT_THEME_COLOR,
        );
      }
    } catch {
      // Ignore DOM mutation issues in partial environments
    }
  }

  private notifyListeners(): void {
    const snapshot = this.getState();
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(snapshot);
      } catch {
        // Never allow UI listeners to break theme updates
      }
    }
  }
}

export const themeManager = new ThemeManager();

if (typeof document !== 'undefined') {
  themeManager.init();
}
