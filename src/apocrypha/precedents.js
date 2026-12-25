// A habit's precedents as { id, at, reason, pct }, oldest first. The first ones
// were saved as bare ISO strings; some have no pct.
export const precedentsOf = (habit) =>
  (Array.isArray(habit?.precedents) ? habit.precedents : [])
    .map((p) => (typeof p === 'string' ? { id: p, at: p, reason: '' } : p));

export const sortPrecedents = (list) => [...list].sort((a, b) => (a.at < b.at ? -1 : 1));
