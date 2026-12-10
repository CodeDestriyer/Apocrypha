import { useEffect, useState } from 'react';
import { useStrings } from '../strings.jsx';
import { loadCardRetention, localDay } from '../supabase.js';

// Recall rate from card_reviews: share of "Lo sabía" on each card's first grade
// of the day (see card_retention in supabase/migrations/20261210_card_reviews.sql).
// "Maduras" = cards that were in box 4–5 when graded.

const WEEKS = 8;
const DAY = 864e5;
const TARGET = 85;
// The weekly bars span 50–100 %: below half the chart would be all empty space.
const FLOOR = 50;

const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return localDay(d); };
const mondayOf = (iso) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localDay(d);
};
const pct = (ok, n) => (n ? Math.round((ok / n) * 100) : null);
const fmtWeek = (iso) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '');

export default function CardsRetention() {
  const { t } = useStrings();
  const [rows, setRows] = useState(null);
  const firstWeek = mondayOf(daysAgo((WEEKS - 1) * 7));

  useEffect(() => {
    let live = true;
    const since = [firstWeek, daysAgo(59)].sort()[0];
    loadCardRetention(since)
      .then((r) => { if (live) setRows(r); })
      .catch((e) => { console.error('retention load failed', e); if (live) setRows([]); });
    return () => { live = false; };
  }, [firstWeek]);

  if (!rows) return <div className="cret cret--loading" />;

  const sum = (from, to = '9999', mature = false) => {
    let n = 0, ok = 0;
    for (const r of rows) if (r.day >= from && r.day <= to) {
      n += mature ? r.n_mature : r.n;
      ok += mature ? r.ok_mature : r.ok;
    }
    return { n, ok, p: pct(ok, n) };
  };
  const m30 = sum(daysAgo(29));
  const prev30 = sum(daysAgo(59), daysAgo(30));
  const m7 = sum(daysAgo(6));
  const mat = sum(daysAgo(29), '9999', true);
  const delta = m30.p != null && prev30.p != null ? m30.p - prev30.p : null;

  const weeks = [];
  const first = new Date(`${firstWeek}T12:00:00`).getTime();
  for (let i = 0; i < WEEKS; i++) {
    const start = localDay(new Date(first + i * 7 * DAY));
    const end = localDay(new Date(first + (i * 7 + 6) * DAY));
    weeks.push({ start, ...sum(start, end) });
  }
  const barH = (p) => Math.max(3, ((Math.max(p, FLOOR) - FLOOR) / (100 - FLOOR)) * 100);

  const R = 46, C = 2 * Math.PI * R;
  const ringP = m30.p ?? 0;

  return (
    <div className="cret">
      <div className="cstats-card cret-hero">
        <svg className="cret-ring" viewBox="0 0 112 112" aria-hidden="true">
          <circle cx="56" cy="56" r={R} className="cret-ring-track" />
          {m30.p != null && <circle
            cx="56" cy="56" r={R}
            className="cret-ring-fill"
            strokeDasharray={`${(ringP / 100) * C} ${C}`}
            transform="rotate(-90 56 56)"
          />}
          <text x="56" y="62" textAnchor="middle" className="cret-ring-text">
            {m30.p == null ? '—' : `${m30.p}%`}
          </text>
        </svg>
        <div className="cret-hero-side">
          <div className="cstats-label">{t('cards.retention30')}</div>
          {delta != null && (
            <div className={`cret-delta${delta > 0 ? ' is-up' : delta < 0 ? ' is-down' : ''}`}>
              {delta > 0 ? '▲' : delta < 0 ? '▼' : '='} {Math.abs(delta)} pts
            </div>
          )}
          <div className="cret-target">
            <div className="cret-target-bar">
              <div className="cret-target-fill" style={{ width: `${ringP}%` }} />
              <div className="cret-target-mark" style={{ left: `${TARGET}%` }} />
            </div>
            <span>{TARGET}%</span>
          </div>
        </div>
      </div>

      <div className="cstats-kpis">
        <Kpi label={t('cards.days7')} value={m7.p == null ? '—' : `${m7.p}%`} />
        <Kpi label={t('cards.mature')} value={mat.p == null ? '—' : `${mat.p}%`} />
        <Kpi label={t('cards.reviews')} value={m30.n} />
      </div>

      <div className="cstats-card cret-weeks-card">
        <div className="cstats-label">{t('cards.byWeek')}</div>
        <div className="cret-weeks">
          <div className="cret-weeks-target" style={{ bottom: `${barH(TARGET)}%` }}>
            <span>{TARGET}</span>
          </div>
          {weeks.map((w, i) => (
            <div key={w.start} className={`cret-week${i === WEEKS - 1 ? ' is-current' : ''}`}>
              <div className="cret-week-track">
                {w.p != null && (
                  <div className="cret-week-bar" style={{ height: `${barH(w.p)}%` }}>
                    <span className="cret-week-p">{w.p}</span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="cret-weeks-x">
          {weeks.map((w) => <span key={w.start}>{fmtWeek(w.start)}</span>)}
        </div>
      </div>
    </div>
  );
}

export function Kpi({ label, value }) {
  return (
    <div className="cstats-kpi">
      <div className="cstats-label">{label}</div>
      <div className="cstats-kpi-value">{value}</div>
    </div>
  );
}
