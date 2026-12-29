export const MIN_SIZE = 20;

export const rectOf = (it) => ({ x: it.x, y: it.y, w: it.w, h: it.h });
export const centerOf = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function unionRect(rects) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of rects) {
    if (!r) continue;
    x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h);
  }
  return x1 === Infinity ? null : { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export const normRect = (a, b) => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y),
});
export const containsRect = (o, i) =>
  i.x >= o.x && i.y >= o.y && i.x + i.w <= o.x + o.w && i.y + i.h <= o.y + o.h;
export const intersectsRect = (a, b) =>
  a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
export const containsPt = (r, p) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

// ── Outlines, in a unit box ────────────────────────────────────────────────

const STAR = (() => {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 0.2 : 0.5;
    return [r * Math.cos(a), r * Math.sin(a)];
  });
  const ys = pts.map((p) => p[1]);
  const y0 = Math.min(...ys), yh = Math.max(...ys) - y0;
  return pts.map(([x, y]) => [x + 0.5, (y - y0) / yh]);
})();

export const POLYS = {
  rect: [[0, 0], [1, 0], [1, 1], [0, 1]],
  diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
  triangle: [[0.5, 0], [1, 1], [0, 1]],
  parallelogram: [[0.22, 0], [1, 0], [0.78, 1], [0, 1]],
  hexagon: [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]],
  star: STAR,
  arrow: [[0, 0.28], [0.62, 0.28], [0.62, 0], [1, 0.5], [0.62, 1], [0.62, 0.72], [0, 0.72]],
};

// Where a shape's text box sits inside it, as fractions: [top, right, bottom, left].
export const TEXT_INSET = {
  rect: [0.08, 0.06, 0.08, 0.06],
  round: [0.08, 0.08, 0.08, 0.08],
  ellipse: [0.16, 0.15, 0.16, 0.15],
  diamond: [0.25, 0.22, 0.25, 0.22],
  triangle: [0.45, 0.24, 0.06, 0.24],
  parallelogram: [0.08, 0.22, 0.08, 0.22],
  hexagon: [0.08, 0.2, 0.08, 0.2],
  star: [0.36, 0.3, 0.26, 0.3],
  arrow: [0.3, 0.38, 0.3, 0.04],
};

const kindOf = (it) => {
  if (it.type !== 'shape') return 'rect';
  return it.kind === 'round' ? 'rect' : it.kind;
};

const cross = (ax, ay, bx, by) => ax * by - ay * bx;

// Point on the item's outline along the ray from its centre towards `toward`.
export function boundaryPoint(it, toward) {
  const r = rectOf(it);
  const c = centerOf(r);
  const dx = toward.x - c.x, dy = toward.y - c.y;
  if (!dx && !dy) return c;
  const kind = kindOf(it);
  if (kind === 'ellipse') {
    const a = r.w / 2 || 1, b = r.h / 2 || 1;
    const k = 1 / Math.sqrt((dx * dx) / (a * a) + (dy * dy) / (b * b));
    return { x: c.x + dx * k, y: c.y + dy * k };
  }
  const poly = (POLYS[kind] || POLYS.rect).map(([px, py]) => ({ x: r.x + px * r.w, y: r.y + py * r.h }));
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const ex = q.x - p.x, ey = q.y - p.y;
    const den = cross(dx, dy, ex, ey);
    if (Math.abs(den) < 1e-9) continue;
    const wx = p.x - c.x, wy = p.y - c.y;
    const t = cross(wx, wy, ex, ey) / den;
    const u = cross(wx, wy, dx, dy) / den;
    if (t > 0 && u >= -1e-9 && u <= 1 + 1e-9 && t < best) best = t;
  }
  if (best === Infinity) return c;
  return { x: c.x + dx * best, y: c.y + dy * best };
}

const DIR = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } };
export const SIDES = ['top', 'right', 'bottom', 'left'];

export function sidePoint(it, side) {
  const c = centerOf(rectOf(it));
  const d = DIR[side];
  return boundaryPoint(it, { x: c.x + d.x * 1e5, y: c.y + d.y * 1e5 });
}

// ── Connectors ─────────────────────────────────────────────────────────────

function resolveEnd(end, byId) {
  if (!end) return null;
  if (end.id) {
    const it = byId.get(end.id);
    if (!it || it.type === 'connector') return null;
    const r = rectOf(it);
    return { it, r, c: centerOf(r), side: DIR[end.side] ? end.side : null };
  }
  if (Number.isFinite(end.x) && Number.isFinite(end.y)) {
    const p = { x: end.x, y: end.y };
    return { r: { x: p.x, y: p.y, w: 0, h: 0 }, c: p };
  }
  return null;
}

const unit = (dx, dy) => {
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
};
const back = (p, u, len) => ({ x: p.x - u.x * len, y: p.y - u.y * len });
export const headLen = (sw) => 9 + sw * 2.4;

const fmt = (n) => Math.round(n * 100) / 100;
const P = (p) => `${fmt(p.x)} ${fmt(p.y)}`;

export function linkGeometry(link, byId) {
  const A = resolveEnd(link.a, byId);
  const B = resolveEnd(link.b, byId);
  if (!A || !B) return null;
  const hl = headLen(link.sw || 2);
  const cutA = link.startHead === 'arrow' ? hl * 0.75 : 0;
  const cutB = link.endHead === 'arrow' ? hl * 0.75 : 0;

  if (link.route === 'elbow' || link.route === 'curve') {
    const dx = B.c.x - A.c.x, dy = B.c.y - A.c.y;
    const gapX = Math.abs(dx) - (A.r.w + B.r.w) / 2;
    const gapY = Math.abs(dy) - (A.r.h + B.r.h) / 2;
    const horiz = gapX >= gapY;
    // A side the user pulled the arrow from (or dropped it on) stays put;
    // otherwise pick the facing sides.
    const sa = A.side || (horiz ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'bottom' : 'top'));
    const sb = B.side || (horiz ? (dx >= 0 ? 'left' : 'right') : (dy >= 0 ? 'top' : 'bottom'));
    const p1 = A.it ? sidePoint(A.it, sa) : A.c;
    const p2 = B.it ? sidePoint(B.it, sb) : B.c;

    if (link.route === 'curve') {
      const k = clamp(dist(p1, p2) * 0.45, 30, 240);
      const da = DIR[sa], db = DIR[sb];
      const c1 = { x: p1.x + da.x * k, y: p1.y + da.y * k };
      const c2 = { x: p2.x + db.x * k, y: p2.y + db.y * k };
      const u2 = unit(p2.x - c2.x, p2.y - c2.y);
      const s1 = unit(p1.x - c1.x, p1.y - c1.y);
      const q1 = back(p1, s1, cutA), q2 = back(p2, u2, cutB);
      const mid = {
        x: (p1.x + 3 * c1.x + 3 * c2.x + p2.x) / 8,
        y: (p1.y + 3 * c1.y + 3 * c2.y + p2.y) / 8,
      };
      return {
        d: `M${P(q1)}C${P(c1)} ${P(c2)} ${P(q2)}`,
        hit: `M${P(p1)}C${P(c1)} ${P(c2)} ${P(p2)}`,
        p1, p2, s1, u2, mid,
        box: unionRect([p1, p2, mid].map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 }))),
      };
    }

    const hA = sa === 'left' || sa === 'right';
    const hB = sb === 'left' || sb === 'right';
    let pts;
    if (hA && hB) {
      const mx = (p1.x + p2.x) / 2;
      pts = [p1, { x: mx, y: p1.y }, { x: mx, y: p2.y }, p2];
    } else if (!hA && !hB) {
      const my = (p1.y + p2.y) / 2;
      pts = [p1, { x: p1.x, y: my }, { x: p2.x, y: my }, p2];
    } else if (hA) {
      pts = [p1, { x: p2.x, y: p1.y }, p2];
    } else {
      pts = [p1, { x: p1.x, y: p2.y }, p2];
    }
    pts = pts.filter((p, i) => i === 0 || dist(p, pts[i - 1]) > 0.01);
    if (pts.length < 2) pts = [p1, p2];
    const n = pts.length;
    const u2 = unit(pts[n - 1].x - pts[n - 2].x, pts[n - 1].y - pts[n - 2].y);
    const s1 = unit(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    const drawn = pts.slice();
    drawn[0] = back(pts[0], s1, Math.min(cutA, dist(pts[0], pts[1]) * 0.9));
    drawn[n - 1] = back(pts[n - 1], u2, Math.min(cutB, dist(pts[n - 1], pts[n - 2]) * 0.9));
    const mid = n === 4
      ? { x: (pts[1].x + pts[2].x) / 2, y: (pts[1].y + pts[2].y) / 2 }
      : { x: (pts[0].x + pts[n - 1].x) / 2, y: (pts[0].y + pts[n - 1].y) / 2 };
    return {
      d: 'M' + drawn.map(P).join('L'),
      hit: 'M' + pts.map(P).join('L'),
      p1, p2, s1, u2, mid,
      box: unionRect(pts.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 }))),
    };
  }

  const p1 = A.it ? (A.side ? sidePoint(A.it, A.side) : boundaryPoint(A.it, B.c)) : A.c;
  const p2 = B.it ? (B.side ? sidePoint(B.it, B.side) : boundaryPoint(B.it, A.c)) : B.c;
  const u2 = unit(p2.x - p1.x, p2.y - p1.y);
  const s1 = { x: -u2.x, y: -u2.y };
  const len = dist(p1, p2);
  const q1 = back(p1, s1, Math.min(cutA, len * 0.45));
  const q2 = back(p2, u2, Math.min(cutB, len * 0.45));
  return {
    d: `M${P(q1)}L${P(q2)}`,
    hit: `M${P(p1)}L${P(p2)}`,
    p1, p2, s1, u2,
    mid: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 },
    box: normRect(p1, p2),
  };
}

export function headPath(tip, u, sw) {
  const len = headLen(sw || 2);
  const hw = len * 0.5;
  const b = back(tip, u, len);
  const px = -u.y, py = u.x;
  return `M${P(tip)}L${fmt(b.x + px * hw)} ${fmt(b.y + py * hw)}L${fmt(b.x - px * hw)} ${fmt(b.y - py * hw)}Z`;
}

// Side whose midpoint is near `p`, for snapping a dropped arrow end; null
// leaves the end floating (auto side).
export function nearSide(it, p, reach) {
  let best = null, bd = Infinity;
  for (const side of SIDES) {
    const d = dist(sidePoint(it, side), p);
    if (d < bd) { bd = d; best = side; }
  }
  return bd <= Math.max(reach, Math.min(it.w, it.h) * 0.22) ? best : null;
}

// World-space bounds of any item (connectors via their path).
export function boundsOf(it, byId) {
  if (it.type === 'connector') {
    const g = linkGeometry(it, byId);
    return g ? g.box : null;
  }
  return rectOf(it);
}

// ── Resize / snapping ──────────────────────────────────────────────────────

export function resizeRect(r0, dir, dx, dy, lock) {
  let x1 = r0.x, y1 = r0.y, x2 = r0.x + r0.w, y2 = r0.y + r0.h;
  if (dir.includes('w')) x1 = Math.min(x1 + dx, x2 - MIN_SIZE);
  if (dir.includes('e')) x2 = Math.max(x2 + dx, x1 + MIN_SIZE);
  if (dir.includes('n')) y1 = Math.min(y1 + dy, y2 - MIN_SIZE);
  if (dir.includes('s')) y2 = Math.max(y2 + dy, y1 + MIN_SIZE);
  let w = x2 - x1, h = y2 - y1;
  if (lock && dir.length === 2) {
    const s = Math.max(w / r0.w, h / r0.h);
    w = r0.w * s; h = r0.h * s;
    if (dir.includes('w')) x1 = x2 - w; else x2 = x1 + w;
    if (dir.includes('n')) y1 = y2 - h; else y2 = y1 + h;
  }
  return { x: x1, y: y1, w, h };
}

// Drag one side of an image to crop it. The picture itself stays put, so
// pulling a side back out reveals what was cut, up to the original edge.
export function cropImage(it, dir, dx, dy) {
  const c = it.crop || { x: 0, y: 0, w: 1, h: 1 };
  const axis = (p, size, cp, cs, d, start) => {
    const full = size / cs;
    const p0 = p - cp * full;
    const min = Math.min(MIN_SIZE, size);
    let a = p, b = p + size;
    if (start) a = Math.max(p0, Math.min(a + d, b - min));
    else b = Math.min(p0 + full, Math.max(b + d, a + min));
    return { p: a, size: b - a, cp: (a - p0) / full, cs: (b - a) / full };
  };
  if (dir === 'e' || dir === 'w') {
    const r = axis(it.x, it.w, c.x, c.w, dx, dir === 'w');
    return { x: r.p, w: r.size, crop: { ...c, x: r.cp, w: r.cs } };
  }
  const r = axis(it.y, it.h, c.y, c.h, dy, dir === 'n');
  return { y: r.p, h: r.size, crop: { ...c, y: r.cp, h: r.cs } };
}

// Smart guides: nudge `r` so one of its edges/centre lines up with another
// item's, within `th`. Returns the correction and the guide segments to draw.
export function snapMove(r, others, th) {
  const mx = [r.x, r.x + r.w / 2, r.x + r.w];
  const my = [r.y, r.y + r.h / 2, r.y + r.h];
  let bx = null, by = null;
  for (const o of others) {
    const ox = [o.x, o.x + o.w / 2, o.x + o.w];
    const oy = [o.y, o.y + o.h / 2, o.y + o.h];
    for (const a of mx) for (const b of ox) {
      const d = b - a;
      if (Math.abs(d) <= th && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, v: b, o };
    }
    for (const a of my) for (const b of oy) {
      const d = b - a;
      if (Math.abs(d) <= th && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, v: b, o };
    }
  }
  const dx = bx ? bx.d : 0, dy = by ? by.d : 0;
  const guides = [];
  if (bx) {
    const y1 = Math.min(r.y + dy, bx.o.y), y2 = Math.max(r.y + dy + r.h, bx.o.y + bx.o.h);
    guides.push({ x1: bx.v, y1, x2: bx.v, y2 });
  }
  if (by) {
    const x1 = Math.min(r.x + dx, by.o.x), x2 = Math.max(r.x + dx + r.w, by.o.x + by.o.w);
    guides.push({ x1, y1: by.v, x2, y2: by.v });
  }
  return { dx, dy, guides };
}
