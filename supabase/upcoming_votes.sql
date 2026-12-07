-- GULLY LEGENDS: Community Upcoming 90s Classics & 3D Village Milestone Votes
-- Run in Supabase SQL Editor to enable cross-device Live Votes alongside ping_gully_pulse and leaderboard_scores.

create table if not exists public.upcoming_game_votes (
  game_id text not null,
  visitor_id text not null,
  created_at timestamptz not null default now(),
  primary key (game_id, visitor_id)
);

create index if not exists idx_upcoming_game_votes_visitor
  on public.upcoming_game_votes (visitor_id);

alter table public.upcoming_game_votes enable row level security;

drop policy if exists "Public upcoming votes read" on public.upcoming_game_votes;
create policy "Public upcoming votes read"
  on public.upcoming_game_votes for select
  to anon, authenticated
  using (true);

create or replace function public.get_upcoming_votes(p_visitor_id text default null)
returns jsonb
language sql
security definer
set search_path = public
as $$
  with allowed(game_id) as (
    values
      ('gully-cricket'),
      ('nondi-stapoo'),
      ('kite-fighting'),
      ('five-stones'),
      ('cycle-tyre'),
      ('chupan-chupai'),
      ('pen-fight'),
      ('rock-paper-scissors'),
      ('snake-water-gun'),
      ('snake-and-ladder'),
      ('3d-village-experience')
  ),
  agg as (
    select
      a.game_id,
      coalesce(count(v.visitor_id), 0)::int as votes,
      coalesce(bool_or(v.visitor_id = nullif(trim(p_visitor_id), '')), false) as user_voted
    from allowed a
    left join public.upcoming_game_votes v
      on v.game_id = a.game_id
    group by a.game_id
  )
  select jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(game_id, votes) from agg), '{}'::jsonb),
    'voted_ids', coalesce((select jsonb_agg(game_id order by game_id) from agg where user_voted), '[]'::jsonb),
    'total_combined', coalesce((select sum(votes)::int from agg), 0),
    'milestone_goal', 2500
  );
$$;

create or replace function public.toggle_upcoming_vote(p_visitor_id text, p_game_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_visitor text := nullif(trim(p_visitor_id), '');
  v_game text := nullif(trim(p_game_id), '');
begin
  if v_visitor is null then
    raise exception 'p_visitor_id is required';
  end if;

  if v_game not in (
    'gully-cricket',
    'nondi-stapoo',
    'kite-fighting',
    'five-stones',
    'cycle-tyre',
    'chupan-chupai',
    'pen-fight',
    'rock-paper-scissors',
    'snake-water-gun',
    'snake-and-ladder',
    '3d-village-experience'
  ) then
    raise exception 'Unsupported upcoming game id: %', v_game;
  end if;

  if exists (
    select 1 from public.upcoming_game_votes
    where game_id = v_game and visitor_id = v_visitor
  ) then
    delete from public.upcoming_game_votes
    where game_id = v_game and visitor_id = v_visitor;
  else
    insert into public.upcoming_game_votes (game_id, visitor_id)
    values (v_game, v_visitor)
    on conflict (game_id, visitor_id) do nothing;
  end if;

  return public.get_upcoming_votes(v_visitor);
end;
$$;

grant execute on function public.get_upcoming_votes(text) to anon, authenticated;
grant execute on function public.toggle_upcoming_vote(text, text) to anon, authenticated;
