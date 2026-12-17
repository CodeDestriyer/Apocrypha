-- Calendario (Héroe › Calendario). One row per event; a repeating event is a
-- single row, expanded on read (src/apocrypha/calendarRecur.js).
--   start_time null  → all-day
--   repeat           → none | daily | weekly | monthly | yearly
--   remind           → push on the morning of each occurrence (api/push.js)
--   notified_on      → last day a reminder went out; written by the cron
create table if not exists public.calendar_events (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title       text not null default '',
  day         date not null,
  start_time  time,
  end_time    time,
  repeat      text not null default 'none'
              check (repeat in ('none', 'daily', 'weekly', 'monthly', 'yearly')),
  remind      boolean not null default true,
  notified_on date,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists calendar_events_user_idx on public.calendar_events (user_id);
create index if not exists calendar_events_remind_idx on public.calendar_events (remind) where remind;

alter table public.calendar_events enable row level security;

drop policy if exists calendar_events_own on public.calendar_events;
create policy calendar_events_own on public.calendar_events
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Web Push subscriptions, one per device/browser. tz decides which local day
-- counts as "today" for that user's reminders.
create table if not exists public.push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  tz         text not null default 'Europe/Madrid',
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists push_subscriptions_own on public.push_subscriptions;
create policy push_subscriptions_own on public.push_subscriptions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
