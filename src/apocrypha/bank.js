import { useEffect, useRef } from 'react';
import { supabase } from '../supabase.js';
import { useProfile } from '../ProfileContext.jsx';

// Bank balances come from `bank_links` (filled by api/bank.js). A Finanzas
// account linked to bank accounts carries `bank: [key, …]` and its `amount` is
// the sum of their balances; useBankSync copies that into the profile so the
// total and the hero summary stay plain sums.

const arr = (v) => (Array.isArray(v) ? v : []);

export async function loadBankLinks() {
  const { data, error } = await supabase
    .from('bank_links')
    .select('id, aspsp_name, aspsp_country, aspsp_logo, valid_until, accounts, error, synced_at, session_id')
    .not('session_id', 'is', null)
    .order('created_at');
  if (error) return [];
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
