// A habit's precedents as { id, at, reason, pct }, oldest first. The first ones
// were saved as bare ISO strings; some have no pct.
export const precedentsOf = (habit) =>
  (Array.isArray(habit?.precedents) ? habit.precedents : [])
    .map((p) => (typeof p === 'string' ? { id: p, at: p, reason: '' } : p));

export const sortPrecedents = (list) => [...list].sort((a, b) => (a.at < b.at ? -1 : 1));

const DAY_MS = 86400000;
const ms = (iso) => new Date(iso).getTime();

// Dejar: each precedent ends a streak and starts the next; so does a reset
// (`habit.runs` = [{ since, until }]). Oldest first, the last one is running:
// [{ from, to (ms), days, slip? }], slip = the precedent that ended it.
// Precedents outside every run (older than the start date) are left out.
export function streaksOf(habit, now) {
  const slips = sortPrecedents(precedentsOf(habit));
  const runs = [...(habit.runs ?? []).map((r) => [ms(r.since), ms(r.until)]), [ms(habit.since), now]];
  const streaks = [];
  const push = (from, to, slip) =>
    streaks.push({ from, to, days: Math.max(0, Math.floor((to - from) / DAY_MS)), slip });
  for (const [since, until] of runs) {
    let from = since;
    for (const p of slips) {
      const at = ms(p.at);
      if (!(at > from && at <= until)) continue;
      push(from, at, p);
      from = at;
    }
    push(from, until);
  }
  return streaks;
}
