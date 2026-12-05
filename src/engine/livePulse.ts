import type { LivePulseStats, StreetGameId } from './types';

export interface LivePulseClientOptions {
  url?: string;
  anonKey?: string;
  env?: Record<string, unknown>;
  fetchFn?: typeof fetch;
  uuidStorageKey?: string;
  localStateKey?: string;
  heartbeatIntervalMs?: number;
}

export type LivePulseListener = (stats: LivePulseStats) => void;

type PulseAction = 'visit' | 'round_complete' | 'heartbeat';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface LocalPulseState {
  totalVisitors: number;
  onlineNow: number;
  totalRounds: number;
  perGame: Record<string, number>;
  visitedUuid: string | null;
}

const DEFAULT_UUID_STORAGE_KEY = 'gully_visitor_uuid_v1';
const DEFAULT_LOCAL_STATE_KEY = 'gully_pulse_local_v1';
const DEFAULT_HEARTBEAT_INTERVAL_MS = 90_000;

export const STREET_GAME_IDS: readonly StreetGameId[] = [
  'goli',
  'lagori',
  'gilli-danda',
  'bambaram',
  'gully-protocol',
];

export const BASELINE_PER_GAME: Record<StreetGameId, number> = {
  goli: 1420,
  lagori: 980,
  'gilli-danda': 760,
  bambaram: 640,
  'gully-protocol': 510,
};

const BASELINE_VISITORS = 1284;
const BASELINE_ONLINE_NOW = 12;

function resolveStorage(): StorageLike | null {
  try {
    const ls = (globalThis as { localStorage?: StorageLike }).localStorage;
    if (!ls || typeof ls.getItem !== 'function' || typeof ls.setItem !== 'function') {
      return null;
    }
    return ls;
  } catch {
    return null;
  }
}

function readEnvValue(envObj: Record<string, unknown> | undefined, key: string): string {
  const val = envObj?.[key];
  return typeof val === 'string' ? val.trim() : '';
}

function toNonNegativeInt(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, Math.round(value));
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      const parsed = Number(trimmed);
      if (Number.isFinite(parsed)) {
        return Math.max(0, Math.round(parsed));
      }
    }
  }
  return fallback;
}

function normalizeGameKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === 'gilli_danda' || trimmed === 'gilliDanda') {
    return 'gilli-danda';
  }
  if (trimmed === 'gully_protocol' || trimmed === 'gullyProtocol') {
    return 'gully-protocol';
  }
  return trimmed;
}

function normalizeStreetGameId(raw: unknown): StreetGameId | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const normalized = normalizeGameKey(raw);
  return (STREET_GAME_IDS as readonly string[]).includes(normalized)
    ? (normalized as StreetGameId)
    : null;
}

function createBaselinePerGame(): Record<string, number> {
  return {
    goli: BASELINE_PER_GAME.goli,
    lagori: BASELINE_PER_GAME.lagori,
    'gilli-danda': BASELINE_PER_GAME['gilli-danda'],
    bambaram: BASELINE_PER_GAME.bambaram,
    'gully-protocol': BASELINE_PER_GAME['gully-protocol'],
  };
}

function sumPerGame(perGame: Record<string, number>): number {
  let total = 0;
  for (const val of Object.values(perGame)) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      total += Math.max(0, Math.round(val));
    }
  }
  return total;
}

function computeTrendingGame(
  perGame: Record<string, number>,
  tieFallback: StreetGameId = 'goli',
): StreetGameId {
  let bestId: StreetGameId = tieFallback;
  let bestCount = -1;
  for (const id of STREET_GAME_IDS) {
    const count = perGame[id] ?? 0;
    if (count > bestCount) {
      bestCount = count;
      bestId = id;
    }
  }
  return bestId;
}

function createSeedLocalState(): LocalPulseState {
  const perGame = createBaselinePerGame();
  return {
    totalVisitors: BASELINE_VISITORS,
    onlineNow: BASELINE_ONLINE_NOW,
    totalRounds: sumPerGame(perGame),
    perGame,
    visitedUuid: null,
  };
}

function cloneLocalState(state: LocalPulseState): LocalPulseState {
  return {
    totalVisitors: Math.max(1, state.totalVisitors),
    onlineNow: Math.max(1, state.onlineNow),
    totalRounds: Math.max(0, state.totalRounds),
    perGame: { ...state.perGame },
    visitedUuid: state.visitedUuid,
  };
}

function statsEqual(a: LivePulseStats, b: LivePulseStats): boolean {
  if (
    a.source !== b.source ||
    a.totalVisitors !== b.totalVisitors ||
    a.onlineNow !== b.onlineNow ||
    a.totalRounds !== b.totalRounds ||
    a.minutesSaved !== b.minutesSaved ||
    a.trendingGame !== b.trendingGame
  ) {
    return false;
  }
  const aKeys = Object.keys(a.perGame);
  const bKeys = Object.keys(b.perGame);
  if (aKeys.length !== bKeys.length) {
    return false;
  }
  for (const key of aKeys) {
    if (a.perGame[key] !== b.perGame[key]) {
      return false;
    }
  }
  return true;
}

function cloneStats(stats: LivePulseStats): LivePulseStats {
  return {
    totalVisitors: stats.totalVisitors,
    onlineNow: stats.onlineNow,
    totalRounds: stats.totalRounds,
    minutesSaved: stats.minutesSaved,
    trendingGame: stats.trendingGame,
    perGame: { ...stats.perGame },
    source: stats.source,
  };
}

function formatUuidFromBytes(bytes: Uint8Array): string {
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  let hex = '';
  for (let i = 0; i < 16; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return (
    `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-` +
    `${hex.slice(16, 20)}-${hex.slice(20, 32)}`
  );
}

function generateAnonymousUuid(): string {
  try {
    const c = (
      globalThis as {
        crypto?: {
          randomUUID?: () => string;
          getRandomValues?: <T extends ArrayBufferView>(arr: T) => T;
        };
      }
    ).crypto;

    if (c && typeof c.randomUUID === 'function') {
      const generated = c.randomUUID();
      if (typeof generated === 'string' && generated.trim().length > 0) {
        return generated.trim();
      }
    }

    if (c && typeof c.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      c.getRandomValues(bytes);
      return formatUuidFromBytes(bytes);
    }
  } catch {
    // Fall back safely when crypto is restricted or unavailable
  }

  const bytes = new Uint8Array(16);
  const seed = Date.now();
  for (let i = 0; i < 16; i++) {
    const rand = Math.floor(Math.random() * 256);
    const mix = (seed >>> ((i % 4) * 8)) & 0xff;
    bytes[i] = (rand ^ mix) & 0xff;
  }
  return formatUuidFromBytes(bytes);
}

function normalizeLocalState(raw: unknown): LocalPulseState {
  const seed = createSeedLocalState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return seed;
  }
  const obj = raw as Record<string, unknown>;
  const perGame = createBaselinePerGame();
  if (obj.perGame && typeof obj.perGame === 'object' && !Array.isArray(obj.perGame)) {
    for (const [rawKey, rawVal] of Object.entries(obj.perGame as Record<string, unknown>)) {
      const key = normalizeGameKey(rawKey);
      if (!key) continue;
      const base = perGame[key] ?? 0;
      perGame[key] = Math.max(base, toNonNegativeInt(rawVal, base));
    }
  }

  const perGameTotal = sumPerGame(perGame);
  const parsedRounds = toNonNegativeInt(obj.totalRounds, perGameTotal);

  return {
    totalVisitors: Math.max(1, toNonNegativeInt(obj.totalVisitors, seed.totalVisitors)),
    onlineNow: Math.max(1, toNonNegativeInt(obj.onlineNow, seed.onlineNow)),
    totalRounds: Math.max(perGameTotal, parsedRounds),
    perGame,
    visitedUuid:
      typeof obj.visitedUuid === 'string' && obj.visitedUuid.trim().length > 0
        ? obj.visitedUuid.trim()
        : null,
  };
}

function localStateToStats(state: LocalPulseState): LivePulseStats {
  return {
    totalVisitors: Math.max(1, state.totalVisitors),
    onlineNow: Math.max(1, state.onlineNow),
    totalRounds: state.totalRounds,
    minutesSaved: state.totalRounds * 2,
    trendingGame: computeTrendingGame(state.perGame),
    perGame: { ...state.perGame },
    source: 'local',
  };
}

function hasAnyPulseField(obj: Record<string, unknown>): boolean {
  const keys = [
    'total_visitors',
    'totalVisitors',
    'online_now',
    'onlineNow',
    'total_rounds',
    'totalRounds',
    'minutes_saved',
    'minutesSaved',
    'trending_game',
    'trendingGame',
    'per_game',
    'perGame',
  ];
  return keys.some((k) => Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined);
}

export function parseRpcPulseStats(
  payload: unknown,
  fallback: LivePulseStats,
): LivePulseStats | null {
  const unwrapped = Array.isArray(payload) ? payload[0] : payload;
  if (!unwrapped || typeof unwrapped !== 'object' || Array.isArray(unwrapped)) {
    return null;
  }

  const obj = unwrapped as Record<string, unknown>;
  if (!hasAnyPulseField(obj)) {
    return null;
  }

  const rawPerGame = obj.per_game ?? obj.perGame;
  const hasPerGameObject = Boolean(
    rawPerGame && typeof rawPerGame === 'object' && !Array.isArray(rawPerGame),
  );
  let perGame: Record<string, number>;
  if (hasPerGameObject) {
    perGame = {
      goli: 0,
      lagori: 0,
      'gilli-danda': 0,
      bambaram: 0,
      'gully-protocol': 0,
    };
    for (const [rawKey, rawVal] of Object.entries(rawPerGame as Record<string, unknown>)) {
      const key = normalizeGameKey(rawKey);
      if (!key) continue;
      perGame[key] = toNonNegativeInt(rawVal, 0);
    }
  } else {
    perGame = { ...fallback.perGame };
  }

  const totalVisitors = toNonNegativeInt(
    obj.total_visitors ?? obj.totalVisitors,
    fallback.totalVisitors,
  );
  const onlineNow = toNonNegativeInt(obj.online_now ?? obj.onlineNow, fallback.onlineNow);

  const rawRounds = obj.total_rounds ?? obj.totalRounds;
  const computedSum = sumPerGame(perGame);
  const fallbackRounds = hasPerGameObject ? computedSum : fallback.totalRounds;
  const totalRounds =
    rawRounds !== undefined && rawRounds !== null
      ? toNonNegativeInt(rawRounds, fallbackRounds)
      : fallbackRounds;

  const rawMinutesSaved = obj.minutes_saved ?? obj.minutesSaved;
  const minutesSaved =
    rawMinutesSaved !== undefined && rawMinutesSaved !== null
      ? toNonNegativeInt(rawMinutesSaved, totalRounds * 2)
      : totalRounds * 2;

  const rawTrending = obj.trending_game ?? obj.trendingGame;
  const trendingGame =
    normalizeStreetGameId(rawTrending) ??
    computeTrendingGame(perGame, fallback.trendingGame);

  return {
    totalVisitors,
    onlineNow,
    totalRounds,
    minutesSaved,
    trendingGame,
    perGame,
    source: 'live',
  };
}

export class LivePulseClient {
  private readonly baseUrl: string;
  private readonly anonKey: string;
  private readonly fetchOverride?: typeof fetch;
  private readonly uuidStorageKey: string;
  private readonly localStateKey: string;
  private readonly heartbeatIntervalMs: number;

  private readonly listeners = new Set<LivePulseListener>();
  private cachedUuid: string | null = null;
  private localState: LocalPulseState;
  private stats: LivePulseStats;

  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private visibilityHandler: (() => void) | null = null;
  private lastPingAtMs = 0;
  private nextRpcSeq = 0;
  private latestAppliedRpcSeq = 0;
  private roundMutationSeq = 0;
  private destroyed = false;

  constructor(options?: LivePulseClientOptions) {
    const metaEnv =
      options?.env ??
      (typeof import.meta !== 'undefined'
        ? (import.meta as unknown as { env?: Record<string, unknown> }).env
        : undefined);

    const rawUrl =
      typeof options?.url === 'string'
        ? options.url.trim()
        : readEnvValue(metaEnv, 'VITE_SUPABASE_URL');
    const rawAnonKey =
      typeof options?.anonKey === 'string'
        ? options.anonKey.trim()
        : readEnvValue(metaEnv, 'VITE_SUPABASE_ANON_KEY');

    this.baseUrl = rawUrl.replace(/\/+$/, '');
    this.anonKey = rawAnonKey;
    this.fetchOverride = options?.fetchFn;
    this.uuidStorageKey =
      typeof options?.uuidStorageKey === 'string' && options.uuidStorageKey.trim().length > 0
        ? options.uuidStorageKey.trim()
        : DEFAULT_UUID_STORAGE_KEY;
    this.localStateKey =
      typeof options?.localStateKey === 'string' && options.localStateKey.trim().length > 0
        ? options.localStateKey.trim()
        : DEFAULT_LOCAL_STATE_KEY;

    const interval = options?.heartbeatIntervalMs;
    this.heartbeatIntervalMs =
      typeof interval === 'number' && Number.isFinite(interval) && interval > 0
        ? Math.max(10, Math.round(interval))
        : DEFAULT_HEARTBEAT_INTERVAL_MS;

    this.localState = createSeedLocalState();
    this.localState = this.loadLocalState();
    this.stats = localStateToStats(this.localState);
  }

  private isConfigured(): boolean {
    return this.baseUrl.length > 0 && this.anonKey.length > 0;
  }

  private resolveFetch(): typeof fetch | null {
    if (this.fetchOverride) {
      return this.fetchOverride;
    }
    if (typeof globalThis.fetch === 'function') {
      return globalThis.fetch.bind(globalThis);
    }
    return null;
  }

  private loadLocalState(): LocalPulseState {
    const ls = resolveStorage();
    if (ls) {
      try {
        const raw = ls.getItem(this.localStateKey);
        if (raw) {
          return normalizeLocalState(JSON.parse(raw));
        }
        const initial = cloneLocalState(this.localState);
        ls.setItem(this.localStateKey, JSON.stringify(initial));
        return initial;
      } catch {
        // Ignore storage exceptions; preserve current in-memory state safely
      }
    }
    return cloneLocalState(this.localState);
  }

  private saveLocalState(state: LocalPulseState): void {
    this.localState = cloneLocalState(state);

    const ls = resolveStorage();
    if (ls) {
      try {
        ls.setItem(this.localStateKey, JSON.stringify(this.localState));
      } catch {
        // Ignore quota or private-mode errors safely
      }
    }
  }

  private notifyListeners(): void {
    const snapshot = this.getStats();
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(snapshot);
      } catch {
        // Isolate listener failures
      }
    }
  }

  public getVisitorUuid(): string {
    if (this.cachedUuid) {
      return this.cachedUuid;
    }

    const ls = resolveStorage();
    if (ls) {
      try {
        const existing = ls.getItem(this.uuidStorageKey);
        if (typeof existing === 'string' && existing.trim().length > 0) {
          this.cachedUuid = existing.trim();
          return this.cachedUuid;
        }
      } catch {
        // Fall through to generation
      }
    }

    const generated = generateAnonymousUuid();
    this.cachedUuid = generated;

    if (ls) {
      try {
        ls.setItem(this.uuidStorageKey, generated);
      } catch {
        // Safe fallback when storage writes throw
      }
    }

    return generated;
  }

  public getStats(): LivePulseStats {
    return cloneStats(this.stats);
  }

  public subscribe(listener: LivePulseListener): () => void {
    this.listeners.add(listener);
    try {
      listener(this.getStats());
    } catch {
      // Ignore immediate callback error
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private applyLocalVisit(): void {
    const uuid = this.getVisitorUuid();
    const state = this.loadLocalState();
    if (state.visitedUuid !== uuid) {
      if (state.visitedUuid !== null) {
        state.totalVisitors += 1;
      }
      state.visitedUuid = uuid;
    }
    state.totalVisitors = Math.max(1, state.totalVisitors);
    state.onlineNow = Math.max(1, state.onlineNow);
    this.saveLocalState(state);
    this.stats = localStateToStats(this.localState);
  }

  private applyOptimisticRoundIncrement(gameId: string): void {
    const cleanId = normalizeGameKey(gameId);
    if (!cleanId) {
      return;
    }

    const state = this.loadLocalState();
    state.totalRounds += 1;
    state.perGame[cleanId] = (state.perGame[cleanId] ?? 0) + 1;
    this.saveLocalState(state);

    if (this.stats.source === 'live') {
      const nextPerGame = { ...this.stats.perGame };
      nextPerGame[cleanId] = (nextPerGame[cleanId] ?? 0) + 1;
      const nextRounds = this.stats.totalRounds + 1;
      this.stats = {
        totalVisitors: this.stats.totalVisitors,
        onlineNow: this.stats.onlineNow,
        totalRounds: nextRounds,
        minutesSaved: nextRounds * 2,
        trendingGame: computeTrendingGame(nextPerGame, this.stats.trendingGame),
        perGame: nextPerGame,
        source: 'live',
      };
    } else {
      this.stats = localStateToStats(this.localState);
    }
  }

  private async invokeRpc(
    action: PulseAction,
    gameId: string | null,
  ): Promise<LivePulseStats | null> {
    const fetcher = this.resolveFetch();
    if (!this.isConfigured() || !fetcher) {
      return null;
    }

    const uuid = this.getVisitorUuid();
    const endpoint = `${this.baseUrl}/rest/v1/rpc/ping_gully_pulse`;
    this.lastPingAtMs = Date.now();

    try {
      const res = await fetcher(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: this.anonKey,
          Authorization: `Bearer ${this.anonKey}`,
        },
        body: JSON.stringify({
          p_visitor_id: uuid,
          p_action: action,
          p_game_id: gameId,
        }),
      });

      if (!res || !res.ok || typeof res.json !== 'function') {
        return null;
      }

      const payload = (await res.json()) as unknown;
      return parseRpcPulseStats(payload, this.stats);
    } catch {
      return null;
    }
  }

  public async pingVisit(): Promise<LivePulseStats> {
    this.lastPingAtMs = Date.now();
    const rpcSeq = ++this.nextRpcSeq;
    const startRoundSeq = this.roundMutationSeq;

    const remoteStats = await this.invokeRpc('visit', null);
    if (this.destroyed) {
      return this.getStats();
    }

    if (remoteStats) {
      if (rpcSeq >= this.latestAppliedRpcSeq && this.roundMutationSeq === startRoundSeq) {
        this.latestAppliedRpcSeq = rpcSeq;
        this.stats = remoteStats;
        this.notifyListeners();
      }
      return this.getStats();
    }

    if (this.roundMutationSeq === startRoundSeq) {
      this.applyLocalVisit();
      this.notifyListeners();
    }
    return this.getStats();
  }

  public async recordRoundComplete(gameId: StreetGameId | string): Promise<LivePulseStats> {
    const rawId = typeof gameId === 'string' ? normalizeGameKey(gameId) : '';
    const rpcGameId = rawId.length > 0 ? rawId : null;

    this.roundMutationSeq += 1;
    this.lastPingAtMs = Date.now();

    if (rpcGameId) {
      this.applyOptimisticRoundIncrement(rpcGameId);
      this.notifyListeners();
    }

    const rpcSeq = ++this.nextRpcSeq;
    const remoteStats = await this.invokeRpc('round_complete', rpcGameId);
    if (this.destroyed) {
      return this.getStats();
    }

    if (remoteStats) {
      if (rpcSeq >= this.latestAppliedRpcSeq) {
        this.latestAppliedRpcSeq = rpcSeq;
        const changed = !statsEqual(this.stats, remoteStats);
        this.stats = remoteStats;
        if (changed) {
          this.notifyListeners();
        }
      }
      return this.getStats();
    }

    if (this.stats.source !== 'local') {
      this.stats = localStateToStats(this.localState);
      this.notifyListeners();
    }
    return this.getStats();
  }

  private async pingHeartbeat(): Promise<LivePulseStats> {
    this.lastPingAtMs = Date.now();
    const rpcSeq = ++this.nextRpcSeq;
    const startRoundSeq = this.roundMutationSeq;

    const remoteStats = await this.invokeRpc('heartbeat', null);
    if (this.destroyed) {
      return this.getStats();
    }

    if (remoteStats) {
      if (rpcSeq >= this.latestAppliedRpcSeq && this.roundMutationSeq === startRoundSeq) {
        this.latestAppliedRpcSeq = rpcSeq;
        const changed = !statsEqual(this.stats, remoteStats);
        this.stats = remoteStats;
        if (changed) {
          this.notifyListeners();
        }
      }
      return this.getStats();
    }

    if (this.stats.source !== 'local' && this.roundMutationSeq === startRoundSeq) {
      this.stats = localStateToStats(this.localState);
      this.notifyListeners();
    }
    return this.getStats();
  }

  private isDocumentVisible(): boolean {
    if (typeof document === 'undefined') {
      return false;
    }
    return document.visibilityState === 'visible';
  }

  public startHeartbeat(): void {
    if (this.destroyed || this.heartbeatTimer !== null) {
      return;
    }

    if (this.lastPingAtMs === 0) {
      this.lastPingAtMs = Date.now();
    }

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      this.visibilityHandler = () => {
        if (this.destroyed) {
          return;
        }
        if (this.isDocumentVisible()) {
          const elapsed = Date.now() - this.lastPingAtMs;
          if (elapsed >= this.heartbeatIntervalMs) {
            void this.pingHeartbeat();
          }
        }
      };
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    if (typeof globalThis.setInterval === 'function') {
      this.heartbeatTimer = globalThis.setInterval(() => {
        if (this.destroyed || !this.isDocumentVisible()) {
          return;
        }
        void this.pingHeartbeat();
      }, this.heartbeatIntervalMs);
    }
  }

  public stopHeartbeat(): void {
    if (this.heartbeatTimer !== null && typeof globalThis.clearInterval === 'function') {
      globalThis.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    if (
      this.visibilityHandler &&
      typeof document !== 'undefined' &&
      typeof document.removeEventListener === 'function'
    ) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
    }
    this.visibilityHandler = null;
  }

  public destroy(): void {
    this.destroyed = true;
    this.stopHeartbeat();
    this.listeners.clear();
  }
}

export const livePulse = new LivePulseClient();

export const subscribeLivePulse = (listener: LivePulseListener): (() => void) =>
  livePulse.subscribe(listener);

export const getLivePulseStats = (): LivePulseStats => livePulse.getStats();

export const pingVisit = (): Promise<LivePulseStats> => livePulse.pingVisit();

export const recordRoundComplete = (
  gameId: StreetGameId | string,
): Promise<LivePulseStats> => livePulse.recordRoundComplete(gameId);

export const startHeartbeat = (): void => {
  livePulse.startHeartbeat();
};

export const stopHeartbeat = (): void => {
  livePulse.stopHeartbeat();
};
