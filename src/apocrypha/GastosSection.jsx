import { useEffect, useRef, useState } from 'react';
import { useProfile } from '../ProfileContext.jsx';
import { useStrings } from '../strings.jsx';
import SubPage from './SubPage.jsx';
import { fmtEur, parseAmount, newId } from './money.js';

const GEAR_PATH = "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z";

const EMPTY_DRAFT = { name: '', amount: '' };

// profile.fixed_expenses: [{ id, name, amount, created_at }], EUR per month.
// Independent of Finanzas: nothing here touches the balance.
export default function GastosSection({ rootOnBack }) {
  const { profile, update } = useProfile();
  const { t } = useStrings();
  const items = Array.isArray(profile.fixed_expenses) ? profile.fixed_expenses : [];

  const [editing, setEditing] = useState(null); // 'new' | id | null
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [menuId, setMenuId] = useState(null);
  const menuRef = useRef(null);
  useEffect(() => {
    if (menuId == null) return;
    const onDoc = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuId(null); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [menuId]);

  const setItems = (fn) =>
    update((curr) => ({ fixed_expenses: fn(Array.isArray(curr.fixed_expenses) ? curr.fixed_expenses : []) }));

  const total = items.reduce((s, x) => s + (Number(x.amount) || 0), 0);

  const startAdd = () => { setDraft(EMPTY_DRAFT); setMenuId(null); setEditing('new'); };
  const startEdit = (x) => {
    setMenuId(null);
    setDraft({ name: x.name || '', amount: x.amount != null ? String(x.amount) : '' });
    setEditing(x.id);
  };
  const cancel = () => { setEditing(null); setDraft(EMPTY_DRAFT); };

  const canSave = draft.name.trim() && draft.amount.trim();

  const save = () => {
    if (!canSave) return;
    const name = draft.name.trim();
    const amount = parseAmount(draft.amount);
    if (editing === 'new') {
      setItems((list) => [{ id: newId(), name, amount, created_at: new Date().toISOString() }, ...list]);
    } else {
      setItems((list) => list.map((x) => (x.id === editing ? { ...x, name, amount } : x)));
    }
    cancel();
  };

  const remove = (id) => { setMenuId(null); setItems((list) => list.filter((x) => x.id !== id)); };

  const onKey = (e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') cancel(); };

  const headerRight = editing == null
    ? <button className="search-add-btn" onClick={startAdd} aria-label={t('finanzas.add')}>+</button>
    : <span className="back-spacer" />;

  return (
    <SubPage title={t('nav.gastos')} onBack={rootOnBack} headerRight={headerRight}>
      <div className="finanzas">
        <div className="finanzas-total">
          <span className="finanzas-total-label">{t('gastos.monthly')}</span>
          <span className="finanzas-total-value finanzas-total-value--neg">{fmtEur(-total)}</span>
          <span className="finanzas-total-sub">{fmtEur(-total * 12)} {t('gastos.perYear')}</span>
        </div>

        {editing != null && (
          <div className="cards-panel finanzas-form">
            <input
              className="cards-field-input"
              value={draft.name}
              autoFocus
              placeholder={t('gastos.namePlaceholder')}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              onKeyDown={onKey}
              maxLength={40}
            />
            <div className="finanzas-amountrow">
              <input
                className="cards-field-input finanzas-amount-input"
                value={draft.amount}
                inputMode="decimal"
                placeholder={t('gastos.amountPlaceholder')}
                onChange={(e) => setDraft((d) => ({ ...d, amount: e.target.value }))}
                onKeyDown={onKey}
                maxLength={16}
              />
              <span className="finanzas-cur">€</span>
            </div>
            <div className="cards-panel-actions">
              <button className="cards-secondary-btn" onClick={cancel}>{t('cards.cancel')}</button>
              <button className="cards-primary-btn" onClick={save} disabled={!canSave}>
                {editing === 'new' ? t('finanzas.add') : t('cards.save')}
              </button>
            </div>
          </div>
        )}

        <ul className="finanzas-list">
          {items.map((x) => (
            <li key={x.id} className={`finanza-card${menuId === x.id ? ' menu-open' : ''}`}>
              <span className="finanza-name">{x.name}</span>
              <span className="finanza-amount">{fmtEur(x.amount)}</span>
              <div className="finanza-gear" ref={menuId === x.id ? menuRef : null}>
                <button
                  className="cards-gear-btn cards-gear-btn--sm"
                  onClick={() => setMenuId((c) => (c === x.id ? null : x.id))}
                  aria-label={x.name}
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="3"/>
                    <path d={GEAR_PATH}/>
                  </svg>
                </button>
                {menuId === x.id && (
                  <div className="cards-gear-menu cards-gear-menu--right">
                    <button className="cards-gear-item" onClick={() => startEdit(x)}>{t('cards.editCard')}</button>
                    <button className="cards-gear-item cards-gear-item--danger" onClick={() => remove(x.id)}>{t('habits.delete')}</button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </SubPage>
  );
}
