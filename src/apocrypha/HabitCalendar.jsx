import { memo } from 'react';
import { todayISO, shiftISO } from './taskTypes.jsx';

const at = (iso) => new Date(`${iso}T12:00`);
const fmt = (iso, opts) => at(iso).toLocaleDateString('es-ES', opts);

// Whole months covering the path: [{ key, label, lead (blank cells before the 1st), days }].
function monthsOf({ from, to }) {
  const thisYear = todayISO().slice(0, 4);
  const months = [];
  let d = `${from.slice(0, 7)}-01`;
  while (d.slice(0, 7) <= to.slice(0, 7)) {
    const key = d.slice(0, 7);
    const m = {
      key,
      label: fmt(d, { month: 'short', ...(key.slice(0, 4) !== thisYear && { year: 'numeric' }) }),
      lead: (at(d).getDay() + 6) % 7, // Monday first
      days: [],
    };
    for (; d.slice(0, 7) === key; d = shiftISO(d, 1)) m.days.push(d);
    months.push(m);
  }
  return months;
}

// A habit's path (habitPath.js), a cell per day; days with a precedente open it.
// Memoized: its parent re-renders every second for the clocks.
export default memo(function HabitCalendar({ path, today, picked, onPick }) {
  const months = monthsOf(path);
  return (
    <div
      className="camino"
      style={{ '--cols': Math.min(months.length, 4), '--cols-sm': Math.min(months.length, 2) }}
    >
      {months.map((m) => (
        <div key={m.key}>
          <div className="camino-month">{m.label}</div>
          <div className="camino-days">
            {m.days.map((iso, i) => {
              const mark = path.marks.has(iso);
              const cls = ['camino-day', path.state.get(iso), mark && 'mark', iso === today && 'today', mark && iso === picked && 'on']
                .filter(Boolean).join(' ');
              const style = i === 0 ? { gridColumnStart: m.lead + 1 } : undefined;
              if (!mark) return <i key={iso} className={cls} style={style} />;
              return (
                <button
                  key={iso}
                  className={cls}
                  style={style}
                  onClick={() => onPick(iso === picked ? null : iso)}
                  aria-pressed={iso === picked}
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
