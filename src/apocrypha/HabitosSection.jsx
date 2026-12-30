import { useEffect, useRef, useState } from 'react';
import { useProfile } from '../ProfileContext.jsx';
import { useStrings } from '../strings.jsx';
import SubPage from './SubPage.jsx';
import WeightRuler from './WeightRuler.jsx';
import { HABIT_TYPES, HABIT_TYPE_ORDER, habitTypeOf, HabitShape } from './habitTypes.jsx';
import { TASK_TYPES, TYPE_ORDER, DEFAULT_TYPE, TaskShape, localISO } from './taskTypes.jsx';
import { habitPatch, habitTaskType, habitTaskOn, habitDaysDone, isTaskHabit } from './habitTasks.js';
import SwipePages from './SwipePages.jsx';
import HabitPath from './HabitPath.jsx';
import { precedentsOf, sortPrecedents, streaksOf } from './precedents.js';
import { childDropIndex } from './noteTree.js';
import { useStoredState } from '../drafts.js';

const newId = () =>
  (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : String(Date.now()) + Math.random().toString(36).slice(2, 8);

const GEAR_PATH = "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z";

const elapsedParts = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(s / 86400),
    h: Math.floor((s % 86400) / 3600),
    m: Math.floor((s % 3600) / 60),
    sec: s % 60,
  };
};
// `iso` moved to another local day, keeping its time of day; never in the future.
const sinceOn = (day, iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) d.setTime(Date.now());
  const [y, m, dd] = day.split('-').map(Number);
  d.setFullYear(y, m - 1, dd);
  return new Date(Math.min(d.getTime(), Date.now())).toISOString();
};
const PAGES = ['dejar', 'hacer'];
const kindOf = (h) => (isTaskHabit(h) || h?.type === 'evento' ? 'hacer' : 'dejar');
// Only an evento can be finished; its count stops at `ended`.
export const isEnded = (h) => h?.type === 'evento' && !!h.ended;
const DO_TYPES = { ...TASK_TYPES, evento: HABIT_TYPES.evento };
// Folder: the mark (unmarked → Otros), or the task type of a daily habit.
const groupOf = (h) => (isTaskHabit(h) ? habitTaskType(h) : habitTypeOf(h) ?? 'otros');
const arr = (v) => (Array.isArray(v) ? v : []);
const pad = (n) => String(n).padStart(2, '0');
const fmtSince = (iso) => {
  try {
    return new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch { return iso; }
};
const fmtPrecedent = (iso) => {
  try {
    return new Date(iso).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  } catch { return iso; }
};

// "Ascesis" (Plan › Ascesis), two pages (phone swipes, desktop has tabs):
// - Dejar: quit-counters, counting up live from the moment you started or the
//   last precedente, whichever is later. An optional mark (Nutrición /
//   Descanso / Otros) groups and colours the list.
// - Hacer (`type: 'tareas'`): handed out daily as tasks of their `taskType`
//   (habitTasks.js), counting days done. Eventos live
//   here too, but only count days like Dejar, until "Terminar" stops them
//   (`ended`) and moves them to Terminados.
// A habit is
// { id, name, since, type?, taskType?, taskUntil?, log?, ended?, runs?, precedents?, created_at } on
// profile.habits; a precedent is { id, at, reason, pct? } (pct = how much
// of the day's ascesis got done anyway, 0–100; not asked on Dejar).
// Pendientes (profile.habits_pending, listed per page) are ascesis queued for later — no clock
// until "Empezar" moves one into habits, starting from that moment.
export default function HabitosSection({ rootOnBack, desktop = false }) {
  const { profile, update } = useProfile();
  const { t } = useStrings();
  const habits = Array.isArray(profile.habits) ? profile.habits : [];
  const pending = Array.isArray(profile.habits_pending) ? profile.habits_pending : [];
  // Half-filled forms outlive the tab.
  const formKey = (name) => `lr:habitForm:${profile.id}:${name}`;
  const [showPending, setShowPending] = useStoredState(formKey('pending'), false);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const [showEnded, setShowEnded] = useState(false);

  const [draft, setDraft] = useStoredState(formKey('draft'), '');
  // Page whose add form is open.
  const [adding, setAdding] = useStoredState(formKey('addKind'), null);
  const [page, setPage] = useState(adding === 'hacer' ? 1 : 0);
  const [draftType, setDraftType] = useStoredState(formKey('draftType'), null);
  const [draftTaskType, setDraftTaskType] = useStoredState(formKey('draftTaskType'), DEFAULT_TYPE);
  const [draftNote, setDraftNote] = useStoredState(formKey('draftNote'), '');
  // The Pendientes screen only comes back along with its open form.
  useEffect(() => { if (!adding) setShowPending(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [editId, setEditId] = useStoredState(formKey('editId'), null);
  const [editText, setEditText] = useStoredState(formKey('editText'), '');
  const [editType, setEditType] = useStoredState(formKey('editType'), null);
  const [editTaskType, setEditTaskType] = useStoredState(formKey('editTaskType'), DEFAULT_TYPE);
  const [editTimer, setEditTimer] = useStoredState(formKey('editTimer'), true);
  const [editSince, setEditSince] = useStoredState(formKey('editSince'), null); // YYYY-MM-DD; null = untouched
  const [editNote, setEditNote] = useStoredState(formKey('editNote'), '');
  const [menuId, setMenuId] = useState(null);
  const [precId, setPrecId] = useStoredState(formKey('precId'), null); // habit the precedente form belongs to
  const [detailId, setDetailId] = useState(editId ?? precId); // habit open in its full-screen detail
  const [slipDay, setSlipDay] = useState(null); // day whose precedentes show under Dejar's path
  const [precDate, setPrecDate] = useStoredState(formKey('precDate'), null); // YYYY-MM-DD; null = today
  const [precReason, setPrecReason] = useStoredState(formKey('precReason'), '');
  const [precPct, setPrecPct] = useStoredState(formKey('precPct'), null); // null until the ruler is touched
  const menuRef = useRef(null);
  useEffect(() => {
    if (menuId == null) return;
    const onDoc = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuId(null); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [menuId]);

  // Collapsible mark folders (Reglas-style): a group's key sits in this set when
  // collapsed. Not persisted — every visit starts with all groups open.
  const [collapsed, setCollapsed] = useState(() => new Set());
  const toggleFolder = (key) => setCollapsed((prev) => {
    const next = new Set(prev);
    next.has(key) ? next.delete(key) : next.add(key);
    return next;
  });
  const expandGroup = (key) => setCollapsed((prev) => {
    if (!prev.has(key)) return prev;
    const next = new Set(prev); next.delete(key);
    return next;
  });

  const setHabits = (updater) =>
    update((curr) => ({ habits: updater(Array.isArray(curr.habits) ? curr.habits : []) }));

  const add = () => {
    const name = draft.trim();
    if (!name) return;
    const nowISO = new Date().toISOString();
    const event = draftType === 'evento';
    const kind = adding === 'hacer'
      ? (event ? { type: 'evento' } : { type: 'tareas', taskType: draftTaskType })
      : { type: event ? null : habitTypeOf({ type: draftType }) };
    const item = { id: newId(), name, ...kind, note: draftNote.trim(), created_at: nowISO };
    if (showPending) {
      update((curr) => ({ habits_pending: [item, ...arr(curr.habits_pending)] }));
    } else {
      setHabits((h) => [{ ...item, since: nowISO }, ...h]);
      expandGroup(groupOf(item)); // don't hide a fresh habit inside a collapsed folder
    }
    closeAdd();
  };
  const removePending = (id) =>
    update((curr) => ({ habits_pending: arr(curr.habits_pending).filter((x) => x.id !== id) }));
  const startPending = (p) => {
    const nowISO = new Date().toISOString();
    update((curr) => ({
      habits_pending: arr(curr.habits_pending).filter((x) => x.id !== p.id),
      habits: [{ ...p, since: nowISO, created_at: nowISO }, ...arr(curr.habits)],
    }));
    expandGroup(groupOf(p));
  };
  // Reorder Pendientes the way Reglas does: grab the grip, a ghost follows the
  // pointer, the row lands in the gap under it on release.
  const [pendDrag, setPendDrag] = useState(null); // dragged id
  const [pendGhost, setPendGhost] = useState(null); // { x, y, name }
  const pendListRef = useRef(null);
  const startPendDrag = (e, p) => {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    let started = false;
    let index = null;
    const onMove = (ev) => {
      if (!started) { started = true; setPendDrag(p.id); }
      setPendGhost({ x: ev.clientX, y: ev.clientY, name: p.name });
      index = childDropIndex(pendListRef.current, ev.clientY, p.id);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setPendDrag(null); setPendGhost(null);
      if (!started || index == null) return;
      update((curr) => {
        const list = arr(curr.habits_pending);
        const item = list.find((x) => x.id === p.id);
        if (!item) return {};
        // Only this page's rows are on screen: reorder them within their own slots.
        const mine = (x) => kindOf(x) === kindOf(item);
        const order = list.filter((x) => mine(x) && x.id !== p.id);
        order.splice(index, 0, item);
        return { habits_pending: list.map((x) => (mine(x) ? order.shift() : x)) };
      });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };
  const openPending = () => { closeAdd(); setShowPending(true); };
  const closePending = () => { closeAdd(); setShowPending(false); };
  const closeAdd = () => {
    setDraft('');
    setDraftType(null);
    setDraftTaskType(DEFAULT_TYPE);
    setDraftNote('');
    setAdding(null);
  };
  const reset = (id) => {
    setMenuId(null);
    if (!window.confirm(t('habits.resetConfirm'))) return;
    const nowISO = new Date().toISOString();
    setHabits((h) => h.map((x) => (x.id === id
      ? { ...x, since: nowISO, runs: [...arr(x.runs), { since: x.since, until: nowISO }] }
      : x)));
    setEditSince(null);
  };
  const remove = (id) => {
    setMenuId(null);
    if (!window.confirm(t('habits.deleteConfirm'))) return;
    setEditId(null);
    update((curr) => habitPatch(curr, id, null));
  };

  const startEdit = (hb) => {
    setMenuId(null);
    setEditId(hb.id);
    setEditText(hb.name);
    setEditType(isTaskHabit(hb) ? 'tareas' : habitTypeOf(hb));
    setEditTaskType(habitTaskType(hb));
    setEditTimer(hb.timer !== false);
    setEditNote(hb.note ?? '');
    setEditSince(null);
  };
  const editKind = kindOf({ type: editType });
  const saveEdit = () => {
    const name = editText.trim();
    if (!name) return;
    const taskType = editType === 'tareas' ? { taskType: editTaskType } : {};
    const since = editSince ? { since: sinceOn(editSince, habits.find((h) => h.id === editId)?.since) } : {};
    update((curr) => habitPatch(curr, editId, { name, type: editType, ...taskType, ...since, ...(editType !== 'evento' && { ended: null }), timer: editTimer, note: editNote.trim() }));
    setPage(PAGES.indexOf(editKind));
    setEditId(null);
  };
  const cancelEdit = () => setEditId(null);

  const setEnded = (id, ended) => {
    setHabits((h) => h.map((x) => (x.id === id ? { ...x, ended } : x)));
    closePrecedent();
    closeDetail();
  };

  const closePrecedent = () => {
    setPrecId(null);
    setPrecDate(null);
    setPrecReason('');
    setPrecPct(null);
  };

  // ---- Detail view (click a card) ----------------------------------------
  const openDetail = (hb) => { setMenuId(null); setEditId(null); setSlipDay(null); setDetailId(hb.id); };
  const closeDetail = () => { setEditId(null); setDetailId(null); };
  // A "precedente" marks a day (today by default) as a slip. On Dejar it restarts
  // the counter (streaksOf); elsewhere it's only logged.
  const addPrecedent = () => {
    const reason = precReason.trim();
    const asksPct = kindOf(habits.find((h) => h.id === detailId)) !== 'dejar';
    if (!reason || (asksPct && precPct == null)) return;
    const d = new Date();
    if (precDate) {
      const [y, m, day] = precDate.split('-').map(Number);
      d.setFullYear(y, m - 1, day);
    }
    // On the starting day itself, a slip still comes after the start.
    const since = new Date(habits.find((h) => h.id === detailId)?.since);
    if (d < since && localISO(d) === localISO(since)) d.setTime(since.getTime() + 1000);
    const item = { id: newId(), at: d.toISOString(), reason, ...(asksPct && { pct: precPct }) };
    setHabits((h) => h.map((x) => (
      x.id === detailId
        ? { ...x, precedents: sortPrecedents([...precedentsOf(x), item]) }
        : x
    )));
    setNow(Date.now()); // or the slip is ahead of the clock until the next tick
    closePrecedent();
  };
  const removePrecedent = (id) => {
    if (!window.confirm(t('habits.precedentDeleteConfirm'))) return;
    setHabits((h) => h.map((x) => (
      x.id === detailId
        ? { ...x, precedents: precedentsOf(x).filter((p) => p.id !== id) }
        : x
    )));
  };

  // A habit deleted from elsewhere shouldn't leave a stale detail open.
  useEffect(() => {
    if (detailId != null && !habits.some((h) => h.id === detailId)) setDetailId(null);
  }, [detailId, habits]);

  // Optional mark chooser: clicking the active chip clears it.
  const markPicker = (selected, onPick) => (
    <div className="tareas-type-picker">
      {HABIT_TYPE_ORDER.map((tp) => (
        <button
          key={tp}
          className={`tareas-type-chip ${selected === tp ? 'active' : ''}`}
          style={{ '--type-color': HABIT_TYPES[tp].color }}
          onClick={() => onPick(selected === tp ? null : tp)}
          aria-pressed={selected === tp}
          aria-label={t(HABIT_TYPES[tp].labelKey)}
        >
          <HabitShape type={tp} filled={selected === tp} size={22} />
          <span className="tareas-type-chip-label">{t(HABIT_TYPES[tp].labelKey)}</span>
        </button>
      ))}
    </div>
  );

  // Hacer: the Tareas type of the daily task, or Eventos (no task).
  const doPicker = (selected, onPick) => (
    <div className="tareas-type-picker">
      {[...TYPE_ORDER, 'evento'].map((tp) => (
        <button
          key={tp}
          className={`tareas-type-chip ${selected === tp ? 'active' : ''}`}
          style={{ '--type-color': DO_TYPES[tp].color }}
          onClick={() => onPick(tp)}
          aria-pressed={selected === tp}
          aria-label={t(DO_TYPES[tp].labelKey)}
        >
          {tp === 'evento'
            ? <HabitShape type={tp} filled={selected === tp} size={22} />
            : <TaskShape type={tp} done={selected === tp} size={22} />}
          <span className="tareas-type-chip-label">{t(DO_TYPES[tp].labelKey)}</span>
        </button>
      ))}
    </div>
  );

  const switcher = (selected, onPick) => (
    <div className="cstats-tabs habitos-tabs" role="tablist">
      {PAGES.map((k) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={k === selected}
          className={`cstats-tab${k === selected ? ' is-active' : ''}`}
          onClick={() => onPick(k)}
        >{t(`habits.${k}`)}</button>
      ))}
    </div>
  );

  const today = localISO(new Date(now));
  const tasks = arr(profile.tasks);
  const toggleToday = (id) =>
    update((curr) => ({
      tasks: arr(curr.tasks).map((x) => (x.id === id ? { ...x, done: !x.done, missed: false } : x)),
    }));

  const renderDoCard = (hb) => {
    const task = habitTaskOn(hb, tasks, today);
    return (
      <li key={hb.id} className="habito-do" onClick={() => openDetail(hb)}>
        <button
          className="habito-do-check"
          role="checkbox"
          aria-checked={!!task?.done}
          aria-label={`${hb.name}: ${t('habits.doneToday')}`}
          disabled={!task}
          onClick={(e) => { e.stopPropagation(); toggleToday(task.id); }}
        >
          <TaskShape type={habitTaskType(hb)} done={task?.done} missed={task?.missed} size={30} />
        </button>
        <span className="habito-name">{hb.name}</span>
        <div className="habito-do-score">
          <span className="habito-do-done">{habitDaysDone(hb, tasks, today)}</span>
        </div>
      </li>
    );
  };

  const renderCard = (hb) => {
    const since = new Date(hb.since).getTime();
    const from = kindOf(hb) === 'dejar' ? streaksOf(hb, now).at(-1).from : since;
    const ended = isEnded(hb);
    const until = ended ? new Date(hb.ended).getTime() : now;
    const { days, h, m, sec } = elapsedParts(until - (Number.isNaN(from) ? until : from));
    const showTimer = hb.timer !== false && !ended;
    return (
      <li
        key={hb.id}
        className="habito-card habito-card--tap"
        onClick={() => openDetail(hb)}
      >
        <div className="habito-main">
          <div className="habito-nameline">
            <span className="habito-nameicon">
              <HabitShape type={groupOf(hb)} size={18} />
            </span>
            <span className="habito-name">{hb.name}</span>
          </div>
          {ended && <span className="habito-range">{fmtSince(hb.since)} – {fmtSince(hb.ended)}</span>}
        </div>
        <div className="habito-count">
          <span className="habito-days">{days}</span>
          <div className="habito-countside">
            <span className="habito-days-label">{days === 1 ? t('habits.day') : t('habits.days')}</span>
            {showTimer && <span className="habito-clock">{pad(h)}:{pad(m)}:{pad(sec)}</span>}
          </div>
        </div>
      </li>
    );
  };

  const dateChip = ({ value, onChange, label, min, max = today, prefix = '' }) => (
    <label
      className="peso-datechip"
      onClick={(e) => { const inp = e.currentTarget.querySelector('input'); try { inp?.showPicker?.(); } catch {} }}
    >
      <svg className="peso-datechip-ico" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4.5" width="18" height="16.5" rx="2"/>
        <path d="M3 9h18M8 2.5v4M16 2.5v4"/>
      </svg>
      <span className="peso-datechip-text">{prefix}{value === today ? t('weight.today') : fmtSince(`${value}T12:00`)}</span>
      <input
        className="peso-datechip-input"
        type="date"
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value || null)}
        aria-label={label}
      />
    </label>
  );

  // The name/mark/note/timer editor, shown inside the detail view.
  const renderEditForm = () => {
    const hb = habits.find((h) => h.id === editId);
    const ended = isEnded(hb) && editType === 'evento';
    const lastDay = ended ? localISO(new Date(hb.ended)) : today;
    return (
    <div className="cards-panel habito-edit">
      <input
        className="cards-field-input"
        value={editText}
        autoFocus
        placeholder={t(editKind === 'hacer' ? 'habits.placeholderHacer' : 'habits.placeholder')}
        onChange={(e) => setEditText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') cancelEdit(); }}
        maxLength={60}
      />
      {switcher(editKind, (k) => {
        if (k !== editKind) setEditType(k === 'hacer' ? 'tareas' : null);
      })}
      {editKind === 'hacer'
        ? doPicker(editType === 'evento' ? 'evento' : editTaskType, (tp) => {
          setEditType(tp === 'evento' ? 'evento' : 'tareas');
          if (tp !== 'evento') setEditTaskType(tp);
        })
        : markPicker(editType, setEditType)}
      <textarea
        className="cards-field-input habito-note"
        value={editNote}
        placeholder={t('habits.notePlaceholder')}
        onChange={(e) => setEditNote(e.target.value)}
        rows={5}
        maxLength={2000}
      />
      {dateChip({
        value: editSince ?? localISO(new Date(hb?.since ?? now)),
        onChange: setEditSince,
        max: lastDay,
        label: t('habits.startDate'),
        prefix: `${t('habits.since')} `,
      })}
      <div className="habito-edit-opts">
        {editType !== 'tareas' && !ended && (
          <button
            type="button"
            className={`habito-edit-opt ${editTimer ? 'on' : ''}`}
            onClick={() => setEditTimer((v) => !v)}
            aria-pressed={editTimer}
          >
            {editTimer ? t('habits.timerHide') : t('habits.timerShow')}
          </button>
        )}
        {!ended && (
          <button type="button" className="habito-edit-opt" onClick={() => reset(editId)}>
            {t('habits.reset')}
          </button>
        )}
      </div>
      <div className="cards-panel-actions">
        <button className="cards-secondary-btn" onClick={cancelEdit}>{t('cards.cancel')}</button>
        <button className="cards-primary-btn" onClick={saveEdit} disabled={!editText.trim() || editSince > lastDay}>{t('body.save')}</button>
      </div>
    </div>
    );
  };

  const renderAddForm = () => (
    <div className="cards-panel habito-add">
      <input
        className="cards-field-input"
        value={draft}
        autoFocus
        placeholder={t(adding === 'hacer' ? 'habits.placeholderHacer' : 'habits.placeholder')}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') add();
          if (e.key === 'Escape') closeAdd();
        }}
        maxLength={60}
      />
      {adding === 'hacer'
        ? doPicker(draftType === 'evento' ? 'evento' : draftTaskType, (tp) => {
          setDraftType(tp === 'evento' ? 'evento' : null);
          if (tp !== 'evento') setDraftTaskType(tp);
        })
        : markPicker(draftType, setDraftType)}
      <textarea
        className="cards-field-input habito-note"
        value={draftNote}
        placeholder={t('habits.notePlaceholder')}
        onChange={(e) => setDraftNote(e.target.value)}
        rows={5}
        maxLength={2000}
      />
      <div className="cards-panel-actions">
        <button className="cards-secondary-btn" onClick={closeAdd}>
          {t('cards.cancel')}
        </button>
        <button className="cards-primary-btn" onClick={add} disabled={!draft.trim()}>
          {t('habits.add')}
        </button>
      </div>
    </div>
  );

  // Dejar's detail: the running count, the note and the path day by day.
  // Tapping a precedente's day shows it.
  const renderPath = (hb, note) => {
    const streaks = streaksOf(hb, now);
    const { days } = streaks[streaks.length - 1];
    const slips = streaks.flatMap((s) => (s.slip ? [s.slip] : []));
    const open = slips.filter((p) => localISO(new Date(p.at)) === slipDay);
    // A one-liner reads as a motto; anything longer is plain text.
    const motto = note.length <= 140 && !note.includes('\n');
    return (
      <>
        <div className="camino-head">
          <h1 className="camino-name">{hb.name}</h1>
          <span className="camino-count">{days}</span>
          <span className="habito-days-label">{t(days === 1 ? 'habits.day' : 'habits.days')}</span>
        </div>
        {note && <p className={motto ? 'camino-motto' : 'habito-note-view'}>{note}</p>}
        <HabitPath habit={hb} today={today} slipDay={slipDay} onSlipDay={setSlipDay} />
        {open.map((p) => (
          <div key={p.id} className="racha-slip">
            <div>
              <span className="habito-precedent-date">{fmtPrecedent(p.at)}</span>
              {p.reason && <p className="habito-precedent-reason">{p.reason}</p>}
            </div>
            <button className="habito-precedent-del" onClick={() => removePrecedent(p.id)} aria-label={t('habits.delete')}>×</button>
          </div>
        ))}
        {slips.length > 0 && (
          <div className="camino-stats">
            <span>{t('habits.record')} <b>{Math.max(...streaks.map((s) => s.days))}</b></span>
            <span>{t('habits.precedents')} <b>{slips.length}</b></span>
          </div>
        )}
      </>
    );
  };

  const detail = detailId != null ? habits.find((h) => h.id === detailId) : null;
  if (detail) {
    const editing = editId === detail.id;
    const precedents = precedentsOf(detail);
    const quitting = kindOf(detail) === 'dejar';
    const note = (detail.note ?? '').trim();
    const precDay = precDate ?? today;
    // Before the start there is no line to put the dot on.
    const firstDay = quitting ? localISO(new Date(streaksOf(detail, now)[0].from)) : undefined;
    const gear = editing ? null : (
      <div className="habito-gear habito-gear--header" ref={menuId === detail.id ? menuRef : null}>
        <button
          className="cards-gear-btn cards-gear-btn--sm"
          onClick={() => setMenuId((cur) => (cur === detail.id ? null : detail.id))}
          aria-label={t('habits.title')}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3"/>
            <path d={GEAR_PATH}/>
          </svg>
        </button>
        {menuId === detail.id && (
          <div className="cards-gear-menu cards-gear-menu--right">
            <button className="cards-gear-item" onClick={() => startEdit(detail)}>{t('habits.edit')}</button>
            <button className="cards-gear-item cards-gear-item--danger" onClick={() => remove(detail.id)}>{t('habits.delete')}</button>
          </div>
        )}
      </div>
    );
    const actions = quitting && !editing ? (
      <div className="habito-actions">
        <button
          className="habito-slip-btn"
          onClick={() => { closePrecedent(); setSlipDay(null); if (precId !== detail.id) setPrecId(detail.id); }}
          aria-expanded={precId === detail.id}
          aria-label={t('habits.addPrecedent')}
          title={t('habits.addPrecedent')}
        >
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m11 6 1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13" />
            <path d="m13 18-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11" />
            <path d="M17 20v2" />
            <path d="M2 7h2" />
            <path d="M20 17h2" />
            <path d="M7 2v2" />
          </svg>
        </button>
        {gear}
      </div>
    ) : gear;
    return (
      <SubPage title={quitting && !editing ? null : detail.name} onBack={closeDetail} headerRight={actions}>
        {editing ? renderEditForm() : (
          <div className={`habito-detail${quitting ? ' habito-detail--path' : ''}`}>
            {quitting && renderPath(detail, note)}
            {!quitting && note && <p className="habito-note-view">{note}</p>}
            {precId === detail.id ? (
              <div className="cards-panel habito-precedent-form">
                <textarea
                  className="cards-field-input habito-precedent-input"
                  value={precReason}
                  placeholder={t('habits.precedentReason')}
                  aria-label={t('habits.precedentReason')}
                  onChange={(e) => setPrecReason(e.target.value)}
                  rows={2}
                  autoFocus
                  maxLength={500}
                />
                {!quitting && <WeightRuler
                  value={precPct}
                  onChange={setPrecPct}
                  min={0}
                  max={100}
                  step={5}
                  majorEvery={2}
                  tickGap={16}
                  defaultValue={0}
                  unit="%"
                  label={t('habits.precedentPct')}
                  required
                />}
                {dateChip({ value: precDay, onChange: setPrecDate, min: firstDay, label: t('habits.precedentDate') })}
                <div className="cards-panel-actions">
                  <button className="cards-secondary-btn" onClick={closePrecedent}>{t('cards.cancel')}</button>
                  <button
                    className="cards-primary-btn"
                    onClick={addPrecedent}
                    disabled={precDay > today || precDay < firstDay || !precReason.trim() || (!quitting && precPct == null)}
                  >
                    {t('body.save')}
                  </button>
                </div>
              </div>
            ) : !quitting && (
              <div className="habito-detail-btns">
                {!isEnded(detail) && (
                  <button className="habito-precedent-btn" onClick={() => { closePrecedent(); setPrecId(detail.id); }}>
                    {t('habits.addPrecedent')}
                  </button>
                )}
                {detail.type === 'evento' && (
                  <button
                    className="habito-pend-btn"
                    onClick={() => setEnded(detail.id, isEnded(detail) ? null : new Date().toISOString())}
                  >
                    {t(isEnded(detail) ? 'habits.reactivate' : 'habits.finish')}
                  </button>
                )}
              </div>
            )}
            {!quitting && precedents.length > 0 && (
              <div className="habito-precedents">
                <div className="habito-precedents-head">
                  <span>{t('habits.precedents')}</span>
                  <span className="habito-precedents-count">{precedents.length}</span>
                </div>
                <ul className="habito-precedents-list">
                  {[...precedents].reverse().map((p) => (
                    <li key={p.id} className="habito-precedent-row">
                      <span className="habito-precedent-dot" />
                      <div className="habito-precedent-body">
                        <span className="habito-precedent-date">{fmtPrecedent(p.at)}</span>
                        {p.reason && <p className="habito-precedent-reason">{p.reason}</p>}
                      </div>
                      {p.pct != null && <span className="habito-precedent-done">{p.pct} %</span>}
                      <button
                        className="habito-precedent-del"
                        onClick={() => removePrecedent(p.id)}
                        aria-label={t('habits.delete')}
                      >×</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </SubPage>
    );
  }

  if (showPending) {
    const kind = PAGES[page];
    return (
      <SubPage title={t('habits.pending')} onBack={closePending}>
        <div className="habitos">
          {!adding && (
            <div className="habitos-topbar">
              <button className="search-add-btn" onClick={() => setAdding(kind)} aria-label={t('habits.add')}>+</button>
            </div>
          )}
          {adding && renderAddForm()}
          <ul className={`habitos-list${pendDrag ? ' dragging' : ''}`} ref={pendListRef}>
            {pending.filter((p) => kindOf(p) === kind).map((p) => (
              <li key={p.id} data-node-key={p.id} className={`habito-pend${pendDrag === p.id ? ' dragging' : ''}`}>
                <div className="habito-pend-main">
                  <div className="habito-nameline">
                    <span className="habito-nameicon">
                      {isTaskHabit(p)
                        ? <TaskShape type={habitTaskType(p)} done size={18} />
                        : <HabitShape type={groupOf(p)} size={18} />}
                    </span>
                    <span className="habito-name">{p.name}</span>
                  </div>
                  {(p.note ?? '').trim() && <p className="habito-pend-note">{p.note.trim()}</p>}
                </div>
                <div className="habito-pend-actions">
                  <button className="habito-pend-start" onClick={() => startPending(p)}>{t('habits.start')}</button>
                  <button className="habito-precedent-del" onClick={() => removePending(p.id)} aria-label={t('habits.delete')}>×</button>
                </div>
                <button className="rule-card-grip habito-pend-grip" aria-label={t('reglas.reorder')} onPointerDown={(e) => startPendDrag(e, p)}>
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
                    <circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/>
                    <circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/>
                    <circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/>
                  </svg>
                </button>
              </li>
            ))}
          </ul>
          {pendGhost && (
            <div className="rule-drag-ghost" style={{ left: pendGhost.x, top: pendGhost.y }}>{pendGhost.name}</div>
          )}
        </div>
      </SubPage>
    );
  }

  const endedList = habits.filter(isEnded).sort((a, b) => (a.ended < b.ended ? 1 : -1));
  if (showEnded) {
    return (
      <SubPage title={t('habits.ended')} onBack={() => setShowEnded(false)}>
        <div className="habitos">
          <ul className="habitos-list">{endedList.map(renderCard)}</ul>
        </div>
      </SubPage>
    );
  }

  const renderPage = (kind) => {
    const doing = kind === 'hacer';
    const defs = doing ? DO_TYPES : HABIT_TYPES;
    const list = habits.filter((h) => kindOf(h) === kind && !isEnded(h));
    const groups = (doing ? [...TYPE_ORDER, 'evento'] : HABIT_TYPE_ORDER)
      .map((tp) => ({ type: tp, items: list.filter((h) => groupOf(h) === tp) }))
      .filter((g) => g.items.length);
    // Nothing but Otros: no folder heading.
    const flat = groups.length === 1 && groups[0].type === 'otros';
    const card = (h) => (isTaskHabit(h) ? renderDoCard(h) : renderCard(h));
    const queued = pending.filter((p) => kindOf(p) === kind).length;
    return (
      <div className="habitos">
        {adding === kind ? renderAddForm() : (
          <div className="habitos-topbar">
            <button className="habito-pend-btn" onClick={openPending}>
              {t('habits.pending')}
              {queued > 0 && <span className="habito-precedents-count">{queued}</span>}
            </button>
            <button className="search-add-btn" onClick={() => setAdding(kind)} aria-label={t('habits.add')}>+</button>
          </div>
        )}

        {flat ? (
          <ul className="habitos-list">{groups[0].items.map(card)}</ul>
        ) : (
          <div className="habito-folders">
            {groups.map(({ type: key, items }) => {
              const isOpen = !collapsed.has(key);
              return (
                <div className="habito-folder" key={key} style={{ '--mark-color': defs[key].color }}>
                  <button
                    className={`habito-folder-head${isOpen ? ' open' : ''}`}
                    onClick={() => toggleFolder(key)}
                    aria-expanded={isOpen}
                  >
                    <svg className={`habito-folder-chevron${isOpen ? ' open' : ''}`} viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M9 6l6 6-6 6" />
                    </svg>
                    <span className="habito-folder-name">{t(defs[key].labelKey)}</span>
                    <span className="habito-folder-count">{items.length}</span>
                  </button>
                  {isOpen && <ul className="habitos-list habito-folder-body">{items.map(card)}</ul>}
                </div>
              );
            })}
          </div>
        )}
        {doing && endedList.length > 0 && (
          <button className="habito-pend-btn habito-ended-btn" onClick={() => setShowEnded(true)}>
            {t('habits.ended')}
            <span className="habito-precedents-count">{endedList.length}</span>
          </button>
        )}
      </div>
    );
  };

  return (
    <SubPage
      title={desktop ? t('habits.title') : t(`habits.${PAGES[page]}`)}
      onBack={rootOnBack}
    >
      {desktop ? (
        <>
          {switcher(PAGES[page], (k) => setPage(PAGES.indexOf(k)))}
          {renderPage(PAGES[page])}
        </>
      ) : (
        <SwipePages
          pages={PAGES.map((k) => ({ id: k, title: t(`habits.${k}`), body: renderPage(k) }))}
          page={page}
          setPage={setPage}
        />
      )}
    </SubPage>
  );
}
