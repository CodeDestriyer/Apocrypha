import { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  supabase, loadProfile, createProfile, saveProfile, mergeProfilePatch, sameValue,
  readStoredUser, readCachedProfile, writeCachedProfile, clearCachedProfile,
} from './supabase.js';
import { readPending, writePending, clearPending, rebaseColumn } from './pendingProfile.js';

const ProfileContext = createContext(null);

export function useProfile() {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error('useProfile must be used inside <ProfileProvider>');
  return ctx;
}

const avatarOf = (user) => {
  const meta = user?.user_metadata ?? {};
  return meta.avatar_url || meta.picture || null;
};

const withTimeout = (promise, ms, tag) =>
  Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout:' + tag)), ms)),
  ]);

const RETRY_MS = 30_000;

export function ProfileProvider({ children }) {
  // Paint from the cached profile straight away when the stored session belongs
  // to the same user; the DB copy is fetched in the background and reconciled
  // (see adoptFresh). Until then the profile is "stale" and saves are held.
  const boot = useRef(null);
  if (boot.current === null) {
    const user = readStoredUser();
    const synced = readCachedProfile(user?.id);
    // Edits the last session couldn't send go on top of the synced copy.
    const unsent = synced && readPending(user.id);
    boot.current = {
      user, unsent,
      synced: unsent ? { ...synced, ...unsent.base } : synced,
      cached: unsent ? { ...synced, ...unsent.patch } : synced,
    };
  }
  const { cached: bootCached, synced: bootSynced, unsent: bootUnsent, user: bootUser } = boot.current;

  const [status, setStatus] = useState(bootCached ? 'ready' : 'loading'); // loading | unauthenticated | need-name | ready | error
  const [profile, setProfile] = useState(bootCached);
  const [error, setError] = useState(null);
  const [defaultName, setDefaultName] = useState('');
  const [googleAvatar, setGoogleAvatar] = useState(bootCached ? avatarOf(bootUser) : null);
  const saveTimer = useRef(null);
  const maxTimer = useRef(null);
  const retryTimer = useRef(null);
  const pendingPatch = useRef(bootUnsent ? { ...bootUnsent.patch } : {});
  const pendingAt = useRef(bootUnsent?.at ?? 0); // time of the last unsent edit
  const inflight = useRef(null); // patch being saved right now
  // A save failed: what's pending must be rebased on fresh data before resending.
  const needRebase = useRef(false);
  const saveSeq = useRef(0);
  const currentUserId = useRef(bootCached ? bootUser.id : null);
  const staleRef = useRef(!!bootCached);
  // Same flag as state, for effects that must not write from the cached copy.
  const [stale, setStale] = useState(!!bootCached);
  const retryBootRef = useRef(() => {});
  // Last values confirmed synced with the DB — the baseline for every merge.
  const syncedRef = useRef(bootSynced);
  const setSynced = (p) => {
    syncedRef.current = p;
    writeCachedProfile(p);
  };
  // For the background refresh-on-focus (B1): a live mirror of `status` so the
  // visibility handler can read it without re-subscribing, and a throttle stamp
  // so rapid tab focus toggles don't hammer the DB.
  const statusRef = useRef(status);
  statusRef.current = status;
  const lastRefreshRef = useRef(0);

  useEffect(() => {
    let cancelled = false;

    // Safety net: if anything below hangs (e.g. broken cached SW / blocked storage),
    // never strand the user on the splash — drop them on the login screen instead.
    const loadingFallback = setTimeout(() => {
      if (cancelled) return;
      setStatus((s) => (s === 'loading' ? 'unauthenticated' : s));
    }, 4000);

    const dropStale = () => {
      staleRef.current = false;
      setStale(false);
      pendingPatch.current = {}; // still on disk for that user's next login
      clearCachedProfile();
    };

    const handleSession = async (session) => {
      try {
        if (!session) {
          currentUserId.current = null;
          dropStale();
          if (!cancelled) {
            setGoogleAvatar(null);
            setStatus('unauthenticated');
          }
          return;
        }
        const meta = session.user?.user_metadata ?? {};
        const showingCache = staleRef.current && currentUserId.current === session.user?.id;
        if (!showingCache) {
          if (staleRef.current) dropStale(); // cache belongs to another account
          if (!cancelled) setStatus('loading');
        }
        if (!cancelled) setGoogleAvatar(avatarOf(session.user));
        let p;
        try {
          p = await withTimeout(loadProfile(), 6000, 'loadProfile');
        } catch (e) {
          // Offline or slow: keep showing the cached copy; retried on refocus/online.
          if (showingCache && staleRef.current) { console.error(e); return; }
          throw e;
        }
        if (cancelled) return;
        if (p && staleRef.current && currentUserId.current === session.user?.id) {
          adoptFresh(p);
          return;
        }
        if (!p && staleRef.current) {
          dropStale();
          if (!cancelled) setStatus('loading');
        }
        if (p) {
          currentUserId.current = session.user?.id ?? null;
          const unsent = readPending(p.id);
          pendingPatch.current = unsent ? { ...unsent.patch } : {};
          pendingAt.current = unsent?.at ?? 0;
          setProfile(p);
          adopt(p, { ...p, ...unsent?.base });
          if (unsent) flushNow();
          setStatus('ready');
        } else {
          // No "hero name" step: create the profile silently with a name
          // derived from the Google/email identity and land the user as ready.
          const suggested =
            meta.full_name || meta.name || (session.user?.email?.split('@')[0]) || 'Usuario';
          setDefaultName(suggested);
          try {
            const created = await withTimeout(createProfile(suggested), 6000, 'createProfile');
            if (cancelled) return;
            currentUserId.current = session.user?.id ?? null;
            setSynced(created);
            setProfile(created);
            setStatus('ready');
          } catch (e) {
            console.error('auto profile create failed', e);
            // Possibly created concurrently by a duplicate auth event — try once more.
            try {
              const again = await loadProfile();
              if (cancelled) return;
              if (again) {
                currentUserId.current = session.user?.id ?? null;
                setSynced(again);
                setProfile(again);
                setStatus('ready');
                return;
              }
            } catch {}
            if (!cancelled) setStatus('unauthenticated');
          }
        }
      } catch (e) {
        console.error(e);
        if (!cancelled) {
          // On any error during session/profile load, send the user to login
          // rather than a dead-end error screen — they can sign in again from there.
          setStatus('unauthenticated');
        }
      }
    };

    let booting = false;
    const bootstrap = async () => {
      if (booting) return;
      booting = true;
      try {
        const { data, error: authError } = await supabase.auth.getSession();
        // A failed token refresh only signs out when it's not a network error —
        // supabase keeps the stored session in that case, and so do we.
        if (authError && !data.session && staleRef.current && readStoredUser()) return;
        await handleSession(data.session);
      } catch (e) {
        console.error(e);
        if (!cancelled && !staleRef.current) setStatus('unauthenticated');
      } finally {
        booting = false;
        clearTimeout(loadingFallback);
      }
    };
    retryBootRef.current = () => { if (staleRef.current) bootstrap(); };
    bootstrap();

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      // Skip events that don't change identity — TOKEN_REFRESHED fires on tab
      // refocus and would otherwise flip us through 'loading' → 'ready', which
      // remounts the whole tree and wipes in-progress UI state (study session
      // index, open deck, etc). USER_UPDATED and INITIAL_SESSION are also
      // already handled by the getSession() bootstrap above. SIGNED_IN also
      // fires on tab refocus when Supabase re-validates the cached session;
      // ignore it when the session is for the same user we already loaded.
      if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED' || event === 'INITIAL_SESSION') return;
      if (event === 'SIGNED_IN' && session?.user?.id && session.user.id === currentUserId.current) return;
      handleSession(session);
    });

    return () => {
      cancelled = true;
      clearTimeout(loadingFallback);
      sub.subscription.unsubscribe();
    };
  }, []);

  const hasPending = () => Object.keys(pendingPatch.current).length > 0;

  // Mirror unsent edits (being saved or still queued) to disk.
  const persistPending = () => {
    const uid = currentUserId.current;
    const patch = { ...inflight.current, ...pendingPatch.current };
    const keys = Object.keys(patch);
    if (!uid || !keys.length) return;
    const synced = syncedRef.current ?? {};
    writePending(uid, pendingAt.current, Object.fromEntries(keys.map((k) => [k, synced[k] ?? null])), patch);
  };
  useEffect(persistPending, [profile]); // eslint-disable-line react-hooks/exhaustive-deps

  // Take a row just read from the DB as the new truth, replaying unsent edits
  // on top. `base` is what those edits were made against.
  const adopt = (fresh, base) => {
    const pending = pendingPatch.current;
    const theirsNewer = Date.parse(fresh.updated_at) > pendingAt.current;
    for (const k of Object.keys(pending)) {
      if (k in fresh) pending[k] = rebaseColumn(k, base?.[k], pending[k], fresh[k], theirsNewer);
      if (!(k in fresh) || sameValue(pending[k], fresh[k])) delete pending[k];
    }
    setSynced(fresh);
    if (hasPending()) persistPending();
    else clearPending(fresh.id);
    const merged = { ...fresh, ...pending };
    setProfile((curr) => {
      // Unchanged columns keep their identity, so nothing downstream recomputes.
      const next = { ...curr };
      for (const k of Object.keys(merged)) if (!sameValue(curr?.[k], merged[k])) next[k] = merged[k];
      return next;
    });
  };

  // First DB read after painting from cache.
  const adoptFresh = (fresh) => {
    staleRef.current = false;
    setStale(false);
    adopt(fresh, syncedRef.current);
    flushNow();
  };

  const submitName = async (name) => {
    try {
      const p = await createProfile(name);
      setSynced(p);
      setProfile(p);
      setStatus('ready');
    } catch (e) {
      console.error(e);
      setError(e.message || String(e));
      setStatus('error');
    }
  };

  const scheduleRetry = () => {
    clearTimeout(retryTimer.current);
    retryTimer.current = setTimeout(() => flushNow(), RETRY_MS);
  };

  const flushNow = () => {
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    if (maxTimer.current) { clearTimeout(maxTimer.current); maxTimer.current = null; }
    const uid = currentUserId.current;
    if (!uid || !hasPending() || inflight.current) return; // a running save flushes the rest itself
    // Edits made on the cached copy wait for adoptFresh to rebase them.
    if (staleRef.current) { retryBootRef.current(); scheduleRetry(); return; }
    if (needRebase.current) { pullFresh(); return; }

    const toSave = pendingPatch.current;
    const base = syncedRef.current;
    pendingPatch.current = {};
    inflight.current = toSave;
    saveSeq.current++;

    // Mergeable columns (rules, tasks, decks…) go through a 3-way merge against
    // the row's live value so a stale session can't clobber items another device
    // added; everything else saves as a plain patch.
    withTimeout(mergeProfilePatch(toSave, base, toSave).then(saveProfile), 20_000, 'saveProfile')
      .then((saved) => {
        inflight.current = null;
        if (currentUserId.current !== uid) return;
        // Edits made meanwhile were made on top of what was just sent.
        adopt(saved, { ...base, ...toSave });
        if (hasPending() && !saveTimer.current) flushNow();
      })
      .catch((e) => {
        console.error('save failed', e);
        inflight.current = null;
        if (currentUserId.current !== uid) return;
        // Newer edits win; everything stays queued, here and on disk.
        pendingPatch.current = { ...toSave, ...pendingPatch.current };
        needRebase.current = true;
        persistPending();
        scheduleRetry();
      });
  };

  // Re-read the row and replay unsent edits over it.
  const pulling = useRef(false);
  const pullFresh = async () => {
    if (pulling.current || inflight.current) return;
    pulling.current = true;
    const uid = currentUserId.current;
    const seq = saveSeq.current;
    try {
      const fresh = await withTimeout(loadProfile(), 10_000, 'loadProfile');
      // A save that ran meanwhile already brought something newer.
      if (!fresh || currentUserId.current !== uid || saveSeq.current !== seq) return;
      needRebase.current = false;
      adopt(fresh, syncedRef.current);
      if (!saveTimer.current) flushNow();
    } catch (e) {
      console.error('profile refresh failed', e);
      if (hasPending()) scheduleRetry();
    } finally {
      pulling.current = false;
    }
  };

  const update = (patchOrFn) => {
    setProfile((curr) => {
      const patch = typeof patchOrFn === 'function' ? patchOrFn(curr) : patchOrFn;
      pendingPatch.current = { ...pendingPatch.current, ...patch };
      return { ...curr, ...patch };
    });
    pendingAt.current = Date.now();
    // Idle debounce: save 600ms after the last change…
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flushNow, 600);
    // …but never wait longer than 2.5s while changes keep coming (e.g. fast
    // swiping/grading through study cards), so a reload or tab close can't drop
    // a whole run of unsaved edits.
    if (!maxTimer.current) {
      maxTimer.current = setTimeout(flushNow, 2500);
    }
  };

  // Background refresh (B1): when the app comes back to the foreground, quietly
  // reload the profile from the DB and fold in any columns that changed on
  // another device — WITHOUT remounting (no status flip) so the current view
  // and in-progress UI state (open deck, study index) survive. Columns with an
  // unsaved local edit still queued are left untouched so we never clobber the
  // user's own pending changes.
  const refreshFromServer = () => {
    if (document.visibilityState !== 'visible') return;
    if (staleRef.current) { retryBootRef.current(); return; }
    if (statusRef.current !== 'ready' || !currentUserId.current) return;
    const now = Date.now();
    if (now - lastRefreshRef.current < 4000) return; // throttle rapid focus toggles
    lastRefreshRef.current = now;
    pullFresh();
  };

  // Flush pending changes when the tab is hidden or the page is unloading —
  // covers navigating away, closing, and the service-worker update reload that
  // fires on refocus (window.location.reload in main.jsx). Without this the
  // trailing debounced save is lost on every such transition. On the way back
  // to visible we also pull fresh data (see refreshFromServer above).
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
      else if (document.visibilityState === 'visible') refreshFromServer();
    };
    const onOnline = () => { if (staleRef.current) retryBootRef.current(); else flushNow(); };
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('lr:flush-save', flushNow);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', flushNow);
      window.removeEventListener('lr:flush-save', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <ProfileContext.Provider value={{ status, profile, error, defaultName, googleAvatar, submitName, update, stale }}>
      {children}
    </ProfileContext.Provider>
  );
}
