import { createClient } from '@supabase/supabase-js';
import { precedentsOf, sortPrecedents } from './apocrypha/precedents.js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = createClient(url, anon, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    storage: window.localStorage,
    storageKey: 'lr.auth',
  },
});

export async function getSession() {
  const { data: { session } } = await supabase.auth.getSession();
  return session;
}

// User from the locally stored session. getUser() would cost a round trip to
// the auth server on every load/save; RLS checks the JWT on each query anyway.
async function sessionUser() {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.user ?? null;
}

// Last server-confirmed profile row, kept so the app can paint instantly on
// launch and reconcile with the DB in the background (see ProfileContext).
const PROFILE_CACHE_KEY = 'lr.profile';
export const BANK_MARKS_KEY = 'lr.bankMarks'; // see apocrypha/bank.js
export const BOARDS_CACHE_KEY = 'lr.boards'; // see apocrypha/board/store.js

export function readStoredUser() {
  try {
    return JSON.parse(window.localStorage.getItem('lr.auth'))?.user ?? null;
  } catch {
    return null;
  }
}

export function readCachedProfile(userId) {
  if (!userId) return null;
  try {
    const p = JSON.parse(window.localStorage.getItem(PROFILE_CACHE_KEY));
    return p && p.id === userId ? p : null;
  } catch {
    return null;
  }
}

export function writeCachedProfile(p) {
  if (!p?.id) return;
  try {
    window.localStorage.setItem(PROFILE_CACHE_KEY, JSON.stringify(p));
  } catch {
    // Over quota: drop it rather than keep an ever-older copy around.
    clearCachedProfile();
  }
}

export function clearCachedProfile() {
  try { window.localStorage.removeItem(PROFILE_CACHE_KEY); } catch {}
}

export async function signInAnonymous() {
  const { error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
}

export async function signInWithGoogle() {
  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: window.location.origin },
  });
  if (error) throw error;
}

export async function signOut() {
  clearCachedProfile();
  try { window.localStorage.removeItem(BANK_MARKS_KEY); } catch {}
  try { window.localStorage.removeItem(BOARDS_CACHE_KEY); } catch {}
  await supabase.auth.signOut();
}

export async function loadProfile() {
  const user = await sessionUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function createProfile(name) {
  const user = await sessionUser();
  if (!user) throw new Error('No user');
  const row = {
    id: user.id,
    name,
    decks: [],
    rules: [],
    rule_groups: [],
    rule_layout: [],
    notes: [],
    note_groups: [],
    note_layout: [],
    habits: [],
    habits_pending: [],
    weight_log: [],
    weight_goal: null,
    finances: [],
    fixed_expenses: [],
    tasks: [],
    test_results: [],
  };
  const { data, error } = await supabase
    .from('profiles')
    .insert(row)
    .select()
    .single();
  if (error) throw error;
  // Backfill `day` on tasks that predate the per-day feature. Without a stored
  // `day` a task drifts onto whatever day the app is opened; pin it to its
  // creation day (local) once, so it stays put from now on.
  const tasksArr = Array.isArray(data.tasks) ? data.tasks : [];
  const needsDay = tasksArr.some((tk) => tk && !tk.day);
  if (needsDay) {
    const localDay = (ts) => {
      const d = ts ? new Date(ts) : new Date();
      const src = Number.isNaN(d.getTime()) ? new Date() : d;
      return `${src.getFullYear()}-${String(src.getMonth() + 1).padStart(2, '0')}-${String(src.getDate()).padStart(2, '0')}`;
    };
    data.tasks = tasksArr.map((tk) =>
      tk && !tk.day ? { ...tk, day: localDay(tk.created_at) } : tk);
    try {
      await supabase
        .from('profiles')
        .update({ tasks: data.tasks, updated_at: new Date().toISOString() })
        .eq('id', user.id);
    } catch (e) {
      console.error('tasks day backfill save failed', e);
    }
  }

  return data;
}

// Flashcard back-side images live in the public `card-images` bucket, one
// folder per user (RLS keys writes to `auth.uid()` as the first path segment).
// The card only stores the resulting public URL in `card.backImage`.
const CARD_IMAGES_BUCKET = 'card-images';

const MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export const uploadCardImage = (file) => uploadImage(CARD_IMAGES_BUCKET, file);

// Into `<uid>/<uuid>.<ext>` of a public bucket; returns the public URL.
export async function uploadImage(bucket, file) {
  const user = await sessionUser();
  if (!user) throw new Error('No user');
  // Pasted blobs often have no filename, so derive the extension from the mime
  // type first and fall back to the name.
  const ext =
    MIME_EXT[file.type] ||
    (file.name?.split('.').pop() || 'jpg').toLowerCase();
  const rand = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : String(Date.now()) + Math.random().toString(36).slice(2, 8);
  const path = `${user.id}/${rand}.${ext}`;
  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, file, { upsert: false, contentType: file.type });
  if (error) throw error;
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}

// Local calendar date, so a review at 00:30 counts for the day it happened in.
export const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Fire-and-forget: a lost row only thins the retention stats.
export function logCardReview(cardId, ok, box) {
  supabase.from('card_reviews')
    .insert({ card_id: String(cardId), day: localDay(), ok, box })
    .then(({ error }) => { if (error) console.error('card review log failed', error); });
}

export async function loadCardRetention(since) {
  const { data, error } = await supabase.rpc('card_retention', { since });
  if (error) throw error;
  return data ?? [];
}

// Best-effort cleanup: derive the storage path back out of a public URL and
// remove the object. Failures are swallowed — an orphaned image is harmless.
export async function deleteCardImage(url) {
  if (!url || typeof url !== 'string') return;
  const marker = `/${CARD_IMAGES_BUCKET}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return;
  const path = decodeURIComponent(url.slice(idx + marker.length).split('?')[0]);
  if (!path) return;
  try {
    await supabase.storage.from(CARD_IMAGES_BUCKET).remove([path]);
  } catch (e) {
    console.error('card image delete failed', e);
  }
}

// ── Concurrency-safe merge (see MERGEABLE_COLUMNS below) ───────────────────
// The mergeable columns are whole-array JSON blobs. Writing one as a plain
// overwrite means a stale session (an old tab, a second device) can clobber
// items another session added. To prevent that, those saves go through a 3-way
// merge: `base` = what this session last saw synced with the DB, `mine` = this
// session's current copy, `theirs` = the row's live value fetched right before
// writing. Nothing is dropped unless this session deleted it (present in base,
// absent from mine); local edits win for items this session still has; items
// only another session has are kept.

// Deep equality that ignores key order (jsonb hands keys back reordered).
export function sameValue(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && sameValue(a[k], b[k]));
}

// 3-way merge of an array of objects with a stable `id` (rules, rule_groups).
// This session's order and edits win: we keep `mine`'s order (so a local
// reorder survives the save), then append only the items another session added
// — those present in `theirs` but never in our synced baseline. Items in `base`
// but no longer in `mine` were deleted here and stay gone. An item this session
// never touched (still equal to its baseline) takes the live value, so a stale
// copy can't revert another device's edit (e.g. a task ticked on the phone).
export function mergeArrayById(base, mine, theirs) {
  base = Array.isArray(base) ? base : [];
  mine = Array.isArray(mine) ? mine : [];
  theirs = Array.isArray(theirs) ? theirs : [];
  const byId = (arr) => new Map(arr.filter((x) => x && x.id != null).map((x) => [x.id, x]));
  const baseMap = byId(base);
  const theirsMap = byId(theirs);
  const baseIds = new Set(baseMap.keys());
  const out = [];
  const placed = new Set();
  for (const x of mine) {
    if (!x || x.id == null || placed.has(x.id)) continue;
    const t = theirsMap.get(x.id);
    const b = baseMap.get(x.id);
    out.push(t && b && sameValue(x, b) ? t : x);
    placed.add(x.id);
  }
  // Append items only another session has: in theirs, not in mine, and never in
  // our baseline (so it's a genuine remote add, not something we deleted).
  for (const t of theirs) {
    if (!t || t.id == null || placed.has(t.id)) continue;
    if (baseIds.has(t.id)) continue;          // deleted locally → honour deletion
    out.push(t);
    placed.add(t.id);
  }
  return out;
}

// 3-way merge of the layout array ({ t, id } entries, no editable fields).
// Same rule as mergeArrayById: mine's order wins so a local reorder isn't
// clobbered by the DB's order; remote-only entries are appended.
export function mergeLayout(base, mine, theirs) {
  const key = (e) => e.t + ':' + e.id;
  const valid = (e) => e && e.id != null && e.t != null;
  base = Array.isArray(base) ? base : [];
  mine = Array.isArray(mine) ? mine : [];
  theirs = Array.isArray(theirs) ? theirs : [];
  const baseKeys = new Set(base.filter(valid).map(key));
  const out = [];
  const placed = new Set();
  for (const e of mine) {
    if (!valid(e) || placed.has(key(e))) continue;
    out.push(e);
    placed.add(key(e));
  }
  for (const t of theirs) {
    if (!valid(t) || placed.has(key(t))) continue;
    if (baseKeys.has(key(t))) continue;       // deleted locally → honour deletion
    out.push(t);
    placed.add(key(t));
  }
  return out;
}

// 3-way merge of the decks array. Decks merge by id like any other {id} array,
// but a deck also carries its own `cards` array — so for a deck that exists on
// both sides we recursively merge its cards by id (against the baseline deck's
// cards). That way two devices each adding cards to the SAME deck both keep
// their additions, instead of one device's whole deck object clobbering the
// other. Deck-level fields (name, etc.) follow the usual rule: mine wins.
export function mergeDecks(base, mine, theirs) {
  base = Array.isArray(base) ? base : [];
  mine = Array.isArray(mine) ? mine : [];
  theirs = Array.isArray(theirs) ? theirs : [];
  const byId = (arr) => new Map(arr.filter((x) => x && x.id != null).map((x) => [x.id, x]));
  const baseMap = byId(base);
  const theirsMap = byId(theirs);
  const baseIds = new Set(baseMap.keys());
  const out = [];
  const placed = new Set();
  // Mine's decks and order win; for decks also present remotely, merge cards.
  for (const d of mine) {
    if (!d || d.id == null || placed.has(d.id)) continue;
    const t = theirsMap.get(d.id);
    if (t) {
      const b = baseMap.get(d.id);
      out.push({ ...d, cards: mergeArrayById(b?.cards, d.cards, t.cards) });
    } else {
      out.push(d);
    }
    placed.add(d.id);
  }
  // Append decks only another session added (in theirs, never in our baseline).
  for (const t of theirs) {
    if (!t || t.id == null || placed.has(t.id)) continue;
    if (baseIds.has(t.id)) continue;            // deleted locally → honour deletion
    out.push(t);
    placed.add(t.id);
  }
  return out;
}

// 3-way merge of habits. Field by field, because habits also change on their own
// (`taskUntil` rolls daily): a stale tab doing that must not take the whole habit
// and drop precedents logged on another device.
export function mergeHabits(base, mine, theirs) {
  const find = (list, id) => (Array.isArray(list) ? list : []).find((x) => x?.id === id);
  return mergeArrayById(base, mine, theirs).map((h) => {
    const b = find(base, h.id), m = find(mine, h.id), t = find(theirs, h.id);
    if (!b || !m || !t) return h;
    const out = { ...t };
    for (const k of new Set([...Object.keys(b), ...Object.keys(m)])) {
      if (sameValue(m[k], b[k])) continue;
      if (k in m) out[k] = m[k];
      else delete out[k];
    }
    if (m.precedents || t.precedents) {
      out.precedents = sortPrecedents(mergeArrayById(precedentsOf(b), precedentsOf(m), precedentsOf(t)));
    }
    if (m.log && t.log) {
      out.log = { ...t.log };
      for (const d of Object.keys(m.log)) if (m.log[d] !== b.log?.[d]) out.log[d] = m.log[d];
      for (const d of Object.keys(b.log ?? {})) if (!(d in m.log)) delete out.log[d];
    }
    return out;
  });
}

// Columns that get a 3-way merge on save instead of a blind overwrite, so
// concurrent edits from another device aren't clobbered. Each is an array of
// objects with a stable `id` (decks additionally nest cards, habits nest precedents; rule_layout uses a
// composite key).
export const MERGEABLE_COLUMNS = [
  'rules', 'rule_groups', 'rule_layout',
  'notes', 'note_groups', 'note_layout',
  'tasks', 'decks', 'habits', 'habits_pending', 'fixed_expenses',
  'weight_log', 'finances', 'test_results',
];

// Columns holding a layout tree rather than a flat list of {id} items.
export const LAYOUT_COLUMNS = new Set(['rule_layout', 'note_layout']);

// Build a save patch by merging the pending local values of any mergeable column
// against the row's live DB values. Fetches only the columns actually touched.
// `base`/`mine` are the synced baseline and current local copies of the profile.
export async function mergeProfilePatch(patch, base, mine) {
  const touched = MERGEABLE_COLUMNS.filter((k) => k in patch);
  if (!touched.length) return patch;
  const user = await sessionUser();
  if (!user) throw new Error('No user');
  const { data, error } = await supabase
    .from('profiles')
    .select(touched.join(', '))
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw error;
  const theirs = data || {};
  const b = base || {}, m = mine || {};
  const out = { ...patch };
  for (const k of touched) {
    if (LAYOUT_COLUMNS.has(k)) out[k] = mergeLayout(b[k], m[k], theirs[k]);
    else if (k === 'decks') out[k] = mergeDecks(b[k], m[k], theirs[k]);
    else if (k === 'habits') out[k] = mergeHabits(b[k], m[k], theirs[k]);
    else out[k] = mergeArrayById(b[k], m[k], theirs[k]); // rules/notes, groups, tasks
  }
  return out;
}

export async function saveProfile(patch) {
  const user = await sessionUser();
  if (!user) throw new Error('No user');
  const { data, error } = await supabase
    .from('profiles')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', user.id)
    .select()
    .single();
  if (error) throw error;
  return data;
}
