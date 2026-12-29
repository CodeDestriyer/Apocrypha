// A habit's precedents as { id, at, reason, pct }, oldest first. The first ones
// were saved as bare ISO strings; some have no pct.
export const precedentsOf = (habit) =>
  (Array.isArray(habit?.precedents) ? habit.precedents : [])
    .map((p) => (typeof p === 'string' ? { id: p, at: p, reason: '' } : p));

export const sortPrecedents = (list) => [...list].sort((a, b) => (a.at < b.at ? -1 : 1));

const DAY_MS = 86400000;
const ms = (iso) => new Date(iso).getTime();

// Dejar: each precedent ends a streak and starts the next. `start` (ms) is when
// the current one began, `best` the longest in whole days, counting the runs
// closed by a reset (`habit.runs` = [{ since, until }]).
export function streakOf(habit, now) {
  const slips = precedentsOf(habit).map((p) => ms(p.at));
  const runs = [...(habit.runs ?? []).map((r) => [ms(r.since), ms(r.until)]), [ms(habit.since), now]];
  let start = now, longest = 0;
  for (const [from, to] of runs) {
    start = from;
    for (const at of slips.filter((x) => x > from && x <= to).sort((a, b) => a - b)) {
      longest = Math.max(longest, at - start);
      start = at;
    }
    longest = Math.max(longest, to - start);
  }
  return { start, best: Math.floor(longest / DAY_MS) };
}
