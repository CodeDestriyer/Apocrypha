-- Héroe › Gastos fijos: monthly expenses, [{ id, name, amount, created_at }] in EUR.
alter table public.profiles add column if not exists fixed_expenses jsonb not null default '[]'::jsonb;
