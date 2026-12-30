import { memo, useMemo } from 'react';
import { localISO, shiftISO } from './taskTypes.jsx';
import { streaksOf } from './precedents.js';

const at = (iso) => new Date(`${iso}T12:00`);
const fmt = (iso, opts) => at(iso).toLocaleDateString('es-ES', opts);

// [{ key, label, lead (blank cells before the 1st), days: [{ iso, state }] }],
// whole months from the first day to `today`. state: cur | past (an ended
// streak) | slip | off (not started, or still to come).
function monthsOf(habit, today) {
  const streaks = streaksOf(habit, Date.now());
  const state = new Map();
  for (const s of streaks) {
    const end = localISO(new Date(s.to));
    const run = s === streaks[streaks.length - 1] ? 'cur' : 'past';
    for (let d = localISO(new Date(s.from)); d <= end; d = shiftISO(d, 1)) {
      if (state.get(d) !== 'slip') state.set(d, run);
    }
    if (s.slip) state.set(end, 'slip');
  }
  const months = [];
  let d = `${localISO(new Date(streaks[0].from)).slice(0, 7)}-01`;
  const last = today.slice(0, 7);
  while (d.slice(0, 7) <= last) {
    const key = d.slice(0, 7);
    const m = {
      key,
      label: fmt(d, { month: 'short', ...(key.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) }),
      lead: (at(d).getDay() + 6) % 7, // Monday first
      days: [],
    };
    for (; d.slice(0, 7) === key; d = shiftISO(d, 1)) m.days.push({ iso: d, state: state.get(d) ?? 'off' });
    months.push(m);
  }
  return months;
}

// Dejar's path as a calendar: a filled cell per day kept, a hole per precedente.
// Memoized: its parent re-renders every second for the clocks.
export default memo(function HabitPath({ habit, today, slipDay, onSlipDay }) {
  const months = useMemo(() => monthsOf(habit, today), [habit, today]);
  return (
    <div
      className="camino"
      style={{ '--cols': Math.min(months.length, 4), '--cols-sm': Math.min(months.length, 2) }}
    >
      {months.map((m) => (
        <div key={m.key}>
          <div className="camino-month">{m.label}</div>
          <div className="camino-days">
            {m.days.map(({ iso, state }, i) => {
              const props = {
                className: `camino-day ${state}${iso === today ? ' today' : ''}${iso === slipDay ? ' on' : ''}`,
                style: i === 0 ? { gridColumnStart: m.lead + 1 } : undefined,
              };
              if (state !== 'slip') return <i key={iso} {...props} />;
              return (
                <button
                  key={iso}
                  {...props}
                  onClick={() => onSlipDay(iso === slipDay ? null : iso)}
                  aria-pressed={iso === slipDay}
                  aria-label={fmt(iso, { day: 'numeric', month: 'long', year: 'numeric' })}
                />
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
});
