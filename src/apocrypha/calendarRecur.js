// Calendar logic shared by the client and api/push.js.
// Days are 'YYYY-MM-DD' strings; all math is on UTC dates so it is free of
// the runtime's time zone.

const parse = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d, t: Date.UTC(y, m - 1, d) };
};
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-based

export const REPEATS = ['none', 'daily', 'weekly', 'monthly', 'yearly'];

// Event colours; rows store the key (calendar_events.color has a check on it).
export const COLORS = [
  ['wine', '#6E2413'],
  ['olive', '#56703C'],
  ['ink', '#2E4A6E'],
  ['ochre', '#B4801F'],
  ['plum', '#6B3F6E'],
];
const COLOR = Object.fromEntries(COLORS);
export const colorOf = (ev) => COLOR[ev.color] || COLOR.wine;

// Monthly/yearly clamp to the month's last day (an event on the 31st falls on
// the 30th/28th), which is what bills want; Google skips those months instead.
export function occursOn(ev, iso) {
  const a = parse(ev.day), b = parse(iso);
  if (b.t < a.t) return false;
  switch (ev.repeat) {
    case 'daily': return true;
    case 'weekly': return ((b.t - a.t) / 864e5) % 7 === 0;
    case 'monthly': return b.d === Math.min(a.d, dim(b.y, b.m));
    case 'yearly': return b.m === a.m && b.d === Math.min(a.d, dim(b.y, b.m));
    default: return b.t === a.t;
  }
}
