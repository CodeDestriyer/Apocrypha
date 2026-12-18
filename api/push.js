// Calendario reminders over Web Push.
//
//   GET ?key                                  the VAPID public key for subscribe()
//   GET (Authorization: Bearer CRON_SECRET)   daily cron: push today's reminders
//
// "Today" is the subscriber's own day (push_subscriptions.tz). An event is
// pushed at most once per day (notified_on), so a retried cron doesn't repeat.
import webpush from 'web-push';
import { admin } from './_lib/supabase.js';
import { secret } from './_lib/secrets.js';
import { occursOn, colorOf } from '../src/apocrypha/calendarRecur.js';

const SUBJECT = 'https://www.varkanis.com';

async function vapid() {
  const [pub, priv] = await Promise.all([secret('VAPID_PUBLIC_KEY'), secret('VAPID_PRIVATE_KEY')]);
  if (!pub || !priv) throw new Error('vapid_missing');
  webpush.setVapidDetails(SUBJECT, pub, priv);
}

const todayIn = (tz) => {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date()); }
  catch { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date()); }
};

async function sendAll() {
  await vapid();
  const db = admin();
  const { data: subs, error: e1 } = await db.from('push_subscriptions').select('*');
  if (e1) throw e1;
  if (!subs?.length) return 0;

  const userIds = [...new Set(subs.map((s) => s.user_id))];
  const { data: events, error: e2 } = await db.from('calendar_events')
    .select('id, user_id, title, day, start_time, repeat, color, notified_on')
    .eq('remind', true).in('user_id', userIds);
  if (e2) throw e2;

  let sent = 0;
  for (const uid of userIds) {
    const mine = subs.filter((s) => s.user_id === uid);
    const today = todayIn(mine[0].tz);
    const due = (events || []).filter((ev) =>
      ev.user_id === uid && ev.notified_on !== today && occursOn(ev, today));
    for (const ev of due) {
      const payload = JSON.stringify({
        title: ev.title || '(Sin título)',
        body: ev.start_time ? `Hoy, ${ev.start_time.slice(0, 5)}` : 'Hoy',
        tag: `cal-${ev.id}-${today}`,
        date: today,
        color: colorOf(ev),
      });
      let delivered = false;
      for (const s of mine) {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            payload,
            { TTL: 12 * 3600, urgency: 'high' },
          );
          sent++;
          delivered = true;
        } catch (err) {
          // Gone: the browser dropped the subscription.
          if (err?.statusCode === 404 || err?.statusCode === 410) {
            await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
          }
        }
      }
      if (delivered) await db.from('calendar_events').update({ notified_on: today }).eq('id', ev.id);
    }
  }
  return sent;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });
  try {
    if (req.query?.key !== undefined) {
      const key = await secret('VAPID_PUBLIC_KEY');
      if (!key) return res.status(503).json({ error: 'vapid_missing' });
      return res.status(200).json({ key });
    }
    const cron = process.env.CRON_SECRET;
    if (!cron || req.headers.authorization !== `Bearer ${cron}`) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    return res.status(200).json({ sent: await sendAll() });
  } catch (e) {
    return res.status(500).json({ error: e?.message || 'error' });
  }
}
