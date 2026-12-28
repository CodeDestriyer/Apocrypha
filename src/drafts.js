import { useEffect, useRef, useState } from 'react';

// Unsaved input, mirrored to localStorage on every change: the async save fired
// while a tab closes can be killed, this write can't.

export function readDraft(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
export function writeDraft(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode / quota */ }
}
export function clearDraft(key) {
  try { localStorage.removeItem(key); } catch { /* ignore */ }
}

// useState that survives the tab. Back at `initial`, or when `keep` says there
// is nothing worth keeping, the key is dropped.
export function useStoredState(key, initial, keep = () => true) {
  const [value, setValue] = useState(() => readDraft(key) ?? initial);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (value === initial || !keep(value)) clearDraft(key);
    else writeDraft(key, value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return [value, setValue];
}

// Editing session over one item of a profile list: the item exists from the
// first character typed, every change is saved, and a session cut short is
// handed back as `restored`.
//   blank   { field: emptyValue } — the edited fields (module-level constant)
//   upsert  (item) => void, remove (id) => void
// Stored: { user, id, ...fields, created_at, at, orig: null (new) | { ...fields } }
export function useAutosavedItem({ storageKey, user, items, blank, upsert, remove }) {
  const pick = (src) => Object.fromEntries(Object.keys(blank).map((k) => [k, src?.[k] ?? blank[k]]));
  const trimmed = (d) => Object.fromEntries(
    Object.entries(pick(d)).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]),
  );
  const hasText = (d) => Object.values(trimmed(d)).some((v) => typeof v === 'string' && v);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  const [restored] = useState(() => {
    const d = readDraft(storageKey);
    if (!d?.id || d.user !== user) return null;
    const live = items.find((x) => x.id === d.id);
    return live?.edited_at > d.at ? { ...d, ...pick(live), at: live.edited_at } : { ...d, ...pick(d) };
  });
  const ref = useRef(restored);
  const [form, setForm] = useState(() => pick(restored));
  const [rev, setRev] = useState(0); // bumped when `form` is replaced from outside

  const persist = (d) => {
    if (hasText(d)) upsert({ id: d.id, ...trimmed(d), created_at: d.created_at, edited_at: d.at });
  };

  useEffect(() => {
    if (!restored) return;
    const live = items.find((x) => x.id === restored.id);
    if (!live || (live.edited_at ?? '') < restored.at) persist(restored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A newer version of the open item arrived from another device.
  const live = ref.current ? items.find((x) => x.id === ref.current.id) : null;
  useEffect(() => {
    const d = ref.current;
    if (!d || !live || !(live.edited_at > d.at)) return;
    ref.current = { ...d, ...pick(live), at: live.edited_at };
    setForm(pick(live));
    setRev((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live?.edited_at]);

  const begin = (item, defaults) => {
    const fields = pick(item ?? defaults);
    ref.current = {
      user,
      id: item?.id ?? crypto.randomUUID(),
      ...fields,
      created_at: item?.created_at ?? new Date().toISOString(),
      at: item?.edited_at ?? '',
      orig: item ? fields : null,
    };
    setForm(fields);
  };
  const edit = (patch) => {
    setForm((f) => ({ ...f, ...patch }));
    const d = ref.current;
    // The rich editor also reports changes that leave the text as it was.
    if (!d || Object.keys(patch).every((k) => same(patch[k], d[k]))) return;
    ref.current = { ...d, ...patch, at: new Date().toISOString() };
    writeDraft(storageKey, ref.current);
    persist(ref.current);
  };
  const end = () => { ref.current = null; clearDraft(storageKey); };
  const cancel = () => {
    const d = ref.current;
    if (d && items.some((x) => x.id === d.id)) {
      if (!d.orig) remove(d.id);
      else if (!same(pick(d), d.orig)) upsert({ id: d.id, ...d.orig, edited_at: new Date().toISOString() });
    }
    end();
  };
  // Everything is already saved; an emptied item counts as cancelled.
  const finish = () => { if (ref.current && !hasText(ref.current)) cancel(); else end(); };

  return { restored, form, rev, begin, edit, cancel, finish };
}
