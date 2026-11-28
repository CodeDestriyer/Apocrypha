// A shared take (one course card), reached as /t/<token> via vercel.json.
//   GET /api/take?t=<token>            HTML with og: tags for chat previews,
//                                      then sends the browser to /#t/<token>
//   GET /api/take?t=<token>&img=og     4:5 PNG of the card (the preview image)
//   GET /api/take?t=<token>&img=story  9:16 PNG for stories / saving
// The card is a snapshot made by create_share(), so both are cacheable forever.
import { admin } from './_lib/supabase.js';
import { renderTake } from './_lib/takeImage.js';
import { CARD_COURSES } from '../src/varkanis/products.js';

const ORIGIN = 'https://www.varkanis.com';

const esc = (s = '') => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plain = (s = '') => s.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();

function snippet(card) {
  return plain(card.text || card.body || card.q || card.title || card.caption
    || (card.items ?? []).map((x) => x.value ?? x).join(' · '));
}

export default async function handler(req, res) {
  const token = (req.query?.t ?? '').toString();
  if (!/^[a-f0-9]{12}$/.test(token)) return res.status(404).send('Not found');

  const { data, error } = await admin().rpc('get_share', { p_token: token });
  const share = data?.[0];
  if (error || !share) return res.status(404).send('Not found');
  const course = CARD_COURSES.find((c) => c.id === share.product_id);
  const title = course?.title ?? 'Varkanis';

  const img = (req.query?.img ?? '').toString();
  if (img === 'og' || img === 'story') {
    try {
      const png = await renderTake({ card: share.card, auto: share.auto, title }, img);
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.status(200).send(png);
    } catch {
      return res.status(500).send('Render failed');
    }
  }

  const text = snippet(share.card);
  const desc = text.length > 180 ? `${text.slice(0, 177)}…` : text;
  const image = `${ORIGIN}/api/take?t=${token}&img=og`;
  const target = `/#t/${token}`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=86400');
  return res.status(200).send(`<!doctype html>
<html lang="es"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Varkanis</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Varkanis">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${ORIGIN}/t/${token}">
<meta property="og:image" content="${image}">
<meta property="og:image:width" content="1080">
<meta property="og:image:height" content="1350">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${image}">
<script>location.replace(${JSON.stringify(target)});</script>
</head><body style="background:#0f0f0f"><a href="${target}" style="color:#fff">${esc(title)}</a></body></html>`);
}
