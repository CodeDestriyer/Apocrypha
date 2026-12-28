// The rule being edited, mirrored to localStorage on every keystroke: the async
// save fired while a tab closes can be killed, this write can't.
// { user, id, title, body, created_at, at, orig: null (new rule) | { title, body } }
const KEY = 'lr:ruleDraft';

export function readRuleDraft(user) {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    return d?.id && d.user === user ? d : null;
  } catch { return null; }
}
export function writeRuleDraft(d) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* private mode / quota */ }
}
export function clearRuleDraft() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
