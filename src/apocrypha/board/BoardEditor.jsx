import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStrings } from '../../strings.jsx';
import { DEFAULT_LINK, DEFAULT_SIZE, createItem, createLink, hasText, newId } from './model.js';
import {
  SIDES, boundsOf, centerOf, clamp, containsPt, containsRect, cropImage, dist, intersectsRect, linkGeometry,
  nearSide, normRect, rectOf, resizeRect, snapMove, unionRect,
} from './geometry.js';
import { FrameView, ImageView, Links, ShapeView, StickyView, TextView } from './items.jsx';
import { ContextBar, Icon, Toolbar } from './chrome.jsx';
import { loadBoard, readCam, saveBoard, writeCam } from './store.js';
import { isImageFile, preferImage, readClipboard, uploadBoardImage } from './image.js';
import './board.css';

const MIN_Z = 0.05;
const MAX_Z = 4;
const HISTORY_MAX = 200;
const LINK_STYLE_KEY = 'lr.board.link';
const LINK_KEYS = ['route', 'stroke', 'sw', 'dash', 'startHead', 'endHead'];
const ALL_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const CORNERS = ['nw', 'ne', 'se', 'sw'];
const SIDE_DIR = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };

const mapOf = (list) => new Map(list.map((i) => [i.id, i]));
const unlockedOf = (list, ids) => {
  const byId = mapOf(list);
  return ids.filter((id) => !byId.get(id)?.lock);
};
const isTyping = (el) => !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

function readLinkStyle() {
  try {
    return { ...DEFAULT_LINK, ...JSON.parse(localStorage.getItem(LINK_STYLE_KEY)) };
  } catch {
    return DEFAULT_LINK;
  }
}

function translate(it, dx, dy) {
  if (it.type !== 'connector') return { ...it, x: it.x + dx, y: it.y + dy };
  const mv = (e) => (e.id ? e : { x: e.x + dx, y: e.y + dy });
  return { ...it, a: mv(it.a), b: mv(it.b) };
}

// Selection plus everything sitting inside any selected frame. Locked items
// stay put when their frame moves; copies take them along.
function expandFrames(list, ids, withLocked = false) {
  const out = new Set(ids);
  for (const id of ids) {
    const f = list.find((i) => i.id === id);
    if (f?.type !== 'frame') continue;
    const fr = rectOf(f);
    for (const it of list) {
      if (it.type !== 'connector' && it.id !== id && (withLocked || !it.lock) && containsPt(fr, centerOf(rectOf(it)))) out.add(it.id);
    }
  }
  return [...out];
}

// Items for copy/duplicate: the set plus connectors running between its
// members; a connector end attached outside the set becomes a free point.
function extract(list, ids) {
  const byId = mapOf(list);
  const set = new Set(ids);
  for (const it of list) {
    if (it.type === 'connector' && it.a.id && it.b.id && set.has(it.a.id) && set.has(it.b.id)) set.add(it.id);
  }
  const out = [];
  for (const it of list) {
    if (!set.has(it.id)) continue;
    if (it.type !== 'connector') { out.push(it); continue; }
    const g = linkGeometry(it, byId);
    if (!g) continue;
    const fix = (e, p) => (e.id && !set.has(e.id) ? { x: p.x, y: p.y } : e);
    out.push({ ...it, a: fix(it.a, g.p1), b: fix(it.b, g.p2) });
  }
  return out;
}

function reid(list, dx, dy) {
  const map = new Map(list.map((it) => [it.id, newId()]));
  const re = (e) => (e.id ? (map.has(e.id) ? { ...e, id: map.get(e.id) } : null) : { x: e.x + dx, y: e.y + dy });
  const out = [];
  for (const { lock, ...it } of list) {
    if (it.type === 'connector') {
      const a = re(it.a), b = re(it.b);
      if (a && b) out.push({ ...it, id: map.get(it.id), a, b });
    } else {
      out.push({ ...it, id: map.get(it.id), x: it.x + dx, y: it.y + dy });
    }
  }
  return { list: out, map };
}

function payloadBounds(list) {
  const rects = [];
  for (const it of list) {
    if (it.type !== 'connector') { rects.push(rectOf(it)); continue; }
    for (const e of [it.a, it.b]) if (!e.id) rects.push({ x: e.x, y: e.y, w: 0, h: 0 });
  }
  return unionRect(rects);
}

function contentBounds(list) {
  const byId = mapOf(list);
  return unionRect(list.map((it) => boundsOf(it, byId)));
}

export default function BoardEditor({ boardId, onClose }) {
  const { t } = useStrings();
  const readOnly = useMemo(() => !window.matchMedia('(min-width: 1024px)').matches, []);
  const canvasRef = useRef(null);
  const fns = useRef({});

  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const loadedRef = useRef(false);
  const [title, setTitleState] = useState('');
  const titleRef = useRef('');
  const [items, setItemsState] = useState([]);
  const itemsRef = useRef(items);
  const [sel, setSelState] = useState([]);
  const selRef = useRef(sel);
  const [cam, setCamState] = useState({ x: 0, y: 0, z: 1 });
  const camRef = useRef(cam);
  const [tool, setToolState] = useState('select');
  const toolRef = useRef(tool);
  const [editing, setEditingState] = useState(null);
  const editingRef = useRef(null);

  const [shapeKind, setShapeKind] = useState('rect');
  const linkStyleRef = useRef(readLinkStyle());
  const [menu, setMenu] = useState(null);
  const [cmenu, setCmenu] = useState(null);
  const [uploading, setUploading] = useState(0);
  const [uploadError, setUploadError] = useState(false);
  const fileRef = useRef(null);
  const pickAt = useRef(null);
  const [framesOpen, setFramesOpen] = useState(false);
  const [marquee, setMarquee] = useState(null);
  const [creating, setCreating] = useState(null);
  const [guides, setGuides] = useState(null);
  const [temp, setTemp] = useState(null);
  const [hoverId, setHoverId] = useState(null);
  const [dragMode, setDragMode] = useState(null);
  const [panning, setPanning] = useState(false);
  const [spaceDown, setSpaceDown] = useState(false);
  const spaceRef = useRef(false);
  const [saveError, setSaveError] = useState(false);
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [, setTick] = useState(0);

  const drag = useRef(null);
  const touches = useRef(new Map());
  const lastDown = useRef(null);
  const lastWorld = useRef(null);
  const hist = useRef({ undo: [], redo: [] });
  const editMark = useRef(null);
  const saveTimer = useRef(null);
  const pending = useRef(false);
  const inflight = useRef(null);

  const setSel = (s) => { selRef.current = s; setSelState(s); };
  const setCam = (c) => { camRef.current = c; setCamState(c); };
  const setTool = (v) => { toolRef.current = v; setToolState(v); };
  const setEditing = (e) => { editingRef.current = e; setEditingState(e); };
  const setTitle = (v) => { titleRef.current = v; setTitleState(v); };

  // ── persistence ─────────────────────────────────────────────────────────

  const flush = () => {
    clearTimeout(saveTimer.current);
    if (!pending.current || readOnly || !loadedRef.current) return inflight.current || Promise.resolve();
    pending.current = false;
    const p = saveBoard(boardId, { title: titleRef.current.trim(), data: { v: 1, items: itemsRef.current } })
      .then(() => setSaveError(false))
      .catch((err) => {
        console.error('board save failed', err);
        pending.current = true;
        setSaveError(true);
      })
      .finally(() => { if (inflight.current === p) inflight.current = null; });
    inflight.current = p;
    return p;
  };

  const scheduleSave = () => {
    if (!loadedRef.current || readOnly) return;
    pending.current = true;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => fns.current.flush(), 700);
  };

  const setItems = (next, save = true) => {
    itemsRef.current = next;
    setItemsState(next);
    if (save) scheduleSave();
  };

  // ── history ─────────────────────────────────────────────────────────────

  const bump = () => setTick((n) => n + 1);
  const pushHistory = (before) => {
    const h = hist.current;
    h.undo.push(before);
    if (h.undo.length > HISTORY_MAX) h.undo.shift();
    h.redo = [];
    bump();
  };
  const commit = (next) => {
    pushHistory(itemsRef.current);
    setItems(next);
  };
  const keepSel = (list) => {
    const ids = new Set(list.map((i) => i.id));
    setSel(selRef.current.filter((id) => ids.has(id)));
  };
  const undo = () => {
    endEdit();
    const h = hist.current;
    if (!h.undo.length) return;
    h.redo.push(itemsRef.current);
    const prev = h.undo.pop();
    setItems(prev);
    keepSel(prev);
    bump();
  };
  const redo = () => {
    endEdit();
    const h = hist.current;
    if (!h.redo.length) return;
    h.undo.push(itemsRef.current);
    const next = h.redo.pop();
    setItems(next);
    keepSel(next);
    bump();
  };

  // ── camera ──────────────────────────────────────────────────────────────

  const screenPt = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const toWorld = (p, c = camRef.current) => ({ x: (p.x - c.x) / c.z, y: (p.y - c.y) / c.z });
  const worldPt = (e) => toWorld(screenPt(e));
  const viewSize = () => ({ w: canvasRef.current.clientWidth, h: canvasRef.current.clientHeight });
  const viewCenter = () => { const s = viewSize(); return { x: s.w / 2, y: s.h / 2 }; };
  const viewRect = () => {
    const s = viewSize();
    const a = toWorld({ x: 0, y: 0 }), b = toWorld({ x: s.w, y: s.h });
    return normRect(a, b);
  };

  const zoomAt = (sp, nz) => {
    const c = camRef.current;
    const z = clamp(nz, MIN_Z, MAX_Z);
    const k = z / c.z;
    setCam({ z, x: sp.x - (sp.x - c.x) * k, y: sp.y - (sp.y - c.y) * k });
  };
  const zoomBy = (f) => zoomAt(viewCenter(), camRef.current.z * f);
  const zoomTo = (z) => zoomAt(viewCenter(), z);
  const fitRect = (r, maxZ = 1) => {
    const s = viewSize();
    const pad = Math.min(80, s.w * 0.04 + 16);
    const z = clamp(Math.min((s.w - pad * 2) / Math.max(r.w, 1), (s.h - pad * 2) / Math.max(r.h, 1)), MIN_Z, maxZ);
    setCam({ z, x: s.w / 2 - (r.x + r.w / 2) * z, y: s.h / 2 - (r.y + r.h / 2) * z });
  };
  const fitAll = () => {
    const b = contentBounds(itemsRef.current);
    if (b) fitRect(b);
    else { const c = viewCenter(); setCam({ x: c.x, y: c.y, z: 1 }); }
  };
  const fitSel = () => {
    const list = itemsRef.current;
    const byId = mapOf(list);
    const s = new Set(selRef.current);
    const b = unionRect(list.filter((i) => s.has(i.id)).map((i) => boundsOf(i, byId)));
    if (b) fitRect(b, 2);
  };

  // ── load ────────────────────────────────────────────────────────────────

  useEffect(() => {
    let alive = true;
    loadBoard(boardId)
      .then((row) => {
        if (!alive) return;
        const list = Array.isArray(row?.data?.items) ? row.data.items : [];
        itemsRef.current = list;
        setItemsState(list);
        setTitle(row?.title || '');
        const stored = readCam(boardId);
        if (stored) setCam(stored);
        else {
          const b = contentBounds(list);
          if (b) fitRect(b);
          else { const c = viewCenter(); setCam({ x: c.x, y: c.y, z: 1 }); }
        }
        loadedRef.current = true;
        setLoaded(true);
      })
      .catch((err) => {
        console.error('board load failed', err);
        if (alive) setLoadFailed(true);
      });
    return () => { alive = false; };
  }, [boardId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!loaded) return undefined;
    const tm = setTimeout(() => writeCam(boardId, cam), 300);
    return () => clearTimeout(tm);
  }, [cam, loaded, boardId]);

  useEffect(() => {
    const f = () => fns.current.flush();
    const vis = () => { if (document.visibilityState === 'hidden') f(); };
    const resize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    const blur = () => { spaceRef.current = false; setSpaceDown(false); };
    window.addEventListener('pagehide', f);
    window.addEventListener('lr:flush-save', f);
    window.addEventListener('resize', resize);
    window.addEventListener('blur', blur);
    document.addEventListener('visibilitychange', vis);
    return () => {
      window.removeEventListener('pagehide', f);
      window.removeEventListener('lr:flush-save', f);
      window.removeEventListener('resize', resize);
      window.removeEventListener('blur', blur);
      document.removeEventListener('visibilitychange', vis);
      f();
    };
  }, []);

  // ── editing text ────────────────────────────────────────────────────────

  const beginEdit = (ed) => {
    editMark.current = { before: itemsRef.current, len: hist.current.undo.length };
    setSel([ed.id]);
    setEditing(ed);
  };

  const endEdit = () => {
    const ed = editingRef.current;
    if (!ed) return;
    setEditing(null);
    const mark = editMark.current;
    editMark.current = null;
    const list = itemsRef.current;
    const it = list.find((x) => x.id === ed.id);
    const untouched = mark && hist.current.undo.length === mark.len;
    if (it && it.type === 'text' && !it.text.trim()) {
      if (untouched && mark.before.some((x) => x.id === it.id)) pushHistory(mark.before);
      setItems(list.filter((x) => x.id !== it.id && !(x.type === 'connector' && (x.a.id === it.id || x.b.id === it.id))));
      setSel([]);
      return;
    }
    const field = ed.field || 'text';
    const prev = mark?.before.find((x) => x.id === ed.id);
    if (untouched && it && prev && (prev[field] || '') !== (it[field] || '')) pushHistory(mark.before);
  };

  const editItem = (it) => {
    if (!it || it.lock) return;
    if (it.type === 'frame') beginEdit({ id: it.id, field: 'title' });
    else if (it.type === 'connector') beginEdit({ id: it.id, field: 'label' });
    else if (hasText(it)) beginEdit({ id: it.id });
  };

  const onText = useCallback((id, field, v) => fns.current.patchQuiet(id, { [field]: v }, true), []);
  const onDone = useCallback(() => fns.current.endEdit(), []);
  const onMeasure = useCallback((id, h) => fns.current.patchQuiet(id, { h }, true), []);
  const patchQuiet = (id, p, save) =>
    setItems(itemsRef.current.map((it) => (it.id === id ? { ...it, ...p } : it)), save);

  // ── drags ───────────────────────────────────────────────────────────────

  const listen = (pointerId, onMove, onUp, mode) => {
    const mv = (e) => { if (e.pointerId === pointerId) onMove(e); };
    const finish = () => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      drag.current = null;
      setDragMode(null);
      onUp();
    };
    const up = (e) => { if (e.pointerId === pointerId) finish(); };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    drag.current = { finish };
    setDragMode(mode);
  };

  const hitItemAt = (w, exclude) => {
    const list = itemsRef.current;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = list.length - 1; i >= 0; i--) {
        const it = list[i];
        if (it.type === 'connector' || exclude.has(it.id)) continue;
        if ((it.type === 'frame') !== (pass === 1)) continue;
        if (containsPt(rectOf(it), w)) return it.id;
      }
    }
    return null;
  };

  const hitsIn = (r) => {
    const list = itemsRef.current;
    const byId = mapOf(list);
    const out = [];
    for (const it of list) {
      if (it.lock) continue;
      const b = boundsOf(it, byId);
      if (!b) continue;
      if (it.type === 'frame' ? containsRect(r, b) : intersectsRect(r, b)) out.push(it.id);
    }
    return out;
  };

  const startPan = (e, sp, onTap) => {
    const c0 = camRef.current;
    let moved = false;
    setPanning(true);
    listen(e.pointerId, (ev) => {
      const p = screenPt(ev);
      if (!moved && dist(p, sp) < 4) return;
      moved = true;
      setCam({ ...c0, x: c0.x + p.x - sp.x, y: c0.y + p.y - sp.y });
    }, () => {
      setPanning(false);
      if (!moved && onTap) onTap();
    }, 'pan');
  };

  const startPinch = () => {
    const ids = [...touches.current.keys()].slice(0, 2);
    const [a0, b0] = ids.map((i) => touches.current.get(i));
    const c0 = camRef.current;
    const d0 = dist(a0, b0) || 1;
    const w = toWorld({ x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 }, c0);
    const mv = (e) => {
      if (!ids.includes(e.pointerId)) return;
      touches.current.set(e.pointerId, screenPt(e));
      const a = touches.current.get(ids[0]), b = touches.current.get(ids[1]);
      if (!a || !b) return;
      const z = clamp((c0.z * dist(a, b)) / d0, MIN_Z, MAX_Z);
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      setCam({ z, x: m.x - w.x * z, y: m.y - w.y * z });
    };
    const up = (e) => {
      if (!ids.includes(e.pointerId)) return;
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const startMarquee = (e, w0, onTap) => {
    const base = e.shiftKey ? unlockedOf(itemsRef.current, selRef.current) : [];
    if (!e.shiftKey) setSel([]);
    let dragged = false;
    listen(e.pointerId, (ev) => {
      const w = worldPt(ev);
      if (dist(w, w0) * camRef.current.z < 3) return;
      dragged = true;
      const r = normRect(w0, w);
      setMarquee(r);
      setSel([...new Set([...base, ...hitsIn(r)])]);
    }, () => {
      setMarquee(null);
      if (!dragged && onTap) onTap();
    }, 'marquee');
  };

  const startMove = (e, id, w0) => {
    let s = unlockedOf(itemsRef.current, selRef.current);
    const was = s.includes(id);
    if (e.shiftKey) {
      if (was) { setSel(s.filter((x) => x !== id)); return; }
      s = [...s, id];
      setSel(s);
    } else if (!was) {
      s = [id];
      setSel(s);
    }
    const before = itemsRef.current;
    let base = before;
    let moving;
    if (e.altKey) {
      const { list: copies, map } = reid(extract(before, expandFrames(before, s, true)), 0, 0);
      base = [...before, ...copies];
      moving = new Set(copies.map((c) => c.id));
      setItems(base, false);
      setSel(s.map((x) => map.get(x)).filter(Boolean));
    } else {
      moving = new Set(expandFrames(base, s));
    }
    const byId0 = mapOf(base);
    const r0 = unionRect([...moving].map((i) => byId0.get(i)).filter((it) => it && it.type !== 'connector').map(rectOf));
    const z = camRef.current.z;
    const vis = viewRect();
    const others = base
      .filter((it) => !moving.has(it.id) && it.type !== 'connector')
      .map(rectOf)
      .filter((r) => intersectsRect(r, vis));
    let moved = false;
    listen(e.pointerId, (ev) => {
      const w = worldPt(ev);
      let dx = w.x - w0.x, dy = w.y - w0.y;
      if (!moved && Math.hypot(dx, dy) * z < 3) return;
      moved = true;
      let g = null;
      if (r0 && !(ev.ctrlKey || ev.metaKey)) {
        const sn = snapMove({ ...r0, x: r0.x + dx, y: r0.y + dy }, others, 6 / z);
        dx += sn.dx;
        dy += sn.dy;
        if (sn.guides.length) g = sn.guides;
      }
      setGuides(g);
      setItems(base.map((it) => (moving.has(it.id) ? translate(it, dx, dy) : it)), false);
    }, () => {
      setGuides(null);
      if (moved) { pushHistory(before); scheduleSave(); return; }
      if (e.altKey) { setItems(before, false); setSel(s); }
      if (!e.shiftKey && was && s.length > 1) setSel([id]);
    }, 'move');
  };

  const startResize = (e, dir, w0) => {
    const before = itemsRef.current;
    const byId0 = mapOf(before);
    const chosen = selRef.current.map((i) => byId0.get(i)).filter(Boolean);
    const boxes = chosen.filter((it) => it.type !== 'connector');
    if (!boxes.length) return;
    const single = chosen.length === 1 ? chosen[0] : null;
    const r0 = unionRect(boxes.map(rectOf));
    let changed = false;
    listen(e.pointerId, (ev) => {
      const w = worldPt(ev);
      const dx = w.x - w0.x, dy = w.y - w0.y;
      changed = true;
      let next;
      if (single) {
        let p;
        if (single.type === 'text') {
          if (dir === 'e' || dir === 'w') {
            const r = resizeRect(r0, dir, dx, 0, false);
            p = { x: r.x, w: r.w };
          } else {
            const r = resizeRect(r0, dir, dx, dy, true);
            p = { x: r.x, y: r.y, w: r.w, size: Math.max(4, Math.round(single.size * (r.w / r0.w) * 10) / 10) };
          }
        } else if (single.type === 'image' && dir.length === 1) {
          p = cropImage(single, dir, dx, dy);
        } else {
          p = resizeRect(r0, dir, dx, dy, single.type === 'sticky' || single.type === 'image' || ev.shiftKey);
        }
        next = before.map((x) => (x.id === single.id ? { ...x, ...p } : x));
      } else {
        const r = resizeRect(r0, dir, dx, dy, true);
        const k = r.w / r0.w;
        const ax = dir.includes('w') ? r0.x + r0.w : r0.x;
        const ay = dir.includes('n') ? r0.y + r0.h : r0.y;
        const sc = (px, py) => ({ x: ax + (px - ax) * k, y: ay + (py - ay) * k });
        const ids = new Set(chosen.map((c) => c.id));
        next = before.map((x) => {
          if (!ids.has(x.id)) return x;
          if (x.type === 'connector') {
            const f = (end) => (end.id ? end : sc(end.x, end.y));
            return { ...x, a: f(x.a), b: f(x.b) };
          }
          const p = sc(x.x, x.y);
          const o = { ...x, x: p.x, y: p.y, w: x.w * k, h: x.h * k };
          if (x.size) o.size = Math.max(4, Math.round(x.size * k * 10) / 10);
          return o;
        });
      }
      setItems(next, false);
    }, () => { if (changed) { pushHistory(before); scheduleSave(); } }, 'resize');
  };

  const frameTitle = () => `${t('pizarra.frame')} ${itemsRef.current.filter((i) => i.type === 'frame').length + 1}`;

  const startCreate = (e, type, w0) => {
    let r = null;
    const kind = shapeKind;
    listen(e.pointerId, (ev) => {
      const w = worldPt(ev);
      if (dist(w, w0) * camRef.current.z < 4) return;
      let nr = normRect(w0, w);
      if (type === 'text') nr = { x: nr.x, y: w0.y - 17, w: nr.w, h: 34 };
      r = nr;
      setCreating(nr);
    }, () => {
      setCreating(null);
      const def = DEFAULT_SIZE[type];
      let rect = r && r.w >= 20 && (type === 'text' || r.h >= 20) ? r : null;
      if (!rect) {
        rect = type === 'text'
          ? { x: w0.x, y: w0.y - def.h / 2, w: def.w, h: def.h }
          : { x: w0.x - def.w / 2, y: w0.y - def.h / 2, w: def.w, h: def.h };
      }
      const opts = type === 'shape' ? { kind } : type === 'frame' ? { title: frameTitle() } : {};
      const it = createItem(type, rect, opts);
      commit([...itemsRef.current, it]);
      setTool('select');
      if (type === 'text') beginEdit({ id: it.id });
      else setSel([it.id]);
    }, 'create');
  };

  // A copy of `src` (style, size, no text) placed with its near edge at `p`;
  // `side` is that near edge, where the arrow comes in.
  const chainClone = (src, p) => {
    const c = centerOf(rectOf(src));
    const dx = p.x - c.x, dy = p.y - c.y;
    let x, y, side;
    if (Math.abs(dx) >= Math.abs(dy)) {
      x = dx >= 0 ? p.x : p.x - src.w; y = p.y - src.h / 2; side = dx >= 0 ? 'left' : 'right';
    } else {
      y = dy >= 0 ? p.y : p.y - src.h; x = p.x - src.w / 2; side = dy >= 0 ? 'top' : 'bottom';
    }
    return { item: { ...src, id: newId(), x, y, text: '' }, side };
  };

  // End attached to `id`, pinned to a side when `w` lands near its midpoint.
  const attachTo = (id, w) => {
    const it = itemsRef.current.find((x) => x.id === id);
    const side = it ? nearSide(it, w, 24 / camRef.current.z) : null;
    return side ? { id, side } : { id };
  };

  const startConnect = (e, fromId, w0, side) => {
    const style = linkStyleRef.current;
    const a = !fromId ? { x: w0.x, y: w0.y } : side ? { id: fromId, side } : attachTo(fromId, w0);
    const excl = new Set(fromId ? [fromId] : []);
    let end = null, over = null;
    listen(e.pointerId, (ev) => {
      const w = worldPt(ev);
      if (!end && dist(w, w0) * camRef.current.z < 6) return;
      end = w;
      over = hitItemAt(w, excl);
      setHoverId(over);
      setTemp({ ...createLink(a, over ? attachTo(over, w) : { x: w.x, y: w.y }, style), id: '__temp' });
    }, () => {
      setTemp(null);
      setHoverId(null);
      const list = itemsRef.current;
      const src = fromId ? list.find((x) => x.id === fromId) : null;
      let extra = null, b;
      if (!end) {
        // A click on a side dot drops a connected copy next to the item.
        if (!side || !src) { setTool('select'); return; }
        const [ux, uy] = SIDE_DIR[side];
        const c = centerOf(rectOf(src));
        const gap = 80;
        const cl = chainClone(src, { x: c.x + ux * (src.w / 2 + gap), y: c.y + uy * (src.h / 2 + gap) });
        extra = cl.item;
        b = { id: extra.id, side: cl.side };
      } else if (over) {
        b = attachTo(over, end);
      } else if (side && src) {
        const cl = chainClone(src, end);
        extra = cl.item;
        b = { id: extra.id, side: cl.side };
      } else {
        b = { x: end.x, y: end.y };
      }
      const link = createLink(a, b, style);
      commit(extra ? [...list, extra, link] : [...list, link]);
      setTool('select');
      if (extra) beginEdit({ id: extra.id });
      else setSel([link.id]);
    }, 'connect');
  };

  const startEndDrag = (e, which) => {
    const id = selRef.current[0];
    const before = itemsRef.current;
    const link = before.find((x) => x.id === id);
    if (!link || link.type !== 'connector') return;
    const other = which === 'a' ? link.b : link.a;
    const excl = new Set(other.id ? [other.id] : []);
    let moved = false;
    listen(e.pointerId, (ev) => {
      const w = worldPt(ev);
      moved = true;
      const over = hitItemAt(w, excl);
      setHoverId(over);
      const endV = over ? attachTo(over, w) : { x: w.x, y: w.y };
      setItems(before.map((x) => (x.id === id ? { ...x, [which]: endV } : x)), false);
    }, () => {
      setHoverId(null);
      if (moved) { pushHistory(before); scheduleSave(); }
    }, 'cend');
  };

  const onDouble = (it, wp, isTitle) => {
    if (!it) {
      const def = DEFAULT_SIZE.text;
      const s = createItem('text', { x: wp.x, y: wp.y - def.h / 2, w: def.w, h: def.h });
      commit([...itemsRef.current, s]);
      beginEdit({ id: s.id });
      return;
    }
    if (it.type === 'frame' && !isTitle) return;
    editItem(it);
  };

  const onPointerDown = (e) => {
    if (!loaded) return;
    const sp = screenPt(e);
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, sp);
      if (touches.current.size === 2) {
        drag.current?.finish();
        startPinch();
        return;
      }
      if (touches.current.size > 2) return;
    }
    if (menu) setMenu(null);
    if (cmenu) setCmenu(null);
    if (framesOpen) setFramesOpen(false);
    const target = e.target;
    if (editingRef.current) {
      if (target.closest('[contenteditable]')) return;
      endEdit();
    }
    if (isTyping(document.activeElement)) document.activeElement.blur();
    const wp = toWorld(sp);
    if (readOnly || e.button === 1 || e.button === 2 || spaceRef.current || toolRef.current === 'hand') {
      e.preventDefault();
      // Right button: drag pans (as in Miro), a plain click opens the menu.
      const tap = !readOnly && e.button === 2 && e.pointerType === 'mouse'
        ? () => setCmenu({ sp, at: wp }) : null;
      startPan(e, sp, tap);
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();

    const handle = target.closest('[data-handle]');
    if (handle) { startResize(e, handle.dataset.handle, wp); return; }
    const anchor = target.closest('[data-anchor]');
    if (anchor) { startConnect(e, selRef.current[0], wp, anchor.dataset.anchor); return; }
    const cend = target.closest('[data-cend]');
    if (cend) { startEndDrag(e, cend.dataset.cend); return; }

    const tl = toolRef.current;
    if (tl === 'shape' || tl === 'text' || tl === 'frame') { startCreate(e, tl, wp); return; }

    const hit = target.closest('[data-id],[data-ftitle]');
    const isTitle = !!hit?.dataset.ftitle;
    const id = hit ? hit.dataset.id || hit.dataset.ftitle : null;
    const hitItem = id ? itemsRef.current.find((x) => x.id === id) : null;
    if (tl === 'connector') {
      startConnect(e, hitItem && hitItem.type !== 'connector' ? hitItem.id : null, wp, null);
      return;
    }

    const now = performance.now();
    const key = (isTitle ? 't:' : '') + (hitItem ? id : '');
    const prev = lastDown.current;
    if (prev && now - prev.t < 350 && prev.key === key && dist(prev.sp, sp) < 6) {
      lastDown.current = null;
      onDouble(hitItem, wp, isTitle);
      return;
    }
    lastDown.current = { t: now, key, sp };
    // A click on a locked item picks its whole group; a drag from it is a
    // marquee, so a locked background doesn't get in the way.
    if (hitItem?.lock) {
      const g = hitItem.lock;
      startMarquee(e, wp, () => setSel(itemsRef.current.filter((x) => x.lock === g).map((x) => x.id)));
    } else if (hitItem) startMove(e, hitItem.id, wp);
    else startMarquee(e, wp);
  };

  const onCanvasMove = (e) => { lastWorld.current = worldPt(e); };
  const onCanvasLeave = () => { lastWorld.current = null; };

  // ── commands ────────────────────────────────────────────────────────────

  const removeIds = (ids) => {
    const s = new Set(ids);
    if (!s.size) return;
    commit(itemsRef.current.filter((it) =>
      !s.has(it.id) && !(it.type === 'connector' && ((it.a.id && s.has(it.a.id)) || (it.b.id && s.has(it.b.id))))));
    setSel([]);
  };
  const removeSel = () => removeIds(unlockedOf(itemsRef.current, selRef.current));

  // Locks the selection as one group; on a locked selection, unlocks its groups.
  const toggleLock = () => {
    const list = itemsRef.current;
    const byId = mapOf(list);
    const chosen = selRef.current.map((id) => byId.get(id)).filter(Boolean);
    if (!chosen.length) return;
    endEdit();
    if (chosen.every((it) => it.lock)) {
      const groups = new Set(chosen.map((it) => it.lock));
      commit(list.map((it) => {
        if (!groups.has(it.lock)) return it;
        const { lock, ...rest } = it;
        return rest;
      }));
      return;
    }
    const g = newId();
    const ids = new Set(chosen.map((it) => it.id));
    commit(list.map((it) => (ids.has(it.id) ? { ...it, lock: g } : it)));
  };

  const reorder = (front) => {
    const s = new Set(selRef.current);
    if (!s.size) return;
    const list = itemsRef.current;
    const moving = list.filter((i) => s.has(i.id));
    const rest = list.filter((i) => !s.has(i.id));
    commit(front ? [...rest, ...moving] : [...moving, ...rest]);
  };

  const duplicate = () => {
    const list = itemsRef.current;
    const s = selRef.current;
    if (!s.length) return;
    const { list: copies, map } = reid(extract(list, expandFrames(list, s, true)), 24, 24);
    commit([...list, ...copies]);
    setSel(s.map((x) => map.get(x)).filter(Boolean));
  };

  const pasteAt = () => lastWorld.current || toWorld(viewCenter());

  const pasteItems = (payload) => {
    const b = payloadBounds(payload);
    if (!b) return;
    const at = pasteAt();
    const { list: copies } = reid(payload, at.x - (b.x + b.w / 2), at.y - (b.y + b.h / 2));
    commit([...itemsRef.current, ...copies]);
    setSel(copies.map((c) => c.id));
  };

  const pasteText = (text) => {
    const at = pasteAt();
    const it = createItem('text', { x: at.x - 160, y: at.y - 17, w: 320, h: 34 }, { text: text.trim() });
    commit([...itemsRef.current, it]);
    setSel([it.id]);
  };

  // Lands centred on `at`, at its 1x size (retina screenshots are 2x), shrunk
  // to fit in most of the view. Several files fan out diagonally.
  const insertImages = async (files, at) => {
    const imgs = files.filter(isImageFile);
    if (!imgs.length || readOnly) return;
    setUploadError(false);
    setUploading((n) => n + imgs.length);
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    let i = 0;
    for (const f of imgs) {
      try {
        const up = await uploadBoardImage(f);
        const z = camRef.current.z;
        const vs = viewSize();
        let w = up.w / dpr, h = up.h / dpr;
        const k = Math.min(1, (vs.w * 0.6) / z / w, (vs.h * 0.6) / z / h);
        w *= k; h *= k;
        const off = i++ * 24 / z;
        const it = createItem('image', { x: at.x - w / 2 + off, y: at.y - h / 2 + off, w, h }, { src: up.src });
        commit([...itemsRef.current, it]);
        setSel([it.id]);
      } catch (err) {
        console.error('board image upload failed', err);
        setUploadError(true);
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const pasteFromMenu = async (at) => {
    setCmenu(null);
    let clip;
    try {
      clip = await readClipboard();
    } catch (err) {
      console.error('clipboard read failed', err);
      return;
    }
    if (preferImage(clip.files, clip.text)) { insertImages(clip.files, at); return; }
    lastWorld.current = at;
    pasteClipText(clip.text);
  };

  const pasteClipText = (text) => {
    let payload = null;
    try {
      const o = JSON.parse(text);
      if (o && o.apocryphaBoard && Array.isArray(o.items)) payload = o.items;
    } catch {}
    if (payload) pasteItems(payload);
    else if (text.trim()) pasteText(text);
  };

  const nudge = (dx, dy) => {
    const s = new Set(unlockedOf(itemsRef.current, selRef.current));
    commit(itemsRef.current.map((it) => (s.has(it.id) ? translate(it, dx, dy) : it)));
  };

  const patchSel = (type, p) => {
    const s = new Set(unlockedOf(itemsRef.current, selRef.current));
    commit(itemsRef.current.map((it) =>
      s.has(it.id) && (!type || it.type === type) ? { ...it, ...(typeof p === 'function' ? p(it) : p) } : it));
    if (type === 'connector' && typeof p === 'object') {
      const keep = Object.fromEntries(Object.entries(p).filter(([k]) => LINK_KEYS.includes(k)));
      linkStyleRef.current = { ...linkStyleRef.current, ...keep };
      try { localStorage.setItem(LINK_STYLE_KEY, JSON.stringify(linkStyleRef.current)); } catch {}
    }
  };

  const close = () => {
    endEdit();
    Promise.resolve(flush()).finally(onClose);
  };

  // ── keyboard / clipboard / wheel ────────────────────────────────────────

  const onKeyDown = (e) => {
    if (isTyping(e.target)) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (e.code === 'Space') {
      e.preventDefault();
      if (!spaceRef.current) { spaceRef.current = true; setSpaceDown(true); }
      return;
    }
    if (mod && (k === '=' || k === '+')) { e.preventDefault(); zoomBy(1.25); return; }
    if (mod && k === '-') { e.preventDefault(); zoomBy(0.8); return; }
    if (mod && k === '0') { e.preventDefault(); zoomTo(1); return; }
    if (e.shiftKey && e.code === 'Digit1') { e.preventDefault(); fitAll(); return; }
    if (e.shiftKey && e.code === 'Digit2') { e.preventDefault(); fitSel(); return; }
    if (k === 'escape') {
      setMenu(null);
      setCmenu(null);
      setFramesOpen(false);
      if (toolRef.current !== 'select') setTool('select');
      else setSel([]);
      return;
    }
    if (readOnly || !loadedRef.current) return;
    if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && k === 'y') { e.preventDefault(); redo(); return; }
    if (mod && k === 'a') { e.preventDefault(); setSel(itemsRef.current.filter((i) => !i.lock).map((i) => i.id)); return; }
    if (mod && e.shiftKey && k === 'l') { e.preventDefault(); toggleLock(); return; }
    if (mod && k === 'd') { e.preventDefault(); duplicate(); return; }
    if (mod && e.code === 'BracketRight') { e.preventDefault(); reorder(true); return; }
    if (mod && e.code === 'BracketLeft') { e.preventDefault(); reorder(false); return; }
    if (mod) return;
    if (k === 'delete' || k === 'backspace') { e.preventDefault(); removeSel(); return; }
    if ((k === 'enter' || k === 'f2') && selRef.current.length === 1) {
      e.preventDefault();
      editItem(itemsRef.current.find((i) => i.id === selRef.current[0]));
      return;
    }
    const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
    if (arrows[k] && selRef.current.length) {
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      nudge(arrows[k][0] * step, arrows[k][1] * step);
      return;
    }
    if (e.altKey) return;
    const tools = { v: 'select', h: 'hand', t: 'text', s: 'shape', l: 'connector', f: 'frame' };
    if (tools[k]) { setTool(tools[k]); setMenu(null); }
  };

  const onKeyUp = (e) => {
    if (e.code === 'Space') { spaceRef.current = false; setSpaceDown(false); }
  };

  const onCopy = (e) => {
    if (isTyping(e.target) || !selRef.current.length) return false;
    const list = itemsRef.current;
    const payload = extract(list, expandFrames(list, selRef.current, true));
    e.clipboardData.setData('text/plain', JSON.stringify({ apocryphaBoard: 1, items: payload }));
    e.preventDefault();
    return true;
  };
  const onCut = (e) => {
    if (readOnly) return;
    if (onCopy(e)) removeIds(expandFrames(itemsRef.current, unlockedOf(itemsRef.current, selRef.current)));
  };
  const onPaste = (e) => {
    if (readOnly || !loadedRef.current || isTyping(e.target)) return;
    const text = e.clipboardData.getData('text/plain');
    const files = [...e.clipboardData.files].filter(isImageFile);
    if (preferImage(files, text)) {
      e.preventDefault();
      insertImages(files, pasteAt());
      return;
    }
    if (!text) return;
    e.preventDefault();
    pasteClipText(text);
  };

  fns.current = {
    flush, endEdit, patchQuiet, zoomAt, setCam, screenPt,
    onKeyDown, onKeyUp, onCopy, onCut, onPaste,
  };

  useEffect(() => {
    const kd = (e) => fns.current.onKeyDown(e);
    const ku = (e) => fns.current.onKeyUp(e);
    const cp = (e) => fns.current.onCopy(e);
    const ct = (e) => fns.current.onCut(e);
    const ps = (e) => fns.current.onPaste(e);
    const tu = (e) => touches.current.delete(e.pointerId);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    document.addEventListener('copy', cp);
    document.addEventListener('cut', ct);
    document.addEventListener('paste', ps);
    window.addEventListener('pointerup', tu);
    window.addEventListener('pointercancel', tu);
    return () => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      document.removeEventListener('copy', cp);
      document.removeEventListener('cut', ct);
      document.removeEventListener('paste', ps);
      window.removeEventListener('pointerup', tu);
      window.removeEventListener('pointercancel', tu);
    };
  }, []);

  useEffect(() => {
    const el = canvasRef.current;
    const onWheel = (e) => {
      e.preventDefault();
      const f = fns.current;
      const c = camRef.current;
      const lines = e.deltaMode === 1;
      // A notched mouse wheel zooms (as in Miro); trackpad scroll pans,
      // trackpad pinch arrives as ctrl+wheel and zooms.
      const mouse = lines || (e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50);
      if (e.ctrlKey || e.metaKey || mouse) {
        const dy = lines ? e.deltaY * 33 : e.deltaY;
        const k = clamp(-dy * (mouse ? 0.0018 : 0.01), -0.5, 0.5);
        f.zoomAt(f.screenPt(e), c.z * Math.exp(k));
      } else {
        f.setCam({ ...c, x: c.x - e.deltaX, y: c.y - e.deltaY });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // ── render ──────────────────────────────────────────────────────────────

  const byId = useMemo(() => mapOf(items), [items]);
  const selItems = useMemo(() => {
    const s = new Set(sel);
    return items.filter((i) => s.has(i.id));
  }, [items, sel]);
  const selBox = useMemo(() => unionRect(selItems.map((it) => boundsOf(it, byId))), [selItems, byId]);
  const frames = useMemo(() => items.filter((i) => i.type === 'frame'), [items]);

  const sr = (r) => ({ left: r.x * cam.z + cam.x, top: r.y * cam.z + cam.y, width: r.w * cam.z, height: r.h * cam.z });
  const spt = (p) => ({ x: p.x * cam.z + cam.x, y: p.y * cam.z + cam.y });

  const single = selItems.length === 1 ? selItems[0] : null;
  const showSel = !readOnly && selItems.length > 0;
  const lockedSel = selItems.length > 0 && selItems.every((i) => i.lock);
  const idle = !dragMode;

  let handles = [];
  if (showSel && idle && !editing && !lockedSel) {
    if (single?.type === 'connector') handles = [];
    else if (single?.type === 'sticky') handles = CORNERS;
    else if (single?.type === 'image') {
      // A crop bar needs room between the corner dots.
      const wide = single.w * cam.z >= 56, tall = single.h * cam.z >= 56;
      handles = [...CORNERS, ...(wide ? ['n', 's'] : []), ...(tall ? ['e', 'w'] : [])];
    }
    else if (single?.type === 'text') handles = [...CORNERS, 'e', 'w'];
    else if (single) handles = ALL_HANDLES;
    else if (selItems.some((i) => i.type !== 'connector')) handles = CORNERS;
  }
  const showAnchors = showSel && idle && !editing && !lockedSel && tool === 'select' && single && hasText(single);
  const linkGeo = showSel && !lockedSel && single?.type === 'connector' ? linkGeometry(single, byId) : null;

  let ctxPos = null;
  if (showSel && selBox && (idle || dragMode === 'marquee')) {
    const sb = sr(selBox);
    const lift = single?.type === 'frame' ? 30 : 0;
    // Clear of the side dots (18px out, 7px radius) above and below.
    let y = sb.top - 74 - lift;
    let below = false;
    if (y < 64) { y = sb.top + sb.height + 34; below = true; }
    if (y > vp.h - 64) { y = 64; below = true; }
    ctxPos = { x: clamp(sb.left + sb.width / 2, 220, vp.w - 220), y, up: !below && y > vp.h * 0.55 };
  }

  let grid = 24 * cam.z;
  while (grid < 12) grid *= 4;
  while (grid > 96) grid /= 4;

  const editId = editing?.id;
  const hoverItem = hoverId ? byId.get(hoverId) : null;
  const canUndo = hist.current.undo.length > 0;
  const canRedo = hist.current.redo.length > 0;

  const canvasClass = [
    'wb-canvas',
    `tool-${readOnly ? 'hand' : tool}`,
    panning ? 'panning' : '',
    spaceDown ? 'space' : '',
  ].join(' ');

  return createPortal(
    <div className={`wb${readOnly ? ' wb--ro' : ''}`}>
      <div
        ref={canvasRef}
        className={canvasClass}
        style={{ backgroundSize: `${grid}px ${grid}px`, backgroundPosition: `${cam.x}px ${cam.y}px` }}
        onPointerDown={onPointerDown}
        onPointerMove={onCanvasMove}
        onPointerLeave={onCanvasLeave}
        onContextMenu={(e) => e.preventDefault()}
        onDragOver={(e) => { if (!readOnly && e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
        onDrop={(e) => {
          if (readOnly || !loaded) return;
          e.preventDefault();
          insertImages([...e.dataTransfer.files], worldPt(e));
        }}
      >
        <div
          className="wb-world"
          style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})`, '--z': cam.z }}
        >
          {items.map((it) => (it.type === 'frame'
            ? <FrameView key={it.id} it={it} editing={editId === it.id ? editing : null} onText={onText} onDone={onDone} />
            : null))}
          {items.map((it) => {
            const ed = editId === it.id ? editing : null;
            if (it.type === 'sticky') return <StickyView key={it.id} it={it} editing={ed} onText={onText} onDone={onDone} />;
            if (it.type === 'text') return <TextView key={it.id} it={it} editing={ed} onText={onText} onDone={onDone} onMeasure={onMeasure} />;
            if (it.type === 'shape') return <ShapeView key={it.id} it={it} editing={ed} onText={onText} onDone={onDone} />;
            if (it.type === 'image') return <ImageView key={it.id} it={it} />;
            return null;
          })}
          <Links items={items} byId={byId} z={cam.z} sel={sel} editingId={editId} onText={onText} onDone={onDone} temp={temp} />
        </div>

        <div className="wb-overlay">
          {showSel && selItems.length > 1 && selItems.map((it) => (
            it.type === 'connector' ? null : <div key={it.id} className="wb-sel-item" style={sr(rectOf(it))} />
          ))}
          {showSel && selBox && single?.type !== 'connector' && (
            <div className={`wb-selbox${editing ? ' editing' : ''}${lockedSel ? ' locked' : ''}`} style={sr(selBox)}>
              {handles.map((h) => <div key={h} className={`wb-handle wb-handle--${h}${single?.type === 'image' && h.length === 1 ? ' wb-handle--crop' : ''}`} data-handle={h} />)}
            </div>
          )}
          {showAnchors && SIDES.map((side) => {
            const r = sr(rectOf(single));
            const [ux, uy] = SIDE_DIR[side];
            const x = r.left + r.width / 2 + ux * (r.width / 2 + 18);
            const y = r.top + r.height / 2 + uy * (r.height / 2 + 18);
            return <div key={side} className="wb-anchor" data-anchor={side} style={{ left: x, top: y }} />;
          })}
          {linkGeo && idle && ['a', 'b'].map((w) => {
            const p = spt(w === 'a' ? linkGeo.p1 : linkGeo.p2);
            return <div key={w} className="wb-cend" data-cend={w} style={{ left: p.x, top: p.y }} />;
          })}
          {hoverItem && <div className="wb-hover" style={sr(rectOf(hoverItem))} />}
          {marquee && <div className="wb-marquee" style={sr(marquee)} />}
          {creating && <div className="wb-creating" style={sr(creating)} />}
          {guides && (
            <svg className="wb-guides" width={vp.w} height={vp.h}>
              {guides.map((g, i) => {
                const a = spt({ x: g.x1, y: g.y1 }), b = spt({ x: g.x2, y: g.y2 });
                return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />;
              })}
            </svg>
          )}
        </div>
      </div>

      <div className="wb-panel wb-top">
        <button type="button" className="wb-btn" onClick={close} aria-label={t('pizarra.back')}><Icon name="arrowLeft" /></button>
        {readOnly ? (
          <span className="wb-title wb-title--ro">{title || t('pizarra.untitled')}</span>
        ) : (
          <input
            className="wb-title"
            value={title}
            placeholder={t('pizarra.untitled')}
            maxLength={80}
            disabled={!loaded}
            style={{ width: `${Math.max(9, (title || t('pizarra.untitled')).length + 1)}ch` }}
            onChange={(e) => { setTitle(e.target.value); scheduleSave(); }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }}
          />
        )}
        {uploading > 0 && <span className="wb-note">{t('pizarra.uploading')}</span>}
        {uploadError && !uploading && <span className="wb-err">{t('pizarra.uploadError')}</span>}
        {(saveError || loadFailed) && (
          <span className="wb-err" title={loadFailed ? t('pizarra.loadError') : t('pizarra.saveError')}>
            {loadFailed ? t('pizarra.loadError') : t('pizarra.saveError')}
          </span>
        )}
      </div>

      {frames.length > 0 && (
        <div className="wb-panel wb-frames">
          <button type="button" className={`wb-btn${framesOpen ? ' on' : ''}`} title={t('pizarra.frames')} aria-label={t('pizarra.frames')}
            onClick={() => setFramesOpen((o) => !o)}>
            <Icon name="frames" />
          </button>
          {framesOpen && (
            <div className="wb-pop wb-pop--frames">
              {frames.map((f) => (
                <button key={f.id} type="button" className="wb-list-item"
                  onClick={() => { fitRect(rectOf(f), 2); setFramesOpen(false); }}>
                  {f.title || t('pizarra.frame')}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {!readOnly && loaded && (
        <>
          <Toolbar
            tool={tool}
            setTool={setTool}
            shapeKind={shapeKind}
            setShapeKind={setShapeKind}
            menu={menu}
            setMenu={setMenu}
            t={t}
          />
          <ContextBar
            items={selItems}
            pos={ctxPos}
            onPatch={patchSel}
            onFront={() => reorder(true)}
            onBack={() => reorder(false)}
            onDup={duplicate}
            onDelete={removeSel}
            locked={lockedSel}
            onLock={toggleLock}
            menu={menu}
            setMenu={setMenu}
            t={t}
          />
          {cmenu && (
            <div
              className="wb-panel wb-cmenu"
              style={{ left: Math.min(cmenu.sp.x, vp.w - 200), top: Math.min(cmenu.sp.y, vp.h - 96) }}
              onMouseDown={(e) => e.preventDefault()}
              onContextMenu={(e) => e.preventDefault()}
            >
              <button type="button" className="wb-list-item" onClick={() => pasteFromMenu(cmenu.at)}>
                {t('pizarra.paste')}<span className="wb-kbd">Ctrl+V</span>
              </button>
              <button type="button" className="wb-list-item"
                onClick={() => { pickAt.current = cmenu.at; setCmenu(null); fileRef.current?.click(); }}>
                {t('pizarra.uploadImage')}
              </button>
            </div>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              const files = [...e.target.files];
              e.target.value = '';
              insertImages(files, pickAt.current || toWorld(viewCenter()));
            }}
          />
          <div className="wb-panel wb-history" onMouseDown={(e) => e.preventDefault()}>
            <button type="button" className="wb-btn" disabled={!canUndo} title={t('pizarra.undo')} aria-label={t('pizarra.undo')} onClick={undo}><Icon name="undo" /></button>
            <button type="button" className="wb-btn" disabled={!canRedo} title={t('pizarra.redo')} aria-label={t('pizarra.redo')} onClick={redo}><Icon name="redo" /></button>
          </div>
        </>
      )}

      <div className="wb-panel wb-zoom" onMouseDown={(e) => e.preventDefault()}>
        <button type="button" className="wb-btn" title={t('pizarra.zoomOut')} aria-label={t('pizarra.zoomOut')} onClick={() => zoomBy(0.8)}><Icon name="minus" /></button>
        <button type="button" className="wb-zoom-pct" title="100%" onClick={() => zoomTo(1)}>{Math.round(cam.z * 100)}%</button>
        <button type="button" className="wb-btn" title={t('pizarra.zoomIn')} aria-label={t('pizarra.zoomIn')} onClick={() => zoomBy(1.25)}><Icon name="plus" /></button>
        <button type="button" className="wb-btn" title={t('pizarra.fit')} aria-label={t('pizarra.fit')} onClick={fitAll}><Icon name="fit" /></button>
      </div>
    </div>,
    document.body,
  );
}
