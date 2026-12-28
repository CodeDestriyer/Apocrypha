import {
  MERGEABLE_COLUMNS, LAYOUT_COLUMNS, sameValue, mergeArrayById, mergeLayout, mergeDecks, mergeHabits,
} from './supabase.js';
import { precedentsOf } from './apocrypha/precedents.js';
import { readDraft, writeDraft, clearDraft } from './drafts.js';

// Profile edits the server hasn't confirmed yet, on disk per user:
// { tab, at, base, patch } — `base` = the last synced value of each column in
// `patch`, needed to merge it when it's finally sent, maybe days later.
const TAB = Math.random().toString(36).slice(2);
const keyOf = (userId) => `lr.pending:${userId}`;

export const readPending = (userId) => {
  const p = userId ? readDraft(keyOf(userId)) : null;
  return p?.patch && p.base ? p : null;
};
export const writePending = (userId, at, base, patch) => writeDraft(keyOf(userId), { tab: TAB, at, base, patch });
// Another tab's unsent edits aren't ours to drop.
export const clearPending = (userId) => {
  if (readPending(userId)?.tab === TAB) clearDraft(keyOf(userId));
};

// Same item changed on both sides: its own timestamp decides where it has one.
const theirsWins = (x, t, theirsNewer) =>
  (x.edited_at || t.edited_at ? (t.edited_at ?? '') > (x.edited_at ?? '') : theirsNewer);

// Bring `mine` up to date with what happened elsewhere since `base`: untouched
// items deleted there go, and conflicting ones take the newer side.
function settle(base, mine, theirs, theirsNewer, pickTheirs = (x, t) => t) {
  if (!Array.isArray(theirs)) return mine;
  const find = (list, id) => (Array.isArray(list) ? list : []).find((y) => y?.id === id);
  return (Array.isArray(mine) ? mine : []).flatMap((x) => {
    const b = find(base, x?.id), t = find(theirs, x?.id);
    if (!t) return b && sameValue(x, b) ? [] : [x];
    if (sameValue(x, t) || (b && (sameValue(x, b) || sameValue(t, b)))) return [x];
    return [theirsWins(x, t, theirsNewer) ? pickTheirs(x, t, b) : x];
  });
}

function settleDecks(base, mine, theirs, theirsNewer) {
  const find = (list, id) => (Array.isArray(list) ? list : []).find((y) => y?.id === id);
  return settle(base, mine, theirs, false).map((d) => {
    const b = find(base, d.id), t = find(theirs, d.id);
    if (!t) return d;
    const cards = settle(b?.cards, d.cards, t.cards, theirsNewer);
    const own = ({ cards: _, ...rest }) => rest;
    const takeTheirs = b && sameValue(own(d), own(b)) ? true : theirsNewer && !(b && sameValue(own(t), own(b)));
    return { ...(takeTheirs ? own(t) : own(d)), cards };
  });
}

// Replay a column's unsent value over the server's current one.
export function rebaseColumn(k, base, mine, theirs, theirsNewer) {
  if (sameValue(mine, base)) return theirs;
  if (sameValue(theirs, base)) return mine;
  if (!MERGEABLE_COLUMNS.includes(k)) return theirsNewer ? theirs : mine;
  // Only order is at stake: items missing from a layout are re-added on render.
  if (LAYOUT_COLUMNS.has(k)) return theirsNewer ? theirs : mergeLayout(base, mine, theirs);
  if (k === 'decks') return mergeDecks(base, settleDecks(base, mine, theirs, theirsNewer), theirs);
  if (k === 'habits') {
    const pick = (x, t, b) => ({ ...t, precedents: mergeArrayById(precedentsOf(b), precedentsOf(x), precedentsOf(t)) });
    return mergeHabits(base, settle(base, mine, theirs, theirsNewer, pick), theirs);
  }
  return mergeArrayById(base, settle(base, mine, theirs, theirsNewer), theirs);
}
