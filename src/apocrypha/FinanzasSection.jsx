import { useEffect, useRef, useState } from 'react';
import { useProfile } from '../ProfileContext.jsx';
import { useStrings } from '../strings.jsx';
import SubPage from './SubPage.jsx';
import { isAdmin } from '../varkanis/admin.js';
import { fmtEur, parseAmount, newId } from './money.js';
import SwipePages from './SwipePages.jsx';
import useGastos from './useGastos.jsx';
import { loadBankLinks, bankAction, bankAccounts, linkedAmount, applyBankBalances } from './bank.js';

const GEAR_PATH = "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z";

const EMPTY_DRAFT = { name: '', amount: '', bank: [] };

const fmtMoney = (n, cur) => {
  if (!cur || cur === 'EUR') return fmtEur(n);
  try {
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency: cur }).format(Number(n) || 0);
  } catch { return `${n} ${cur}`; }
};

const fmtDay = (iso) => {
  try { return new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }); }
  catch { return ''; }
};

const RENEW_SOON_MS = 14 * 24 * 3600 * 1000;

// Bank's own site icon for the usual banks; Enable Banking's logo otherwise.
const BANK_SITES = {
  revolut: 'revolut.com', bbva: 'bbva.es', santander: 'bancosantander.es', caixabank: 'caixabank.es',
  sabadell: 'bancsabadell.com', bankinter: 'bankinter.com', ing: 'ing.es', n26: 'n26.com',
  openbank: 'openbank.es', unicaja: 'unicajabanco.es', abanca: 'abanca.com', kutxabank: 'kutxabank.es',
  wise: 'wise.com', 'imaginbank': 'imagin.com',
};
const bankIcon = (bank, logo) => {
  const key = (bank || '').toLowerCase().split(/[\s(]/)[0];
  const site = BANK_SITES[key];
  return site ? `https://www.google.com/s2/favicons?domain=${site}&sz=64` : logo;
};

// Logos of the banks an account's balance comes from; ⟳ until a logo is known.
function BankMarks({ keys, accounts }) {
  const [broken, setBroken] = useState({});
  const banks = new Map();
  for (const a of accounts) if (keys.includes(a.key)) banks.set(a.bank, bankIcon(a.bank, a.logo));
  if (!banks.size) return <span className="finanza-linked" aria-hidden="true">⟳</span>;
  return [...banks].map(([bank, logo]) => (logo && !broken[bank]
    ? <img key={bank} className="finanza-bank-logo" src={logo} alt={bank} title={bank}
        onError={() => setBroken((b) => ({ ...b, [bank]: true }))} />
    : <span key={bank} className="finanza-linked" title={bank} aria-hidden="true">⟳</span>));
}

// profile.finances: { id, name, amount, bank?, created_at }. Each entry is an
// account the user names freely (Efectivo, Revolut, N26…) holding a current EUR
// amount. `bank` lists bank-account keys whose balances make up the amount
// (see bank.js); the bank block is admin-only (Enable Banking restricted app).
function useCuentas(active) {
  const { profile, update } = useProfile();
  const { t } = useStrings();
  const finances = Array.isArray(profile.finances) ? profile.finances : [];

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

  const [admin, setAdmin] = useState(false);
  const [links, setLinks] = useState([]);
  const [aspsps, setAspsps] = useState(null); // null = picker closed
  const [bankPick, setBankPick] = useState('');
  const [busy, setBusy] = useState(false);
  const [bankErr, setBankErr] = useState('');
  const [bankOpen, setBankOpen] = useState(false);
  const bankRef = useRef(null);
  useEffect(() => {
    if (!bankOpen) return;
    const onDoc = (e) => { if (bankRef.current && !bankRef.current.contains(e.target)) setBankOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [bankOpen]);

  useEffect(() => { if (!active) { setMenuId(null); setBankOpen(false); } }, [active]);

  const refreshLinks = async () => {
    const l = await loadBankLinks();
    setLinks(l);
    if (applyBankBalances(profile.finances, l)) {
      update((curr) => {
        const next = applyBankBalances(curr.finances, l);
        return next ? { finances: next } : {};
      });
    }
  };

  useEffect(() => {
    isAdmin().then(setAdmin);
    refreshLinks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const accounts = bankAccounts(links);

  const runBank = async (fn) => {
    setBusy(true);
    setBankErr('');
    try { await fn(); } catch (e) { setBankErr(e.message || 'error'); }
    setBusy(false);
  };

  const openPicker = () => runBank(async () => {
    const { aspsps: list } = await bankAction('aspsps', { country: 'ES' });
    setAspsps(list || []);
    setBankPick((list || []).find((n) => /revolut/i.test(n)) || (list || [])[0] || '');
  });

  const connect = (name, country = 'ES') => runBank(async () => {
    const { url } = await bankAction('start', { name, country });
    window.location.href = url;
  });

  const syncNow = () => runBank(async () => { await bankAction('sync'); await refreshLinks(); });

  const setFinances = (updater) =>
    update((curr) => ({ finances: updater(Array.isArray(curr.finances) ? curr.finances : []) }));

  const total = finances.reduce((s, f) => s + (Number(f.amount) || 0), 0);

  const startAdd = () => { setDraft(EMPTY_DRAFT); setMenuId(null); setEditing('new'); };
  const startEdit = (f) => {
    setMenuId(null);
    setDraft({ name: f.name || '', amount: f.amount != null ? String(f.amount) : '', bank: Array.isArray(f.bank) ? f.bank : [] });
    setEditing(f.id);
  };
  const cancel = () => { setEditing(null); setDraft(EMPTY_DRAFT); };

  const canSave = draft.name.trim();

  const save = () => {
    if (!canSave) return;
    const name = draft.name.trim();
    const bank = draft.bank.length ? draft.bank : undefined;
    const amount = (bank && linkedAmount(bank, links)) ?? parseAmount(draft.amount);
    if (editing === 'new') {
      setFinances((list) => [{ id: newId(), name, amount, ...(bank ? { bank } : {}), created_at: new Date().toISOString() }, ...list]);
    } else {
      setFinances((list) => list.map((x) => {
        if (x.id !== editing) return x;
        const { bank: _old, ...rest } = x;
        return { ...rest, name, amount, ...(bank ? { bank } : {}) };
      }));
    }
    cancel();
  };

  const remove = (id) => { setMenuId(null); setFinances((list) => list.filter((x) => x.id !== id)); };

  const needsRenew = links.some((l) => {
    const until = l.valid_until ? new Date(l.valid_until).getTime() : 0;
    return l.error === 'expired' || until - Date.now() < RENEW_SOON_MS || !(l.accounts || []).length;
  });

  const actions = (
    <>
      {admin && (
        <div className="cards-gear" ref={bankRef}>
          <button className="cards-gear-btn finanzas-bank-gear" onClick={() => setBankOpen((o) => !o)} aria-label="Bancos">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3"/>
              <path d={GEAR_PATH}/>
            </svg>
            {needsRenew && <span className="finanzas-bank-dot" aria-hidden="true" />}
          </button>
          {bankOpen && (
            <div className="cards-gear-menu cards-gear-menu--right finanzas-bank-menu">
              <div className="finanzas-banks">
                {links.map((l) => {
                  const until = l.valid_until ? new Date(l.valid_until).getTime() : 0;
                  const expired = until <= Date.now() || l.error === 'expired';
                  const soon = !expired && until - Date.now() < RENEW_SOON_MS;
                  const empty = !expired && !(l.accounts || []).length;
                  return (
                    <div key={l.id} className="finanzas-bank">
                      <span className="finanzas-bank-name">{l.aspsp_name}</span>
                      <span className={`finanzas-bank-meta${expired || soon || empty ? ' is-warn' : ''}`} title={l.error || undefined}>
                        {expired ? 'Caducado' : empty ? 'Sin cuentas' : `hasta ${fmtDay(l.valid_until)}`}
                      </span>
                      {(expired || soon) && (
                        <button className="cards-secondary-btn finanzas-bank-btn" disabled={busy} onClick={() => connect(l.aspsp_name, l.aspsp_country)}>Renovar</button>
                      )}
                    </div>
                  );
                })}

                {aspsps ? (
                  <div className="finanzas-bank-pick">
                    <select className="cards-field-input" value={bankPick} onChange={(e) => setBankPick(e.target.value)}>
                      {aspsps.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                    <div className="cards-panel-actions">
                      <button className="cards-secondary-btn" onClick={() => setAspsps(null)}>{t('cards.cancel')}</button>
                      <button className="cards-primary-btn" disabled={!bankPick || busy} onClick={() => connect(bankPick)}>Conectar</button>
                    </div>
                  </div>
                ) : (
                  <div className="finanzas-bank-actions">
                    <button className="cards-secondary-btn" disabled={busy} onClick={openPicker}>Conectar banco</button>
                    {links.length > 0 && (
                      <button className="cards-secondary-btn" disabled={busy} onClick={syncNow}>Actualizar</button>
                    )}
                  </div>
                )}
                {bankErr && <div className="finanzas-bank-err">{bankErr}</div>}
              </div>
            </div>
          )}
        </div>
      )}
      {editing == null && (
        <button className="search-add-btn" onClick={startAdd} aria-label={t('finanzas.add')}>+</button>
      )}
    </>
  );

  const body = (
    <div className="finanzas">
      <div className="finanzas-total">
        <span className="finanzas-total-label">{t('finanzas.total')}</span>
        <span className="finanzas-total-value">{fmtEur(total)}</span>
      </div>

      {editing != null && (
        <div className="cards-panel finanzas-form">
          <input
            className="cards-field-input"
            value={draft.name}
            autoFocus
            placeholder={t('finanzas.namePlaceholder')}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            maxLength={40}
          />
          {draft.bank.length > 0 ? (
            <div className="finanzas-linked-amount">{fmtEur(linkedAmount(draft.bank, links) ?? parseAmount(draft.amount))}</div>
          ) : (
          <div className="finanzas-amountrow">
            <input
              className="cards-field-input finanzas-amount-input"
              value={draft.amount}
              inputMode="decimal"
              placeholder={t('finanzas.amountPlaceholder')}
              onChange={(e) => setDraft((d) => ({ ...d, amount: e.target.value }))}
              onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') cancel(); }}
              maxLength={16}
            />
            <span className="finanzas-cur">€</span>
          </div>
          )}
          {accounts.length > 0 && (
            <div className="finanzas-banklist">
              {accounts.map((a) => (
                <label key={a.key} className="finanzas-bankopt">
                  <input
                    type="checkbox"
                    checked={draft.bank.includes(a.key)}
                    onChange={(e) => setDraft((d) => ({
                      ...d,
                      bank: e.target.checked ? [...d.bank, a.key] : d.bank.filter((k) => k !== a.key),
                    }))}
                  />
                  <span className="finanzas-bankopt-name">{a.bank} · {a.iban ? `···${a.iban.slice(-4)}` : a.name}</span>
                  <span className="finanzas-bankopt-amount">{a.amount != null ? fmtMoney(a.amount, a.currency) : '—'}</span>
                </label>
              ))}
            </div>
          )}
          <div className="cards-panel-actions">
            <button className="cards-secondary-btn" onClick={cancel}>{t('cards.cancel')}</button>
            <button className="cards-primary-btn" onClick={save} disabled={!canSave}>
              {editing === 'new' ? t('finanzas.add') : t('cards.save')}
            </button>
          </div>
        </div>
      )}

      <ul className="finanzas-list">
        {finances.map((f) => (
          <li key={f.id} className={`finanza-card${menuId === f.id ? ' menu-open' : ''}`}>
            <span className="finanza-name">
              {f.name}
              {Array.isArray(f.bank) && f.bank.length > 0 && <BankMarks keys={f.bank} accounts={accounts} />}
            </span>
            <span className="finanza-amount">{fmtEur(f.amount)}</span>
            <div className="finanza-gear" ref={menuId === f.id ? menuRef : null}>
              <button
                className="cards-gear-btn cards-gear-btn--sm"
                onClick={() => setMenuId((c) => (c === f.id ? null : f.id))}
                aria-label={f.name}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="3"/>
                  <path d={GEAR_PATH}/>
                </svg>
              </button>
              {menuId === f.id && (
                <div className="cards-gear-menu cards-gear-menu--right">
                  <button className="cards-gear-item" onClick={() => startEdit(f)}>{t('cards.editCard')}</button>
                  <button className="cards-gear-item cards-gear-item--danger" onClick={() => remove(f.id)}>{t('habits.delete')}</button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );

  return { actions, body };
}

// Two pages: accounts and fixed monthly expenses. Phone swipes between them,
// desktop has tabs. Each hook owns its page's state, so a half-filled form
// survives a trip to the other page.
export default function FinanzasSection({ rootOnBack, desktop = false }) {
  const { t } = useStrings();
  const [page, setPage] = useState(0);
  const pages = [
    { id: 'cuentas', title: t('nav.finanzas'), tab: t('finanzas.accounts'), ...useCuentas(page === 0) },
    { id: 'gastos', title: t('nav.gastos'), tab: t('nav.gastos'), ...useGastos(page === 1) },
  ];
  const cur = pages[page];

  return (
    <SubPage
      title={desktop ? t('nav.finanzas') : cur.title}
      onBack={rootOnBack}
      headerRight={<div className="finanzas-head">{cur.actions}</div>}
    >
      {desktop ? (
        <>
          <div className="cstats-tabs finanzas-tabs" role="tablist">
            {pages.map((p, i) => (
              <button
                key={p.id}
                role="tab"
                aria-selected={i === page}
                className={`cstats-tab${i === page ? ' is-active' : ''}`}
                onClick={() => setPage(i)}
              >{p.tab}</button>
            ))}
          </div>
          {cur.body}
        </>
      ) : (
        <SwipePages pages={pages} page={page} setPage={setPage} />
      )}
    </SubPage>
  );
}
