import type {
  DailyCompletionEntry,
  IStorageService,
  RivalProgress,
  SaveData,
} from './types';

const STORAGE_KEY = 'gully_legends_v1';
const DEFAULT_STRIKER_ID = 'classic-kanche';
const MAX_RECENT_GAMES = 5;

function normalizeStringList(value: unknown, maxItems?: number): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
    if (maxItems !== undefined && result.length >= maxItems) {
      break;
    }
  }
  return result;
}

function nonNegativeInt(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.round(value))
    : fallback;
}

function createDefaultSaveData(): SaveData {
  return {
    version: 1,
    coins: 60,
    muted: false,
    tutorialSeen: false,
    introStorySeen: false,
    nickname: 'GULLY KID',
    bestEndlessStreak: 0,
    votedGames: [],
    recentGames: [],
    favoriteGames: [],
    seenGameHints: [],
    lagoriBestWave: 0,
    lagoriBestScore: 0,
    gilliBestDandas: 0,
    gilliBestCombo: 0,
    bambaramBestWave: 0,
    bambaramBestKO: 0,
    protocolBestTimeMs: null,
    protocolBestScore: 0,
    protocolCleared: false,
    strikers: {
      unlockedIds: [DEFAULT_STRIKER_ID],
      selectedId: DEFAULT_STRIKER_ID,
    },
    rivals: {},
    daily: {
      lastCompletedDate: null,
      streak: 0,
      bestStreak: 0,
      history: {},
    },
  };
}

function cloneSaveData(data: SaveData): SaveData {
  const rivals: Record<string, RivalProgress> = {};
  for (const [k, v] of Object.entries(data.rivals)) {
    rivals[k] = {
      stars: v.stars,
      bestShots: v.bestShots,
      wins: v.wins,
    };
  }
  const history: Record<string, DailyCompletionEntry> = {};
  for (const [k, v] of Object.entries(data.daily.history)) {
    history[k] = {
      shots: v.shots,
      bankShot: v.bankShot,
      combo: v.combo,
    };
  }
  return {
    version: 1,
    coins: data.coins,
    muted: data.muted,
    tutorialSeen: data.tutorialSeen,
    introStorySeen: data.introStorySeen,
    nickname: data.nickname,
    bestEndlessStreak: data.bestEndlessStreak,
    votedGames: [...data.votedGames],
    recentGames: [...data.recentGames],
    favoriteGames: [...data.favoriteGames],
    seenGameHints: [...data.seenGameHints],
    lagoriBestWave: data.lagoriBestWave,
    lagoriBestScore: data.lagoriBestScore,
    gilliBestDandas: data.gilliBestDandas,
    gilliBestCombo: data.gilliBestCombo,
    bambaramBestWave: data.bambaramBestWave,
    bambaramBestKO: data.bambaramBestKO,
    protocolBestTimeMs: data.protocolBestTimeMs,
    protocolBestScore: data.protocolBestScore,
    protocolCleared: data.protocolCleared,
    strikers: {
      unlockedIds: [...data.strikers.unlockedIds],
      selectedId: data.strikers.selectedId,
    },
    rivals,
    daily: {
      lastCompletedDate: data.daily.lastCompletedDate,
      streak: data.daily.streak,
      bestStreak: data.daily.bestStreak,
      history,
    },
  };
}

function normalizeSaveData(raw: unknown): SaveData {
  const defaults = createDefaultSaveData();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }
  const obj = raw as Partial<SaveData>;

  const coins =
    typeof obj.coins === 'number' && Number.isFinite(obj.coins)
      ? Math.max(0, Math.round(obj.coins))
      : defaults.coins;

  const unlockedSet = new Set<string>([DEFAULT_STRIKER_ID]);
  if (obj.strikers && Array.isArray(obj.strikers.unlockedIds)) {
    for (const id of obj.strikers.unlockedIds) {
      if (typeof id === 'string' && id.length > 0) {
        unlockedSet.add(id);
      }
    }
  }
  const unlockedIds = Array.from(unlockedSet);
  const selectedId =
    obj.strikers &&
    typeof obj.strikers.selectedId === 'string' &&
    unlockedSet.has(obj.strikers.selectedId)
      ? obj.strikers.selectedId
      : DEFAULT_STRIKER_ID;

  const rivals: Record<string, RivalProgress> = {};
  if (obj.rivals && typeof obj.rivals === 'object') {
    for (const [key, val] of Object.entries(obj.rivals)) {
      if (!val || typeof val !== 'object') continue;
      const r = val as Partial<RivalProgress>;
      rivals[key] = {
        stars:
          typeof r.stars === 'number' && Number.isFinite(r.stars)
            ? Math.max(0, Math.min(3, Math.round(r.stars)))
            : 0,
        bestShots:
          typeof r.bestShots === 'number' && Number.isFinite(r.bestShots)
            ? Math.max(1, Math.round(r.bestShots))
            : null,
        wins:
          typeof r.wins === 'number' && Number.isFinite(r.wins)
            ? Math.max(0, Math.round(r.wins))
            : 0,
      };
    }
  }

  const history: Record<string, DailyCompletionEntry> = {};
  if (obj.daily && obj.daily.history && typeof obj.daily.history === 'object') {
    for (const [key, val] of Object.entries(obj.daily.history)) {
      if (!val || typeof val !== 'object') continue;
      const entry = val as Partial<DailyCompletionEntry>;
      history[key] = {
        shots:
          typeof entry.shots === 'number' && Number.isFinite(entry.shots)
            ? Math.max(1, Math.round(entry.shots))
            : 1,
        bankShot: Boolean(entry.bankShot),
        combo:
          typeof entry.combo === 'number' && Number.isFinite(entry.combo)
            ? Math.max(0, Math.round(entry.combo))
            : 0,
      };
    }
  }

  const streak =
    obj.daily && typeof obj.daily.streak === 'number' && Number.isFinite(obj.daily.streak)
      ? Math.max(0, Math.round(obj.daily.streak))
      : 0;
  const bestStreak =
    obj.daily && typeof obj.daily.bestStreak === 'number' && Number.isFinite(obj.daily.bestStreak)
      ? Math.max(streak, Math.round(obj.daily.bestStreak))
      : streak;

  const votedGames = normalizeStringList(obj.votedGames);
  const recentGames = normalizeStringList(obj.recentGames, MAX_RECENT_GAMES);
  const favoriteGames = normalizeStringList(obj.favoriteGames);
  const seenGameHints = normalizeStringList(obj.seenGameHints);

  const bestEndlessStreak =
    typeof obj.bestEndlessStreak === 'number' && Number.isFinite(obj.bestEndlessStreak)
      ? Math.max(0, Math.round(obj.bestEndlessStreak))
      : 0;

  const nickname =
    typeof obj.nickname === 'string' && obj.nickname.trim().length > 0
      ? obj.nickname.trim().toUpperCase().slice(0, 12)
      : defaults.nickname;

  return {
    version: 1,
    coins,
    muted: Boolean(obj.muted),
    tutorialSeen: Boolean(obj.tutorialSeen),
    introStorySeen: Boolean(obj.introStorySeen),
    nickname,
    bestEndlessStreak,
    votedGames,
    recentGames,
    favoriteGames,
    seenGameHints,
    lagoriBestWave: nonNegativeInt(obj.lagoriBestWave, 0),
    lagoriBestScore: nonNegativeInt(obj.lagoriBestScore, 0),
    gilliBestDandas: nonNegativeInt(obj.gilliBestDandas, 0),
    gilliBestCombo: nonNegativeInt(obj.gilliBestCombo, 0),
    bambaramBestWave: nonNegativeInt(obj.bambaramBestWave, 0),
    bambaramBestKO: nonNegativeInt(obj.bambaramBestKO, 0),
    protocolBestTimeMs:
      typeof obj.protocolBestTimeMs === 'number' &&
      Number.isFinite(obj.protocolBestTimeMs) &&
      obj.protocolBestTimeMs > 0
        ? Math.max(100, Math.round(obj.protocolBestTimeMs))
        : null,
    protocolBestScore: nonNegativeInt(obj.protocolBestScore, 0),
    protocolCleared: Boolean(obj.protocolCleared),
    strikers: {
      unlockedIds,
      selectedId,
    },
    rivals,
    daily: {
      lastCompletedDate:
        obj.daily && typeof obj.daily.lastCompletedDate === 'string'
          ? obj.daily.lastCompletedDate
          : null,
      streak,
      bestStreak,
      history,
    },
  };
}

function parseUtcDayMs(dateKey: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return utc;
}

function daysBetweenDateKeys(prevKey: string, nextKey: string): number | null {
  const prevMs = parseUtcDayMs(prevKey);
  const nextMs = parseUtcDayMs(nextKey);
  if (prevMs === null || nextMs === null) return null;
  return Math.round((nextMs - prevMs) / 86400000);
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function resolveBrowserStorage(): StorageLike | null {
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

export class StorageService implements IStorageService {
  private readonly key: string;
  private readonly backendOverride?: StorageLike | null;
  private memoryFallback: SaveData = createDefaultSaveData();
  private storageWriteFailed = false;

  constructor(key = STORAGE_KEY, backendOverride?: StorageLike | null) {
    this.key = key;
    this.backendOverride = backendOverride;
  }

  private getBackend(): StorageLike | null {
    if (this.backendOverride !== undefined) {
      return this.backendOverride;
    }
    return resolveBrowserStorage();
  }

  load(): SaveData {
    const backend = this.getBackend();
    if (backend && !this.storageWriteFailed) {
      try {
        const raw = backend.getItem(this.key);
        if (raw) {
          const parsed = normalizeSaveData(JSON.parse(raw));
          this.memoryFallback = cloneSaveData(parsed);
          return cloneSaveData(parsed);
        }
      } catch {
        // Fall back to in-memory store safely
      }
    }
    return cloneSaveData(this.memoryFallback);
  }

  save(data: SaveData): void {
    const normalized = normalizeSaveData(data);
    this.memoryFallback = cloneSaveData(normalized);
    const backend = this.getBackend();
    if (backend) {
      try {
        backend.setItem(this.key, JSON.stringify(normalized));
        this.storageWriteFailed = false;
      } catch {
        // Ignore storage quota or private-mode exceptions; memoryFallback holds latest state
        this.storageWriteFailed = true;
      }
    }
  }

  addCoins(amount: number): SaveData {
    const data = this.load();
    const delta = Number.isFinite(amount) ? Math.round(amount) : 0;
    data.coins = Math.max(0, data.coins + delta);
    this.save(data);
    return data;
  }

  unlockStriker(id: string, cost: number): { success: boolean; data: SaveData } {
    const data = this.load();
    if (data.strikers.unlockedIds.includes(id)) {
      return { success: true, data };
    }
    const safeCost = Number.isFinite(cost) ? Math.max(0, Math.round(cost)) : 0;
    if (data.coins < safeCost) {
      return { success: false, data };
    }
    data.coins -= safeCost;
    data.strikers.unlockedIds.push(id);
    this.save(data);
    return { success: true, data };
  }

  selectStriker(id: string): SaveData {
    const data = this.load();
    if (data.strikers.unlockedIds.includes(id)) {
      data.strikers.selectedId = id;
      this.save(data);
    }
    return data;
  }

  recordRivalResult(rivalId: string, won: boolean, stars: number, shots: number): SaveData {
    const data = this.load();
    const prev = data.rivals[rivalId] ?? {
      stars: 0,
      bestShots: null,
      wins: 0,
    };

    if (won) {
      const clampedStars = Number.isFinite(stars)
        ? Math.max(0, Math.min(3, Math.round(stars)))
        : 0;
      const safeShots = Number.isFinite(shots) ? Math.max(1, Math.round(shots)) : 1;
      data.rivals[rivalId] = {
        stars: Math.max(prev.stars, clampedStars),
        bestShots:
          prev.bestShots === null ? safeShots : Math.min(prev.bestShots, safeShots),
        wins: prev.wins + 1,
      };
    } else if (!data.rivals[rivalId]) {
      data.rivals[rivalId] = prev;
    }

    this.save(data);
    return data;
  }

  recordDailyCompletion(dateKey: string, result: DailyCompletionEntry): SaveData {
    const data = this.load();
    const safeShots = Number.isFinite(result.shots) ? Math.max(1, Math.round(result.shots)) : 1;
    const safeCombo = Number.isFinite(result.combo) ? Math.max(0, Math.round(result.combo)) : 0;
    const existing = data.daily.history[dateKey];

    data.daily.history[dateKey] = existing
      ? {
          shots: Math.min(existing.shots, safeShots),
          bankShot: existing.bankShot || Boolean(result.bankShot),
          combo: Math.max(existing.combo, safeCombo),
        }
      : {
          shots: safeShots,
          bankShot: Boolean(result.bankShot),
          combo: safeCombo,
        };

    const prevDate = data.daily.lastCompletedDate;
    if (prevDate === null) {
      data.daily.streak = 1;
      data.daily.lastCompletedDate = dateKey;
    } else if (prevDate === dateKey) {
      data.daily.streak = Math.max(1, data.daily.streak);
    } else {
      const diffDays = daysBetweenDateKeys(prevDate, dateKey);
      if (diffDays === 1) {
        data.daily.streak = Math.max(1, data.daily.streak + 1);
        data.daily.lastCompletedDate = dateKey;
      } else if (diffDays !== null && diffDays > 1) {
        data.daily.streak = 1;
        data.daily.lastCompletedDate = dateKey;
      } else if (diffDays === null) {
        data.daily.streak = 1;
        data.daily.lastCompletedDate = dateKey;
      }
      // If diffDays < 0 (historical date logged out of order), preserve current streak & lastCompletedDate.
    }

    data.daily.bestStreak = Math.max(data.daily.bestStreak, data.daily.streak);
    this.save(data);
    return data;
  }

  setMuted(muted: boolean): SaveData {
    const data = this.load();
    data.muted = Boolean(muted);
    this.save(data);
    return data;
  }

  markTutorialSeen(): SaveData {
    const data = this.load();
    data.tutorialSeen = true;
    this.save(data);
    return data;
  }

  recordEndlessStreak(streak: number): SaveData {
    const data = this.load();
    const safe = Number.isFinite(streak) ? Math.max(0, Math.round(streak)) : 0;
    data.bestEndlessStreak = Math.max(data.bestEndlessStreak, safe);
    this.save(data);
    return data;
  }

  recordGameVote(gameId: string): SaveData {
    const data = this.load();
    if (gameId && !data.votedGames.includes(gameId)) {
      data.votedGames.push(gameId);
      this.save(data);
    }
    return data;
  }

  setNickname(nickname: string): SaveData {
    const data = this.load();
    const cleaned = nickname.trim().toUpperCase().slice(0, 12);
    data.nickname = cleaned.length > 0 ? cleaned : 'GULLY KID';
    this.save(data);
    return data;
  }

  recordLagoriRun(wave: number, score: number, coinsEarned = 0): SaveData {
    const data = this.load();
    data.lagoriBestWave = Math.max(data.lagoriBestWave, nonNegativeInt(wave, 0));
    data.lagoriBestScore = Math.max(data.lagoriBestScore, nonNegativeInt(score, 0));
    data.coins = Math.max(0, data.coins + nonNegativeInt(coinsEarned, 0));
    this.save(data);
    return data;
  }

  recordGilliDandaRun(bestDandas: number, bestCombo: number, coinsEarned = 0): SaveData {
    const data = this.load();
    data.gilliBestDandas = Math.max(data.gilliBestDandas, nonNegativeInt(bestDandas, 0));
    data.gilliBestCombo = Math.max(data.gilliBestCombo, nonNegativeInt(bestCombo, 0));
    data.coins = Math.max(0, data.coins + nonNegativeInt(coinsEarned, 0));
    this.save(data);
    return data;
  }

  recordBambaramRun(wave: number, koCount: number, coinsEarned = 0): SaveData {
    const data = this.load();
    data.bambaramBestWave = Math.max(data.bambaramBestWave, nonNegativeInt(wave, 0));
    data.bambaramBestKO = Math.max(data.bambaramBestKO, nonNegativeInt(koCount, 0));
    data.coins = Math.max(0, data.coins + nonNegativeInt(coinsEarned, 0));
    this.save(data);
    return data;
  }

  recordProtocolRun(
    timeMs: number,
    score: number,
    cleared: boolean,
    coinsEarned = 0,
  ): SaveData {
    const data = this.load();
    data.protocolBestScore = Math.max(data.protocolBestScore, nonNegativeInt(score, 0));
    if (cleared) {
      data.protocolCleared = true;
      const cleanTime =
        typeof timeMs === 'number' && Number.isFinite(timeMs) && timeMs > 0
          ? Math.max(100, Math.round(timeMs))
          : null;
      if (cleanTime !== null) {
        data.protocolBestTimeMs =
          data.protocolBestTimeMs === null
            ? cleanTime
            : Math.min(data.protocolBestTimeMs, cleanTime);
      }
    }
    data.coins = Math.max(0, data.coins + nonNegativeInt(coinsEarned, 0));
    this.save(data);
    return data;
  }

  recordRecentGame(gameId: string): SaveData {
    const data = this.load();
    const cleanId = typeof gameId === 'string' ? gameId.trim() : '';
    if (!cleanId) {
      return data;
    }
    data.recentGames = [
      cleanId,
      ...data.recentGames.filter((existing) => existing !== cleanId),
    ].slice(0, MAX_RECENT_GAMES);
    this.save(data);
    return data;
  }

  toggleFavoriteGame(gameId: string): { favorited: boolean; data: SaveData } {
    const data = this.load();
    const cleanId = typeof gameId === 'string' ? gameId.trim() : '';
    if (!cleanId) {
      return { favorited: false, data };
    }
    const alreadyFavorited = data.favoriteGames.includes(cleanId);
    const favorited = !alreadyFavorited;
    data.favoriteGames = alreadyFavorited
      ? data.favoriteGames.filter((existing) => existing !== cleanId)
      : [...data.favoriteGames, cleanId];
    this.save(data);
    return { favorited, data };
  }

  markGameHintSeen(gameId: string): SaveData {
    const data = this.load();
    const cleanId = typeof gameId === 'string' ? gameId.trim() : '';
    if (cleanId && !data.seenGameHints.includes(cleanId)) {
      data.seenGameHints.push(cleanId);
      this.save(data);
    }
    return data;
  }

  markIntroStorySeen(): SaveData {
    const data = this.load();
    data.introStorySeen = true;
    this.save(data);
    return data;
  }
}

export const storage: IStorageService = new StorageService();
