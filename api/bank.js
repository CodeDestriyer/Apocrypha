// Finanzas bank sync through Enable Banking (PSD2 account information, read
// only). Balances only — transactions are never fetched or stored.
//
//   POST {action:'aspsps', country}       admin: banks available in a country
//   POST {action:'start', name, country}  admin: begin consent → { url }
//   POST {action:'sync'}                  admin: refresh own balances now
//   POST {action:'remove', id}            admin: drop a connection
//   GET  ?code&state | ?error&state       the bank's redirect after consent
//   GET  (Authorization: Bearer CRON_SECRET)  daily cron: refresh everything
//
// Restricted (free) Enable Banking apps only reach the app owner's accounts,
// hence admin-only.
import { createPrivateKey, createSign, randomBytes } from 'node:crypto';
import { admin, userFromRequest } from './_lib/supabase.js';

const API = 'https://api.enablebanking.com';
const REDIRECT_URL = process.env.ENABLE_BANKING_REDIRECT_URL || 'https://www.varkanis.com/api/bank';
const MAX_CONSENT_S = 180 * 24 * 3600;
// Booked balances first: "available" can include credit/overdraft lines.
const BALANCE_ORDER = ['ITBD', 'CLBD', 'ITAV', 'CLAV', 'XPCD', 'OPBD'];

// Pasted into the Vercel UI, a PEM often loses its line breaks or headers;
// rebuild it from the base64 body when it doesn't parse as is.
let keyCache = null;
function privateKey() {
  if (keyCache) return keyCache;
  const raw = (process.env.ENABLE_BANKING_PRIVATE_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (!raw) throw new Error('enable_banking_env_missing');
  const pem = raw.replace(/\\n/g, '\n');
  try { return (keyCache = createPrivateKey(pem)); } catch { /* rebuild below */ }
  const der = Buffer.from(pem.replace(/-----(BEGIN|END)[^-]*-----/g, '').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  for (const type of ['pkcs8', 'pkcs1']) {
    try { return (keyCache = createPrivateKey({ key: der, format: 'der', type })); } catch { /* next */ }
  }
  throw new Error('enable_banking_key_invalid');
}

function token() {
  const appId = process.env.ENABLE_BANKING_APP_ID;
  if (!appId) throw new Error('enable_banking_env_missing');
  const iat = Math.floor(Date.now() / 1000);
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = enc({ typ: 'JWT', alg: 'RS256', kid: appId });
  const body = enc({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat, exp: iat + 3600 });
  const sig = createSign('RSA-SHA256').update(`${head}.${body}`).sign(privateKey(), 'base64url');
  return `${head}.${body}.${sig}`;
}

async function eb(method, path, body) {
  const r = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }
  if (!r.ok) {
    const err = new Error(data?.message || data?.error || `eb_${r.status}`);
    err.status = r.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function isAdminUser(userId) {
  const { data } = await admin().from('admins').select('user_id').eq('user_id', userId).maybeSingle();
  return !!data;
}

function pickBalance(balances) {
  const list = Array.isArray(balances) ? balances : [];
  const rank = (b) => {
    const i = BALANCE_ORDER.indexOf(b.balance_type);
    return i === -1 ? BALANCE_ORDER.length : i;
  };
  const best = [...list].sort((a, b) => rank(a) - rank(b))[0];
  if (!best?.balance_amount) return null;
  const amount = parseFloat(best.balance_amount.amount);
  return Number.isFinite(amount) ? { amount, currency: best.balance_amount.currency } : null;
}

// `identification_hash` survives a renewed consent (uid doesn't), so it is the
// key Finanzas accounts point at.
function accountFromSession(acc) {
  const iban = acc.account_id?.iban || null;
  return {
    uid: acc.uid,
    key: acc.identification_hash || acc.uid,
    name: acc.name || acc.details || acc.product || (iban ? `···${iban.slice(-4)}` : acc.currency) || '',
    iban,
    currency: acc.currency || null,
    amount: null,
    at: null,
  };
}

// POST /sessions normally lists account objects, but some banks hand back only
// uids (or nothing until asked again); fill the gaps from the session itself.
async function resolveAccounts(sessionId, listed) {
  const objs = (listed || []).filter((a) => a && typeof a === 'object' && a.uid);
  let uids = (listed || []).filter((a) => typeof a === 'string');
  let status = null;
  if (!objs.length && !uids.length) {
    const s = await eb('GET', `/sessions/${encodeURIComponent(sessionId)}`);
    status = s?.status || null;
    const data = (s?.accounts_data || []).filter((a) => a && a.uid);
    objs.push(...data);
    uids = (s?.accounts || []).map((a) => (typeof a === 'string' ? a : a?.uid)).filter(Boolean);
  }
  const known = new Set(objs.map((a) => a.uid));
  for (const uid of uids) {
    if (known.has(uid)) continue;
    try {
      objs.push({ uid, ...(await eb('GET', `/accounts/${encodeURIComponent(uid)}/details`)) });
    } catch {
      objs.push({ uid });
    }
  }
  return { accounts: objs.map(accountFromSession), status };
}

// Banks cap unattended access at ~4 calls a day per consent (BBVA answers
// HUB046 past that), so a manual refresh skips recently synced connections.
const MANUAL_GAP_MS = 2 * 3600 * 1000;

async function findAspsp(name, country) {
  const list = await eb('GET', `/aspsps?country=${encodeURIComponent(country)}&psu_type=personal`);
  return (list?.aspsps || []).find((a) => a.name === name) || null;
}

async function syncLink(link, { manual = false } = {}) {
  if (!link.session_id) return;
  if (!link.aspsp_logo) {
    try {
      const logo = (await findAspsp(link.aspsp_name, link.aspsp_country))?.logo;
      if (logo) await admin().from('bank_links').update({ aspsp_logo: logo }).eq('id', link.id);
    } catch { /* cosmetic */ }
  }
  const fresh = link.synced_at && Date.now() - new Date(link.synced_at).getTime() < MANUAL_GAP_MS;
  if (manual && fresh && (link.accounts || []).length) return;
  const errors = [];
  const accounts = [];
  let list = Array.isArray(link.accounts) ? link.accounts : [];
  if (!list.length) {
    const r = await resolveAccounts(link.session_id, []);
    list = r.accounts;
    if (!list.length) errors.push(`no_accounts${r.status ? ` (${r.status})` : ''}`);
  }
  for (const acc of list) {
    try {
      const b = pickBalance((await eb('GET', `/accounts/${encodeURIComponent(acc.uid)}/balances`))?.balances);
      accounts.push(b ? { ...acc, amount: b.amount, currency: b.currency || acc.currency, at: new Date().toISOString() } : acc);
    } catch (e) {
      errors.push(e.status === 401 || e.status === 403 ? 'expired' : (e.message || 'error'));
      accounts.push(acc);
    }
  }
  await admin().from('bank_links').update({
    accounts,
    error: errors.length ? errors[0] : null,
    synced_at: new Date().toISOString(),
  }).eq('id', link.id);
}

async function dropSession(sessionId) {
  if (!sessionId) return;
  try { await eb('DELETE', `/sessions/${encodeURIComponent(sessionId)}`); } catch { /* already gone */ }
}

function backToApp(res, result) {
  res.setHeader('Cache-Control', 'no-store');
  res.writeHead(302, { Location: `/apocrypha/?bank=${result}` });
  res.end();
}

async function handleRedirect(req, res) {
  const state = (req.query.state ?? '').toString();
  const code = (req.query.code ?? '').toString();
  if (!state) return backToApp(res, 'error');
  const db = admin();
  const { data: link } = await db.from('bank_links').select('*').eq('state', state).is('session_id', null).maybeSingle();
  if (!link) return backToApp(res, 'error');
  if (!code) {
    await db.from('bank_links').delete().eq('id', link.id);
    return backToApp(res, 'error');
  }
  try {
    const session = await eb('POST', '/sessions', { code });
    const { accounts } = await resolveAccounts(session.session_id, session.accounts);
    const fresh = {
      ...link,
      session_id: session.session_id,
      valid_until: session.access?.valid_until || null,
      accounts,
    };
    await db.from('bank_links').update({
      session_id: fresh.session_id, valid_until: fresh.valid_until, accounts, error: null,
    }).eq('id', link.id);

    // A renewal replaces the previous consent for the same bank.
    const { data: old } = await db.from('bank_links').select('id, session_id')
      .eq('user_id', link.user_id).eq('aspsp_name', link.aspsp_name).eq('aspsp_country', link.aspsp_country)
      .neq('id', link.id);
    for (const o of old || []) {
      await dropSession(o.session_id);
      await db.from('bank_links').delete().eq('id', o.id);
    }

    await syncLink(fresh);
    return backToApp(res, 'ok');
  } catch (e) {
    await db.from('bank_links').update({ error: e.message || 'session_failed' }).eq('id', link.id);
    return backToApp(res, 'error');
  }
}

async function syncAll() {
  const { data } = await admin().from('bank_links').select('*')
    .not('session_id', 'is', null).gt('valid_until', new Date().toISOString());
  for (const link of data || []) {
    try { await syncLink(link); } catch { /* next one */ }
  }
  return (data || []).length;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      if (req.query?.state) return await handleRedirect(req, res);
      const secret = process.env.CRON_SECRET;
      if (!secret || req.headers.authorization !== `Bearer ${secret}`) {
        return res.status(401).json({ error: 'unauthorized' });
      }
      return res.status(200).json({ synced: await syncAll() });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

    const user = await userFromRequest(req);
    if (!user) return res.status(401).json({ error: 'unauthenticated' });
    if (!(await isAdminUser(user.id))) return res.status(403).json({ error: 'forbidden' });

    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const db = admin();

    if (body.action === 'aspsps') {
      const country = (body.country || 'ES').toString().toUpperCase();
      const data = await eb('GET', `/aspsps?country=${encodeURIComponent(country)}&psu_type=personal`);
      const names = [...new Set((data?.aspsps || []).map((a) => a.name))].sort((a, b) => a.localeCompare(b));
      return res.status(200).json({ aspsps: names });
    }

    if (body.action === 'start') {
      const name = (body.name || '').toString();
      const country = (body.country || 'ES').toString().toUpperCase();
      if (!name) return res.status(400).json({ error: 'invalid_request' });

      const aspsp = await findAspsp(name, country);
      if (!aspsp) return res.status(400).json({ error: 'unknown_bank' });
      const seconds = Math.min(Number(aspsp.maximum_consent_validity) || MAX_CONSENT_S, MAX_CONSENT_S) - 3600;
      const validUntil = new Date(Date.now() + seconds * 1000).toISOString();

      // Abandoned attempts.
      await db.from('bank_links').delete().eq('user_id', user.id).is('session_id', null);

      const state = randomBytes(16).toString('hex');
      const { error } = await db.from('bank_links').insert({
        user_id: user.id, aspsp_name: name, aspsp_country: country, aspsp_logo: aspsp.logo || null, state,
      });
      if (error) throw error;

      const auth = await eb('POST', '/auth', {
        access: { valid_until: validUntil },
        aspsp: { name, country },
        state,
        redirect_url: REDIRECT_URL,
        psu_type: 'personal',
      });
      return res.status(200).json({ url: auth.url });
    }

    if (body.action === 'sync') {
      const { data } = await db.from('bank_links').select('*')
        .eq('user_id', user.id).not('session_id', 'is', null);
      for (const link of data || []) await syncLink(link, { manual: true });
      return res.status(200).json({ ok: true });
    }

    if (body.action === 'remove') {
      const { data: link } = await db.from('bank_links').select('id, session_id')
        .eq('id', (body.id || '').toString()).eq('user_id', user.id).maybeSingle();
      if (link) {
        await dropSession(link.session_id);
        await db.from('bank_links').delete().eq('id', link.id);
      }
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: 'invalid_request' });
  } catch (e) {
    return res.status(e.status && e.status < 500 ? 502 : 500).json({
      error: 'internal', detail: String(e?.message || e), eb: e?.data ?? undefined,
    });
  }
}
