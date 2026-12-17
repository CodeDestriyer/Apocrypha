-- Fallback store for server secrets, read by api/_lib/secrets.js when the
-- matching Vercel env var is unset. RLS with no policies: only the service
-- role can read or write it.
create table if not exists public.app_secrets (
  name       text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;
