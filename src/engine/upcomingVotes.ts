import { livePulse } from './livePulse';

export type UpcomingGameCategory = 'street' | 'classroom';

export type UpcomingGameId =
  | 'gully-cricket'
  | 'nondi-stapoo'
  | 'kite-fighting'
  | 'five-stones'
  | 'cycle-tyre'
  | 'chupan-chupai'
  | 'pen-fight'
  | 'rock-paper-scissors'
  | 'snake-water-gun'
  | 'snake-and-ladder';

export const MILESTONE_3D_ID = '3d-village-experience' as const;
export type UpcomingVoteId = UpcomingGameId | typeof MILESTONE_3D_ID;

export const MILESTONE_3D_GOAL = 2500;
export const UPCOMING_VOTES_STORAGE_KEY = 'gully_upcoming_votes_v1';
export const VISITOR_UUID_STORAGE_KEY = 'gully_visitor_uuid_v1';

export interface UpcomingGameSpec {
  id: UpcomingGameId;
  category: UpcomingGameCategory;
  categoryLabel: 'Street' | 'Classroom';
  title: string;
  localAlias: string;
  memoryLine: string;
  accentColor: string;
}

export const UPCOMING_GAMES: readonly UpcomingGameSpec[] = [
  {
    id: 'gully-cricket',
    category: 'street',
    categoryLabel: 'Street',
    title: 'Gully Cricket',
    localAlias: '1-Pitch, 1-Hand Out',
    memoryLine: 'Tennis-ball street matches where breaking a window ends the innings.',
    accentColor: '#4ade80',
  },
  {
    id: 'nondi-stapoo',
    category: 'street',
    categoryLabel: 'Street',
    title: 'Nondi / Stapoo',
    localAlias: 'Hopscotch',
    memoryLine: 'Chalk grids, flat stone tosses, and one-legged balance across the lane.',
    accentColor: '#facc15',
  },
  {
    id: 'kite-fighting',
    category: 'street',
    categoryLabel: 'Street',
    title: 'Patang / Kite Fighting',
    localAlias: 'Sunset Terrace Duel',
    memoryLine: 'Cut rival strings in the evening breeze with sharp thread tension.',
    accentColor: '#fb923c',
  },
  {
    id: 'five-stones',
    category: 'street',
    categoryLabel: 'Street',
    title: 'Kallangal / Gitte',
    localAlias: 'Five Stones',
    memoryLine: 'Toss one pebble on the thinnai veranda and scoop the rest before it drops.',
    accentColor: '#fde047',
  },
  {
    id: 'cycle-tyre',
    category: 'street',
    categoryLabel: 'Street',
    title: 'Cycle Tyre Race',
    localAlias: 'Village Lane Sprint',
    memoryLine: 'Guide an old rubber tyre down red-earth streets with a wooden stick.',
    accentColor: '#f97316',
  },
  {
    id: 'chupan-chupai',
    category: 'street',
    categoryLabel: 'Street',
    title: 'Chupan Chupai',
    localAlias: 'Dhappa Hide & Seek',
    memoryLine: 'Sneak past the seeker behind water tanks and sprint back to shout Dhappa!',
    accentColor: '#eab308',
  },
  {
    id: 'pen-fight',
    category: 'classroom',
    categoryLabel: 'Classroom',
    title: 'Classroom Pen Fight',
    localAlias: 'Last-Bench Desk Clash',
    memoryLine:
      'Flicking plastic & metal pens across a scratched wooden desk during free periods to knock your rival off the edge.',
    accentColor: '#38bdf8',
  },
  {
    id: 'rock-paper-scissors',
    category: 'classroom',
    categoryLabel: 'Classroom',
    title: 'Rock Paper Scissors',
    localAlias: 'Hand Clash Showdown',
    memoryLine: 'Rapid best-of-3 hand duels deciding who bats first or gets the window seat.',
    accentColor: '#facc15',
  },
  {
    id: 'snake-water-gun',
    category: 'classroom',
    categoryLabel: 'Classroom',
    title: 'Snake Water Gun',
    localAlias: 'Back-Bench Twist',
    memoryLine:
      'The iconic schoolyard duel: Snake drinks Water, Water drowns Gun, Gun shoots Snake.',
    accentColor: '#4ade80',
  },
  {
    id: 'snake-and-ladder',
    category: 'classroom',
    categoryLabel: 'Classroom',
    title: 'Snake & Ladder',
    localAlias: 'Paramapadham / Cardboard Board',
    memoryLine: 'Rolling dice on a folded summer-afternoon board and praying you dodge square 98.',
    accentColor: '#fb923c',
  },
] as const;

export const UPCOMING_VOTE_IDS: readonly UpcomingVoteId[] = [
  ...UPCOMING_GAMES.map((g) => g.id),
  MILESTONE_3D_ID,
];

export const BASELINE_LOCAL_VOTES: Record<UpcomingVoteId, number> = {
  'gully-cricket': 148,
  'pen-fight': 134,
  'kite-fighting': 112,
  'snake-and-ladder': 108,
  'nondi-stapoo': 96,
  'snake-water-gun': 89,
  'chupan-chupai': 84,
  'rock-paper-scissors': 76,
  'five-stones': 71,
  'cycle-tyre': 63,
  '3d-village-experience': 214,
};

export interface UpcomingVotesSnapshot {
  counts: Record<UpcomingVoteId, number>;
  votedIds: UpcomingVoteId[];
  combinedVotes: number;
  milestoneVotes: number;
  milestoneGoal: number;
  source: 'live' | 'local';
  sourceLabel: 'Live Votes' | 'Local Preview';
}

export interface UpcomingGameWithVotes extends UpcomingGameSpec {
  votes: number;
  voted: boolean;
  isMostWanted: boolean;
}

export interface RankedUpcomingGame extends UpcomingGameWithVotes {
  rank: number;
  globalRank: number;
  leaderRatioPct: number;
}

export interface UpcomingPodiumEntry extends RankedUpcomingGame {
  rank: number;
  sharePct: number;
}

export interface UpcomingVoteToggleResult {
  gameId: UpcomingVoteId;
  voted: boolean;
  reverted: boolean;
  snapshot: UpcomingVotesSnapshot;
}

export type UpcomingVotesListener = (snapshot: UpcomingVotesSnapshot) => void;

export interface UpcomingVotesClientOptions {
  url?: string;
  anonKey?: string;
  env?: Record<string, unknown>;
  fetchFn?: typeof fetch;
  storageKey?: string;
  uuidStorageKey?: string;
  visitorUuidProvider?: () => string;
  milestoneGoal?: number;
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

interface LocalVotesState {
  counts: Record<UpcomingVoteId, number>;
  votedIds: UpcomingVoteId[];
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

function readEnvValue(envObj: Record<string, unknown> | undefined, key: string): string {
  const val = envObj?.[key];
  return typeof val === 'string' ? val.trim() : '';
}

function toNonNegativeInt(value: unknown, fallback = 0): number {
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

export function isUpcomingVoteId(value: unknown): value is UpcomingVoteId {
  return (
    typeof value === 'string' &&
    (UPCOMING_VOTE_IDS as readonly string[]).includes(value.trim())
  );
}

function createZeroCounts(): Record<UpcomingVoteId, number> {
  return {
    'gully-cricket': 0,
    'nondi-stapoo': 0,
    'kite-fighting': 0,
    'five-stones': 0,
    'cycle-tyre': 0,
    'chupan-chupai': 0,
    'pen-fight': 0,
    'rock-paper-scissors': 0,
    'snake-water-gun': 0,
    'snake-and-ladder': 0,
    '3d-village-experience': 0,
  };
}

function createSeedLocalState(): LocalVotesState {
  return {
    counts: { ...BASELINE_LOCAL_VOTES },
    votedIds: [],
  };
}

function sumVoteCounts(counts: Record<UpcomingVoteId, number>): number {
  let total = 0;
  for (const id of UPCOMING_VOTE_IDS) {
    total += Math.max(0, Math.round(counts[id] ?? 0));
  }
  return total;
}

function normalizeVotedList(raw: unknown): UpcomingVoteId[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<UpcomingVoteId>();
  const list: UpcomingVoteId[] = [];
  for (const item of raw) {
    if (!isUpcomingVoteId(item)) continue;
    const id = item.trim() as UpcomingVoteId;
    if (seen.has(id)) continue;
    seen.add(id);
    list.push(id);
  }
  return list;
}

function cloneSnapshot(snapshot: UpcomingVotesSnapshot): UpcomingVotesSnapshot {
  return {
    counts: { ...snapshot.counts },
    votedIds: [...snapshot.votedIds],
    combinedVotes: snapshot.combinedVotes,
    milestoneVotes: snapshot.milestoneVotes,
    milestoneGoal: snapshot.milestoneGoal,
    source: snapshot.source,
    sourceLabel: snapshot.sourceLabel,
  };
}

function buildSnapshot(
  counts: Record<UpcomingVoteId, number>,
  votedIds: UpcomingVoteId[],
  source: 'live' | 'local',
  milestoneGoal: number,
  explicitCombined?: number,
): UpcomingVotesSnapshot {
  const cleanCounts = createZeroCounts();
  for (const id of UPCOMING_VOTE_IDS) {
    cleanCounts[id] = Math.max(0, Math.round(counts[id] ?? 0));
  }
  const cleanVoted = normalizeVotedList(votedIds);
  const summed = sumVoteCounts(cleanCounts);
  const milestoneVotes = cleanCounts[MILESTONE_3D_ID];
  const combinedVotes =
    explicitCombined !== undefined && explicitCombined >= summed ? explicitCombined : summed;

  return {
    counts: cleanCounts,
    votedIds: cleanVoted,
    combinedVotes,
    milestoneVotes,
    milestoneGoal,
    source,
    sourceLabel: source === 'live' ? 'Live Votes' : 'Local Preview',
  };
}

function normalizeLocalState(raw: unknown): LocalVotesState {
  const seed = createSeedLocalState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return seed;
  }
  const obj = raw as Record<string, unknown>;
  const votedIds = normalizeVotedList(obj.votedIds ?? obj.voted_ids);
  const votedSet = new Set<UpcomingVoteId>(votedIds);

  const counts: Record<UpcomingVoteId, number> = { ...BASELINE_LOCAL_VOTES };
  if (obj.counts && typeof obj.counts === 'object' && !Array.isArray(obj.counts)) {
    const rawCounts = obj.counts as Record<string, unknown>;
    for (const id of UPCOMING_VOTE_IDS) {
      if (Object.prototype.hasOwnProperty.call(rawCounts, id)) {
        const minExpected = votedSet.has(id) ? 1 : 0;
        counts[id] = Math.max(
          minExpected,
          toNonNegativeInt(rawCounts[id], BASELINE_LOCAL_VOTES[id]),
        );
      } else if (votedSet.has(id)) {
        counts[id] = BASELINE_LOCAL_VOTES[id] + 1;
      }
    }
  } else {
    for (const id of votedIds) {
      counts[id] = BASELINE_LOCAL_VOTES[id] + 1;
    }
  }

  return {
    counts,
    votedIds,
  };
}

function generateFallbackUuid(): string {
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
      const id = c.randomUUID();
      if (typeof id === 'string' && id.trim().length > 0) {
        return id.trim();
      }
    }

    if (c && typeof c.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      c.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      let hex = '';
      for (let i = 0; i < 16; i += 1) {
        hex += bytes[i].toString(16).padStart(2, '0');
      }
      return (
        `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-` +
        `${hex.slice(16, 20)}-${hex.slice(20, 32)}`
      );
    }
  } catch {
    // Fallback below
  }

  return `00000000-0000-4000-8000-${Math.floor(Math.random() * 0xffffffffffff)
    .toString(16)
    .padStart(12, '0')}`;
}

/**
 * Parses Supabase RPC payloads returned by `get_upcoming_votes` or `toggle_upcoming_vote`.
 * Supports jsonb object payloads (`{ counts, voted_ids, total_combined, milestone_goal }`),
 * PostgREST table row arrays (`[{ game_id, votes, user_voted }]`), and single-item toggles.
 */
export function parseRpcUpcomingVotes(
  payload: unknown,
  fallback: UpcomingVotesSnapshot,
): UpcomingVotesSnapshot | null {
  if (Array.isArray(payload)) {
    if (payload.length === 0) {
      return null;
    }
    const first = payload[0];
    if (
      payload.length === 1 &&
      first &&
      typeof first === 'object' &&
      !Array.isArray(first) &&
      !Object.prototype.hasOwnProperty.call(first, 'game_id') &&
      !Object.prototype.hasOwnProperty.call(first, 'gameId')
    ) {
      return parseRpcUpcomingVotes(first, fallback);
    }

    const rowCounts = createZeroCounts();
    const rowVoted: UpcomingVoteId[] = [];
    let matchedRow = false;
    for (const item of payload) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const row = item as Record<string, unknown>;
      const rawId = row.game_id ?? row.gameId ?? row.id;
      if (!isUpcomingVoteId(rawId)) continue;
      matchedRow = true;
      const id = rawId.trim() as UpcomingVoteId;
      rowCounts[id] = toNonNegativeInt(row.votes ?? row.vote_count ?? row.count, 0);
      if (Boolean(row.user_voted ?? row.userVoted ?? row.voted)) {
        rowVoted.push(id);
      }
    }

    if (!matchedRow) {
      return null;
    }

    return buildSnapshot(rowCounts, rowVoted, 'live', fallback.milestoneGoal);
  }

  if (!payload || typeof payload !== 'object') {
    return null;
  }

  const obj = payload as Record<string, unknown>;

  const singleIdRaw = obj.game_id ?? obj.gameId;
  if (
    isUpcomingVoteId(singleIdRaw) &&
    !Object.prototype.hasOwnProperty.call(obj, 'counts') &&
    !Object.prototype.hasOwnProperty.call(obj, 'per_game')
  ) {
    const id = singleIdRaw.trim() as UpcomingVoteId;
    const nextCounts = { ...fallback.counts };
    const votedFlag = Boolean(obj.voted ?? obj.user_voted ?? obj.userVoted);
    const fallbackVoteCount = Math.max(0, (fallback.counts[id] ?? 0) + (votedFlag ? 1 : -1));
    nextCounts[id] = toNonNegativeInt(obj.votes ?? obj.vote_count ?? obj.count, fallbackVoteCount);
    const nextVoted = new Set<UpcomingVoteId>(fallback.votedIds);
    if (votedFlag) {
      nextVoted.add(id);
    } else {
      nextVoted.delete(id);
    }
    const goal = toNonNegativeInt(obj.milestone_goal ?? obj.milestoneGoal, fallback.milestoneGoal);
    return buildSnapshot(nextCounts, Array.from(nextVoted), 'live', Math.max(1, goal));
  }

  const rawCountsObj = obj.counts ?? obj.per_game ?? obj.perGame ?? obj.votes_by_game;
  const rawVoted = obj.voted_ids ?? obj.votedIds ?? obj.voted_games ?? obj.user_votes;

  if (
    (!rawCountsObj || typeof rawCountsObj !== 'object' || Array.isArray(rawCountsObj)) &&
    !Array.isArray(rawVoted)
  ) {
    return null;
  }

  const counts = createZeroCounts();
  if (rawCountsObj && typeof rawCountsObj === 'object' && !Array.isArray(rawCountsObj)) {
    for (const [k, v] of Object.entries(rawCountsObj as Record<string, unknown>)) {
      if (!isUpcomingVoteId(k)) continue;
      counts[k.trim() as UpcomingVoteId] = toNonNegativeInt(v, 0);
    }
  } else {
    for (const id of UPCOMING_VOTE_IDS) {
      counts[id] = fallback.counts[id] ?? 0;
    }
  }

  const votedIds = Array.isArray(rawVoted) ? normalizeVotedList(rawVoted) : [...fallback.votedIds];
  const rawGoal = obj.milestone_goal ?? obj.milestoneGoal;
  const parsedGoal =
    rawGoal !== undefined && rawGoal !== null
      ? Math.max(1, toNonNegativeInt(rawGoal, fallback.milestoneGoal))
      : fallback.milestoneGoal;
  const rawCombined = obj.total_combined ?? obj.totalCombined ?? obj.combined_votes;
  const explicitCombined =
    rawCombined !== undefined && rawCombined !== null
      ? toNonNegativeInt(rawCombined, sumVoteCounts(counts))
      : undefined;

  return buildSnapshot(counts, votedIds, 'live', parsedGoal, explicitCombined);
}

/**
 * Sums the vote counts across the 10 upcoming games (excluding the 3D village milestone).
 */
export function computeUpcomingTotalGameVotes(snapshot: UpcomingVotesSnapshot): number {
  let total = 0;
  for (const game of UPCOMING_GAMES) {
    total += Math.max(0, Math.round(snapshot.counts[game.id] ?? 0));
  }
  return total;
}

/**
 * Returns upcoming games sorted by vote count descending (preserving catalog order on ties).
 * `#1 Most Wanted` is always evaluated across all 10 classics so category filtering never creates a misleading global crown.
 */
export function getSortedUpcomingGames(
  snapshot: UpcomingVotesSnapshot,
  categoryFilter: 'all' | UpcomingGameCategory = 'all',
): RankedUpcomingGame[] {
  const votedSet = new Set<UpcomingVoteId>(snapshot.votedIds);
  const rankedAll = UPCOMING_GAMES.map((game, index) => ({
    ...game,
    index,
    votes: Math.max(0, Math.round(snapshot.counts[game.id] ?? 0)),
    voted: votedSet.has(game.id),
  }));

  rankedAll.sort((a, b) => {
    if (b.votes !== a.votes) {
      return b.votes - a.votes;
    }
    return a.index - b.index;
  });

  const leaderVotes = rankedAll[0]?.votes ?? 0;
  const mostWantedId = rankedAll[0]?.id;
  const enrichedAll = rankedAll.map((item, globalIdx) => ({
    ...item,
    globalRank: globalIdx + 1,
    leaderRatioPct:
      leaderVotes > 0
        ? Math.min(100, Math.max(0, Math.round((item.votes / leaderVotes) * 100)))
        : 0,
  }));

  const visible =
    categoryFilter === 'all'
      ? enrichedAll
      : enrichedAll.filter((item) => item.category === categoryFilter);

  return visible.map((item, idx) => ({
    id: item.id,
    category: item.category,
    categoryLabel: item.categoryLabel,
    title: item.title,
    localAlias: item.localAlias,
    memoryLine: item.memoryLine,
    accentColor: item.accentColor,
    votes: item.votes,
    voted: item.voted,
    isMostWanted: item.id === mostWantedId,
    rank: idx + 1,
    globalRank: item.globalRank,
    leaderRatioPct: item.leaderRatioPct,
  }));
}

/**
 * Returns the globally top-voted upcoming games (default top 3) with their share of total game votes.
 */
export function getTopWantedPodium(
  snapshot: UpcomingVotesSnapshot,
  limit = 3,
): UpcomingPodiumEntry[] {
  const safeLimit = Math.max(0, Math.floor(limit));
  if (safeLimit === 0) {
    return [];
  }
  const totalGameVotes = computeUpcomingTotalGameVotes(snapshot);
  const rankedAll = getSortedUpcomingGames(snapshot, 'all').slice(0, safeLimit);

  return rankedAll.map((item) => ({
    ...item,
    rank: item.globalRank,
    sharePct:
      totalGameVotes > 0
        ? Math.min(100, Math.max(0, Math.round((item.votes / totalGameVotes) * 100)))
        : 0,
  }));
}

export class UpcomingVotesClient {
  private readonly baseUrl: string;
  private readonly anonKey: string;
  private readonly fetchOverride?: typeof fetch;
  private readonly storageKey: string;
  private readonly uuidStorageKey: string;
  private readonly visitorUuidProvider?: () => string;
  private readonly milestoneGoal: number;

  private readonly listeners = new Set<UpcomingVotesListener>();
  private cachedVisitorUuid: string | null = null;
  private localState: LocalVotesState;
  private snapshot: UpcomingVotesSnapshot;
  private hasLiveSync = false;
  private fetchSeq = 0;
  private mutationSeq = 0;

  constructor(options?: UpcomingVotesClientOptions) {
    const metaEnv =
      options?.env ??
      (typeof import.meta !== 'undefined'
        ? (import.meta as unknown as { env?: Record<string, unknown> }).env
        : undefined);

    const rawUrl =
      typeof options?.url === 'string'
        ? options.url.trim()
        : readEnvValue(metaEnv, 'VITE_SUPABASE_URL');
    const rawKey =
      typeof options?.anonKey === 'string'
        ? options.anonKey.trim()
        : readEnvValue(metaEnv, 'VITE_SUPABASE_ANON_KEY');

    this.baseUrl = rawUrl.replace(/\/+$/, '');
    this.anonKey = rawKey;
    this.fetchOverride = options?.fetchFn;
    this.storageKey =
      typeof options?.storageKey === 'string' && options.storageKey.trim().length > 0
        ? options.storageKey.trim()
        : UPCOMING_VOTES_STORAGE_KEY;
    this.uuidStorageKey =
      typeof options?.uuidStorageKey === 'string' && options.uuidStorageKey.trim().length > 0
        ? options.uuidStorageKey.trim()
        : VISITOR_UUID_STORAGE_KEY;
    this.visitorUuidProvider = options?.visitorUuidProvider;
    this.milestoneGoal =
      typeof options?.milestoneGoal === 'number' &&
      Number.isFinite(options.milestoneGoal) &&
      options.milestoneGoal > 0
        ? Math.round(options.milestoneGoal)
        : MILESTONE_3D_GOAL;

    this.localState = this.loadLocalState();
    this.snapshot = buildSnapshot(
      this.localState.counts,
      this.localState.votedIds,
      'local',
      this.milestoneGoal,
    );
  }

  public isConfigured(): boolean {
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

  public getVisitorUuid(): string {
    if (this.visitorUuidProvider) {
      return this.visitorUuidProvider();
    }

    const ls = resolveStorage();
    if (ls) {
      try {
        const stored = ls.getItem(this.uuidStorageKey);
        if (typeof stored === 'string' && stored.trim().length > 0) {
          this.cachedVisitorUuid = stored.trim();
          return this.cachedVisitorUuid;
        }
      } catch {
        // Fall through
      }
    }

    if (this.cachedVisitorUuid) {
      return this.cachedVisitorUuid;
    }

    const next = generateFallbackUuid();
    this.cachedVisitorUuid = next;
    if (ls) {
      try {
        ls.setItem(this.uuidStorageKey, next);
      } catch {
        // Safe memory fallback
      }
    }
    return next;
  }

  private loadLocalState(): LocalVotesState {
    const ls = resolveStorage();
    if (ls) {
      try {
        const raw = ls.getItem(this.storageKey);
        if (raw) {
          return normalizeLocalState(JSON.parse(raw));
        }
        const seed = createSeedLocalState();
        ls.setItem(this.storageKey, JSON.stringify(seed));
        return seed;
      } catch {
        // Ignore storage errors
      }
    }
    return createSeedLocalState();
  }

  private saveLocalState(next: LocalVotesState): void {
    this.localState = {
      counts: { ...next.counts },
      votedIds: [...next.votedIds],
    };
    const ls = resolveStorage();
    if (ls) {
      try {
        ls.setItem(this.storageKey, JSON.stringify(this.localState));
      } catch {
        // Ignore quota / security errors cleanly
      }
    }
  }

  public getSnapshot(): UpcomingVotesSnapshot {
    return cloneSnapshot(this.snapshot);
  }

  public subscribe(listener: UpcomingVotesListener): () => void {
    this.listeners.add(listener);
    try {
      listener(this.getSnapshot());
    } catch {
      // Isolate listener errors
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(): void {
    const copy = this.getSnapshot();
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(copy);
      } catch {
        // Isolate listener failures
      }
    }
  }

  private applyToggleToSnapshot(
    base: UpcomingVotesSnapshot,
    gameId: UpcomingVoteId,
    forceVoted?: boolean,
  ): { nextSnapshot: UpcomingVotesSnapshot; voted: boolean } {
    const wasVoted = base.votedIds.includes(gameId);
    const nextVoted = forceVoted !== undefined ? forceVoted : !wasVoted;
    if (nextVoted === wasVoted) {
      return { nextSnapshot: cloneSnapshot(base), voted: nextVoted };
    }

    const counts = { ...base.counts };
    const delta = nextVoted ? 1 : -1;
    counts[gameId] = Math.max(0, (counts[gameId] ?? 0) + delta);
    const votedSet = new Set<UpcomingVoteId>(base.votedIds);
    if (nextVoted) {
      votedSet.add(gameId);
    } else {
      votedSet.delete(gameId);
    }

    return {
      voted: nextVoted,
      nextSnapshot: buildSnapshot(
        counts,
        Array.from(votedSet),
        base.source,
        base.milestoneGoal,
      ),
    };
  }

  private applyToggleToLocalState(
    gameId: UpcomingVoteId,
    desiredVoted?: boolean,
  ): UpcomingVotesSnapshot {
    const state = this.loadLocalState();
    const votedSet = new Set<UpcomingVoteId>(state.votedIds);
    const wasVoted = votedSet.has(gameId);
    const nextVoted = desiredVoted !== undefined ? desiredVoted : !wasVoted;

    if (nextVoted !== wasVoted) {
      const delta = nextVoted ? 1 : -1;
      state.counts[gameId] = Math.max(0, (state.counts[gameId] ?? 0) + delta);
      if (nextVoted) {
        votedSet.add(gameId);
      } else {
        votedSet.delete(gameId);
      }
    }

    const updated: LocalVotesState = {
      counts: state.counts,
      votedIds: Array.from(votedSet),
    };
    this.saveLocalState(updated);
    return buildSnapshot(updated.counts, updated.votedIds, 'local', this.milestoneGoal);
  }

  public async fetchUpcomingVotes(): Promise<UpcomingVotesSnapshot> {
    const seq = ++this.fetchSeq;
    const mutationAtStart = this.mutationSeq;
    const fetcher = this.resolveFetch();

    if (!this.isConfigured() || !fetcher) {
      const local = this.loadLocalState();
      this.snapshot = buildSnapshot(local.counts, local.votedIds, 'local', this.milestoneGoal);
      this.notifyListeners();
      return this.getSnapshot();
    }

    const endpoint = `${this.baseUrl}/rest/v1/rpc/get_upcoming_votes`;
    try {
      const res = await fetcher(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: this.anonKey,
          Authorization: `Bearer ${this.anonKey}`,
        },
        body: JSON.stringify({
          p_visitor_id: this.getVisitorUuid(),
        }),
      });

      if (res && res.ok && typeof res.json === 'function') {
        const payload = (await res.json()) as unknown;
        const parsed = parseRpcUpcomingVotes(payload, this.snapshot);
        if (parsed && seq >= this.fetchSeq && mutationAtStart === this.mutationSeq) {
          this.hasLiveSync = true;
          this.snapshot = parsed;
          this.notifyListeners();
          return this.getSnapshot();
        }
      }
    } catch {
      // Fall through cleanly to local preview fallback
    }

    if (seq >= this.fetchSeq && mutationAtStart === this.mutationSeq && !this.hasLiveSync) {
      const local = this.loadLocalState();
      this.snapshot = buildSnapshot(local.counts, local.votedIds, 'local', this.milestoneGoal);
      this.notifyListeners();
    }
    return this.getSnapshot();
  }

  public async toggleUpcomingVote(gameId: UpcomingVoteId): Promise<UpcomingVoteToggleResult> {
    if (!isUpcomingVoteId(gameId)) {
      return {
        gameId: 'gully-cricket',
        voted: false,
        reverted: false,
        snapshot: this.getSnapshot(),
      };
    }

    const current = this.snapshot;
    const { nextSnapshot: optimisticSnapshot, voted: targetVoted } =
      this.applyToggleToSnapshot(current, gameId);
    const seq = ++this.mutationSeq;
    const fetcher = this.resolveFetch();

    if (!this.isConfigured() || !fetcher) {
      const persisted = this.applyToggleToLocalState(gameId, targetVoted);
      this.snapshot = persisted;
      this.notifyListeners();
      return {
        gameId,
        voted: persisted.votedIds.includes(gameId),
        reverted: false,
        snapshot: this.getSnapshot(),
      };
    }

    this.snapshot = optimisticSnapshot;
    this.notifyListeners();

    const endpoint = `${this.baseUrl}/rest/v1/rpc/toggle_upcoming_vote`;
    try {
      const res = await fetcher(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: this.anonKey,
          Authorization: `Bearer ${this.anonKey}`,
        },
        body: JSON.stringify({
          p_visitor_id: this.getVisitorUuid(),
          p_game_id: gameId,
        }),
      });

      if (res && res.ok && typeof res.json === 'function') {
        const payload = (await res.json()) as unknown;
        const parsed = parseRpcUpcomingVotes(payload, optimisticSnapshot);
        if (parsed) {
          this.hasLiveSync = true;
          if (seq === this.mutationSeq) {
            this.snapshot = parsed;
            this.notifyListeners();
          }
          return {
            gameId,
            voted: parsed.votedIds.includes(gameId),
            reverted: false,
            snapshot: this.getSnapshot(),
          };
        }
      }

      if (res && res.status === 404 && !this.hasLiveSync) {
        const fallbackLocal = this.applyToggleToLocalState(gameId, targetVoted);
        if (seq === this.mutationSeq) {
          this.snapshot = fallbackLocal;
          this.notifyListeners();
        }
        return {
          gameId,
          voted: fallbackLocal.votedIds.includes(gameId),
          reverted: false,
          snapshot: this.getSnapshot(),
        };
      }

      const rolledBack = this.applyToggleToSnapshot(this.snapshot, gameId, !targetVoted);
      this.snapshot = rolledBack.nextSnapshot;
      this.notifyListeners();
      return {
        gameId,
        voted: rolledBack.voted,
        reverted: true,
        snapshot: this.getSnapshot(),
      };
    } catch {
      if (!this.hasLiveSync || current.source === 'local') {
        const fallbackLocal = this.applyToggleToLocalState(gameId, targetVoted);
        this.snapshot = fallbackLocal;
        this.notifyListeners();
        return {
          gameId,
          voted: fallbackLocal.votedIds.includes(gameId),
          reverted: false,
          snapshot: this.getSnapshot(),
        };
      }

      const rolledBack = this.applyToggleToSnapshot(this.snapshot, gameId, !targetVoted);
      this.snapshot = rolledBack.nextSnapshot;
      this.notifyListeners();
      return {
        gameId,
        voted: rolledBack.voted,
        reverted: true,
        snapshot: this.getSnapshot(),
      };
    }
  }
}

export const upcomingVotes = new UpcomingVotesClient({
  visitorUuidProvider: () => livePulse.getVisitorUuid(),
});

export const fetchUpcomingVotes = (): Promise<UpcomingVotesSnapshot> =>
  upcomingVotes.fetchUpcomingVotes();

export const toggleUpcomingVote = (gameId: UpcomingVoteId): Promise<UpcomingVoteToggleResult> =>
  upcomingVotes.toggleUpcomingVote(gameId);
