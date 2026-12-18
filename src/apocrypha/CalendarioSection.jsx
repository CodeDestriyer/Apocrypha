import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStrings } from '../strings.jsx';
import { occursOn } from './calendarRecur.js';
import {
  listEvents, saveEvent, deleteEvent,
  pushInitial, pushState, enablePush, disablePush,
} from './calendarStore.js';

// Calendario — Google-Calendar-style views (Día / Semana / Mes / Año) over
// calendar_events. An event is { id, title, day, start_time, end_time, repeat,
// remind }; start_time null means all-day. Reminders go out as Web Push on the
// morning of each occurrence (api/push.js).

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
const pad = (n) => String(n).padStart(2, '0');
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const fromMin = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

const fmt = (opts) => new Intl.DateTimeFormat('es-ES', opts);
const F_WEEKDAY = fmt({ weekday: 'short' });
const F_WEEKDAY_LONG = fmt({ weekday: 'long' });
const F_MONTH_LONG = fmt({ month: 'long' });
const F_MONTH_SHORT = fmt({ month: 'short' });
const F_MONTH_YEAR = fmt({ month: 'long', year: 'numeric' });
const F_DAY_FULL = fmt({ day: 'numeric', month: 'long', year: 'numeric' });
const F_DAY_MONTH = fmt({ day: 'numeric', month: 'long' });
const weekdayShort = (d) => F_WEEKDAY.format(d).replace('.', '');
const monthShort = (d) => F_MONTH_SHORT.format(d).replace('.', '');

// Event colours; rows store the key (calendar_events.color has a check on it).
const COLORS = [
  ['wine', '#6E2413'],
  ['olive', '#56703C'],
  ['ink', '#2E4A6E'],
  ['ochre', '#B4801F'],
  ['plum', '#6B3F6E'],
];
const COLOR = Object.fromEntries(COLORS);
const colorOf = (ev) => COLOR[ev.color] || COLOR.wine;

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

const byTime = (a, b) =>
  (a.start_time ? 1 : 0) - (b.start_time ? 1 : 0) ||
  (a.start_time || '').localeCompare(b.start_time || '') ||
  (a.title || '').localeCompare(b.title || '');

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
  return `GMT${off >= 0 ? '+' : '-'}${pad(h)}${m ? ':' + pad(m) : ''}`;
}

const Chevron = ({ dir }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
    <path d={dir < 0 ? 'M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z' : 'M8.6 16.6 10 18l6-6-6-6-1.4 1.4 4.6 4.6z'} fill="currentColor" />
  </svg>
);
const Icon = ({ d, size = 20 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path d={d} fill="currentColor" /></svg>
);
const I_BELL = 'M12 22c1.1 0 2-.9 2-2h-4a2 2 0 0 0 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4a1.5 1.5 0 0 0-3 0v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z';
const I_BELL_OFF = 'M20 18.69 7.84 6.14 5.27 3.49 4 4.76l2.8 2.8v.01c-.52.99-.8 2.16-.8 3.42v5l-2 2v1h13.73l2 2L21 19.72l-1-1.03zM12 22c1.11 0 2-.89 2-2h-4c0 1.11.89 2 2 2zm6-7.32V11c0-3.08-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68c-.15.03-.29.08-.42.12-.1.03-.2.07-.3.11h-.01c-.01 0-.01 0-.02.01-.23.09-.46.2-.68.31 0 0-.01 0-.01.01L18 14.68z';
const I_PALETTE = 'M12 3a9 9 0 0 0 0 18c.83 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.39-1.01-.23-.26-.38-.61-.38-.99 0-.83.67-1.5 1.5-1.5H16c2.76 0 5-2.24 5-5 0-4.42-4.03-8-9-8zm-5.5 9a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z';
const I_REPEAT = 'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z';

export default function CalendarioSection({ rootOnBack }) {
  const { t } = useStrings();
  const now = useNow();
  const [view, setView] = useState('month');
  const [cursor, setCursor] = useState(() => new Date());
  const [dir, setDir] = useState(0); // last paging direction, drives the slide-in
  const scrollTop = useRef(null);    // time-grid scroll, kept across paging
  const [events, setEvents] = useState([]);
  const [draft, setDraft] = useState(null); // event being created/edited
  // Seeded synchronously so the bell shows even if the SW lookup stalls.
  const [push, setPush] = useState(pushInitial);

  useEffect(() => {
    let alive = true;
    listEvents().then((rows) => alive && setEvents(rows)).catch(() => {});
    pushState().then((s) => alive && setPush(s)).catch(() => {});
    return () => { alive = false; };
  }, []);

  const go = (d) => { setDir(d); setCursor((c) => shift(view, c, d)); };
  const today = () => { setDir(0); setCursor(new Date()); };
  const open = (v, date) => { setDir(0); setView(v); if (date) setCursor(date); };

  // New events sit at 08:00–09:00 until there's a time picker.
  const create = (date) => setDraft({
    title: '', day: toISO(date), start_time: '08:00', end_time: '09:00',
    repeat: 'none', remind: true, color: 'wine',
  });

  // Cached per render: a day's occurrences, sorted all-day first.
  const onDay = useMemo(() => {
    const cache = new Map();
    return (date) => {
      const iso = toISO(date);
      if (!cache.has(iso)) cache.set(iso, events.filter((ev) => occursOn(ev, iso)).sort(byTime));
      return cache.get(iso);
    };
  }, [events]);

  const save = async (ev) => {
    // Permission first, while the click still counts as a user gesture.
    const asking = ev.remind && push === 'off' ? enablePush().catch(() => 'off') : null;
    setDraft(null);
    try {
      const row = await saveEvent(ev);
      setEvents((list) => ev.id ? list.map((x) => (x.id === row.id ? row : x)) : [...list, row]);
    } catch { /* keep the grid as it was */ }
    if (asking) setPush(await asking);
  };
  const remove = async (ev) => {
    setDraft(null);
    setEvents((list) => list.filter((x) => x.id !== ev.id));
    try { await deleteEvent(ev.id); } catch { listEvents().then(setEvents).catch(() => {}); }
  };
  const togglePush = async () => {
    if (push === 'denied') return;
    try { setPush(push === 'on' ? await disablePush() : await enablePush()); } catch { /* unchanged */ }
  };

  useEffect(() => {
    if (draft) return undefined;
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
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
  const edit = (ev) => setDraft({ ...ev });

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
        {push !== 'unsupported' && (
          <button
            className={`cal-icon-btn cal-bell ${push}`}
            onClick={togglePush}
            aria-pressed={push === 'on'}
            aria-label={t(`cal.push.${push}`)}
            title={t(`cal.push.${push}`)}
          ><Icon d={push === 'on' ? I_BELL : I_BELL_OFF} /></button>
        )}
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
      </header>

      <div className="cal-body" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className={`cal-pane ${anim}`} key={key}>
          {view === 'month' && (
            <MonthView cursor={cursor} now={now} onDay={onDay}
              openDay={(d) => open('day', d)} onCreate={create} />
          )}
          {view === 'year' && <YearView year={cursor.getFullYear()} now={now} eventsOn={onDay} onDay={(d) => open('day', d)} onMonth={(d) => open('month', d)} />}
          {(view === 'week' || view === 'day') && (
            <TimeGrid
              days={view === 'day' ? [cursor] : Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(cursor), i))}
              now={now}
              scrollTop={scrollTop}
              openDay={view === 'week' ? (d) => open('day', d) : null}
              onDay={onDay}
              onCreate={create}
              onEdit={edit}
            />
          )}
        </div>
      </div>

      {draft && (
        <EventDialog
          draft={draft}
          onClose={() => setDraft(null)}
          onSave={save}
          onDelete={remove}
        />
      )}
    </div>
  );
}

function EventChip({ ev, onEdit }) {
  const { t } = useStrings();
  const timed = !!ev.start_time;
  return (
    <button
      className={`cal-chip ${timed ? 'timed' : 'allday'}`}
      style={{ '--ev': colorOf(ev) }}
      onClick={(e) => { e.stopPropagation(); onEdit(ev); }}
    >
      {timed && <span className="cal-chip-dot" />}
      {timed && <span className="cal-chip-time">{ev.start_time}</span>}
      <span className="cal-chip-title">{ev.title || t('cal.untitled')}</span>
    </button>
  );
}

// One dot per event (at most MAX_DOTS), in the event's colour.
const MAX_DOTS = 4;

function MonthView({ cursor, now, onDay, openDay, onCreate }) {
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
          const list = onDay(d);
          return (
            <div key={d.toDateString()} className={`cal-month-cell ${out ? 'out' : ''}`}
              onClick={() => (list.length ? openDay(d) : onCreate(d))}>
              <button
                className={`cal-month-num ${sameDay(d, now) ? 'today' : ''}`}
                onClick={(e) => { e.stopPropagation(); openDay(d); }}
                aria-label={F_DAY_FULL.format(d)}
              >
                {d.getDate() === 1 ? `${d.getDate()} ${monthShort(d)}` : d.getDate()}
              </button>
              {list.length > 0 && (
                <div className="cal-dots" aria-hidden="true">
                  {list.slice(0, MAX_DOTS).map((ev) => <span key={ev.id} className="cal-dot" style={{ background: colorOf(ev) }} />)}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Side-by-side columns for overlapping timed events, Google-style.
function layoutDay(list) {
  const items = list.filter((ev) => ev.start_time).map((ev) => {
    const s = toMin(ev.start_time);
    let e = ev.end_time ? toMin(ev.end_time) : s + 60;
    if (e <= s) e = ev.end_time ? 24 * 60 : s + 60;
    return { ev, s, e: Math.min(e, 24 * 60) };
  }).sort((a, b) => a.s - b.s || b.e - a.e);
  const out = [];
  let cluster = [], cols = [], end = -1;
  const flush = () => { cluster.forEach((it) => { it.n = cols.length; }); out.push(...cluster); cluster = []; cols = []; };
  for (const it of items) {
    if (it.s >= end && cluster.length) flush();
    let c = cols.findIndex((last) => last <= it.s);
    if (c < 0) { c = cols.length; cols.push(0); }
    cols[c] = it.e;
    it.col = c;
    cluster.push(it);
    end = Math.max(end, it.e);
  }
  flush();
  return out;
}

function TimeGrid({ days, now, scrollTop, openDay, onDay, onCreate, onEdit }) {
  const { t } = useStrings();
  const bodyRef = useRef(null);
  const [scrolled, setScrolled] = useState(false);
  const [sbw, setSbw] = useState(0); // body scrollbar width, mirrored on the head so columns line up
  const tz = gmtLabel(now);
  const allDay = days.map((d) => onDay(d).filter((ev) => !ev.start_time));
  const hasAllDay = allDay.some((l) => l.length);

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return undefined;
    const measure = () => setSbw(el.offsetWidth - el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    if (scrollTop.current == null) {
      // Open on the morning, where events default to.
      scrollTop.current = 7 * HOUR_PX - 12;
    }
    el.scrollTop = scrollTop.current;
    setScrolled(el.scrollTop > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onScroll = (e) => {
    scrollTop.current = e.currentTarget.scrollTop;
    setScrolled(e.currentTarget.scrollTop > 0);
  };

  const nowTop = ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR_PX;
  const single = days.length === 1;

  return (
    <div className={`cal-time ${single ? 'single' : ''}`} style={{ '--cols': days.length, '--hour': `${HOUR_PX}px` }}>
      <div className={`cal-time-head ${scrolled ? 'scrolled' : ''}`} style={{ paddingRight: sbw }}>
        <div className="cal-time-days">
          <div className="cal-gutter cal-tz">{hasAllDay ? '' : tz}</div>
          {days.map((d) => {
            const isToday = sameDay(d, now);
            const past = !isToday && d < now;
            return (
              <div key={d.toDateString()} className={`cal-col-head ${isToday ? 'today' : ''} ${past ? 'past' : ''}`}>
                <span className="cal-col-wd">{weekdayShort(d)}</span>
                {openDay
                  ? <button className="cal-col-num" onClick={() => openDay(d)} aria-label={F_DAY_FULL.format(d)}>{d.getDate()}</button>
                  : <span className="cal-col-num">{d.getDate()}</span>}
              </div>
            );
          })}
        </div>
        {hasAllDay && (
          <div className="cal-allday">
            <div className="cal-gutter cal-tz">{tz}</div>
            {days.map((d, i) => (
              <div key={d.toDateString()} className="cal-allday-col" onClick={() => onCreate(d)}>
                {allDay[i].map((ev) => <EventChip key={ev.id} ev={ev} onEdit={onEdit} />)}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="cal-time-body" ref={bodyRef} onScroll={onScroll}>
        <div className="cal-time-inner">
          <div className="cal-gutter cal-hours">
            {Array.from({ length: 23 }, (_, i) => (
              <span key={i} className="cal-hour" style={{ top: (i + 1) * HOUR_PX }}>
                {pad(i + 1)}:00
              </span>
            ))}
          </div>
          {days.map((d) => (
            <div key={d.toDateString()} className="cal-col" onClick={() => onCreate(d)}>
              {layoutDay(onDay(d)).map(({ ev, s, e, col, n }) => {
                const h = Math.max(((e - s) / 60) * HOUR_PX, 20);
                return (
                  <button
                    key={ev.id}
                    className={`cal-event ${h < 40 ? 'short' : ''}`}
                    style={{
                      top: (s / 60) * HOUR_PX + 1,
                      height: h - 2,
                      left: `calc(${(col / n) * 100}% + 1px)`,
                      width: `calc(${100 / n}% - 4px)`,
                      '--ev': colorOf(ev),
                    }}
                    onClick={(x) => { x.stopPropagation(); onEdit(ev); }}
                  >
                    <span className="cal-event-title">{ev.title || t('cal.untitled')}</span>
                    <span className="cal-event-time">{ev.start_time} – {fromMin(e === 1440 ? 1439 : e)}</span>
                  </button>
                );
              })}
              {sameDay(d, now) && <div className="cal-now" style={{ top: nowTop }} />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function YearView({ year, now, eventsOn, onDay, onMonth }) {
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
                const list = out ? [] : eventsOn(d);
                return (
                  <button
                    key={d.toDateString()}
                    className={`cal-mini-day ${out ? 'out' : ''} ${!out && sameDay(d, now) ? 'today' : ''}`}
                    onClick={() => onDay(d)}
                    tabIndex={out ? -1 : 0}
                    aria-label={F_DAY_FULL.format(d)}
                  >
                    {d.getDate()}
                    {list.length > 0 && (
                      <span className="cal-mini-dots" aria-hidden="true">
                        {list.slice(0, 3).map((ev) => <span key={ev.id} style={{ background: colorOf(ev) }} />)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function EventDialog({ draft, onClose, onSave, onDelete }) {
  const { t } = useStrings();
  const [ev, setEv] = useState(draft);
  const [menu, setMenu] = useState(false);
  const set = (patch) => setEv((cur) => ({ ...cur, ...patch }));
  const date = fromISO(ev.day);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      if (menu) setMenu(false); else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, menu]);

  const submit = (e) => {
    e.preventDefault();
    onSave({ ...ev, title: ev.title.trim() });
  };

  const repeats = [
    ['none', t('cal.repeat.none')],
    ['daily', t('cal.repeat.daily')],
    ['weekly', t('cal.repeat.weekly', { wd: F_WEEKDAY_LONG.format(date) })],
    ['monthly', t('cal.repeat.monthly', { d: date.getDate() })],
    ['yearly', t('cal.repeat.yearly', { date: F_DAY_MONTH.format(date) })],
  ];
  const current = repeats.find(([k]) => k === ev.repeat) ?? repeats[0];

  return (
    <div className="cal-dialog-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="cal-dialog" onSubmit={submit} role="dialog" aria-modal="true">
        <input
          className="cal-dialog-title"
          value={ev.title}
          onChange={(e) => set({ title: e.target.value })}
          placeholder={t('cal.titlePh')}
          autoFocus
        />

        <div className="cal-dialog-row">
          <span className="cal-dialog-icon"><Icon d={I_REPEAT} /></span>
          <div className="cal-pick">
            <button type="button" className={`cal-pick-btn ${menu ? 'open' : ''}`}
              onClick={() => setMenu((m) => !m)} aria-haspopup="listbox" aria-expanded={menu}>
              <span>{current[1]}</span>
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M7 10l5 5 5-5z" fill="currentColor" /></svg>
            </button>
            {menu && (
              <>
                <div className="cal-pick-backdrop" onMouseDown={() => setMenu(false)} />
                <ul className="cal-pick-menu" role="listbox">
                  {repeats.map(([k, label]) => (
                    <li key={k}>
                      <button type="button" role="option" aria-selected={k === ev.repeat}
                        className={`cal-pick-item ${k === ev.repeat ? 'active' : ''}`}
                        onClick={() => { set({ repeat: k }); setMenu(false); }}>
                        <span>{label}</span>
                        {k === ev.repeat && (
                          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" fill="currentColor" /></svg>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>

        <div className="cal-dialog-row">
          <span className="cal-dialog-icon"><Icon d={I_PALETTE} /></span>
          <div className="cal-swatches" role="radiogroup">
            {COLORS.map(([k, hex]) => (
              <button key={k} type="button" role="radio" aria-checked={(ev.color || 'wine') === k}
                aria-label={t(`cal.color.${k}`)} title={t(`cal.color.${k}`)}
                className={`cal-swatch ${(ev.color || 'wine') === k ? 'active' : ''}`}
                style={{ '--sw': hex }}
                onClick={() => set({ color: k })}>
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" fill="currentColor" /></svg>
              </button>
            ))}
          </div>
        </div>

        <div className="cal-dialog-row">
          <span className="cal-dialog-icon"><Icon d={I_BELL} /></span>
          <label className="cal-check">
            <input type="checkbox" checked={ev.remind} onChange={(e) => set({ remind: e.target.checked })} />
            <span>{t('cal.remind')}</span>
          </label>
        </div>

        <div className="cal-dialog-foot">
          {ev.id && <button type="button" className="cal-btn-danger" onClick={() => onDelete(ev)}>{t('cal.delete')}</button>}
          <span className="cal-dialog-spacer" />
          <button type="button" className="cal-btn-text" onClick={onClose}>{t('cal.cancel')}</button>
          <button type="submit" className="cal-btn-primary">{t('cal.save')}</button>
        </div>
      </form>
    </div>
  );
}
