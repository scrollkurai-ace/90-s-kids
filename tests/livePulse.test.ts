import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsRingBuffer } from '../src/engine/analytics';
import {
  BASELINE_PER_GAME,
  getLivePulseStats,
  livePulse,
  LivePulseClient,
  parseRpcPulseStats,
  pingVisit,
  recordRoundComplete,
  startHeartbeat,
  stopHeartbeat,
  STREET_GAME_IDS,
  subscribeLivePulse,
} from '../src/engine/livePulse';
import { StorageService } from '../src/engine/storage';
import type { LivePulseStats } from '../src/engine/types';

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

function createMockDocument(initialVisibility: 'visible' | 'hidden' = 'visible') {
  const listeners = new Map<string, Set<() => void>>();
  const doc = {
    visibilityState: initialVisibility,
    addEventListener: vi.fn((type: string, fn: () => void) => {
      const set = listeners.get(type) ?? new Set<() => void>();
      set.add(fn);
      listeners.set(type, set);
    }),
    removeEventListener: vi.fn((type: string, fn: () => void) => {
      listeners.get(type)?.delete(fn);
    }),
    dispatchVisibilityChange(nextState: 'visible' | 'hidden') {
      doc.visibilityState = nextState;
      for (const fn of Array.from(listeners.get('visibilitychange') ?? [])) {
        fn();
      }
    },
    listenerCount(type: string): number {
      return listeners.get(type)?.size ?? 0;
    },
  };
  return doc;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('LivePulseClient UUID persistence & fallbacks', () => {
  it('persists one anonymous UUID under gully_visitor_uuid_v1 across reloads', () => {
    const ls = createMemoryStorage();
    vi.stubGlobal('localStorage', ls);
    const randomUuidSpy = vi.fn(() => '11111111-2222-4333-8444-555555555555');
    vi.stubGlobal('crypto', { randomUUID: randomUuidSpy });

    const clientA = new LivePulseClient({ env: {} });
    const uuidA = clientA.getVisitorUuid();

    expect(uuidA).toBe('11111111-2222-4333-8444-555555555555');
    expect(ls.map.get('gully_visitor_uuid_v1')).toBe('11111111-2222-4333-8444-555555555555');
    expect(randomUuidSpy).toHaveBeenCalledTimes(1);

    // Reload: a new client reuses the stored anonymous UUID without regenerating
    const clientB = new LivePulseClient({ env: {} });
    expect(clientB.getVisitorUuid()).toBe('11111111-2222-4333-8444-555555555555');
    expect(randomUuidSpy).toHaveBeenCalledTimes(1);
  });

  it('falls back safely to valid UUID v4 when crypto and localStorage throw', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });
    vi.stubGlobal('crypto', {
      randomUUID: () => {
        throw new Error('crypto blocked');
      },
      getRandomValues: () => {
        throw new Error('rng blocked');
      },
    });

    const client = new LivePulseClient({ env: {} });
    const uuid1 = client.getVisitorUuid();
    const uuid2 = client.getVisitorUuid();

    expect(uuid1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(uuid2).toBe(uuid1);
    expect(errSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});

describe('LivePulseClient Supabase RPC requests & payload parsing', () => {
  it('posts exact Supabase RPC URL, headers, and payload and parses snake_case array and camelCase object responses', async () => {
    const ls = createMemoryStorage();
    vi.stubGlobal('localStorage', ls);
    vi.stubGlobal('crypto', {
      randomUUID: () => 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              total_visitors: 245,
              online_now: 19,
              total_rounds: '812',
              trending_game: 'lagori',
              per_game: {
                goli: 300,
                lagori: 340,
                'gilli-danda': 102,
                bambaram: 70,
              },
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            totalVisitors: 246,
            onlineNow: 20,
            totalRounds: 813,
            trendingGame: 'bambaram',
            perGame: {
              goli: 300,
              lagori: 340,
              'gilli-danda': 102,
              bambaram: 71,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const client = new LivePulseClient({
      env: {
        VITE_SUPABASE_URL: 'https://demo.supabase.co///',
        VITE_SUPABASE_ANON_KEY: 'anon-test-key',
      },
      fetchFn: fetchMock,
    });

    const visited = await client.pingVisit();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [visitUrl, visitInit] = fetchMock.mock.calls[0];
    expect(visitUrl).toBe('https://demo.supabase.co/rest/v1/rpc/ping_gully_pulse');
    expect(visitInit?.method).toBe('POST');
    expect(visitInit?.headers).toEqual({
      'Content-Type': 'application/json',
      apikey: 'anon-test-key',
      Authorization: 'Bearer anon-test-key',
    });
    expect(JSON.parse(String(visitInit?.body))).toEqual({
      p_visitor_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      p_action: 'visit',
      p_game_id: null,
    });
    expect(visited).toEqual({
      totalVisitors: 245,
      onlineNow: 19,
      totalRounds: 812,
      minutesSaved: 1624,
      trendingGame: 'lagori',
      perGame: {
        goli: 300,
        lagori: 340,
        'gilli-danda': 102,
        bambaram: 70,
        'gully-protocol': 0,
      },
      source: 'live',
    });

    // Second call returns camelCase plain object
    const updated = await client.recordRoundComplete('bambaram');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [roundUrl, roundInit] = fetchMock.mock.calls[1];
    expect(roundUrl).toBe('https://demo.supabase.co/rest/v1/rpc/ping_gully_pulse');
    expect(JSON.parse(String(roundInit?.body))).toEqual({
      p_visitor_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      p_action: 'round_complete',
      p_game_id: 'bambaram',
    });
    expect(updated).toEqual({
      totalVisitors: 246,
      onlineNow: 20,
      totalRounds: 813,
      minutesSaved: 1626,
      trendingGame: 'bambaram',
      perGame: {
        goli: 300,
        lagori: 340,
        'gilli-danda': 102,
        bambaram: 71,
        'gully-protocol': 0,
      },
      source: 'live',
    });

    // Derives trendingGame, totalRounds & minutesSaved when omitted, normalizes gully_protocol, and falls back to local on empty body
    const partialFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            total_visitors: 12,
            online_now: 3,
            per_game: { goli: 5, lagori: 15, gilli_danda: 2, bambaram: 1, gully_protocol: 22 },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));

    const partialClient = new LivePulseClient({
      url: 'https://partial.supabase.co',
      anonKey: 'anon-partial',
      fetchFn: partialFetch,
    });
    const derived = await partialClient.pingVisit();
    expect(derived).toEqual({
      totalVisitors: 12,
      onlineNow: 3,
      totalRounds: 45,
      minutesSaved: 90,
      trendingGame: 'gully-protocol',
      perGame: { goli: 5, lagori: 15, 'gilli-danda': 2, bambaram: 1, 'gully-protocol': 22 },
      source: 'live',
    });

    const fallbackAfterEmpty = await partialClient.recordRoundComplete('lagori');
    expect(fallbackAfterEmpty.source).toBe('local');
    expect(fallbackAfterEmpty.minutesSaved).toBe(fallbackAfterEmpty.totalRounds * 2);
  });

  it('accepts optional server minutes_saved or falls back to totalRounds * 2 in parseRpcPulseStats', () => {
    const fallback: LivePulseStats = {
      totalVisitors: 100,
      onlineNow: 5,
      totalRounds: 50,
      minutesSaved: 100,
      trendingGame: 'goli',
      perGame: {
        goli: 20,
        lagori: 10,
        'gilli-danda': 8,
        bambaram: 7,
        'gully-protocol': 5,
      },
      source: 'local',
    };

    const withServerMinutes = parseRpcPulseStats(
      {
        total_visitors: 120,
        online_now: 9,
        total_rounds: 300,
        minutes_saved: 615,
        trending_game: 'gully-protocol',
        per_game: {
          goli: 80,
          lagori: 60,
          'gilli-danda': 40,
          bambaram: 30,
          'gully-protocol': 90,
        },
      },
      fallback,
    );
    expect(withServerMinutes).toEqual({
      totalVisitors: 120,
      onlineNow: 9,
      totalRounds: 300,
      minutesSaved: 615,
      trendingGame: 'gully-protocol',
      perGame: {
        goli: 80,
        lagori: 60,
        'gilli-danda': 40,
        bambaram: 30,
        'gully-protocol': 90,
      },
      source: 'live',
    });

    const withoutServerMinutes = parseRpcPulseStats(
      {
        total_visitors: 121,
        online_now: 10,
        total_rounds: 301,
        minutes_saved: null,
      },
      fallback,
    );
    expect(withoutServerMinutes?.totalRounds).toBe(301);
    expect(withoutServerMinutes?.minutesSaved).toBe(602);
  });

  it('notifies subscribers optimistically on recordRoundComplete before remote RPC resolves, and clones snapshots', async () => {
    const ls = createMemoryStorage();
    vi.stubGlobal('localStorage', ls);

    let resolveRoundFetch!: (res: Response) => void;
    const roundPromise = new Promise<Response>((resolve) => {
      resolveRoundFetch = resolve;
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            total_visitors: 100,
            online_now: 8,
            total_rounds: 500,
            trending_game: 'goli',
            per_game: {
              goli: 200,
              lagori: 150,
              'gilli-danda': 90,
              bambaram: 60,
            },
          }),
          { status: 200 },
        ),
      )
      .mockReturnValueOnce(roundPromise);

    const client = new LivePulseClient({
      url: 'https://pulse.supabase.co',
      anonKey: 'key-123',
      fetchFn: fetchMock,
    });

    const events: LivePulseStats[] = [];
    const unsubscribe = client.subscribe((stats) => {
      events.push(stats);
    });

    // Initial subscribe call receives cloned local baseline
    expect(events).toHaveLength(1);
    expect(events[0].source).toBe('local');
    events[0].perGame.goli = 999999;
    expect(client.getStats().perGame.goli).not.toBe(999999);

    await client.pingVisit();
    expect(events).toHaveLength(2);
    expect(events[1].totalRounds).toBe(500);
    expect(events[1].minutesSaved).toBe(1000);
    expect(events[1].source).toBe('live');

    // Start round complete -> subscriber must receive optimistic +1 round & +2 minutesSaved IMMEDIATELY before fetch resolves
    const pendingRound = client.recordRoundComplete('gully-protocol');
    expect(events).toHaveLength(3);
    expect(events[2].totalRounds).toBe(501);
    expect(events[2].minutesSaved).toBe(1002);
    expect(events[2].perGame['gully-protocol']).toBe(1);
    expect(events[2].source).toBe('live');

    // Resolve remote RPC with authoritative server count (e.g. another player also completed one)
    resolveRoundFetch(
      new Response(
        JSON.stringify([
          {
            total_visitors: 101,
            online_now: 9,
            total_rounds: 503,
            trending_game: 'goli',
            per_game: {
              goli: 201,
              lagori: 150,
              'gilli-danda': 90,
              bambaram: 60,
              'gully-protocol': 2,
            },
          },
        ]),
        { status: 200 },
      ),
    );

    const finalStats = await pendingRound;
    expect(events).toHaveLength(4);
    expect(finalStats.totalRounds).toBe(503);
    expect(finalStats.minutesSaved).toBe(1006);
    expect(finalStats.perGame['gully-protocol']).toBe(2);

    unsubscribe();
    await client.pingVisit();
    expect(events).toHaveLength(4);
  });
});

describe('LivePulseClient offline / missing-env local fallback', () => {
  it('seeds non-zero baseline in localStorage when env is missing, persists increments, and logs zero console errors', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ls = createMemoryStorage();
    vi.stubGlobal('localStorage', ls);

    const neverFetch = vi.fn<typeof fetch>();
    const client = new LivePulseClient({
      url: '',
      anonKey: '',
      fetchFn: neverFetch,
    });

    expect(STREET_GAME_IDS).toContain('gully-protocol');
    expect(BASELINE_PER_GAME['gully-protocol']).toBeGreaterThan(0);

    const visitStats = await client.pingVisit();
    expect(neverFetch).not.toHaveBeenCalled();
    expect(visitStats.source).toBe('local');
    expect(visitStats.totalVisitors).toBeGreaterThanOrEqual(1);
    expect(visitStats.onlineNow).toBeGreaterThanOrEqual(1);
    expect(visitStats.totalRounds).toBeGreaterThan(0);
    expect(visitStats.minutesSaved).toBe(visitStats.totalRounds * 2);
    expect(visitStats.perGame.goli).toBeGreaterThan(0);
    expect(visitStats.perGame.lagori).toBeGreaterThan(0);
    expect(visitStats.perGame['gilli-danda']).toBeGreaterThan(0);
    expect(visitStats.perGame.bambaram).toBeGreaterThan(0);
    expect(visitStats.perGame['gully-protocol']).toBe(BASELINE_PER_GAME['gully-protocol']);

    const beforeLagori = visitStats.perGame.lagori;
    const beforeProtocol = visitStats.perGame['gully-protocol'];
    const beforeTotal = visitStats.totalRounds;
    const afterLagori = await client.recordRoundComplete('lagori');
    expect(afterLagori.source).toBe('local');
    expect(afterLagori.perGame.lagori).toBe(beforeLagori + 1);
    expect(afterLagori.totalRounds).toBe(beforeTotal + 1);
    expect(afterLagori.minutesSaved).toBe((beforeTotal + 1) * 2);

    const afterProtocol = await client.recordRoundComplete('gully-protocol');
    expect(afterProtocol.source).toBe('local');
    expect(afterProtocol.perGame['gully-protocol']).toBe(beforeProtocol + 1);
    expect(afterProtocol.totalRounds).toBe(beforeTotal + 2);
    expect(afterProtocol.minutesSaved).toBe((beforeTotal + 2) * 2);

    // Reloading reads persisted local fallback counts
    const reloaded = new LivePulseClient({ url: '', anonKey: '', fetchFn: neverFetch });
    expect(reloaded.getStats().perGame.lagori).toBe(beforeLagori + 1);
    expect(reloaded.getStats().perGame['gully-protocol']).toBe(beforeProtocol + 1);
    expect(reloaded.getStats().totalRounds).toBe(beforeTotal + 2);
    expect(reloaded.getStats().minutesSaved).toBe((beforeTotal + 2) * 2);

    expect(errSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('falls back gracefully to source: local on HTTP error or network throw, even when localStorage throws', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const failingFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('Server Error', { status: 500 }))
      .mockRejectedValueOnce(new Error('Network offline'))
      .mockRejectedValue(new Error('Network offline'));

    // First verify HTTP 500 & network reject with working localStorage
    const ls = createMemoryStorage();
    vi.stubGlobal('localStorage', ls);

    const client = new LivePulseClient({
      url: 'https://down.supabase.co',
      anonKey: 'anon-key',
      fetchFn: failingFetch,
    });

    const visited = await client.pingVisit();
    expect(visited.source).toBe('local');
    expect(visited.totalVisitors).toBeGreaterThanOrEqual(1);

    const baseRounds = visited.totalRounds;
    const afterOfflineRound = await client.recordRoundComplete('goli');
    expect(afterOfflineRound.source).toBe('local');
    expect(afterOfflineRound.totalRounds).toBe(baseRounds + 1);
    expect(afterOfflineRound.minutesSaved).toBe((baseRounds + 1) * 2);

    // Now test throwing localStorage + network throw still accumulates in memory cleanly
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    const memClient = new LivePulseClient({
      url: 'https://down.supabase.co',
      anonKey: 'anon-key',
      fetchFn: failingFetch,
    });
    const startRounds = memClient.getStats().totalRounds;
    const firstMem = await memClient.recordRoundComplete('gully-protocol');
    const secondMem = await memClient.recordRoundComplete('goli');
    expect(firstMem.totalRounds).toBe(startRounds + 1);
    expect(firstMem.minutesSaved).toBe((startRounds + 1) * 2);
    expect(secondMem.totalRounds).toBe(startRounds + 2);
    expect(secondMem.minutesSaved).toBe((startRounds + 2) * 2);
    expect(secondMem.source).toBe('local');

    expect(errSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});

describe('LivePulseClient heartbeat & visibility guard', () => {
  it('polls every 90_000ms only when visible, catches up on visibilitychange, and cleans up on stopHeartbeat/destroy', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));

    const doc = createMockDocument('hidden');
    vi.stubGlobal('document', doc);

    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({
          total_visitors: 50,
          online_now: 4,
          total_rounds: 200,
          trending_game: 'goli',
          per_game: { goli: 80, lagori: 60, 'gilli-danda': 40, bambaram: 20 },
        }),
        { status: 200 },
      );
    });

    const client = new LivePulseClient({
      url: 'https://hb.supabase.co',
      anonKey: 'anon-hb',
      fetchFn: fetchMock,
      heartbeatIntervalMs: 90_000,
    });

    client.startHeartbeat();
    client.startHeartbeat(); // idempotent: no duplicate timers or listeners
    expect(doc.listenerCount('visibilitychange')).toBe(1);

    // While hidden, advancing 90s must NOT trigger heartbeat
    await vi.advanceTimersByTimeAsync(90_000);
    expect(fetchMock).not.toHaveBeenCalled();

    // Returning to visible after >= 90s elapsed triggers heartbeat immediately
    doc.dispatchVisibilityChange('visible');
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({
      p_action: 'heartbeat',
      p_game_id: null,
    });

    // Quick hide/show (< 90s) does NOT trigger an extra ping
    await vi.advanceTimersByTimeAsync(20_000);
    doc.dispatchVisibilityChange('hidden');
    await vi.advanceTimersByTimeAsync(10_000);
    doc.dispatchVisibilityChange('visible');
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Remaining 60s completes the 90s interval while visible -> fires interval heartbeat
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // stopHeartbeat cleans up interval and visibilitychange listener
    client.stopHeartbeat();
    expect(doc.listenerCount('visibilitychange')).toBe(0);

    await vi.advanceTimersByTimeAsync(180_000);
    doc.dispatchVisibilityChange('hidden');
    doc.dispatchVisibilityChange('visible');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Can restart and later clean up via destroy()
    client.startHeartbeat();
    expect(doc.listenerCount('visibilitychange')).toBe(1);
    client.destroy();
    expect(doc.listenerCount('visibilitychange')).toBe(0);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('LivePulse singleton bound exports', () => {
  it('exposes working bound helper exports on the shared livePulse singleton', async () => {
    const ls = createMemoryStorage();
    vi.stubGlobal('localStorage', ls);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    expect(typeof livePulse.getVisitorUuid).toBe('function');
    const seen: LivePulseStats[] = [];
    const unsub = subscribeLivePulse((stats) => seen.push(stats));
    expect(seen).toHaveLength(1);

    const snapshot = getLivePulseStats();
    expect(snapshot.totalVisitors).toBeGreaterThanOrEqual(1);

    const visited = await pingVisit();
    expect(visited.source).toBe('local');

    const before = getLivePulseStats().perGame['gully-protocol'];
    const updated = await recordRoundComplete('gully-protocol');
    expect(updated.perGame['gully-protocol']).toBe(before + 1);
    expect(updated.minutesSaved).toBe(updated.totalRounds * 2);

    startHeartbeat();
    stopHeartbeat();
    unsub();
  });
});

describe('StorageService & AnalyticsRingBuffer Workbench / Story audit', () => {
  it('persists recordRecentGame (MRU max 4), toggleFavoriteGame, and markGameHintSeen cleanly', () => {
    const ls = createMemoryStorage();
    const store = new StorageService('live_pulse_audit_save', ls);

    store.recordRecentGame('goli');
    store.recordRecentGame('lagori');
    store.recordRecentGame('gilli-danda');
    store.recordRecentGame('bambaram');
    const reordered = store.recordRecentGame('lagori');
    expect(reordered.recentGames).toEqual(['lagori', 'bambaram', 'gilli-danda', 'goli']);

    const favOn = store.toggleFavoriteGame('gilli-danda');
    expect(favOn.favorited).toBe(true);
    expect(favOn.data.favoriteGames).toEqual(['gilli-danda']);

    const favOff = store.toggleFavoriteGame('gilli-danda');
    expect(favOff.favorited).toBe(false);
    expect(favOff.data.favoriteGames).toEqual([]);

    store.markGameHintSeen('lagori');
    store.markGameHintSeen('lagori');
    const reloaded = new StorageService('live_pulse_audit_save', ls).load();
    expect(reloaded.recentGames).toEqual(['lagori', 'bambaram', 'gilli-danda', 'goli']);
    expect(reloaded.seenGameHints).toEqual(['lagori']);
  });

  it('tracks home_game_launched (including story source) and game_favorited analytics events', () => {
    const buf = new AnalyticsRingBuffer();
    const recorded: Array<{ name: string; props: Record<string, unknown> }> = [];
    buf.registerForwarder((ev) => {
      recorded.push({ name: ev.name, props: ev.props as Record<string, unknown> });
    });

    buf.trackEvent('home_game_launched', { gameId: 'goli', source: 'story' });
    buf.trackEvent('home_game_launched', { gameId: 'lagori', source: 'card' });
    buf.trackEvent('game_favorited', { gameId: 'bambaram', favorited: true });

    expect(recorded).toEqual([
      { name: 'home_game_launched', props: { gameId: 'goli', source: 'story' } },
      { name: 'home_game_launched', props: { gameId: 'lagori', source: 'card' } },
      { name: 'game_favorited', props: { gameId: 'bambaram', favorited: true } },
    ]);
  });
});
