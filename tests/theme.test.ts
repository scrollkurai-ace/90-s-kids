import { afterEach, describe, expect, it, vi } from 'vitest';
import { analytics } from '../src/engine/analytics';
import {
  DAY_THEME_COLOR,
  NIGHT_THEME_COLOR,
  THEME_STORAGE_KEY,
  ThemeManager,
} from '../src/engine/theme';

function createMemoryStorage(initial?: Record<string, string>) {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    map,
    getItem: vi.fn((key: string) => map.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      map.set(key, value);
    }),
  };
}

function createMockDocument() {
  const htmlAttrs = new Map<string, string>();
  const metaAttrs = new Map<string, string>([['content', NIGHT_THEME_COLOR]]);

  const themeMeta = {
    getAttribute: vi.fn((name: string) => metaAttrs.get(name) ?? null),
    setAttribute: vi.fn((name: string, value: string) => {
      metaAttrs.set(name, value);
    }),
  };

  const doc = {
    documentElement: {
      getAttribute: vi.fn((name: string) => htmlAttrs.get(name) ?? null),
      setAttribute: vi.fn((name: string, value: string) => {
        htmlAttrs.set(name, value);
      }),
    },
    querySelector: vi.fn((selector: string) =>
      selector === 'meta[name="theme-color"]' ? themeMeta : null,
    ),
  };

  return {
    doc: doc as unknown as Document,
    htmlAttrs,
    metaAttrs,
    themeMeta,
  };
}

function createMockMediaQueryList(initialMatches: boolean, legacyOnly = false) {
  const modernListeners = new Set<(event: MediaQueryListEvent) => void>();
  const legacyListeners = new Set<(event: MediaQueryListEvent) => void>();

  const mql: {
    matches: boolean;
    media: string;
    addEventListener?: ReturnType<typeof vi.fn>;
    removeEventListener?: ReturnType<typeof vi.fn>;
    addListener?: ReturnType<typeof vi.fn>;
    removeListener?: ReturnType<typeof vi.fn>;
  } = {
    matches: initialMatches,
    media: '(prefers-color-scheme: light)',
  };

  if (!legacyOnly) {
    mql.addEventListener = vi.fn((_type: string, fn: (event: MediaQueryListEvent) => void) => {
      modernListeners.add(fn);
    });
    mql.removeEventListener = vi.fn((_type: string, fn: (event: MediaQueryListEvent) => void) => {
      modernListeners.delete(fn);
    });
  } else {
    mql.addListener = vi.fn((fn: (event: MediaQueryListEvent) => void) => {
      legacyListeners.add(fn);
    });
    mql.removeListener = vi.fn((fn: (event: MediaQueryListEvent) => void) => {
      legacyListeners.delete(fn);
    });
  }

  const dispatchChange = (matches: boolean) => {
    mql.matches = matches;
    const event = { matches, media: mql.media } as MediaQueryListEvent;
    for (const fn of modernListeners) fn(event);
    for (const fn of legacyListeners) fn(event);
  };

  return {
    mql: mql as unknown as MediaQueryList,
    modernListeners,
    legacyListeners,
    dispatchChange,
  };
}

afterEach(() => {
  analytics.clear();
  vi.restoreAllMocks();
});

describe('ThemeManager & System/Day/Night resolution', () => {
  it('defaults to "system" when gully_theme_pref_v1 is absent or invalid and resolves light vs dark OS preference', () => {
    const storageLight = createMemoryStorage();
    const docLight = createMockDocument();
    const mqLight = createMockMediaQueryList(true);

    const managerLight = new ThemeManager({
      storage: storageLight,
      matchMediaFn: () => mqLight.mql,
      doc: docLight.doc,
    });

    const stateLight = managerLight.init();
    expect(stateLight).toEqual({ preference: 'system', effective: 'day' });
    expect(managerLight.getPreference()).toBe('system');
    expect(managerLight.getEffectiveTheme()).toBe('day');
    expect(docLight.htmlAttrs.get('data-theme')).toBe('day');
    expect(docLight.metaAttrs.get('content')).toBe(DAY_THEME_COLOR);
    managerLight.destroy();

    const storageInvalid = createMemoryStorage({ [THEME_STORAGE_KEY]: 'sepia-invalid' });
    const docDark = createMockDocument();
    const mqDark = createMockMediaQueryList(false);

    const managerDark = new ThemeManager({
      storage: storageInvalid,
      matchMediaFn: () => mqDark.mql,
      doc: docDark.doc,
    });

    const stateDark = managerDark.init();
    expect(stateDark).toEqual({ preference: 'system', effective: 'night' });
    expect(docDark.htmlAttrs.get('data-theme')).toBe('night');
    expect(docDark.metaAttrs.get('content')).toBe(NIGHT_THEME_COLOR);
    managerDark.destroy();
  });

  it('supports manual day/night overrides, persists under gully_theme_pref_v1, updates DOM/meta, and tracks analytics', () => {
    const storage = createMemoryStorage();
    const { doc, htmlAttrs, metaAttrs } = createMockDocument();
    const { mql } = createMockMediaQueryList(false);

    const manager = new ThemeManager({
      storage,
      matchMediaFn: () => mql,
      doc,
    });
    manager.init();

    const listener = vi.fn();
    const unsubscribe = manager.subscribe(listener);

    const dayState = manager.setPreference('day', 'header');
    expect(dayState).toEqual({ preference: 'day', effective: 'day' });
    expect(storage.map.get(THEME_STORAGE_KEY)).toBe('day');
    expect(htmlAttrs.get('data-theme')).toBe('day');
    expect(metaAttrs.get('content')).toBe(DAY_THEME_COLOR);
    expect(listener).toHaveBeenLastCalledWith({ preference: 'day', effective: 'day' });

    const nightState = manager.setPreference('night', 'drawer');
    expect(nightState).toEqual({ preference: 'night', effective: 'night' });
    expect(storage.map.get(THEME_STORAGE_KEY)).toBe('night');
    expect(htmlAttrs.get('data-theme')).toBe('night');
    expect(metaAttrs.get('content')).toBe(NIGHT_THEME_COLOR);

    const events = analytics.getRecentEvents();
    expect(events.map((e) => ({ name: e.name, props: e.props }))).toEqual([
      {
        name: 'theme_changed',
        props: { preference: 'day', effective: 'day', source: 'header' },
      },
      {
        name: 'theme_changed',
        props: { preference: 'night', effective: 'night', source: 'drawer' },
      },
    ]);

    unsubscribe();
    manager.destroy();
  });

  it('restores saved preference on fresh ThemeManager init regardless of OS setting', () => {
    const storage = createMemoryStorage({ [THEME_STORAGE_KEY]: 'day' });
    const { doc, htmlAttrs, metaAttrs } = createMockDocument();
    const { mql } = createMockMediaQueryList(false); // OS prefers dark

    const manager = new ThemeManager({
      storage,
      matchMediaFn: () => mql,
      doc,
    });

    const state = manager.init();
    expect(state).toEqual({ preference: 'day', effective: 'day' });
    expect(htmlAttrs.get('data-theme')).toBe('day');
    expect(metaAttrs.get('content')).toBe(DAY_THEME_COLOR);
    manager.destroy();
  });

  it('cycles preference cleanly in order system -> day -> night -> system', () => {
    const storage = createMemoryStorage();
    const { doc } = createMockDocument();
    const { mql } = createMockMediaQueryList(false);

    const manager = new ThemeManager({
      storage,
      matchMediaFn: () => mql,
      doc,
    });
    manager.init();

    expect(manager.getPreference()).toBe('system');
    expect(manager.cyclePreference('mobile')).toEqual({ preference: 'day', effective: 'day' });
    expect(manager.cyclePreference('mobile')).toEqual({ preference: 'night', effective: 'night' });
    expect(manager.cyclePreference('mobile')).toEqual({ preference: 'system', effective: 'night' });
    expect(storage.map.get(THEME_STORAGE_KEY)).toBe('system');

    const lastEvent = analytics.getRecentEvents().at(-1);
    expect(lastEvent?.props).toEqual({
      preference: 'system',
      effective: 'night',
      source: 'mobile',
    });

    manager.destroy();
  });

  it('reacts to live OS prefers-color-scheme changes only when preference is "system"', () => {
    const storage = createMemoryStorage();
    const { doc, htmlAttrs, metaAttrs } = createMockDocument();
    const mq = createMockMediaQueryList(false);

    const manager = new ThemeManager({
      storage,
      matchMediaFn: () => mq.mql,
      doc,
    });
    manager.init();
    // Idempotent second init() must not duplicate listener registration
    manager.init();
    expect(mq.modernListeners.size).toBe(1);

    const listener = vi.fn();
    manager.subscribe(listener);

    // OS switches to light -> updates immediately to day & fires analytics
    mq.dispatchChange(true);
    expect(manager.getState()).toEqual({ preference: 'system', effective: 'day' });
    expect(htmlAttrs.get('data-theme')).toBe('day');
    expect(metaAttrs.get('content')).toBe(DAY_THEME_COLOR);
    expect(listener).toHaveBeenLastCalledWith({ preference: 'system', effective: 'day' });
    expect(analytics.getRecentEvents().at(-1)?.props).toEqual({
      preference: 'system',
      effective: 'day',
      source: 'system',
    });

    // Manual override to night ignores subsequent OS changes
    manager.setPreference('night', 'header');
    const eventCountAfterManual = analytics.getRecentEvents().length;
    mq.dispatchChange(false);
    mq.dispatchChange(true);
    expect(manager.getState()).toEqual({ preference: 'night', effective: 'night' });
    expect(htmlAttrs.get('data-theme')).toBe('night');
    expect(analytics.getRecentEvents().length).toBe(eventCountAfterManual);

    manager.destroy();
    expect(mq.modernListeners.size).toBe(0);
  });

  it('falls back cleanly to MediaQueryList.addListener/removeListener when addEventListener is absent', () => {
    const storage = createMemoryStorage();
    const { doc, htmlAttrs, metaAttrs } = createMockDocument();
    const mq = createMockMediaQueryList(true, true);

    const manager = new ThemeManager({
      storage,
      matchMediaFn: () => mq.mql,
      doc,
    });
    expect(manager.init()).toEqual({ preference: 'system', effective: 'day' });
    expect(mq.legacyListeners.size).toBe(1);

    mq.dispatchChange(false);
    expect(manager.getState()).toEqual({ preference: 'system', effective: 'night' });
    expect(htmlAttrs.get('data-theme')).toBe('night');
    expect(metaAttrs.get('content')).toBe(NIGHT_THEME_COLOR);

    manager.destroy();
    expect(mq.legacyListeners.size).toBe(0);
  });

  it('never throws if localStorage throws errors', () => {
    const throwingStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const { doc } = createMockDocument();
    const { mql } = createMockMediaQueryList(true);

    const manager = new ThemeManager({
      storage: throwingStorage,
      matchMediaFn: () => mql,
      doc,
    });

    expect(manager.init()).toEqual({ preference: 'system', effective: 'day' });
    expect(manager.setPreference('night', 'header')).toEqual({
      preference: 'night',
      effective: 'night',
    });
    manager.destroy();
  });
});
