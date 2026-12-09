-- Ascesis › Pendientes: ascesis queued for later, [{ id, name, note, created_at }].
alter table public.profiles add column if not exists habits_pending jsonb not null default '[]'::jsonb;
