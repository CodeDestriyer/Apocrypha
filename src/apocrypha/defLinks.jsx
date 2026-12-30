import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStrings } from '../strings.jsx';

// Words in a note tied to a definición, stored in the body as {{id^text}}.
// DefContext: Map id → definición. Without a match (deleted, or a section that
// provides no definitions) the word renders as plain text.
export const DefContext = createContext(null);

// Body text as read, without the link markers — for searching.
export const stripDefLinks = (s) =>
  String(s ?? '').replace(/\{\{[\w-]+\^([\s\S]+?)\}\}/g, '$1');

const norm = (s) => String(s ?? '').trim().toLowerCase();
export const findDef = (defs, term) => defs.find((d) => norm(d.title) === norm(term)) ?? null;

function useDismiss(active, refs, close) {
  const fn = useRef(close);
  fn.current = close;
  useEffect(() => {
    if (!active) return;
    const onDown = (e) => { if (!refs.some((r) => r.current?.contains(e.target))) fn.current(); };
    const onKey = (e) => { if (e.key === 'Escape') fn.current(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
}

// Under the word, or above it when it sits low on the screen.
function popStyle(rect, width) {
  const left = Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 12));
  return rect.bottom > window.innerHeight * 0.6
    ? { left, width, bottom: window.innerHeight - rect.top + 6 }
    : { left, width, top: rect.bottom + 6 };
}

export function DefRef({ id, children }) {
  const def = useContext(DefContext)?.get(id);
  const [at, setAt] = useState(null);
  const word = useRef(null);
  const pop = useRef(null);
  useDismiss(!!at, [word, pop], () => setAt(null));
  useEffect(() => {
    if (!at) return;
    const shut = (e) => { if (!pop.current?.contains(e.target)) setAt(null); };
    window.addEventListener('scroll', shut, true);
    return () => window.removeEventListener('scroll', shut, true);
  }, [at]);
  if (!def) return children;
  const toggle = () =>
    setAt((a) => (a ? null : popStyle(word.current.getClientRects()[0], Math.min(300, window.innerWidth - 24))));
  return (
    <>
      <span
        ref={word}
        className="rule-def"
        role="button"
        tabIndex={0}
        aria-expanded={!!at}
        onClick={toggle}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } }}
      >{children}</span>
      {at && createPortal(
        <div ref={pop} className="def-pop" style={at} role="tooltip">
          <span className="def-term">{def.title}</span>
          {def.body && <span className="def-body">{def.body}</span>}
        </div>,
        document.body,
      )}
    </>
  );
}

// Asked when the selected text matches no term: write its definition, or tie it
// to an existing one. On the phone it sits at the top, clear of the keyboard.
export function DefPicker({ rect, text, defs, onPick, onCreate, onClose }) {
  const { t } = useStrings();
  const [term, setTerm] = useState(text.slice(0, 80));
  const [body, setBody] = useState('');
  const box = useRef(null);
  useDismiss(true, [box], onClose);

  const match = findDef(defs, term);
  const hits = norm(term) === norm(text) ? [] : defs.filter((d) => norm(d.title).includes(norm(term)));
  const shown = [...(hits.length ? hits : defs)].sort((a, b) => a.title.localeCompare(b.title, 'es'));
  const ready = !!match || (!!term.trim() && !!body.trim());
  const submit = () => {
    if (match) onPick(match.id);
    else if (ready) onCreate({ title: term.trim(), body: body.trim() });
  };
  const style = window.innerWidth < 640
    ? { top: 12, left: 12, right: 12 }
    : popStyle(rect, 340);

  return createPortal(
    <div
      ref={box}
      className="def-pop def-picker"
      style={style}
      role="dialog"
      aria-label={t('definiciones.new')}
      onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } }}
    >
      <input
        className="cards-field-input"
        value={term}
        maxLength={80}
        aria-label={t('definiciones.term')}
        onChange={(e) => setTerm(e.target.value)}
      />
      {match ? <span className="def-body">{match.body}</span> : (
        <textarea
          className="cards-field-input def-body-input"
          value={body}
          rows={3}
          autoFocus
          placeholder={t('definiciones.one')}
          aria-label={t('definiciones.one')}
          onChange={(e) => setBody(e.target.value)}
        />
      )}
      {shown.length > 0 && (
        <div className="def-picker-terms">
          {shown.map((d) => (
            <button key={d.id} type="button" className="nota-tag" onClick={() => onPick(d.id)}>{d.title}</button>
          ))}
        </div>
      )}
      <button type="button" className="cards-primary-btn" onClick={submit} disabled={!ready}>{t('cards.save')}</button>
    </div>,
    document.body,
  );
}
