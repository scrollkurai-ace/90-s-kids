export type LeaderboardBoardId =
  | 'daily'
  | 'endless'
  | 'lagori'
  | 'gilli-danda'
  | 'bambaram';

export const ALL_LEADERBOARD_BOARDS: readonly LeaderboardBoardId[] = [
  'daily',
  'endless',
  'lagori',
  'gilli-danda',
  'bambaram',
];

export interface LeaderboardEntry {
  id: string;
  nickname: string;
  score: number;
  dateKey?: string;
  updatedAt: number;
  isPlayer?: boolean;
}

export interface SubmitScoreInput {
  nickname: string;
  score: number;
  dateKey?: string;
}

export interface LeaderboardAdapter {
  submitScore(
    board: LeaderboardBoardId,
    entry: SubmitScoreInput,
  ): Promise<LeaderboardEntry[]>;
  getTopScores(
    board: LeaderboardBoardId,
    dateKey?: string,
    limit?: number,
  ): Promise<LeaderboardEntry[]>;
}

const LEADERBOARD_STORAGE_KEY = 'gully_legends_lb_v1';
const MAX_STORED_PER_BOARD = 30;

type StoredBoards = Record<LeaderboardBoardId, LeaderboardEntry[]>;

function createEmptyStoredBoards(): StoredBoards {
  return {
    daily: [],
    endless: [],
    lagori: [],
    'gilli-danda': [],
    bambaram: [],
  };
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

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

export function sanitizeLeaderboardNickname(raw: string): string {
  const safe = typeof raw === 'string' ? raw : '';
  const cleaned = safe
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, '')
    .replace(/ +/g, ' ')
    .trim()
    .slice(0, 10)
    .trim();
  return cleaned.length >= 2 ? cleaned : 'GULLY KID';
}

export function normalizeArcadeNickname(raw: string): string {
  return sanitizeLeaderboardNickname(raw);
}

export function computeDailyLeaderboardScore(params: {
  shotsUsed: number;
  maxShots: number;
  bankShots: number;
  streak: number;
}): number {
  const remaining = Math.max(0, params.maxShots - params.shotsUsed);
  return 350 + remaining * 200 + params.bankShots * 100 + Math.min(10, params.streak) * 25;
}

function createSeedEntries(board: LeaderboardBoardId, dateKey?: string): LeaderboardEntry[] {
  const baseTime = 1700000000000;
  switch (board) {
    case 'daily':
      return [
        { id: 'seed-d-1', nickname: 'KAVYA ACE', score: 750, dateKey, updatedAt: baseTime + 1 },
        { id: 'seed-d-2', nickname: 'RAJU CAROM', score: 625, dateKey, updatedAt: baseTime + 2 },
        { id: 'seed-d-3', nickname: 'MEENU POP', score: 525, dateKey, updatedAt: baseTime + 3 },
        { id: 'seed-d-4', nickname: 'BUNTY 94', score: 425, dateKey, updatedAt: baseTime + 4 },
      ];
    case 'endless':
      return [
        { id: 'seed-e-1', nickname: 'VIKRAM BOSS', score: 7, updatedAt: baseTime + 1 },
        { id: 'seed-e-2', nickname: 'KAVYA ACE', score: 5, updatedAt: baseTime + 2 },
        { id: 'seed-e-3', nickname: 'RAJU CAROM', score: 4, updatedAt: baseTime + 3 },
        { id: 'seed-e-4', nickname: 'BUNTY 94', score: 2, updatedAt: baseTime + 4 },
      ];
    case 'lagori':
      return [
        { id: 'seed-l-1', nickname: 'VIKRAM BOSS', score: 2450, updatedAt: baseTime + 1 },
        { id: 'seed-l-2', nickname: 'KAVYA ACE', score: 1850, updatedAt: baseTime + 2 },
        { id: 'seed-l-3', nickname: 'MEENU POP', score: 1320, updatedAt: baseTime + 3 },
        { id: 'seed-l-4', nickname: 'BUNTY 94', score: 850, updatedAt: baseTime + 4 },
      ];
    case 'gilli-danda':
      return [
        { id: 'seed-g-1', nickname: 'VIKRAM BOSS', score: 340, updatedAt: baseTime + 1 },
        { id: 'seed-g-2', nickname: 'KAVYA ACE', score: 265, updatedAt: baseTime + 2 },
        { id: 'seed-g-3', nickname: 'RAJU CAROM', score: 195, updatedAt: baseTime + 3 },
        { id: 'seed-g-4', nickname: 'BUNTY 94', score: 120, updatedAt: baseTime + 4 },
      ];
    case 'bambaram':
      return [
        { id: 'seed-b-1', nickname: 'RAJU CAROM', score: 14, updatedAt: baseTime + 1 },
        { id: 'seed-b-2', nickname: 'VIKRAM BOSS', score: 11, updatedAt: baseTime + 2 },
        { id: 'seed-b-3', nickname: 'MEENU POP', score: 8, updatedAt: baseTime + 3 },
        { id: 'seed-b-4', nickname: 'BUNTY 94', score: 5, updatedAt: baseTime + 4 },
      ];
  }
}

export class LocalMockLeaderboardAdapter implements LeaderboardAdapter {
  private readonly key: string;
  private readonly backendOverride?: StorageLike | null;
  private memoryStore: StoredBoards = createEmptyStoredBoards();

  constructor(key = LEADERBOARD_STORAGE_KEY, backendOverride?: StorageLike | null) {
    this.key = key;
    this.backendOverride = backendOverride;
  }

  private getBackend(): StorageLike | null {
    if (this.backendOverride !== undefined) return this.backendOverride;
    return resolveStorage();
  }

  private cloneStoredBoards(source: Partial<Record<LeaderboardBoardId, unknown>>): StoredBoards {
    const out = createEmptyStoredBoards();
    for (const id of ALL_LEADERBOARD_BOARDS) {
      const list = source[id];
      out[id] = Array.isArray(list) ? list.map((e) => ({ ...(e as LeaderboardEntry) })) : [];
    }
    return out;
  }

  private loadBoards(): StoredBoards {
    const backend = this.getBackend();
    if (backend) {
      try {
        const raw = backend.getItem(this.key);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<StoredBoards>;
          this.memoryStore = this.cloneStoredBoards(parsed);
        }
      } catch {
        // Fallback safely to memoryStore
      }
    }
    return this.cloneStoredBoards(this.memoryStore);
  }

  private saveBoards(boards: StoredBoards): void {
    this.memoryStore = this.cloneStoredBoards(boards);
    const backend = this.getBackend();
    if (backend) {
      try {
        backend.setItem(this.key, JSON.stringify(this.memoryStore));
      } catch {
        // Ignore storage errors cleanly
      }
    }
  }

  private ensureSeeded(boards: StoredBoards, board: LeaderboardBoardId, dateKey?: string): boolean {
    if (board === 'daily') {
      const hasForDate = boards.daily.some((e) => e.dateKey === dateKey);
      if (!hasForDate) {
        boards.daily.push(...createSeedEntries('daily', dateKey));
        return true;
      }
      return false;
    }
    if (boards[board].length === 0) {
      boards[board].push(...createSeedEntries(board));
      return true;
    }
    return false;
  }

  async submitScore(
    board: LeaderboardBoardId,
    entry: SubmitScoreInput,
  ): Promise<LeaderboardEntry[]> {
    const boards = this.loadBoards();
    this.ensureSeeded(boards, board, entry.dateKey);

    const nickname = normalizeArcadeNickname(entry.nickname);
    const safeScore = Number.isFinite(entry.score) ? Math.max(0, Math.round(entry.score)) : 0;
    const now = Date.now();
    const list = boards[board];

    const existingIdx = list.findIndex(
      (e) =>
        e.isPlayer &&
        e.nickname === nickname &&
        (board !== 'daily' || e.dateKey === entry.dateKey),
    );

    if (existingIdx >= 0) {
      if (safeScore >= list[existingIdx].score) {
        list[existingIdx] = {
          ...list[existingIdx],
          score: safeScore,
          updatedAt: now,
        };
      }
    } else {
      list.push({
        id: `player-${board}-${now}`,
        nickname,
        score: safeScore,
        dateKey: entry.dateKey,
        updatedAt: now,
        isPlayer: true,
      });
    }

    boards[board] = list
      .sort((a, b) => b.score - a.score || a.updatedAt - b.updatedAt)
      .slice(0, MAX_STORED_PER_BOARD);

    this.saveBoards(boards);
    return this.getTopScores(board, entry.dateKey, 5);
  }

  async getTopScores(
    board: LeaderboardBoardId,
    dateKey?: string,
    limit = 5,
  ): Promise<LeaderboardEntry[]> {
    const boards = this.loadBoards();
    if (this.ensureSeeded(boards, board, dateKey)) {
      this.saveBoards(boards);
    }

    const filtered =
      board === 'daily' && dateKey
        ? boards.daily.filter((e) => e.dateKey === dateKey)
        : boards[board];

    return filtered
      .slice()
      .sort((a, b) => b.score - a.score || a.updatedAt - b.updatedAt)
      .slice(0, Math.max(1, limit))
      .map((e) => ({ ...e }));
  }
}

interface SupabaseLeaderboardRow {
  id?: string | number;
  nickname?: unknown;
  score?: unknown;
  date_key?: unknown;
  created_at?: unknown;
}

export interface SupabaseLeaderboardOptions {
  fetchFn?: typeof fetch;
  fallback?: LeaderboardAdapter;
}

export class SupabaseLeaderboardAdapter implements LeaderboardAdapter {
  private readonly baseUrl: string;
  private readonly anonKey: string;
  private readonly fetchFn?: typeof fetch;
  private readonly fallback: LeaderboardAdapter;
  private readonly submittedIds = new Set<string>();

  constructor(
    baseUrl: string,
    anonKey: string,
    options?: SupabaseLeaderboardOptions,
  ) {
    this.baseUrl = typeof baseUrl === 'string' ? baseUrl.trim().replace(/\/+$/, '') : '';
    this.anonKey = typeof anonKey === 'string' ? anonKey.trim() : '';
    this.fetchFn = options?.fetchFn;
    this.fallback = options?.fallback ?? new LocalMockLeaderboardAdapter();
  }

  private isConfigured(): boolean {
    return this.baseUrl.length > 0 && this.anonKey.length > 0;
  }

  private resolveFetch(): typeof fetch | null {
    if (this.fetchFn) return this.fetchFn;
    if (typeof globalThis.fetch === 'function') {
      return globalThis.fetch.bind(globalThis);
    }
    return null;
  }

  private mapRow(row: SupabaseLeaderboardRow): LeaderboardEntry {
    const id = row.id !== undefined && row.id !== null ? String(row.id) : '';
    const rawNickname =
      typeof row.nickname === 'string' && row.nickname.trim().length > 0
        ? row.nickname.trim()
        : 'GULLY KID';
    const rawScore =
      typeof row.score === 'number' && Number.isFinite(row.score)
        ? row.score
        : Number(row.score);
    const score = Number.isFinite(rawScore) ? Math.max(0, Math.round(rawScore)) : 0;
    const dateKey =
      typeof row.date_key === 'string' && row.date_key.length > 0 ? row.date_key : undefined;

    let updatedAt = 0;
    if (typeof row.created_at === 'number' && Number.isFinite(row.created_at)) {
      updatedAt = row.created_at;
    } else if (typeof row.created_at === 'string') {
      const parsed = Date.parse(row.created_at);
      if (Number.isFinite(parsed)) {
        updatedAt = parsed;
      }
    }

    const entry: LeaderboardEntry = {
      id,
      nickname: rawNickname,
      score,
      updatedAt,
    };
    if (dateKey !== undefined) {
      entry.dateKey = dateKey;
    }
    if (id.length > 0 && this.submittedIds.has(id)) {
      entry.isPlayer = true;
    }
    return entry;
  }

  async submitScore(
    board: LeaderboardBoardId,
    entry: SubmitScoreInput,
  ): Promise<LeaderboardEntry[]> {
    const fetcher = this.resolveFetch();
    if (!this.isConfigured() || !fetcher) {
      return this.fallback.submitScore(board, entry);
    }

    const nickname = sanitizeLeaderboardNickname(entry.nickname);
    const score = Number.isFinite(entry.score) ? Math.max(0, Math.round(entry.score)) : 0;
    const url = `${this.baseUrl}/rest/v1/leaderboard_scores`;

    try {
      const res = await fetcher(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: this.anonKey,
          Authorization: `Bearer ${this.anonKey}`,
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          board,
          nickname,
          score,
          date_key: entry.dateKey ?? null,
        }),
      });

      if (!res.ok) {
        return this.fallback.submitScore(board, entry);
      }

      if (typeof res.json === 'function') {
        try {
          const created = (await res.json()) as unknown;
          if (Array.isArray(created) && created[0] && typeof created[0] === 'object') {
            const rowId = (created[0] as SupabaseLeaderboardRow).id;
            if (rowId !== undefined && rowId !== null) {
              this.submittedIds.add(String(rowId));
            }
          }
        } catch {
          // Ignore empty body when Prefer: return=representation returns empty in mocks
        }
      }

      return await this.getTopScores(board, entry.dateKey, 5);
    } catch {
      return this.fallback.submitScore(board, entry);
    }
  }

  async getTopScores(
    board: LeaderboardBoardId,
    dateKey?: string,
    limit = 5,
  ): Promise<LeaderboardEntry[]> {
    const fetcher = this.resolveFetch();
    if (!this.isConfigured() || !fetcher) {
      return this.fallback.getTopScores(board, dateKey, limit);
    }

    const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.round(limit)) : 5;
    const dateFilter =
      board === 'daily' && dateKey ? `&date_key=eq.${encodeURIComponent(dateKey)}` : '';
    const url =
      `${this.baseUrl}/rest/v1/leaderboard_scores` +
      `?select=id,nickname,score,date_key,created_at&board=eq.${board}` +
      `${dateFilter}&order=score.desc,created_at.asc&limit=${safeLimit}`;

    try {
      const res = await fetcher(url, {
        method: 'GET',
        headers: {
          apikey: this.anonKey,
          Authorization: `Bearer ${this.anonKey}`,
        },
      });

      if (!res.ok) {
        return this.fallback.getTopScores(board, dateKey, limit);
      }

      const rows = (await res.json()) as unknown;
      if (!Array.isArray(rows)) {
        return this.fallback.getTopScores(board, dateKey, limit);
      }

      return rows.map((row) =>
        this.mapRow((row && typeof row === 'object' ? row : {}) as SupabaseLeaderboardRow),
      );
    } catch {
      return this.fallback.getTopScores(board, dateKey, limit);
    }
  }
}

export interface CreateLeaderboardAdapterOptions {
  url?: string;
  anonKey?: string;
  env?: Record<string, unknown>;
  fetchFn?: typeof fetch;
  fallback?: LeaderboardAdapter;
  storageKey?: string;
  storageBackend?: StorageLike | null;
}

function readEnvValue(envObj: Record<string, unknown> | undefined, key: string): string {
  const val = envObj?.[key];
  return typeof val === 'string' ? val.trim() : '';
}

export function createLeaderboardAdapter(
  options?: CreateLeaderboardAdapterOptions,
): LeaderboardAdapter {
  const metaEnv =
    options?.env ??
    (typeof import.meta !== 'undefined'
      ? (import.meta as unknown as { env?: Record<string, unknown> }).env
      : undefined);

  const url =
    typeof options?.url === 'string'
      ? options.url.trim()
      : readEnvValue(metaEnv, 'VITE_SUPABASE_URL');
  const anonKey =
    typeof options?.anonKey === 'string'
      ? options.anonKey.trim()
      : readEnvValue(metaEnv, 'VITE_SUPABASE_ANON_KEY');

  const fallback =
    options?.fallback ??
    new LocalMockLeaderboardAdapter(options?.storageKey, options?.storageBackend);

  if (url.length > 0 && anonKey.length > 0) {
    return new SupabaseLeaderboardAdapter(url, anonKey, {
      fetchFn: options?.fetchFn,
      fallback,
    });
  }

  return fallback;
}

export const leaderboard: LeaderboardAdapter = createLeaderboardAdapter();
