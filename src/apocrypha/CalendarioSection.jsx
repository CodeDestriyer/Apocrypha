import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStrings } from '../strings.jsx';

// Calendario — Google-Calendar-style views (Día / Semana / Mes / Año) over an
// empty grid. View-only for now: no events, nothing to edit.

const HOUR_PX = 48;
const VIEWS = ['day', 'week', 'month', 'year'];
const KEY_VIEW = { d: 'day', w: 'week', m: 'month', y: 'year' };

const sameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const startOfWeek = (d) => addDays(d, -((d.getDay() + 6) % 7)); // Monday
const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
const addMonths = (d, n) => {
  const y = d.getFullYear(), m = d.getMonth() + n;
  return new Date(y, m, Math.min(d.getDate(), daysInMonth(y, m)));
};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const fmt = (opts) => new Intl.DateTimeFormat('es-ES', opts);
const F_WEEKDAY = fmt({ weekday: 'short' });
const F_MONTH_LONG = fmt({ month: 'long' });
const F_MONTH_SHORT = fmt({ month: 'short' });
const F_MONTH_YEAR = fmt({ month: 'long', year: 'numeric' });
const F_DAY_FULL = fmt({ day: 'numeric', month: 'long', year: 'numeric' });
const weekdayShort = (d) => F_WEEKDAY.format(d).replace('.', '');
const monthShort = (d) => F_MONTH_SHORT.format(d).replace('.', '');

// Monday-first single-letter heads; X for miércoles, as Spanish calendars do.
const WEEK_LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

function periodTitle(view, cursor) {
  if (view === 'day') return F_DAY_FULL.format(cursor);
  if (view === 'year') return String(cursor.getFullYear());
  if (view === 'month') return cap(F_MONTH_YEAR.format(cursor));
  const a = startOfWeek(cursor), b = addDays(a, 6);
  if (a.getMonth() === b.getMonth()) return cap(F_MONTH_YEAR.format(a));
  if (a.getFullYear() === b.getFullYear()) return `${cap(monthShort(a))} – ${monthShort(b)} ${b.getFullYear()}`;
  return `${cap(monthShort(a))} ${a.getFullYear()} – ${monthShort(b)} ${b.getFullYear()}`;
}

function periodKey(view, cursor) {
  if (view === 'day') return cursor.toDateString();
  if (view === 'week') return startOfWeek(cursor).toDateString();
  if (view === 'month') return `${cursor.getFullYear()}-${cursor.getMonth()}`;
  return String(cursor.getFullYear());
}

function shift(view, cursor, dir) {
  if (view === 'day') return addDays(cursor, dir);
  if (view === 'week') return addDays(cursor, 7 * dir);
  if (view === 'month') return addMonths(cursor, dir);
  return addMonths(cursor, 12 * dir);
}

// Weeks (Monday-first) covering a month: 4–6 rows, never padded to 6.
function monthWeeks(y, m) {
  const first = startOfWeek(new Date(y, m, 1));
  const last = new Date(y, m, daysInMonth(y, m));
  const weeks = [];
  for (let d = first; d <= last; d = addDays(d, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(d, i)));
  }
  return weeks;
}

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let id;
    const tick = () => {
      setNow(new Date());
      id = setTimeout(tick, 60000 - (Date.now() % 60000));
    };
    id = setTimeout(tick, 60000 - (Date.now() % 60000));
    return () => clearTimeout(id);
  }, []);
  return now;
}

function gmtLabel(d) {
  const off = -d.getTimezoneOffset();
  const h = Math.trunc(Math.abs(off) / 60), m = Math.abs(off) % 60;
  return `GMT${off >= 0 ? '+' : '-'}${String(h).padStart(2, '0')}${m ? ':' + String(m).padStart(2, '0') : ''}`;
}

const Chevron = ({ dir }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path d={dir < 0 ? 'M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z' : 'M8.6 16.6 10 18l6-6-6-6-1.4 1.4 4.6 4.6z'} fill="currentColor" />
  </svg>
);

export default function CalendarioSection({ rootOnBack }) {
  const { t } = useStrings();
  const now = useNow();
  const [view, setView] = useState('month');
  const [cursor, setCursor] = useState(() => new Date());
  const [dir, setDir] = useState(0); // last paging direction, drives the slide-in
  const scrollTop = useRef(null);    // time-grid scroll, kept across paging

  const go = (d) => { setDir(d); setCursor((c) => shift(view, c, d)); };
  const today = () => { setDir(0); setCursor(new Date()); };
  const open = (v, date) => { setDir(0); setView(v); if (date) setCursor(date); };

  useEffect(() => {
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;
      const k = e.key.toLowerCase();
      if (KEY_VIEW[k]) open(KEY_VIEW[k]);
      else if (k === 't') today();
      else if (k === 'j' || k === 'n' || e.key === 'ArrowRight') go(1);
      else if (k === 'k' || k === 'p' || e.key === 'ArrowLeft') go(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Horizontal swipe pages on touch screens.
  const touch = useRef(null);
  const onTouchStart = (e) => {
    const p = e.touches[0];
    touch.current = e.touches.length === 1 ? { x: p.clientX, y: p.clientY } : null;
  };
  const onTouchEnd = (e) => {
    const s = touch.current;
    touch.current = null;
    if (!s) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - s.x, dy = p.clientY - s.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
  };

  const title = periodTitle(view, cursor);
  const key = `${view}:${periodKey(view, cursor)}`;
  const anim = dir > 0 ? 'cal-in-next' : dir < 0 ? 'cal-in-prev' : 'cal-in';

  const switcher = (
    <div className="cal-views" role="tablist">
      {VIEWS.map((v) => (
        <button
          key={v}
          role="tab"
          aria-selected={view === v}
          className={`cal-view-btn ${view === v ? 'active' : ''}`}
          onClick={() => open(v)}
        >{t(`cal.${v}`)}</button>
      ))}
    </div>
  );

  return (
    <div className="cal">
      <header className="cal-head">
        {rootOnBack && <button className="cal-icon-btn cal-back" onClick={rootOnBack} aria-label={t('cal.back')}>←</button>}
        <button className="cal-today" onClick={today}>{t('cal.today')}</button>
        <button className="cal-today-icon" onClick={today} aria-label={t('cal.today')}>
          <span>{now.getDate()}</span>
        </button>
        <div className="cal-nav">
          <button className="cal-icon-btn" onClick={() => go(-1)} aria-label={t('cal.prev')}><Chevron dir={-1} /></button>
          <button className="cal-icon-btn" onClick={() => go(1)} aria-label={t('cal.next')}><Chevron dir={1} /></button>
        </div>
        <h1 className="cal-title">{title}</h1>
        {switcher}
      </header>

      <div className="cal-body" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className={`cal-pane ${anim}`} key={key}>
          {view === 'month' && <MonthView cursor={cursor} now={now} onDay={(d) => open('day', d)} />}
          {view === 'year' && <YearView year={cursor.getFullYear()} now={now} onDay={(d) => open('day', d)} onMonth={(d) => open('month', d)} />}
          {(view === 'week' || view === 'day') && (
            <TimeGrid
              days={view === 'day' ? [cursor] : Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(cursor), i))}
              now={now}
              scrollTop={scrollTop}
              onDay={view === 'week' ? (d) => open('day', d) : null}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function MonthView({ cursor, now, onDay }) {
  const y = cursor.getFullYear(), m = cursor.getMonth();
  const weeks = useMemo(() => monthWeeks(y, m), [y, m]);
  return (
    <div className="cal-month">
      <div className="cal-month-head">
        {weeks[0].map((d) => <div key={d.getDay()} className="cal-month-wd">{weekdayShort(d)}</div>)}
      </div>
      <div className="cal-month-grid" style={{ gridTemplateRows: `repeat(${weeks.length}, 1fr)` }}>
        {weeks.flat().map((d) => {
          const out = d.getMonth() !== m;
          const isToday = sameDay(d, now);
          return (
            <div key={d.toDateString()} className={`cal-month-cell ${out ? 'out' : ''}`}>
              <button
                className={`cal-month-num ${isToday ? 'today' : ''}`}
                onClick={() => onDay(d)}
                aria-label={F_DAY_FULL.format(d)}
              >
                {d.getDate() === 1 ? `${d.getDate()} ${monthShort(d)}` : d.getDate()}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TimeGrid({ days, now, scrollTop, onDay }) {
  const bodyRef = useRef(null);
  const [scrolled, setScrolled] = useState(false);
  const tz = gmtLabel(now);

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    if (scrollTop.current == null) {
      const mins = now.getHours() * 60 + now.getMinutes();
      scrollTop.current = Math.max(0, (mins / 60) * HOUR_PX - el.clientHeight / 3);
    }
    el.scrollTop = scrollTop.current;
    setScrolled(el.scrollTop > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onScroll = (e) => {
    scrollTop.current = e.currentTarget.scrollTop;
    setScrolled(e.currentTarget.scrollTop > 0);
  };

  const nowTop = ((now.getHours() * 60 + now.getMinutes()) / 1440) * 24 * HOUR_PX;
  const single = days.length === 1;

  return (
    <div className={`cal-time ${single ? 'single' : ''}`} style={{ '--cols': days.length, '--hour': `${HOUR_PX}px` }}>
      <div className={`cal-time-head ${scrolled ? 'scrolled' : ''}`}>
        <div className="cal-gutter cal-tz">{tz}</div>
        {days.map((d) => {
          const isToday = sameDay(d, now);
          const past = !isToday && d < now;
          return (
            <div key={d.toDateString()} className={`cal-col-head ${isToday ? 'today' : ''} ${past ? 'past' : ''}`}>
              <span className="cal-col-wd">{weekdayShort(d)}</span>
              {onDay
                ? <button className="cal-col-num" onClick={() => onDay(d)} aria-label={F_DAY_FULL.format(d)}>{d.getDate()}</button>
                : <span className="cal-col-num">{d.getDate()}</span>}
            </div>
          );
        })}
      </div>
      <div className="cal-time-body" ref={bodyRef} onScroll={onScroll}>
        <div className="cal-time-inner">
          <div className="cal-gutter cal-hours">
            {Array.from({ length: 23 }, (_, i) => (
              <span key={i} className="cal-hour" style={{ top: (i + 1) * HOUR_PX }}>
                {String(i + 1).padStart(2, '0')}:00
              </span>
            ))}
          </div>
          {days.map((d) => (
            <div key={d.toDateString()} className="cal-col">
              {sameDay(d, now) && <div className="cal-now" style={{ top: nowTop }} />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function YearView({ year, now, onDay, onMonth }) {
  return (
    <div className="cal-year">
      {Array.from({ length: 12 }, (_, m) => {
        const first = new Date(year, m, 1);
        const weeks = monthWeeks(year, m);
        while (weeks.length < 6) weeks.push(weeks[weeks.length - 1].map((d) => addDays(d, 7)));
        return (
          <section key={m} className="cal-mini">
            <button className="cal-mini-title" onClick={() => onMonth(first)}>{cap(F_MONTH_LONG.format(first))}</button>
            <div className="cal-mini-grid">
              {WEEK_LETTERS.map((l, i) => <span key={i} className="cal-mini-wd">{l}</span>)}
              {weeks.flat().map((d) => {
                const out = d.getMonth() !== m;
                return (
                  <button
                    key={d.toDateString()}
                    className={`cal-mini-day ${out ? 'out' : ''} ${!out && sameDay(d, now) ? 'today' : ''}`}
                    onClick={() => onDay(d)}
                    tabIndex={out ? -1 : 0}
                    aria-label={F_DAY_FULL.format(d)}
                  >{d.getDate()}</button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
