import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalyticsRingBuffer } from '../src/engine/analytics';
import {
  BASELINE_LOCAL_VOTES,
  getSortedUpcomingGames,
  MILESTONE_3D_GOAL,
  MILESTONE_3D_ID,
  parseRpcUpcomingVotes,
  UPCOMING_GAMES,
  UPCOMING_VOTES_STORAGE_KEY,
  UpcomingVotesClient,
  type UpcomingVotesSnapshot,
  VISITOR_UUID_STORAGE_KEY,
} from '../src/engine/upcomingVotes';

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

function createZeroBaseSnapshot(): UpcomingVotesSnapshot {
  return {
    counts: {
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
    },
    votedIds: [],
    combinedVotes: 0,
    milestoneVotes: 0,
    milestoneGoal: MILESTONE_3D_GOAL,
    source: 'local',
    sourceLabel: 'Local Preview',
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Upcoming classics catalog (10 games) & anonymous visitor UUID reuse', () => {
  it('defines all 6 street + 4 classroom classics and milestone constants accurately', () => {
    expect(UPCOMING_GAMES).toHaveLength(10);
    expect(UPCOMING_GAMES.filter((g) => g.category === 'street').map((g) => g.id)).toEqual([
      'gully-cricket',
      'nondi-stapoo',
      'kite-fighting',
      'five-stones',
      'cycle-tyre',
      'chupan-chupai',
    ]);
    expect(UPCOMING_GAMES.filter((g) => g.category === 'classroom').map((g) => g.id)).toEqual([
      'pen-fight',
      'rock-paper-scissors',
      'snake-water-gun',
      'snake-and-ladder',
    ]);
    expect(MILESTONE_3D_ID).toBe('3d-village-experience');
    expect(MILESTONE_3D_GOAL).toBe(2500);
    expect(UPCOMING_VOTES_STORAGE_KEY).toBe('gully_upcoming_votes_v1');
    expect(VISITOR_UUID_STORAGE_KEY).toBe('gully_visitor_uuid_v1');
  });

  it('reuses anonymous visitor_id stored under gully_visitor_uuid_v1 without regenerating', () => {
    const ls = createMemoryStorage();
    ls.map.set(VISITOR_UUID_STORAGE_KEY, 'existing-uuid-1998-0001');
    vi.stubGlobal('localStorage', ls);

    const randomSpy = vi.fn(() => 'should-not-be-used');
    vi.stubGlobal('crypto', { randomUUID: randomSpy });

    const client = new UpcomingVotesClient({ env: {} });
    expect(client.getVisitorUuid()).toBe('existing-uuid-1998-0001');
    expect(randomSpy).not.toHaveBeenCalled();
  });
});

describe('parseRpcUpcomingVotes & sorting / category filtering', () => {
  it('parses jsonb objects, single-element arrays, table row arrays, and single-row toggles across all 10 games', () => {
    const base = createZeroBaseSnapshot();

    const jsonSnap = parseRpcUpcomingVotes(
      {
        counts: {
          'gully-cricket': 42,
          'nondi-stapoo': 15,
          'kite-fighting': 29,
          'five-stones': 11,
          'cycle-tyre': 9,
          'chupan-chupai': 24,
          'pen-fight': 31,
          'rock-paper-scissors': 14,
          'snake-water-gun': 19,
          'snake-and-ladder': 22,
          '3d-village-experience': 80,
        },
        voted_ids: ['pen-fight', '3d-village-experience'],
        milestone_goal: 2500,
      },
      base,
    );
    expect(jsonSnap).not.toBeNull();
    expect(jsonSnap!.source).toBe('live');
    expect(jsonSnap!.sourceLabel).toBe('Live Votes');
    expect(jsonSnap!.counts['pen-fight']).toBe(31);
    expect(jsonSnap!.milestoneVotes).toBe(80);
    expect(jsonSnap!.combinedVotes).toBe(42 + 15 + 29 + 11 + 9 + 24 + 31 + 14 + 19 + 22 + 80);
    expect(jsonSnap!.votedIds).toEqual(['pen-fight', '3d-village-experience']);

    const wrapped = parseRpcUpcomingVotes(
      [
        {
          counts: { 'snake-and-ladder': 77, 'cycle-tyre': 12 },
          votedIds: ['snake-and-ladder'],
        },
      ],
      base,
    );
    expect(wrapped!.counts['snake-and-ladder']).toBe(77);
    expect(wrapped!.counts['gully-cricket']).toBe(0);
    expect(wrapped!.votedIds).toEqual(['snake-and-ladder']);

    const tableRows = parseRpcUpcomingVotes(
      [
        { game_id: 'rock-paper-scissors', votes: 33, user_voted: true },
        { game_id: 'snake-water-gun', votes: 18, user_voted: false },
      ],
      base,
    );
    expect(tableRows!.counts['rock-paper-scissors']).toBe(33);
    expect(tableRows!.counts['snake-water-gun']).toBe(18);
    expect(tableRows!.votedIds).toEqual(['rock-paper-scissors']);

    const singleToggle = parseRpcUpcomingVotes(
      { game_id: 'snake-water-gun', voted: true, votes: 19 },
      tableRows!,
    );
    expect(singleToggle!.counts['snake-water-gun']).toBe(19);
    expect(singleToggle!.votedIds).toEqual(['rock-paper-scissors', 'snake-water-gun']);

    expect(parseRpcUpcomingVotes([], base)).toBeNull();
    expect(parseRpcUpcomingVotes(null, base)).toBeNull();
    expect(parseRpcUpcomingVotes({}, base)).toBeNull();
  });

  it('sorts all 10 games descending, filters by category, and keeps #1 Most Wanted global', () => {
    const snap = createZeroBaseSnapshot();
    snap.counts = {
      'gully-cricket': 90,
      'nondi-stapoo': 55,
      'kite-fighting': 55,
      'five-stones': 4,
      'cycle-tyre': 18,
      'chupan-chupai': 12,
      'pen-fight': 72,
      'rock-paper-scissors': 25,
      'snake-water-gun': 44,
      'snake-and-ladder': 61,
      '3d-village-experience': 100,
    };
    snap.votedIds = ['gully-cricket', 'pen-fight'];

    const allSorted = getSortedUpcomingGames(snap, 'all');
    expect(allSorted.map((g) => g.id)).toEqual([
      'gully-cricket',
      'pen-fight',
      'snake-and-ladder',
      'nondi-stapoo',
      'kite-fighting',
      'snake-water-gun',
      'rock-paper-scissors',
      'cycle-tyre',
      'chupan-chupai',
      'five-stones',
    ]);
    expect(allSorted[0].isMostWanted).toBe(true);
    expect(allSorted.slice(1).every((g) => !g.isMostWanted)).toBe(true);

    const classroomOnly = getSortedUpcomingGames(snap, 'classroom');
    expect(classroomOnly.map((g) => g.id)).toEqual([
      'pen-fight',
      'snake-and-ladder',
      'snake-water-gun',
      'rock-paper-scissors',
    ]);
    // Global #1 is street ('gully-cricket'), so filtering to classroom does not claim a second #1 Most Wanted
    expect(classroomOnly.every((g) => !g.isMostWanted)).toBe(true);
  });
});

describe('UpcomingVotesClient Supabase RPC & optimistic rollback / fallback', () => {
  it('calls get_upcoming_votes and toggle_upcoming_vote RPCs with apikey + Bearer headers and p_visitor_id', async () => {
    const ls = createMemoryStorage();
    ls.map.set(VISITOR_UUID_STORAGE_KEY, 'uuid-rpc-check-98');
    vi.stubGlobal('localStorage', ls);

    const serverCounts: Record<string, number> = {
      'gully-cricket': 10,
      'nondi-stapoo': 5,
      'kite-fighting': 8,
      'five-stones': 4,
      'cycle-tyre': 3,
      'chupan-chupai': 6,
      'pen-fight': 12,
      'rock-paper-scissors': 7,
      'snake-water-gun': 9,
      'snake-and-ladder': 11,
      '3d-village-experience': 20,
    };
    const voted = new Set<string>();

    const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
      const target = String(url);
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        p_visitor_id?: string;
        p_game_id?: string;
      };
      if (target.endsWith('/rest/v1/rpc/get_upcoming_votes')) {
        return new Response(
          JSON.stringify({
            counts: serverCounts,
            voted_ids: Array.from(voted),
            milestone_goal: 2500,
          }),
          { status: 200 },
        );
      }
      if (target.endsWith('/rest/v1/rpc/toggle_upcoming_vote')) {
        const gid = body.p_game_id ?? '';
        if (voted.has(gid)) {
          voted.delete(gid);
          serverCounts[gid] -= 1;
        } else {
          voted.add(gid);
          serverCounts[gid] += 1;
        }
        return new Response(
          JSON.stringify({
            counts: serverCounts,
            voted_ids: Array.from(voted),
            milestone_goal: 2500,
          }),
          { status: 200 },
        );
      }
      return new Response('Not Found', { status: 404 });
    });

    const client = new UpcomingVotesClient({
      url: 'https://demo-project.supabase.co/',
      anonKey: 'sb_publishable_demo_key',
      fetchFn: fetchMock,
    });

    const fetched = await client.fetchUpcomingVotes();
    expect(fetched.source).toBe('live');
    expect(fetched.sourceLabel).toBe('Live Votes');
    expect(fetched.counts['pen-fight']).toBe(12);
    expect(fetched.combinedVotes).toBe(95);

    const firstCall = fetchMock.mock.calls[0];
    expect(firstCall[0]).toBe('https://demo-project.supabase.co/rest/v1/rpc/get_upcoming_votes');
    expect(firstCall[1]?.headers).toEqual({
      'Content-Type': 'application/json',
      apikey: 'sb_publishable_demo_key',
      Authorization: 'Bearer sb_publishable_demo_key',
    });
    expect(JSON.parse(String(firstCall[1]?.body))).toEqual({
      p_visitor_id: 'uuid-rpc-check-98',
    });

    const toggledOn = await client.toggleUpcomingVote('pen-fight');
    expect(toggledOn.voted).toBe(true);
    expect(toggledOn.reverted).toBe(false);
    expect(toggledOn.snapshot.counts['pen-fight']).toBe(13);
    expect(toggledOn.snapshot.combinedVotes).toBe(96);

    const toggledOff = await client.toggleUpcomingVote('pen-fight');
    expect(toggledOff.voted).toBe(false);
    expect(toggledOff.snapshot.counts['pen-fight']).toBe(12);
    expect(toggledOff.snapshot.combinedVotes).toBe(95);
  });

  it('applies optimistic UI immediately and rolls back cleanly if Supabase rejects the toggle', async () => {
    const ls = createMemoryStorage();
    ls.map.set(VISITOR_UUID_STORAGE_KEY, 'uuid-optimistic-rollback');
    vi.stubGlobal('localStorage', ls);

    let resolveToggle!: (res: Response) => void;
    const togglePending = new Promise<Response>((resolve) => {
      resolveToggle = resolve;
    });

    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      if (String(url).endsWith('/rest/v1/rpc/get_upcoming_votes')) {
        return new Response(
          JSON.stringify({
            counts: {
              'gully-cricket': 25,
              'nondi-stapoo': 10,
              'kite-fighting': 10,
              'five-stones': 10,
              'cycle-tyre': 10,
              'chupan-chupai': 10,
              'pen-fight': 15,
              'rock-paper-scissors': 10,
              'snake-water-gun': 10,
              'snake-and-ladder': 10,
              '3d-village-experience': 50,
            },
            voted_ids: [],
          }),
          { status: 200 },
        );
      }
      return togglePending;
    });

    const client = new UpcomingVotesClient({
      url: 'https://demo-project.supabase.co',
      anonKey: 'anon-key',
      fetchFn: fetchMock,
    });

    await client.fetchUpcomingVotes();

    const seenCounts: number[] = [];
    const seenVoted: boolean[] = [];
    const unsub = client.subscribe((snap) => {
      seenCounts.push(snap.counts['snake-water-gun']);
      seenVoted.push(snap.votedIds.includes('snake-water-gun'));
    });

    const pendingResult = client.toggleUpcomingVote('snake-water-gun');
    expect(client.getSnapshot().counts['snake-water-gun']).toBe(11);
    expect(client.getSnapshot().votedIds).toContain('snake-water-gun');

    resolveToggle(new Response('Internal Error', { status: 500 }));
    const res = await pendingResult;

    expect(res.reverted).toBe(true);
    expect(res.voted).toBe(false);
    expect(res.snapshot.counts['snake-water-gun']).toBe(10);
    expect(res.snapshot.votedIds).not.toContain('snake-water-gun');
    expect(seenCounts).toEqual([10, 11, 10]);
    expect(seenVoted).toEqual([false, true, false]);
    unsub();
  });

  it('falls back gracefully to Local Preview and persists votes in localStorage when offline or missing RPC', async () => {
    const ls = createMemoryStorage();
    vi.stubGlobal('localStorage', ls);

    const client404 = new UpcomingVotesClient({
      url: 'https://demo-project.supabase.co',
      anonKey: 'anon-key',
      fetchFn: vi.fn<typeof fetch>(async () => new Response('Not Found', { status: 404 })),
    });

    const snap = await client404.fetchUpcomingVotes();
    expect(snap.source).toBe('local');
    expect(snap.sourceLabel).toBe('Local Preview');
    expect(snap.counts['pen-fight']).toBe(BASELINE_LOCAL_VOTES['pen-fight']);

    const toggledGame = await client404.toggleUpcomingVote('pen-fight');
    expect(toggledGame.voted).toBe(true);
    expect(toggledGame.reverted).toBe(false);
    expect(toggledGame.snapshot.counts['pen-fight']).toBe(BASELINE_LOCAL_VOTES['pen-fight'] + 1);

    const toggledMilestone = await client404.toggleUpcomingVote(MILESTONE_3D_ID);
    expect(toggledMilestone.voted).toBe(true);
    expect(toggledMilestone.snapshot.milestoneVotes).toBe(
      BASELINE_LOCAL_VOTES[MILESTONE_3D_ID] + 1,
    );

    const rawSaved = ls.map.get(UPCOMING_VOTES_STORAGE_KEY);
    expect(rawSaved).toBeTruthy();

    const reloaded = new UpcomingVotesClient({ env: {} });
    const reloadedSnap = await reloaded.fetchUpcomingVotes();
    expect(reloadedSnap.source).toBe('local');
    expect(reloadedSnap.votedIds).toEqual(['pen-fight', '3d-village-experience']);
    expect(reloadedSnap.counts['pen-fight']).toBe(BASELINE_LOCAL_VOTES['pen-fight'] + 1);
    expect(reloadedSnap.milestoneVotes).toBe(BASELINE_LOCAL_VOTES[MILESTONE_3D_ID] + 1);
  });

  it('tracks upcoming_game_voted and milestone_3d_backed analytics events cleanly', () => {
    const buf = new AnalyticsRingBuffer();
    buf.trackEvent('upcoming_game_voted', {
      gameId: 'snake-and-ladder',
      voted: true,
      votes: 109,
      source: 'local',
    });
    buf.trackEvent('milestone_3d_backed', {
      backed: true,
      milestoneVotes: 215,
      combinedVotes: 1196,
      goal: MILESTONE_3D_GOAL,
      source: 'local',
    });

    expect(buf.getRecentEvents().map((e) => e.name)).toEqual([
      'upcoming_game_voted',
      'milestone_3d_backed',
    ]);
  });

  it('never throws or logs warnings when localStorage and fetch are blocked', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });

    const client = new UpcomingVotesClient({
      url: 'https://down.supabase.co',
      anonKey: 'anon-key',
      fetchFn: vi.fn<typeof fetch>().mockRejectedValue(new Error('network down')),
    });

    const snap = await client.fetchUpcomingVotes();
    expect(snap.source).toBe('local');
    const toggled = await client.toggleUpcomingVote('rock-paper-scissors');
    expect(toggled.voted).toBe(true);
    expect(toggled.snapshot.counts['rock-paper-scissors']).toBe(
      BASELINE_LOCAL_VOTES['rock-paper-scissors'] + 1,
    );
    expect(errSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
