import { useLayoutEffect, useRef, useState } from 'react';

// Pointer-based drag-to-reorder for vertical lists (works with touch). A drag
// stays inside one list, identified by `listKey`; on release `onCommit(ids)`
// gets that list's ids in their new order. Rows glide into place (FLIP).
export default function useDragReorder(onCommit, onStart) {
  const rowRefs = useRef(new Map());
  const setRowRef = (id) => (el) => { if (el) rowRefs.current.set(id, el); else rowRefs.current.delete(id); };
  const [drag, setDrag] = useState(null); // { listKey, order:[ids], id }
  const pid = useRef(null);

  const start = (e, listKey, ids, id) => {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    pid.current = e.pointerId;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    onStart?.();
    setDrag({ listKey, order: [...ids], id });
  };
  const move = (e) => {
    if (!drag || e.pointerId !== pid.current) return;
    e.preventDefault();
    const y = e.clientY;
    const rects = drag.order
      .map((id) => { const el = rowRefs.current.get(id); return el ? el.getBoundingClientRect() : null; })
      .filter(Boolean);
    let target = rects.length - 1;
    for (let i = 0; i < rects.length; i++) {
      if (y < rects[i].top + rects[i].height / 2) { target = i; break; }
    }
    const cur = [...drag.order];
    const from = cur.indexOf(drag.id);
    if (from === -1) return;
    cur.splice(from, 1);
    cur.splice(target, 0, drag.id);
    if (cur.some((id, i) => id !== drag.order[i])) setDrag({ ...drag, order: cur });
  };
  const end = (e) => {
    if (!drag) return;
    if (e && e.pointerId != null && e.pointerId !== pid.current) return;
    onCommit(drag.order);
    setDrag(null);
    pid.current = null;
  };

  const handleProps = (listKey, ids, id) => ({
    onPointerDown: (e) => start(e, listKey, ids, id),
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: end,
  });

  // While dragging, the active list shows its rows in the live drag order.
  const ordered = (items, listKey) => {
    if (!drag || drag.listKey !== listKey) return items;
    const byId = new Map(items.map((x) => [x.id, x]));
    return drag.order.map((id) => byId.get(id)).filter(Boolean);
  };

  const flipPrev = useRef(new Map());
  useLayoutEffect(() => {
    const map = rowRefs.current;
    if (!drag) {
      map.forEach((el) => { if (el) { el.style.transition = ''; el.style.transform = ''; } });
      flipPrev.current = new Map();
      return;
    }
    const tops = new Map();
    map.forEach((el, id) => { if (el) tops.set(id, el.getBoundingClientRect().top); });
    tops.forEach((newTop, id) => {
      const oldTop = flipPrev.current.get(id);
      const el = map.get(id);
      if (el && oldTop != null && oldTop !== newTop) {
        el.style.transition = 'none';
        el.style.transform = `translateY(${oldTop - newTop}px)`;
        requestAnimationFrame(() => {
          el.style.transition = 'transform 190ms cubic-bezier(0.2, 0, 0, 1)';
          el.style.transform = '';
        });
      }
    });
    flipPrev.current = tops;
  });

  return { drag, setRowRef, handleProps, ordered };
}

// Put `orderIds` in that order inside `list`, leaving every other item in its slot.
export const applyOrder = (list, orderIds) => {
  const set = new Set(orderIds);
  const byId = new Map(list.map((x) => [x.id, x]));
  const queue = orderIds.map((id) => byId.get(id)).filter(Boolean);
  let qi = 0;
  return list.map((x) => (set.has(x.id) ? queue[qi++] : x));
};
