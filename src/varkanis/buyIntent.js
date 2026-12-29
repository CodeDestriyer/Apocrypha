// Google sign-in leaves the page and returns to the bare origin, so what the
// visitor was buying waits here. sessionStorage: same tab only.
const KEY = 'va.buy';
const TTL = 15 * 60 * 1000;

export function saveBuyIntent(view) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ view, at: Date.now() })); } catch {}
}

export function readBuyIntent() {
  try {
    const it = JSON.parse(sessionStorage.getItem(KEY));
    return it && Date.now() - it.at < TTL ? it.view : null;
  } catch { return null; }
}

export function clearBuyIntent() {
  try { sessionStorage.removeItem(KEY); } catch {}
}
