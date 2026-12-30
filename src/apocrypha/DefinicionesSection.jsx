import { useState } from 'react';
import { useProfile } from '../ProfileContext.jsx';
import { useStrings } from '../strings.jsx';
import SubPage from './SubPage.jsx';
import { readDraft, useAutosavedItem } from '../drafts.js';

const BLANK = { title: '', body: '' };
const DRAFT_KEY = 'lr:defDraft';

export const isDef = (n) => n.kind === 'def';
export const hasDefDraft = (user) => readDraft(DRAFT_KEY)?.user === user;

// Conocimiento › Definiciones — a glossary: terms A–Z, each with its short
// explanation. Tap one to edit it.
//
// Definición: { id, kind: 'def', title: term, body, created_at }   on profile.notes
export default function DefinicionesSection({ onBack }) {
  const { profile, update } = useProfile();
  const { t } = useStrings();
  const defs = (profile.notes ?? []).filter(isDef);

  const setNotes = (updater) =>
    update((curr) => ({ notes: updater(curr.notes ?? []) }));
  const remove = (id) => setNotes((r) => r.filter((x) => x.id !== id));
  const upsert = (d) =>
    setNotes((r) => (r.some((x) => x.id === d.id)
      ? r.map((x) => (x.id === d.id ? { ...x, ...d } : x))
      : [{ ...d, kind: 'def' }, ...r]));

  const draft = useAutosavedItem({
    storageKey: DRAFT_KEY, user: profile.id, items: defs, blank: BLANK, upsert, remove,
  });
  const { title, body } = draft.form;
  const [open, setOpen] = useState(() => (draft.restored ? (draft.restored.orig ? draft.restored.id : 'new') : null)); // null (list) | 'new' | id
  const [query, setQuery] = useState('');

  const start = (d) => { draft.begin(d); setOpen(d?.id ?? 'new'); };
  const finish = () => { draft.finish(); setOpen(null); };
  const cancel = () => { draft.cancel(); setOpen(null); };
  const drop = () => { draft.finish(); remove(open); setOpen(null); };

  if (open) {
    return (
      <SubPage title={t(open === 'new' ? 'definiciones.new' : 'definiciones.one')} onBack={finish}>
        <div className="cards-panel">
          <label className="cards-field-label" htmlFor="def-term">{t('definiciones.term')}</label>
          <input
            id="def-term"
            className="cards-field-input"
            value={title}
            autoFocus={open === 'new'}
            maxLength={80}
            onChange={(e) => draft.edit({ title: e.target.value })}
          />
          <label className="cards-field-label" htmlFor="def-body">{t('definiciones.one')}</label>
          <textarea
            id="def-body"
            className="cards-field-input def-body-input"
            value={body}
            rows={4}
            onChange={(e) => draft.edit({ body: e.target.value })}
          />
          <div className="cards-panel-actions">
            {open === 'new'
              ? <button className="cards-secondary-btn" onClick={cancel}>{t('cards.cancel')}</button>
              : <button className="cards-secondary-btn" onClick={drop}>{t('cards.deleteCard')}</button>}
            <button className="cards-primary-btn" onClick={finish} disabled={!title.trim() && !body.trim()}>
              {t('cards.save')}
            </button>
          </div>
        </div>
      </SubPage>
    );
  }

  const q = query.trim().toLowerCase();
  const list = defs
    .filter((d) => !q || `${d.title}\n${d.body}`.toLowerCase().includes(q))
    .sort((a, b) => (a.title ?? '').localeCompare(b.title ?? '', 'es', { sensitivity: 'base', numeric: true }));

  return (
    <SubPage title={t('definiciones.title')} onBack={onBack}>
      <div className="def-top-row">
        <input
          className="def-search"
          placeholder={t('conocimiento.searchPlaceholder')}
          aria-label={t('conocimiento.searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="nota-side-btn" onClick={() => start(null)} aria-label={t('definiciones.new')}>+</button>
      </div>
      {list.length === 0 && q && <div className="cards-search-empty">{t('cards.searchEmpty')}</div>}
      {list.length > 0 && (
        <div className="rules-list">
          {list.map((d) => (
            <div key={d.id} className="rule-card">
              <button className="rule-card-open def-card" onClick={() => start(d)}>
                <span className="def-term">{d.title || t('conocimiento.noBody')}</span>
                {d.body && <span className="def-body">{d.body}</span>}
              </button>
            </div>
          ))}
        </div>
      )}
    </SubPage>
  );
}
