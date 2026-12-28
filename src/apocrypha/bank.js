import { useEffect, useRef } from 'react';
import { supabase, BANK_MARKS_KEY } from '../supabase.js';
import { useProfile } from '../ProfileContext.jsx';

// Bank balances come from `bank_links` (filled by api/bank.js). A Finanzas
// account linked to bank accounts carries `bank: [key, …]` and its `amount` is
// the sum of their balances; useBankSync copies that into the profile so the
// total and the hero summary stay plain sums.

const arr = (v) => (Array.isArray(v) ? v : []);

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

// { account key: { bank, icon } }, kept on the device so the logos show at once
// instead of after the bank_links read. Cleared on sign-out (supabase.js).
let marks = null;
export function bankMarks() {
  if (!marks) {
    try { marks = JSON.parse(localStorage.getItem(BANK_MARKS_KEY)) || {}; } catch { marks = {}; }
  }
  return marks;
}

const preloaded = new Map(); // holding the Image keeps it decoded in memory
function preloadIcons() {
  for (const { icon } of Object.values(bankMarks())) {
    if (!icon || preloaded.has(icon)) continue;
    const img = new Image();
    img.src = icon;
    preloaded.set(icon, img);
  }
}

function saveMarks(links) {
  marks = Object.fromEntries(bankAccounts(links).map((a) => [a.key, { bank: a.bank, icon: bankIcon(a.bank, a.logo) }]));
  try { localStorage.setItem(BANK_MARKS_KEY, JSON.stringify(marks)); } catch {}
  preloadIcons();
}

export async function loadBankLinks() {
  const { data, error } = await supabase
    .from('bank_links')
    .select('id, aspsp_name, aspsp_country, aspsp_logo, valid_until, accounts, error, synced_at, session_id')
    .not('session_id', 'is', null)
    .order('created_at');
  if (error) return [];
  saveMarks(data);
  return data || [];
}

export async function bankAction(action, payload = {}) {
  const { data: { session } } = await supabase.auth.getSession();
  const r = await fetch('/api/bank', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
    },
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || data.error || 'bank_failed');
  return data;
}

export const bankAccounts = (links) =>
  arr(links).flatMap((l) => arr(l.accounts).map((a) => ({ ...a, bank: l.aspsp_name, logo: l.aspsp_logo || null })));

// Sum of the linked balances, or null when none of them is known (yet).
export function linkedAmount(keys, links) {
  const byKey = new Map(bankAccounts(links).map((a) => [a.key, a]));
  let sum = 0;
  let known = false;
  for (const k of arr(keys)) {
    const a = byKey.get(k);
    if (a && Number.isFinite(a.amount)) { sum += a.amount; known = true; }
  }
  return known ? Math.round(sum * 100) / 100 : null;
}

export function applyBankBalances(finances, links) {
  let changed = false;
  const next = arr(finances).map((f) => {
    if (!arr(f.bank).length) return f;
    const amount = linkedAmount(f.bank, links);
    if (amount == null || amount === Number(f.amount)) return f;
    changed = true;
    return { ...f, amount };
  });
  return changed ? next : null;
}

const MIN_GAP = 5 * 60_000;

export function useBankSync(enabled) {
  const { profile, update, stale } = useProfile();
  useEffect(() => { if (enabled) preloadIcons(); }, [enabled]);
  const ref = useRef({ profile, update });
  ref.current = { profile, update };
  const linked = enabled && !stale && arr(profile?.finances).some((f) => arr(f.bank).length);
  useEffect(() => {
    if (!linked) return;
    let last = 0;
    const run = async () => {
      if (document.visibilityState === 'hidden' || Date.now() - last < MIN_GAP) return;
      last = Date.now();
      const links = await loadBankLinks();
      if (!links.length || !applyBankBalances(ref.current.profile?.finances, links)) return;
      ref.current.update((curr) => {
        const next = applyBankBalances(curr.finances, links);
        return next ? { finances: next } : {};
      });
    };
    run();
    document.addEventListener('visibilitychange', run);
    return () => document.removeEventListener('visibilitychange', run);
  }, [linked]);
}
