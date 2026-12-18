import { supabase } from '../supabase.js';

const COLS = 'id, title, day, start_time, end_time, repeat, remind, color';

export async function listEvents() {
  const { data, error } = await supabase.from('calendar_events').select(COLS);
  if (error) throw error;
  return (data ?? []).map(norm);
}

// Postgres hands back times as 'HH:MM:SS'; the UI works in 'HH:MM'.
const norm = (r) => ({
  ...r,
  start_time: r.start_time ? r.start_time.slice(0, 5) : null,
  end_time: r.end_time ? r.end_time.slice(0, 5) : null,
});

export async function saveEvent(ev) {
  const row = {
    title: ev.title, day: ev.day, start_time: ev.start_time, end_time: ev.end_time,
    repeat: ev.repeat, remind: ev.remind, color: ev.color, updated_at: new Date().toISOString(),
  };
  const q = ev.id
    ? supabase.from('calendar_events').update(row).eq('id', ev.id)
    : supabase.from('calendar_events').insert(row);
  const { data, error } = await q.select(COLS).single();
  if (error) throw error;
  return norm(data);
}

export async function deleteEvent(id) {
  const { error } = await supabase.from('calendar_events').delete().eq('id', id);
  if (error) throw error;
}

// ---- Web Push --------------------------------------------------------------

export const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator &&
  'PushManager' in window && 'Notification' in window;

async function registration() {
  return (await navigator.serviceWorker.getRegistration()) || navigator.serviceWorker.ready;
}

export const pushInitial = () =>
  !pushSupported() ? 'unsupported' : Notification.permission === 'denied' ? 'denied' : 'off';

// 'on' | 'off' | 'denied' | 'unsupported'
export async function pushState() {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await registration();
  const sub = reg && await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

const b64ToBytes = (b64) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

async function subscribeAndSave(reg) {
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const r = await fetch('/api/push?key');
    if (!r.ok) throw new Error('push_key');
    const { key } = await r.json();
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  }
  const j = sub.toJSON();
  const { error } = await supabase.from('push_subscriptions').upsert({
    endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid',
  });
  if (error) throw error;
}

// On every app start: a subscription can die without the page knowing (SW
// unregistered by the splash recovery, browser rotation, cleared site data).
// With permission already granted, re-subscribing needs no prompt.
export async function resyncPush() {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  try { await subscribeAndSave(await navigator.serviceWorker.ready); } catch { /* next start */ }
}

// Ask for permission first and synchronously from the click: iOS refuses the
// prompt once the user gesture has been spent on awaits.
export async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
  await subscribeAndSave(await registration());
  return 'on';
}

export async function disablePush() {
  const reg = await registration();
  const sub = reg && await reg.pushManager.getSubscription();
  if (sub) {
    await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  }
  return 'off';
}
