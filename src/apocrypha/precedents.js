// A habit's precedents as { id, at, reason, pct }, oldest first. The first ones
// were saved as bare ISO strings; some have no pct.
export const precedentsOf = (habit) =>
  (Array.isArray(habit?.precedents) ? habit.precedents : [])
    .map((p) => (typeof p === 'string' ? { id: p, at: p, reason: '' } : p));

export const sortPrecedents = (list) => [...list].sort((a, b) => (a.at < b.at ? -1 : 1));

const DAY_MS = 86400000;
const ms = (iso) => new Date(iso).getTime();

// Dejar: each precedent ends a streak and starts the next; so does a reset
// (`habit.runs` = [{ since, until }]). Newest first:
//   streaks [{ from, to (ms), days, slip? }] — slip = the precedent that ended it
//   best    index of the longest one
//   total / clean  days elapsed / of them without a precedent
//   loose   precedents outside every run (e.g. older than the start date)
export function streaksOf(habit, now) {
  const slips = sortPrecedents(precedentsOf(habit));
  const runs = [...(habit.runs ?? []).map((r) => [ms(r.since), ms(r.until)]), [ms(habit.since), now]];
  const streaks = [], used = new Set();
  let total = 0;
  const push = (from, to, slip) =>
    streaks.unshift({ from, to, days: Math.max(0, Math.floor((to - from) / DAY_MS)), slip });
  for (const [since, until] of runs) {
    let from = since;
    for (const p of slips) {
      const at = ms(p.at);
      if (used.has(p.id) || !(at > since && at <= until)) continue;
      used.add(p.id);
      push(from, at, p);
      from = at;
    }
    push(from, until);
    total += until - since;
  }
  let best = 0;
  streaks.forEach((s, i) => { if (s.to - s.from > streaks[best].to - streaks[best].from) best = i; });
  total = Math.floor(total / DAY_MS);
  const slipDays = new Set(slips.filter((p) => used.has(p.id)).map((p) => new Date(p.at).toDateString())).size;
  return {
    streaks, best, total,
    clean: Math.max(0, total - slipDays),
    loose: slips.filter((p) => !used.has(p.id)).reverse(),
  };
}
