-- Finanzas bank sync via Enable Banking (api/bank.js). One row per bank
-- connection (PSD2 consent). Written only by the serverless function with the
-- service role; the owner reads it to show balances and consent expiry.
--   state      — random token tying the bank redirect back to this row
--   session_id — Enable Banking session; null while the consent is pending
--   accounts   — [{ uid, name, iban, currency, amount, at }], balances only
create table if not exists public.bank_links (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  aspsp_name    text not null,
  aspsp_country text not null,
  state         text not null unique,
  session_id    text,
  valid_until   timestamptz,
  accounts      jsonb not null default '[]'::jsonb,
  error         text,
  synced_at     timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists bank_links_user_idx on public.bank_links (user_id);

alter table public.bank_links enable row level security;

drop policy if exists bank_links_own_read on public.bank_links;
create policy bank_links_own_read on public.bank_links
  for select to authenticated
  using ((select auth.uid()) = user_id);
