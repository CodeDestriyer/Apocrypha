import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useProfile } from '../ProfileContext.jsx';
import { useStrings } from '../strings.jsx';
import { signOut } from '../supabase.js';
import InstallAppButton from '../InstallAppButton.jsx';
import NavTree from '../NavTree.jsx';
import { WeightGraph, latestEntry } from './weightChart.jsx';
import { typeOf, TaskShape, todayISO, taskDay, TYPE_ORDER, isRestDay, useTaskTap } from './taskTypes.jsx';

function SettingsMenu({ setEditingInfo }) {
  const { t } = useStrings();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => {
      if (ref.current && !ref.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const openInfo = () => {
    setEditingInfo(true);
    setOpen(false);
  };

  return (
    <div className="settings-menu" ref={ref}>
      <button
        className="settings-btn"
        onClick={() => setOpen((o) => !o)}
        title={t('settings.title')}
        aria-label={t('settings.title')}
      >
        ⚙
      </button>
      {open && (
        <div className="settings-dropdown">
          <button className="settings-row" onClick={openInfo}>
            <span>{t('settings.info')}</span>
            <span className="settings-row-value">›</span>
          </button>
          <InstallAppButton variant="row" />
          <div className="settings-sep" />
          <button className="settings-row settings-logout" onClick={() => signOut()}>
            <span>{t('settings.logout')}</span>
            <span className="settings-row-value">⎋</span>
          </button>
        </div>
      )}
    </div>
  );
}

// Hero stat cubes: a big "PESO" square with the live weight chart + weight,
// plus a "TAREAS" square holding the day's to-do list, on the left of the Hero
// card. Tapping Peso opens Peso; tapping Tareas opens the task list.
// Two compact stat tiles beside the name: total EUR across the Finanzas
// accounts, and every card in every deck (the Spanish vocabulary count).
// Cents are dropped — the tile is a glance, not a ledger.
function HeroMinis({ profile, t, onNavigate, mobile }) {
  const balance = (Array.isArray(profile.finances) ? profile.finances : [])
    .reduce((sum, f) => sum + (Number(f.amount) || 0), 0);
  const words = (Array.isArray(profile.decks) ? profile.decks : [])
    .reduce((sum, d) => sum + (Array.isArray(d.cards) ? d.cards.length : 0), 0);
  const latest = mobile ? latestEntry(Array.isArray(profile.weight_log) ? profile.weight_log : []) : null;
  const go = (view) => onNavigate && onNavigate(view);
  return (
    <div className="hero-minis">
      {mobile && (
        <button type="button" className="hero-mini" onClick={() => go('peso')}>
          <span className="hero-mini-label">{t('weight.title')}</span>
          <span className="hero-mini-value">{latest ? `${latest.weight} ${t('body.unit')}` : '—'}</span>
        </button>
      )}
      <button type="button" className="hero-mini" onClick={() => go('finanzas')}>
        <span className="hero-mini-label">{t('hero.balance')}</span>
        <span className="hero-mini-value">{Math.round(balance).toLocaleString('es-ES')} €</span>
      </button>
      {!mobile && (
        <button type="button" className="hero-mini" onClick={() => go('cards')}>
          <span className="hero-mini-label">{t('hero.words')}</span>
          <span className="hero-mini-value">{words}</span>
        </button>
      )}
    </div>
  );
}

function HeroCubes({ t, onNavigate, log, tasks, onToggleTask, onMissTask }) {
  const latest = latestEntry(log);
  const unit = t('body.unit');
  // The cube always reflects today's tasks; day-paging lives in the section.
  const today = todayISO();
  const list = (Array.isArray(tasks) ? tasks : []).filter((x) => taskDay(x) === today);
  const total = list.length;
  const done = list.filter((x) => x.done).length;
  // Preview follows the same type order as the section (Español → varkanis.com
  // → Cuerpo → Estudio); only very long days spill into a "+N" tail.
  const preview = [...list]
    .sort((a, b) => TYPE_ORDER.indexOf(typeOf(a)) - TYPE_ORDER.indexOf(typeOf(b)))
    .slice(0, 8);
  const extra = total - preview.length;
  const tap = useTaskTap((id) => onToggleTask?.(id), (id) => onMissTask?.(id));
  const openTareas = () => onNavigate && onNavigate('tareas');
  const openPeso = () => onNavigate && onNavigate('peso');
  return (
    <div className="hero-cubes">
      {/* A div, not a button: the chart inside pans and zooms, and carries its
          own reset button. Double-click opens the full Peso chart. */}
      <div
        className="hero-cube hero-cube--peso weight-card weight-card--link"
        role="button"
        tabIndex={0}
        aria-label={t('weight.title')}
        onDoubleClick={openPeso}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPeso(); } }}
      >
        <div className="weight-card-head">
          <span className="weight-card-title">{t('weight.title')}</span>
          {latest
            ? <span className="weight-card-current">{latest.weight} {unit}</span>
            : <span className="weight-card-tag">{t('weight.soon')}</span>}
        </div>
        <div className="weight-card-plot">
          {latest ? (
            <WeightGraph log={log} compact onOpen={openPeso} />
          ) : (
            <svg className="weight-card-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <line className="weight-card-grid" x1="0" y1="25" x2="100" y2="25" />
              <line className="weight-card-grid" x1="0" y1="50" x2="100" y2="50" />
              <line className="weight-card-grid" x1="0" y1="75" x2="100" y2="75" />
              <polyline className="weight-card-line" points="3,70 21,58 39,63 57,42 75,49 97,28" />
            </svg>
          )}
        </div>
      </div>
      {/* A plain div, not a button, so the per-task shapes can be real toggle
          buttons inside it. Clicking anywhere else on the cube opens Tareas. */}
      <div
        className="hero-cube hero-cube--tareas weight-card--link"
        role="button"
        tabIndex={0}
        aria-label={t('tareas.title')}
        onClick={openTareas}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTareas(); } }}
      >
        <div className="weight-card-head">
          <span className="weight-card-title">{t('tareas.title')}</span>
          {total > 0 && <span className="tareas-cube-count">{done}/{total}</span>}
        </div>
        <div className="tareas-cube-body">
          {total > 0 ? (
            <ul className="tareas-cube-list">
              {preview.map((task) => (
                <li key={task.id} className={`tareas-cube-item ${task.done ? 'done' : ''} ${task.missed ? 'missed' : ''}`}>
                  <button
                    type="button"
                    className="tareas-cube-shape"
                    onClick={(e) => { e.stopPropagation(); tap(task.id); }}
                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); onMissTask && onMissTask(task.id); }}
                    aria-label={task.title}
                    aria-pressed={task.done}
                  >
                    <TaskShape type={typeOf(task)} done={task.done} missed={task.missed} size={17} />
                  </button>
                  <span className="tareas-cube-text">{task.title}</span>
                </li>
              ))}
              {extra > 0 && <li className="tareas-cube-more">+{extra}</li>}
            </ul>
          ) : isRestDay(today) ? (
            <span className="tareas-cube-rest">{t('tareas.diaLibre')}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

// Phone: the header (avatar, name, tiles) stays on top; the folders are
// centred in the room left under it as if every folder were closed, so opening
// one only grows the list downward.
function useFolderCentering(mobile, editingInfo) {
  const card = useRef(null);
  const head = useRef(null);
  const nav = useRef(null);
  const [gap, setGap] = useState(16);
  useLayoutEffect(() => {
    if (!mobile) return;
    const fit = () => {
      const c = card.current, h = head.current, n = nav.current;
      if (!c || !h || !n) return;
      const cs = getComputedStyle(c);
      const bottom = c.getBoundingClientRect().top + parseFloat(cs.minHeight)
        - parseFloat(cs.paddingBottom) - parseFloat(cs.borderBottomWidth);
      const parents = n.querySelectorAll('.desktop-nav-parent');
      const rowGap = parseFloat(getComputedStyle(n.firstElementChild).rowGap) || 0;
      let closed = rowGap * (parents.length - 1);
      parents.forEach((el) => { closed += el.offsetHeight; });
      const free = bottom - h.getBoundingClientRect().bottom - closed;
      setGap(Math.max(16, Math.floor(free / 2)));
    };
    fit();
    window.addEventListener('resize', fit);
    document.fonts?.ready.then(fit);
    return () => window.removeEventListener('resize', fit);
  }, [mobile, editingInfo]);
  return { card, head, nav, gap };
}

// Phone: avatar, name, Peso/Balance tiles and the same folder tree as the
// desktop sidebar; the cubes are desktop-only.
export default function CharacterPage({ onNavigate, mobile = false }) {
  const { profile, update, googleAvatar } = useProfile();
  const { t } = useStrings();
  const [editingInfo, setEditingInfo] = useState(false);
  const center = useFolderCentering(mobile, editingInfo);

  const setName = (name) => update({ name });

  const weightLog = Array.isArray(profile.weight_log) ? profile.weight_log : [];
  const tasks = Array.isArray(profile.tasks) ? profile.tasks : [];
  const toggleTask = (id) =>
    update((curr) => {
      const list = Array.isArray(curr.tasks) ? curr.tasks : [];
      return { tasks: list.map((x) => (x.id === id ? { ...x, done: !x.done, missed: false } : x)) };
    });
  const missTask = (id) =>
    update((curr) => {
      const list = Array.isArray(curr.tasks) ? curr.tasks : [];
      return { tasks: list.map((x) => (x.id === id ? { ...x, missed: !x.missed, done: false } : x)) };
    });

  return (
    <div ref={center.card} className={`card character-card ${mobile ? 'character-card--mobile' : ''}`}>
      <SettingsMenu setEditingInfo={setEditingInfo} />
      <div className="char-layout" ref={center.head}>
        <div className="avatar avatar-big">
          {googleAvatar ? (
            <img className="avatar-img" src={googleAvatar} alt="Avatar de usuario — Varkanis" referrerPolicy="no-referrer" />
          ) : (
            <span className="avatar-fallback">{(profile.name || '?').trim().charAt(0).toUpperCase()}</span>
          )}
        </div>
        <div className="char-info">
          {editingInfo ? (
            <input
              autoFocus
              className="name-input name-input-blink"
              value={profile.name}
              onChange={(e) => setName(e.target.value)}
              maxLength={24}
            />
          ) : (
            <h1 className="name">
              <span className="name-text">{profile.name || '—'}</span>
            </h1>
          )}
        </div>
        <HeroMinis profile={profile} t={t} onNavigate={onNavigate} mobile={mobile} />
      </div>
      {editingInfo && (
        <button className="settings-done nav-done" onClick={() => setEditingInfo(false)}>
          {t('settings.done')}
        </button>
      )}

      {mobile ? (
        <div className="hero-nav" ref={center.nav} style={{ marginTop: center.gap }}>
          <NavTree view="home" setView={onNavigate} />
        </div>
      ) : (
        <HeroCubes t={t} onNavigate={onNavigate} log={weightLog} tasks={tasks} onToggleTask={toggleTask} onMissTask={missTask} />
      )}
    </div>
  );
}
