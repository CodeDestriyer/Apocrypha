import { useEffect, useRef, useState } from 'react';

const GAP = 24; // matches .swipe-track gap

export default function SwipePages({ pages, page, setPage }) {
  const [drag, setDrag] = useState(null); // px while the finger is down
  const [moving, setMoving] = useState(false);
  const touch = useRef(null);

  // The off-screen page collapses once the slide has settled.
  useEffect(() => {
    if (!moving || drag != null) return;
    const id = setTimeout(() => setMoving(false), 270);
    return () => clearTimeout(id);
  }, [moving, drag, page]);

  const go = (i) => { if (i !== page) { setMoving(true); setPage(i); } };

  const onTouchStart = (e) => {
    const p = e.touches[0];
    // Dragging inside a field moves the caret.
    touch.current = e.touches.length === 1 && !e.target.closest('input, select, textarea')
      ? { x: p.clientX, y: p.clientY, locked: false } : null;
    if (e.touches.length > 1) setDrag(null);
  };
  const onTouchMove = (e) => {
    const s = touch.current;
    if (!s) return;
    const dx = e.touches[0].clientX - s.x;
    const dy = e.touches[0].clientY - s.y;
    if (!s.locked) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dx) <= Math.abs(dy)) { touch.current = null; return; }
      s.locked = true;
      setMoving(true);
    }
    const blocked = dx < 0 ? page === pages.length - 1 : page === 0;
    s.dx = dx;
    setDrag(blocked ? dx * 0.25 : dx);
  };
  const onTouchEnd = () => {
    const dx = touch.current?.dx || 0;
    touch.current = null;
    setDrag(null);
    if (Math.abs(dx) > 60) go(Math.min(pages.length - 1, Math.max(0, page + (dx < 0 ? 1 : -1))));
  };
  const onTouchCancel = () => { touch.current = null; setDrag(null); };

  const x = `calc(${-page * 100}% - ${page * GAP - (drag || 0)}px)`;

  return (
    <div className="swipe" onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchCancel}>
      <div className="swipe-dots">
        {pages.map((p, i) => (
          <button
            key={p.id}
            className={`swipe-dot${i === page ? ' is-active' : ''}`}
            onClick={() => go(i)}
            aria-label={p.title}
            aria-current={i === page}
          />
        ))}
      </div>
      <div className={`swipe-track${drag != null ? ' is-dragging' : ''}`} style={{ transform: `translateX(${x})` }}>
        {pages.map((p, i) => (
          <div key={p.id} className={`swipe-page${i !== page && !moving ? ' is-idle' : ''}`}>{p.body}</div>
        ))}
      </div>
    </div>
  );
}
