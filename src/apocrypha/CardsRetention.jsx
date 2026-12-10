import { useEffect, useState } from 'react';
import { useStrings } from '../strings.jsx';
import { loadCardRetention, localDay } from '../supabase.js';

// Recall rate from card_reviews: share of "Lo sabía" on each card's first grade
// of the day (see card_retention in supabase/migrations/20261210_card_reviews.sql).
// "Maduras" = cards that were in box 4–5 when graded.

const WEEKS = 8;
const DAY = 864e5;

const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return localDay(d); };
const mondayOf = (iso) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localDay(d);
};
const pct = (ok, n) => (n ? Math.round((ok / n) * 100) : null);
const fmt = (p) => (p == null ? '—' : `${p} %`);

export default function CardsRetention() {
  const { t } = useStrings();
  const [rows, setRows] = useState(null);

  useEffect(() => {
    let live = true;
    loadCardRetention(mondayOf(daysAgo((WEEKS - 1) * 7)))
      .then((r) => { if (live) setRows(r); })
      .catch((e) => { console.error('retention load failed', e); if (live) setRows([]); });
    return () => { live = false; };
  }, []);

  if (!rows) return null;

  const sum = (since, mature = false) => {
    let n = 0, ok = 0;
    for (const r of rows) if (r.day >= since) {
      n += mature ? r.n_mature : r.n;
      ok += mature ? r.ok_mature : r.ok;
    }
    return { n, ok };
  };
  const m30 = sum(daysAgo(29));
  const m7 = sum(daysAgo(6));
  const mat = sum(daysAgo(29), true);

  const weeks = [];
  const first = new Date(`${mondayOf(daysAgo((WEEKS - 1) * 7))}T12:00:00`).getTime();
  for (let i = 0; i < WEEKS; i++) {
    const start = localDay(new Date(first + i * 7 * DAY));
    const end = localDay(new Date(first + (i * 7 + 6) * DAY));
    let n = 0, ok = 0;
    for (const r of rows) if (r.day >= start && r.day <= end) { n += r.n; ok += r.ok; }
    weeks.push({ start, p: pct(ok, n), n });
  }

  return (
    <section className="cstats-block cret">
      <div className="cret-stats">
        <div className="cret-main">
          <div className="cgrowth-total">{fmt(pct(m30.ok, m30.n))}</div>
          <div className="cret-label">{t('cards.retention')} · 30 d</div>
        </div>
        <div className="cret-side">
          <div className="cgrowth-delta">{fmt(pct(m7.ok, m7.n))} <span>7 d</span></div>
          <div className="cgrowth-delta">{fmt(pct(mat.ok, mat.n))} <span>{t('cards.mature')}</span></div>
          <div className="cgrowth-delta">{m30.n} <span>{t('cards.reviews30')}</span></div>
        </div>
      </div>
      <div className="cret-weeks">
        {weeks.map((w) => (
          <div key={w.start} className="cret-week" title={w.n ? `${w.start} · ${w.p} % · ${w.n}` : w.start}>
            <span className="cret-week-p">{w.p ?? ''}</span>
            <div className="cret-week-track">
              {/* 50–100 % fills the bar; below 50 is the floor. */}
              {w.p != null && <div className="cret-week-bar" style={{ height: `${Math.max(4, (w.p - 50) * 2)}%` }} />}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
