-- Event colour as a palette key (CalendarioSection.jsx › COLORS), not a hex,
-- so the palette can be retuned without touching rows.
alter table public.calendar_events
  add column if not exists color text not null default 'wine'
  check (color in ('wine', 'olive', 'ink', 'ochre', 'plum'));
