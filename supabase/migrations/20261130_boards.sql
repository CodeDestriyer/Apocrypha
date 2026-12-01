-- Pizarras (Héroe › Pizarras): Miro-style whiteboards. Own table rather than a
-- profiles column: the profile row is rewritten whole on every save, and a
-- board with hundreds of objects would bloat each of those writes.
--   data — { v, items: [...] }; item shapes are documented in
--          src/apocrypha/board/model.js
create table if not exists public.boards (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title      text not null default '',
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists boards_user_updated_idx on public.boards (user_id, updated_at desc);

alter table public.boards enable row level security;

drop policy if exists boards_own on public.boards;
create policy boards_own on public.boards
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
