import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useProfile } from '../ProfileContext.jsx';
import { useStrings } from '../strings.jsx';
import SubPage from './SubPage.jsx';
import RichEditor from './RichEditor.jsx';
import TagInput, { mergeTags, normTag } from './tags.jsx';
import { renderBody } from './richText.jsx';

const newId = () =>
  (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : String(Date.now()) + Math.random().toString(36).slice(2, 8);

const GEAR_PATH = "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z";

const noteTags = (n) => (Array.isArray(n.tags) ? n.tags : []);

// Closes a floating popup on an outside press, Escape or page scroll.
// (Not on resize: a phone keyboard opening for the popup's own input resizes.)
function usePopupDismiss(active, ref, close) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!active) return;
    const shut = () => closeRef.current();
    const onDoc = (e) => { if (!ref.current?.contains(e.target)) shut(); };
    const onKey = (e) => { if (e.key === 'Escape') shut(); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', shut, true);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', shut, true);
    };
  }, [active, ref]);
}

// Newest first; pinned notes head it unless `ignorePins` (a tag filter is on).
const byFeedOrder = (ignorePins) => (a, b) =>
  (ignorePins ? 0 : (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0))
  || String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''));

const shuffle = (arr) => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// Repasar: leafing through the notes in random order, one whole note per card
// (title and body together — nothing to recall, so nothing to flip). Swipe or
// ‹ › / arrow keys to move.
function NotaRepaso({ notes, t }) {
  const [idx, setIdx] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [animDir, setAnimDir] = useState(0);
  const touch = useRef({ x: 0, y: 0, active: false, locked: null });

  // A note deleted elsewhere can shrink the pool under the cursor.
  const i = Math.min(idx, Math.max(0, notes.length - 1));
  const nota = notes[i] ?? null;
  const canPrev = i > 0;
  const canNext = i < notes.length - 1;

  // dir +1 → next (card leaves to the left), -1 → previous.
  const go = (dir) => {
    if (animDir || (dir > 0 ? !canNext : !canPrev)) { setDragX(0); return; }
    setAnimDir(dir);
    setTimeout(() => { setIdx(i + dir); setDragX(0); setAnimDir(0); }, 180);
  };

  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea, [contenteditable="true"]')) return;
      if (e.key === 'ArrowRight') goRef.current(1);
      else if (e.key === 'ArrowLeft') goRef.current(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!nota) return null;

  const onTouchStart = (e) => {
    if (e.touches.length !== 1) return;
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, active: true, locked: null };
  };
  const onTouchMove = (e) => {
    if (!touch.current.active) return;
    const dx = e.touches[0].clientX - touch.current.x;
    const dy = e.touches[0].clientY - touch.current.y;
    if (touch.current.locked == null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      touch.current.locked = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (touch.current.locked !== 'x') return;
    // Rubber-band at the ends so it's clear there's nothing further.
    const blocked = dx < 0 ? !canNext : !canPrev;
    setDragX(blocked ? dx * 0.25 : dx);
  };
  const onTouchEnd = () => {
    if (!touch.current.active) return;
    touch.current.active = false;
    if (dragX < -60) go(1);
    else if (dragX > 60) go(-1);
    else setDragX(0);
  };

  const stageStyle = animDir !== 0
    ? { transform: `translateX(${animDir > 0 ? -110 : 110}%) rotate(${-animDir * 6}deg)`, opacity: 0, transition: 'transform 0.18s ease-out, opacity 0.18s ease-out' }
    : dragX !== 0
      ? { transform: `translateX(${dragX}px) rotate(${dragX * 0.02}deg)`, opacity: Math.max(0.3, 1 - Math.abs(dragX) / 350) }
      : { transition: 'transform 0.25s ease-out, opacity 0.25s ease-out' };

  const tags = noteTags(nota);

  return (
    <div className="cards-study nota-study">
      <div
        className="study-card-stage"
        style={stageStyle}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
      >
        <div className="study-card-inner">
          <div className={`study-card-face nota-page ${nota.body ? '' : 'nota-page--short'}`}>
            {nota.title && <h2 className="nota-page-title">{nota.title}</h2>}
            {nota.body && <div className="rule-read-body">{renderBody(nota.body)}</div>}
            {tags.length > 0 && (
              <div className="nota-study-tags">
                {tags.map((tg) => <span key={tg}>#{tg}</span>)}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="cards-nav-row">
        <button className="cards-nav-btn" onClick={() => go(-1)} disabled={!canPrev} aria-label={t('conocimiento.prev')}>‹</button>
        <span className="cards-nav-counter">{i + 1} / {notes.length}</span>
        <button className="cards-nav-btn" onClick={() => go(1)} disabled={!canNext} aria-label={t('conocimiento.next')}>›</button>
      </div>
    </div>
  );
}

function NotaCard({ nota, onOpen, onMenu, t }) {
  return (
    <div className="rule-card" data-note-id={nota.id}>
      <button
        className="rule-card-open"
        onClick={() => onOpen(nota.id)}
        onContextMenu={(e) => { e.preventDefault(); onMenu(nota.id, e.clientX, e.clientY); }}
      >
        {nota.pinned && (
          <svg className="nota-pin" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 17v5"/>
            <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>
          </svg>
        )}
        <span className="rule-card-title">{nota.title || t('conocimiento.noBody')}</span>
      </button>
    </div>
  );
}

// Conocimiento (Héroe › Conocimiento) — a tagged Zettelkasten: flat, atomic
// notes with hashtags, no folders. The feed is newest-first; tag chips filter
// it, one tag at a time. Pinned notes (right-click a card) head the feed,
// except under a tag filter. Repasar leafs through the current tag's notes
// (or all of them) in random order.
//
// Nota: { id, title, body, tags: [string], pinned?, created_at }   on profile.notes
//
// Folder-era columns (note_groups, note_layout) and the `groupId` on older
// notes are no longer read. They stay in the database untouched.
export default function ConocimientoSection({ rootOnBack }) {
  const { profile, update } = useProfile();
  const { t } = useStrings();
  const notes = profile.notes ?? [];

  const setNotes = (updater) =>
    update((curr) => ({ notes: updater(curr.notes ?? []) }));

  const addNote = (patch) =>
    setNotes((r) => [{ id: newId(), ...patch, created_at: new Date().toISOString() }, ...r]);
  const removeNote = (id) => setNotes((r) => r.filter((x) => x.id !== id));
  const updateNote = (id, patch) =>
    setNotes((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const [open, setOpen] = useState(null);          // null (list) | 'new' | noteId (editing)
  const [reading, setReading] = useState(null);    // null | noteId (isolated full-page read)
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tags, setTags] = useState([]);
  const [query, setQuery] = useState('');
  const [activeTag, setActiveTag] = useState(null);
  const [slide, setSlide] = useState(null);       // null | 'search' | 'capture' — which top-row field is out
  const [capture, setCapture] = useState('');
  const searchRef = useRef(null);
  const captureRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const menuRef = useRef(null);
  const [cardMenu, setCardMenu] = useState(null); // { id, x, y } — right-click menu on a feed card
  const [studying, setStudying] = useState(null);   // null | { tag: null | string, ids: [id] }
  const cardMenuRef = useRef(null);
  const [tagMenu, setTagMenu] = useState(null);   // { tag, draft, x, y } — right-click rename on a tag chip
  const tagMenuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [menuOpen]);
  usePopupDismiss(!!cardMenu, cardMenuRef, () => setCardMenu(null));
  usePopupDismiss(!!tagMenu, tagMenuRef, () => setTagMenu(null));

  const togglePin = (id) => {
    const n = notes.find((x) => x.id === id);
    if (n) updateNote(id, { pinned: !n.pinned });
    setCardMenu(null);
  };

  // Every tag in use, most used first.
  const tagCounts = useMemo(() => {
    const m = new Map();
    for (const n of notes) for (const tg of noteTags(n)) m.set(tg, (m.get(tg) ?? 0) + 1);
    return m;
  }, [notes]);
  const allTags = useMemo(
    () => [...tagCounts.keys()].sort((a, b) => tagCounts.get(b) - tagCounts.get(a) || a.localeCompare(b)),
    [tagCounts],
  );

  // A tag can vanish (last note carrying it deleted or retagged) — drop it from
  // the filter so the feed never sticks on an empty result.
  useEffect(() => {
    if (activeTag != null && !tagCounts.has(activeTag)) setActiveTag(null);
  }, [tagCounts, activeTag]);

  const toggleTag = (tg) => setActiveTag((a) => (a === tg ? null : tg));

  // One functional update over every note, so all of them switch together.
  // Renaming onto an existing tag merges the two (deduped per note).
  const renameTag = (from, raw) => {
    const to = normTag(String(raw).trim().replace(/^#+/, '').replace(/[\s,#]+/g, '_'));
    setTagMenu(null);
    if (!to || to === from) return;
    setNotes((r) => r.map((n) => {
      const nt = noteTags(n);
      if (!nt.includes(from)) return n;
      return { ...n, tags: [...new Set(nt.map((x) => (x === from ? to : x)))] };
    }));
    setActiveTag((a) => (a === from ? to : a));
  };
  // Closing the search drops the query, so no hidden filter lingers.
  const toggleSearch = () => {
    if (slide === 'search') { setQuery(''); setSlide(null); }
    else { setSlide('search'); searchRef.current?.focus(); }
  };

  const currentNote = (open && open !== 'new') ? (notes.find((r) => r.id === open) ?? null) : null;
  const readingNote = reading ? (notes.find((r) => r.id === reading) ?? null) : null;
  const isEditing = open === 'new' || !!currentNote;

  // A new note starts inside the current filter: written while looking at
  // #dinero, it is about #dinero.
  const baseTags = () => (activeTag != null ? [activeTag] : []);
  const openNew = (prefill = { title: '', tags: [] }) => {
    setReading(null); setMenuOpen(false);
    setTitle(prefill.title); setBody('');
    setTags(mergeTags(baseTags(), prefill.tags));
    setOpen('new');
  };

  // Quick capture: one line, #words become tags, the rest is the title.
  const parseCapture = (raw) => {
    const tags = (raw.match(/#[^\s#,]+/g) ?? []).map(normTag).filter(Boolean);
    const title = raw.replace(/#[^\s#,]+/g, ' ').replace(/\s+/g, ' ').trim();
    return { title, tags };
  };
  const closeCapture = () => { setCapture(''); setSlide(null); };
  const submitCapture = () => {
    const { title: ti, tags: tg } = parseCapture(capture);
    if (ti) addNote({ title: ti, body: '', tags: mergeTags(baseTags(), tg) });
    closeCapture();
  };
  const onPlus = () => {
    if (slide !== 'capture') { setSlide('capture'); captureRef.current?.focus(); }
    else submitCapture();
  };
  const expandCapture = () => { const pre = parseCapture(capture); closeCapture(); openNew(pre); };
  const openFull = (id) => { setMenuOpen(false); setEditingName(false); setReading(id); };
  const editNote = (r) => {
    setMenuOpen(false); setEditingName(false); setReading(null);
    setTitle(r.title ?? ''); setBody(r.body ?? ''); setTags(noteTags(r));
    setOpen(r.id);
  };
  const backToList = () => { setOpen(null); setReading(null); setMenuOpen(false); setEditingName(false); };
  const repasoPool = activeTag == null ? notes : notes.filter((n) => noteTags(n).includes(activeTag));
  // Order is shuffled once at start and frozen, so edits don't reshuffle it;
  // notes deleted mid-session drop out.
  const startRepaso = () =>
    setStudying({ tag: activeTag, ids: shuffle(repasoPool.map((n) => n.id)) });
  const studyNotes = useMemo(
    () => (studying ? studying.ids.map((id) => notes.find((n) => n.id === id)).filter(Boolean) : []),
    [studying, notes],
  );
  useEffect(() => { if (studying && studyNotes.length === 0) setStudying(null); }, [studying, studyNotes.length]);
  const showTag = (tg) => { setQuery(''); setActiveTag(tg); backToList(); };

  const commitRename = () => {
    if (!readingNote) return;
    updateNote(readingNote.id, { title: nameDraft.trim() || readingNote.title });
    setEditingName(false);
  };

  const saveNew = () => {
    const ti = title.trim(); const bo = body.trim();
    if (!ti && !bo) { backToList(); return; }
    addNote({ title: ti, body: bo, tags });
    backToList();
  };
  const saveEdit = () => {
    const ti = title.trim(); const bo = body.trim();
    if (!ti && !bo) return;
    updateNote(currentNote.id, { title: ti, body: bo, tags });
    backToList();
  };

  // ── Header (title / back / gear) ─────────────────────────────
  let pageTitle, onBack, headerRight = null;
  if (studying) {
    const tg = studying.tag;
    pageTitle = (
      <span className="sub-title-deck rule-title-plain">
        {t('conocimiento.title')}
        {tg != null && <span className="sub-title-tag"> · {tg}</span>}
      </span>
    );
    onBack = () => setStudying(null);
  } else if (open === 'new') {
    pageTitle = t('conocimiento.new');
    onBack = backToList;
  } else if (currentNote) {
    pageTitle = <span className="sub-title-deck rule-title-plain">{currentNote.title || t('conocimiento.title')}</span>;
    onBack = backToList;
  } else if (readingNote) {
    onBack = backToList;
    pageTitle = editingName ? (
      <input
        className="sub-title-input"
        value={nameDraft}
        autoFocus
        placeholder={t('conocimiento.titlePlaceholder')}
        maxLength={80}
        onChange={(e) => setNameDraft(e.target.value)}
        onBlur={commitRename}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commitRename();
          if (e.key === 'Escape') setEditingName(false);
        }}
      />
    ) : (
      <span className="sub-title-deck rule-title-plain">{readingNote.title || t('conocimiento.title')}</span>
    );
    headerRight = (
      <div className="cards-gear" ref={menuRef}>
        <button className="cards-gear-btn" onClick={() => setMenuOpen((o) => !o)} aria-label={t('cards.cardSettings')}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3"/>
            <path d={GEAR_PATH}/>
          </svg>
        </button>
        {menuOpen && (
          <div className="cards-gear-menu cards-gear-menu--right">
            <button className="cards-gear-item" onClick={() => editNote(readingNote)}>{t('cards.editCard')}</button>
            <button className="cards-gear-item" onClick={() => { setMenuOpen(false); setNameDraft(readingNote.title ?? ''); setEditingName(true); }}>{t('cards.renameDeck')}</button>
            <button className="cards-gear-item cards-gear-item--danger" onClick={() => { setMenuOpen(false); removeNote(readingNote.id); backToList(); }}>{t('cards.deleteCard')}</button>
          </div>
        )}
      </div>
    );
  } else {
    pageTitle = t('conocimiento.title');
    onBack = rootOnBack;
  }

  // ── Body ─────────────────────────────────────────────────────
  let content;
  if (studying) {
    content = studyNotes.length > 0 && <NotaRepaso notes={studyNotes} t={t} />;
  } else if (isEditing) {
    const submit = open === 'new' ? saveNew : saveEdit;
    content = (
      <div className="cards-panel">
        <label className="cards-field-label">{t('conocimiento.titleLabel')}</label>
        <input
          className="cards-field-input"
          value={title}
          autoFocus
          placeholder={t('conocimiento.titlePlaceholder')}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={80}
        />
        <label className="cards-field-label">{t('conocimiento.tagsLabel')}</label>
        <TagInput
          tags={tags}
          onChange={setTags}
          suggestions={allTags}
          placeholder={t('conocimiento.tagsPlaceholder')}
          t={t}
        />
        <label className="cards-field-label">{t('conocimiento.bodyLabel')}</label>
        <RichEditor
          editKey={open === 'new' ? 'new' : currentNote.id}
          initialValue={body}
          onChange={setBody}
          onSubmit={submit}
          placeholder={t('conocimiento.bodyPlaceholder')}
        />
        <div className="cards-panel-actions">
          <button className="cards-secondary-btn" onClick={backToList}>{t('cards.cancel')}</button>
          <button className="cards-primary-btn" onClick={submit} disabled={!title.trim() && !body.trim()}>
            {t('cards.save')}
          </button>
        </div>
      </div>
    );
  } else if (readingNote) {
    const rTags = noteTags(readingNote);
    content = (
      <div className="rule-read">
        {rTags.length > 0 && (
          <div className="nota-read-tags">
            {rTags.map((tg) => (
              <button key={tg} className="nota-tag" onClick={() => showTag(tg)}>#{tg}</button>
            ))}
          </div>
        )}
        {readingNote.body && <div className="rule-read-body">{renderBody(readingNote.body)}</div>}
      </div>
    );
  } else {
    const q = query.trim().toLowerCase().replace(/^#/, '');
    const feed = notes
      .filter((n) => {
        const nt = noteTags(n);
        if (activeTag != null && !nt.includes(activeTag)) return false;
        return !q
          || (n.title ?? '').toLowerCase().includes(q)
          || (n.body ?? '').toLowerCase().includes(q)
          || nt.some((tg) => tg.includes(q));
      })
      .sort(byFeedOrder(activeTag != null));
    const filtering = !!q || activeTag != null;
    const menuNote = cardMenu ? notes.find((n) => n.id === cardMenu.id) : null;

    content = (
      <>
        <div className="cards-global-study">
          <div className={`cards-study-row nota-top-row ${slide ? 'sliding' : ''}`}>
            {notes.length > 0 && (
              <div className={`nota-slide ${slide === 'search' ? 'is-open' : ''}`}>
                <button className="nota-side-btn" onClick={toggleSearch} aria-label={t('conocimiento.searchPlaceholder')}>
                  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="7"/>
                    <path d="m20 20-3.5-3.5"/>
                  </svg>
                </button>
                <input
                  ref={searchRef}
                  className="nota-slide-input"
                  placeholder={t('conocimiento.searchPlaceholder')}
                  value={query}
                  tabIndex={slide === 'search' ? 0 : -1}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') toggleSearch(); }}
                />
                {query && (
                  <button className="nota-slide-aux" onClick={() => { setQuery(''); searchRef.current?.focus(); }} aria-label={t('cards.close')}>×</button>
                )}
              </div>
            )}
            {repasoPool.length > 0 && (
              <button className="cards-study-btn nota-repasar-btn" onClick={startRepaso} tabIndex={slide ? -1 : 0}>
                {t('conocimiento.review')}
              </button>
            )}
            <div className={`nota-slide nota-slide--end ${slide === 'capture' ? 'is-open' : ''}`}>
              {slide === 'capture' && (
                <button className="nota-slide-aux" onClick={expandCapture} aria-label={t('conocimiento.expand')} title={t('conocimiento.expand')}>
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>
                  </svg>
                </button>
              )}
              <input
                ref={captureRef}
                className="nota-slide-input"
                placeholder={t('conocimiento.capturePlaceholder')}
                value={capture}
                tabIndex={slide === 'capture' ? 0 : -1}
                onChange={(e) => setCapture(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); submitCapture(); }
                  if (e.key === 'Escape') closeCapture();
                }}
              />
              <button className="nota-side-btn" onClick={onPlus} aria-label={t('conocimiento.new')}>+</button>
            </div>
          </div>
        </div>

        {allTags.length > 0 && (
          <div className="cards-tag-study cards-tag-filter">
            <div className="cards-tag-study-chips">
              {allTags.map((tg) => (
                <button
                  key={tg}
                  className={`cards-tag-study-chip ${activeTag === tg ? 'active' : ''}`}
                  onClick={() => toggleTag(tg)}
                  onContextMenu={(e) => { e.preventDefault(); setTagMenu({ tag: tg, draft: tg, x: e.clientX, y: e.clientY }); }}
                >
                  {tg}<span className="cards-tag-study-count">{tagCounts.get(tg)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {feed.length === 0 && filtering ? (
          <div className="cards-search-empty">{t('cards.searchEmpty')}</div>
        ) : feed.length > 0 && (
          <div className="rules-list">
            {feed.map((n) => (
              <NotaCard key={n.id} nota={n} onOpen={openFull} onMenu={(id, x, y) => setCardMenu({ id, x, y })} t={t} />
            ))}
          </div>
        )}

        {menuNote && createPortal(
          <div
            ref={cardMenuRef}
            className="cards-gear-menu nota-ctx-menu"
            style={{ left: Math.min(cardMenu.x, window.innerWidth - 170), top: Math.min(cardMenu.y, window.innerHeight - 60) }}
          >
            <button className="cards-gear-item" onClick={() => togglePin(menuNote.id)}>
              {t(menuNote.pinned ? 'conocimiento.unpin' : 'conocimiento.pin')}
            </button>
          </div>,
          document.body,
        )}

        {tagMenu && createPortal(
          <div
            ref={tagMenuRef}
            className="cards-gear-menu nota-ctx-menu nota-tag-rename"
            style={{ left: Math.max(8, Math.min(tagMenu.x, window.innerWidth - 228)), top: Math.min(tagMenu.y, window.innerHeight - 60) }}
          >
            <input
              className="nota-tag-rename-input"
              value={tagMenu.draft}
              autoFocus
              onFocus={(e) => e.target.select()}
              maxLength={24}
              aria-label={t('conocimiento.renameTag')}
              onChange={(e) => setTagMenu((m) => ({ ...m, draft: e.target.value }))}
              onKeyDown={(e) => { if (e.key === 'Enter') renameTag(tagMenu.tag, tagMenu.draft); }}
            />
          </div>,
          document.body,
        )}
      </>
    );
  }

  return (
    <SubPage title={pageTitle} onBack={onBack} headerRight={headerRight}>
      <div className="conocimiento">{content}</div>
    </SubPage>
  );
}
