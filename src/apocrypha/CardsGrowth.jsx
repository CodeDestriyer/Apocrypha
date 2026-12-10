import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStrings } from '../strings.jsx';
import { Kpi } from './CardsRetention.jsx';

// Growth of the flashcard collection: running total (line) over cards added
// per day/week (bars), filterable by deck.
//
// Cards added since the `created` field exists carry their day directly. For
// older ones the day is recovered from `due`: since the SRS was dropped
// (2026-06-26) grading no longer moves `due`, so it still holds the day the
// card was added. Cards that were graded under the old SRS (they carry
// `last_review`) have a rescheduled `due`; their day is estimated as the
// earliest known day of that card or any card after it in the same deck
// (cards are appended, so deck order is add order), floored at the deck's
// creation. That only blurs the first two weeks.

const DAY = 864e5;
const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s);
const dayOf = (s) => (isDay(s) ? s.slice(0, 10) : null);

export function cardAddDays(deck) {
  const cards = deck.cards ?? [];
  const floor = dayOf(deck.created_at);
  const exact = cards.map((c) => dayOf(c.created) ?? (c.last_review ? null : dayOf(c.due)));
  const out = new Array(cards.length);
  let upper = null;
  for (let i = cards.length - 1; i >= 0; i--) {
    const bound = exact[i] ?? dayOf(cards[i].last_review);
    if (bound && (!upper || bound < upper)) upper = bound;
    out[i] = exact[i] ?? upper;
  }
  return out.map((d) => (d && floor && d < floor ? floor : d ?? floor));
}

const toT = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const localToday = () => {
  const n = new Date();
  return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate());
};
// Monday of the week containing t (UTC day stamp).
const weekStart = (t) => t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;

const RANGES = [
  { id: '30', days: 30 },
  { id: '90', days: 90 },
  { id: 'all', days: null },
];

const fmtDay = (t) => new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const fmtMonth = (t) => new Date(t).toLocaleDateString('es-ES', { month: 'short', timeZone: 'UTC' }).replace('.', '');

export default function CardsGrowth({ decks }) {
  const { t } = useStrings();
  const [deckId, setDeckId] = useState(null);
  const [range, setRange] = useState('all');
  const [hover, setHover] = useState(null);
  const ref = useRef(null);
  const [w, setW] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const upd = () => setW(el.clientWidth);
    upd();
    const ro = new ResizeObserver(upd);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const days = useMemo(() => {
    const src = deckId ? decks.filter((d) => d.id === deckId) : decks;
    const counts = new Map();
    for (const d of src) for (const day of cardAddDays(d)) {
      if (!day) continue;
      const tt = toT(day);
      counts.set(tt, (counts.get(tt) ?? 0) + 1);
    }
    return counts;
  }, [decks, deckId]);

  const today = localToday();
  const firstT = days.size ? Math.min(...days.keys()) : today;
  const span = RANGES.find((r) => r.id === range).days;
  const startT = span ? Math.max(firstT, today - (span - 1) * DAY) : firstT;
  const weekly = (today - startT) / DAY > 100;

  // Buckets over [startT, today]; the running total includes everything
  // added before the window.
  const buckets = useMemo(() => {
    let before = 0;
    for (const [tt, n] of days) if (tt < startT) before += n;
    const out = [];
    const step = weekly ? 7 * DAY : DAY;
    let total = before;
    for (let b = weekly ? weekStart(startT) : startT; b <= today; b += step) {
      let added = 0;
      for (let d = b; d < b + step; d += DAY) if (d >= startT && d <= today) added += days.get(d) ?? 0;
      total += added;
      out.push({ t: b, added, total });
    }
    return out;
  }, [days, startT, today, weekly]);

  const total = buckets.length ? buckets[buckets.length - 1].total : 0;
  const sumSince = (n) => {
    let s = 0;
    for (const [tt, c] of days) if (tt > today - n * DAY) s += c;
    return s;
  };

  const H = 300, padL = 40, padR = 12, padT = 12, gap = 18, barsH = 70, padB = 22;
  const lineH = H - padT - gap - barsH - padB;
  const plotW = Math.max(1, w - padL - padR);
  const n = buckets.length;
  const slot = plotW / Math.max(1, n);
  const X = (i) => padL + slot * (i + 0.5);

  const tMin = buckets.length ? buckets[0].total - buckets[0].added : 0;
  const tMax = Math.max(tMin + 1, total);
  const yLo = Math.max(0, tMin - (tMax - tMin) * 0.08);
  const yHi = tMax + (tMax - tMin) * 0.08;
  const Y = (v) => padT + (1 - (v - yLo) / (yHi - yLo)) * lineH;
  const maxAdded = Math.max(1, ...buckets.map((b) => b.added));
  const barsTop = padT + lineH + gap;
  const BY = (v) => barsTop + barsH - (v / maxAdded) * barsH;

  const yTicks = niceTicks(yLo, yHi, 4);
  const line = buckets.map((b, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(b.total).toFixed(1)}`).join(' ');
  const area = n > 1 ? `${line} L${X(n - 1).toFixed(1)},${padT + lineH} L${X(0).toFixed(1)},${padT + lineH} Z` : '';
  const bw = Math.max(1, Math.min(18, slot * 0.7));

  // One label per month (or per week when the window is short).
  const xLabels = [];
  if (n) {
    const minGap = 48;
    let lastX = -Infinity;
    buckets.forEach((b, i) => {
      const d = new Date(b.t);
      const mark = span && span <= 30 ? (i % 7 === 0) : (weekly ? d.getUTCDate() <= 7 : d.getUTCDate() === 1 || i === 0);
      if (!mark || X(i) - lastX < minGap) return;
      lastX = X(i);
      xLabels.push({ x: X(i), label: span && span <= 90 ? fmtDay(b.t) : fmtMonth(b.t) });
    });
  }

  const onMove = (e) => {
    if (!n) return;
    const rect = ref.current.getBoundingClientRect();
    const i = Math.round((e.clientX - rect.left - padL) / slot - 0.5);
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const hb = hover != null ? buckets[hover] : null;

  return (
    <div className="cgrowth">
      <div className="cstats-kpis">
        <Kpi label={t('cards.total')} value={total} />
        <Kpi label={t('cards.days7')} value={`+${sumSince(7)}`} />
        <Kpi label={t('cards.days30')} value={`+${sumSince(30)}`} />
      </div>

      <div className="cgrowth-filters">
        <div className="cgrowth-chips">
          <button className={`cgrowth-chip${deckId ? '' : ' is-active'}`} onClick={() => setDeckId(null)}>{t('cards.allDecks')}</button>
          {decks.map((d) => (
            <button key={d.id} className={`cgrowth-chip${deckId === d.id ? ' is-active' : ''}`} onClick={() => setDeckId(d.id)}>{d.name}</button>
          ))}
        </div>
        <div className="cgrowth-range">
          {RANGES.map((r) => (
            <button key={r.id} className={`cgrowth-range-btn${range === r.id ? ' is-active' : ''}`} onClick={() => setRange(r.id)}>
              {r.days ? `${r.days} d` : t('cards.growthAll')}
            </button>
          ))}
        </div>
      </div>

      <div
        className="cgrowth-chart"
        ref={ref}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover(null); }}
      >
        {w > 0 && (
          <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`}>
            {yTicks.map((v) => (
              <g key={v}>
                <line className="cgrowth-grid" x1={padL} x2={w - padR} y1={Y(v)} y2={Y(v)} />
                <text className="cgrowth-axis" x={padL - 6} y={Y(v) + 3} textAnchor="end">{v}</text>
              </g>
            ))}
            {area && <path className="cgrowth-area" d={area} />}
            <path className="cgrowth-line" d={line} />
            {n > 0 && <circle className="cgrowth-dot" cx={X(n - 1)} cy={Y(total)} r={3.5} />}

            <text className="cgrowth-axis" x={padL - 6} y={barsTop + 8} textAnchor="end">{maxAdded}</text>
            <line className="cgrowth-base" x1={padL} x2={w - padR} y1={barsTop + barsH} y2={barsTop + barsH} />
            {buckets.map((b, i) => b.added > 0 && (
              <rect
                key={b.t}
                className={`cgrowth-bar${hover === i ? ' is-hover' : ''}`}
                x={X(i) - bw / 2}
                y={BY(b.added)}
                width={bw}
                height={barsTop + barsH - BY(b.added)}
                rx={Math.min(2, bw / 3)}
              />
            ))}
            {xLabels.map((l) => (
              <text key={l.x} className="cgrowth-axis" x={Math.min(w - padR - 14, Math.max(padL + 14, l.x))} y={H - 6} textAnchor="middle">{l.label}</text>
            ))}

            {hb && (
              <g>
                <line className="cgrowth-guide" x1={X(hover)} x2={X(hover)} y1={padT} y2={barsTop + barsH} />
                <circle className="cgrowth-dot" cx={X(hover)} cy={Y(hb.total)} r={3.5} />
              </g>
            )}
          </svg>
        )}
        {hb && (
          <div className="cgrowth-tip" style={{ left: Math.min(Math.max(X(hover), 70), w - 70) }}>
            <div className="cgrowth-tip-date">
              {weekly ? `${fmtDay(hb.t)} – ${fmtDay(Math.min(hb.t + 6 * DAY, today))}` : fmtDay(hb.t)}
            </div>
            <div><b>{hb.total}</b> · +{hb.added}</div>
          </div>
        )}
      </div>
    </div>
  );
}

function niceTicks(lo, hi, count) {
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v);
  return out;
}
