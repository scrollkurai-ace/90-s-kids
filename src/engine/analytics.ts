import type { EffectiveTheme, StreetGameId, ThemePreference } from './types';

export type AnalyticsEventName =
  | 'first_flick_completed'
  | 'match_1_completed'
  | 'rematch_clicked'
  | 'daily_share_clicked'
  | 'endless_run_ended'
  | 'locked_game_clicked'
  | 'game_started'
  | 'game_run_ended'
  | 'home_game_launched'
  | 'game_favorited'
  | 'upcoming_game_voted'
  | 'milestone_3d_backed'
  | 'theme_changed'
  | 'coffee_popup_shown'
  | 'coffee_modal_opened'
  | 'coffee_upi_selected'
  | 'coffee_upi_copied'
  | 'coffee_bmac_clicked';

export interface AnalyticsEventPayloadMap {
  first_flick_completed: { timeToFirstFlickMs: number; isFirstVisit: boolean };
  match_1_completed: { won: boolean; shotsTaken: number };
  rematch_clicked: {
    mode:
      | 'rival'
      | 'daily'
      | 'endless'
      | 'lagori'
      | 'gilli-danda'
      | 'bambaram'
      | 'gully-protocol'
      | 'arcade';
    rivalId: string | null;
    gameId?: StreetGameId;
  };
  daily_share_clicked: { streak: number };
  endless_run_ended: { streak: number; bestStreak: number };
  locked_game_clicked: { gameId: 'lagori' | 'gilli_danda' | 'bambaram' };
  game_started: { gameId: StreetGameId; mode?: string };
  game_run_ended: {
    gameId: StreetGameId;
    score: number;
    wave?: number;
    bestScore?: number;
    won?: boolean;
  };
  home_game_launched: {
    gameId: StreetGameId;
    source: 'card' | 'command_palette' | 'shortcut' | 'recent' | 'story';
  };
  game_favorited: { gameId: StreetGameId; favorited: boolean };
  upcoming_game_voted: {
    gameId: string;
    voted: boolean;
    votes: number;
    source: 'live' | 'local';
  };
  milestone_3d_backed: {
    backed: boolean;
    milestoneVotes: number;
    combinedVotes: number;
    goal: number;
    source: 'live' | 'local';
  };
  theme_changed: {
    preference: ThemePreference;
    effective: EffectiveTheme;
    source: 'header' | 'drawer' | 'mobile' | 'system';
  };
  coffee_popup_shown: {
    trigger: 'round_complete' | 'upcoming_vote' | 'browse_timer';
  };
  coffee_modal_opened: {
    source: 'utility' | 'drawer' | 'milestone' | 'nudge' | 'header';
  };
  coffee_upi_selected: {
    app: 'gpay' | 'phonepe' | 'paytm' | 'generic';
    amount: number;
  };
  coffee_upi_copied: {
    amount: number;
  };
  coffee_bmac_clicked: {
    amount: number;
  };
}

export interface RecordedAnalyticsEvent<
  K extends AnalyticsEventName = AnalyticsEventName,
> {
  name: K;
  props: AnalyticsEventPayloadMap[K];
  timestamp: number;
}

export type AnalyticsForwarder = (event: RecordedAnalyticsEvent) => void;

const MAX_BUFFER_SIZE = 100;

export class AnalyticsRingBuffer {
  private readonly buffer: RecordedAnalyticsEvent[] = [];
  private forwarder: AnalyticsForwarder | null = null;
  private sessionStartMs: number = Date.now();

  public registerForwarder(fn: AnalyticsForwarder | null): void {
    this.forwarder = fn;
  }

  public resetSessionClock(nowMs: number = Date.now()): void {
    this.sessionStartMs = nowMs;
  }

  public getSessionAgeMs(nowMs: number = Date.now()): number {
    return Math.max(0, Math.round(nowMs - this.sessionStartMs));
  }

  public trackEvent<K extends AnalyticsEventName>(
    name: K,
    props: AnalyticsEventPayloadMap[K],
  ): RecordedAnalyticsEvent<K> {
    const entry: RecordedAnalyticsEvent<K> = {
      name,
      props: { ...props },
      timestamp: Date.now(),
    };

    if (this.buffer.length >= MAX_BUFFER_SIZE) {
      this.buffer.shift();
    }
    this.buffer.push(entry);
    this.syncDebugGlobal();

    if (this.forwarder) {
      try {
        this.forwarder(entry);
      } catch {
        // Never allow analytics adapters to interrupt gameplay
      }
    }

    return entry;
  }

  public getRecentEvents(): RecordedAnalyticsEvent[] {
    return this.buffer.map((e) => ({
      name: e.name,
      props: { ...e.props },
      timestamp: e.timestamp,
    }));
  }

  public clear(): void {
    this.buffer.length = 0;
    this.syncDebugGlobal();
  }

  private syncDebugGlobal(): void {
    try {
      (globalThis as { __GULLY_ANALYTICS__?: RecordedAnalyticsEvent[] }).__GULLY_ANALYTICS__ =
        this.getRecentEvents();
    } catch {
      // Ignore in restricted runtimes
    }
  }
}

const POSTHOG_ID_STORAGE_KEY = 'gully_legends_ph_id';
const DEFAULT_POSTHOG_HOST = 'https://us.i.posthog.com';
let memoryDistinctId: string | null = null;

function generateDistinctId(): string {
  try {
    const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
    if (c && typeof c.randomUUID === 'function') {
      return c.randomUUID();
    }
  } catch {
    // Fallback below
  }
  return `gl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function getOrCreateDistinctId(): string {
  try {
    const ls = (
      globalThis as {
        localStorage?: {
          getItem?: (k: string) => string | null;
          setItem?: (k: string, v: string) => void;
        };
      }
    ).localStorage;
    if (ls && typeof ls.getItem === 'function' && typeof ls.setItem === 'function') {
      const existing = ls.getItem(POSTHOG_ID_STORAGE_KEY);
      if (typeof existing === 'string' && existing.trim().length > 0) {
        return existing;
      }
      const next = generateDistinctId();
      ls.setItem(POSTHOG_ID_STORAGE_KEY, next);
      return next;
    }
  } catch {
    // Fallback to memory ID when localStorage throws or is unavailable
  }

  if (!memoryDistinctId) {
    memoryDistinctId = generateDistinctId();
  }
  return memoryDistinctId;
}

export interface PostHogForwarderOptions {
  sendBeaconFn?: (url: string, data: BodyInit) => boolean;
  fetchFn?: typeof fetch;
}

export function createPostHogForwarder(
  apiKey: string,
  host = DEFAULT_POSTHOG_HOST,
  options?: PostHogForwarderOptions,
): AnalyticsForwarder {
  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!trimmedKey) {
    return () => {};
  }

  const trimmedHost =
    typeof host === 'string' && host.trim().length > 0 ? host.trim() : DEFAULT_POSTHOG_HOST;
  const captureUrl = `${trimmedHost.replace(/\/+$/, '')}/capture/`;
  const distinctId = getOrCreateDistinctId();

  return (event: RecordedAnalyticsEvent): void => {
    const timestamp = Number.isFinite(event.timestamp)
      ? new Date(event.timestamp).toISOString()
      : new Date().toISOString();

    const payload = {
      api_key: trimmedKey,
      event: event.name,
      distinct_id: distinctId,
      properties: {
        ...event.props,
        $lib: 'gully-legends-web',
      },
      timestamp,
    };

    const body = JSON.stringify(payload);
    let sentViaBeacon = false;

    const sendBeaconFn =
      options?.sendBeaconFn ??
      (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
        ? navigator.sendBeacon.bind(navigator)
        : undefined);

    if (sendBeaconFn) {
      try {
        const beaconData: BodyInit =
          typeof Blob === 'function' ? new Blob([body], { type: 'application/json' }) : body;
        sentViaBeacon = Boolean(sendBeaconFn(captureUrl, beaconData));
      } catch {
        sentViaBeacon = false;
      }
    }

    if (!sentViaBeacon) {
      const fetchFn =
        options?.fetchFn ??
        (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined);

      if (fetchFn) {
        try {
          void Promise.resolve(
            fetchFn(captureUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body,
              keepalive: true,
            }),
          ).catch(() => {
            // Never allow analytics network failures to propagate
          });
        } catch {
          // Ignore synchronous fetch throws
        }
      }
    }
  };
}

export const analytics = new AnalyticsRingBuffer();

export function trackEvent<K extends AnalyticsEventName>(
  name: K,
  props: AnalyticsEventPayloadMap[K],
): RecordedAnalyticsEvent<K> {
  return analytics.trackEvent(name, props);
}
