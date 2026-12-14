
-- Bank logo URL from Enable Banking /aspsps, shown next to linked accounts.
alter table public.bank_links add column if not exists aspsp_logo text;
