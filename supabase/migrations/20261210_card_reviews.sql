-- Tarjetas: one row per grade, append-only. Own table rather than a field on
-- the cards: the decks column is rewritten whole on every save.
--   day — the user's local date, sent by the client
--   box — the card's Leitner box before this grade
create table if not exists public.card_reviews (
  id         bigint generated always as identity primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  card_id    text not null,
  day        date not null,
  ok         boolean not null,
  box        smallint not null default 1,
  created_at timestamptz not null default now()
);
create index if not exists card_reviews_user_day_idx on public.card_reviews (user_id, day);

alter table public.card_reviews enable row level security;

drop policy if exists card_reviews_own on public.card_reviews;
create policy card_reviews_own on public.card_reviews
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Per-day recall counted on each card's FIRST grade of the day: a word failed
-- and then repeated in the same session would otherwise inflate the rate.
create or replace function public.card_retention(since date)
returns table (day date, n int, ok int, n_mature int, ok_mature int)
language sql stable security invoker set search_path = ''
as $$
  select f.day,
         count(*)::int,
         count(*) filter (where f.ok)::int,
         count(*) filter (where f.box >= 4)::int,
         count(*) filter (where f.ok and f.box >= 4)::int
  from (
    select distinct on (r.card_id, r.day) r.day, r.ok, r.box
    from public.card_reviews r
    where r.user_id = (select auth.uid()) and r.day >= since
    order by r.card_id, r.day, r.created_at
  ) f
  group by f.day
  order by f.day;
$$;

grant execute on function public.card_retention(date) to authenticated;
