import { memo, useLayoutEffect, useRef } from 'react';
import { POLYS, TEXT_INSET, headPath, linkGeometry } from './geometry.js';

// Firefox < 136 has no plaintext-only; fall back to a rich editable and
// force pastes to plain text.
const PLAIN_ONLY = (() => {
  try {
    const d = document.createElement('div');
    d.contentEditable = 'plaintext-only';
    return d.contentEditable === 'plaintext-only';
  } catch {
    return false;
  }
})();

const readText = (el) => el.innerText.replace(/\n$/, '');

const BULLET = '• ';

// Text from the start of the caret's paragraph up to the caret, left selected
// so the caller can replace it; null when there's a selection.
function selectLineHead() {
  const sel = window.getSelection();
  if (!sel.rangeCount || !sel.isCollapsed) return null;
  try { sel.modify('extend', 'backward', 'paragraphboundary'); } catch { sel.modify('extend', 'backward', 'lineboundary'); }
  return sel.toString();
}

// "- " / "* " at the start of a line becomes a bullet; Enter carries it to
// the next line, and Enter on an empty bullet drops it.
function bulletKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
  if (e.key !== ' ' && e.key !== 'Enter') return;
  const head = selectLineHead();
  if (head == null) return;
  const sel = window.getSelection();
  if (e.key === ' ' && (head === '-' || head === '*')) {
    e.preventDefault();
    document.execCommand('insertText', false, BULLET);
  } else if (e.key === 'Enter' && head === BULLET) {
    e.preventDefault();
    document.execCommand('delete');
  } else if (e.key === 'Enter' && head.startsWith(BULLET)) {
    e.preventDefault();
    sel.collapseToEnd();
    document.execCommand('insertText', false, `\n${BULLET}`);
  } else {
    sel.collapseToEnd();
  }
}

// Uncontrolled on purpose: React never touches its children, so re-renders
// while typing can't reset the caret.
export function Editable({ value, onChange, onDone, className, style, selectAll, elRef, bullets = true }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    el.innerText = value || '';
    el.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(el);
    if (!selectAll) range.collapse(false);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(range);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div
      ref={(el) => { ref.current = el; if (elRef) elRef.current = el; }}
      className={className}
      style={style}
      contentEditable={PLAIN_ONLY ? 'plaintext-only' : 'true'}
      suppressContentEditableWarning
      spellCheck={false}
      onInput={(e) => onChange(readText(e.currentTarget))}
      onPaste={(e) => {
        if (PLAIN_ONLY) return;
        e.preventDefault();
        document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          onDone();
          return;
        }
        if (bullets) bulletKey(e);
      }}
    />
  );
}

// Largest font size at which the text fits the sticky without breaking words.
function fitText(el, maxH) {
  if (!el) return;
  let lo = 6, hi = Math.max(10, Math.floor(maxH * 0.32)), best = 6;
  el.style.overflowWrap = 'normal';
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    el.style.fontSize = `${mid}px`;
    if (el.scrollHeight <= maxH + 0.5 && el.scrollWidth <= el.clientWidth + 0.5) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  el.style.fontSize = `${best}px`;
  el.style.overflowWrap = 'anywhere';
}

const STICKY_PAD = 14;

export const StickyView = memo(function StickyView({ it, editing, onText, onDone }) {
  const ref = useRef(null);
  useLayoutEffect(() => { fitText(ref.current, it.h - STICKY_PAD * 2); }, [it.text, it.w, it.h, editing]);
  return (
    <div
      className="wb-item wb-sticky"
      data-id={it.id}
      style={{ left: it.x, top: it.y, width: it.w, height: it.h, background: it.color, padding: STICKY_PAD }}
    >
      {editing ? (
        <Editable
          key="e"
          elRef={ref}
          className="wb-sticky-text"
          value={it.text}
          selectAll={editing.selectAll}
          onChange={(v) => onText(it.id, 'text', v)}
          onDone={onDone}
        />
      ) : (
        <div key="v" ref={ref} className="wb-sticky-text">{it.text}</div>
      )}
    </div>
  );
});

export const TextView = memo(function TextView({ it, editing, onText, onDone, onMeasure }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight;
    if (h && Math.abs(h - it.h) > 1) onMeasure(it.id, h);
  });
  return (
    <div
      ref={ref}
      className="wb-item wb-text"
      data-id={it.id}
      style={{
        left: it.x, top: it.y, width: it.w,
        fontSize: it.size, color: it.color, fontWeight: it.bold ? 700 : 400, textAlign: it.align,
      }}
    >
      {editing ? (
        <Editable
          key="e"
          className="wb-text-body"
          value={it.text}
          selectAll={editing.selectAll}
          onChange={(v) => onText(it.id, 'text', v)}
          onDone={onDone}
        />
      ) : (
        <div key="v" className="wb-text-body">{it.text || '​'}</div>
      )}
    </div>
  );
});

export function ShapeOutline({ kind, w, h, fill, stroke, sw }) {
  const common = {
    fill: !fill || fill === 'transparent' ? 'none' : fill,
    stroke: !stroke || stroke === 'transparent' ? 'none' : stroke,
    strokeWidth: sw,
    strokeLinejoin: 'round',
  };
  if (kind === 'ellipse') return <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} {...common} />;
  if (kind === 'rect') return <rect width={w} height={h} {...common} />;
  if (kind === 'round') return <rect width={w} height={h} rx={Math.min(w, h) * 0.18} {...common} />;
  const pts = (POLYS[kind] || POLYS.rect).map(([px, py]) => `${px * w},${py * h}`).join(' ');
  return <polygon points={pts} {...common} />;
}

export const ShapeView = memo(function ShapeView({ it, editing, onText, onDone }) {
  const [t, r, b, l] = TEXT_INSET[it.kind] || TEXT_INSET.rect;
  return (
    <div className="wb-item wb-shape" data-id={it.id} style={{ left: it.x, top: it.y, width: it.w, height: it.h }}>
      <svg className="wb-shape-svg" width={it.w} height={it.h}>
        <ShapeOutline kind={it.kind} w={it.w} h={it.h} fill={it.fill} stroke={it.stroke} sw={it.sw} />
      </svg>
      <div
        className="wb-shape-text"
        style={{ top: t * it.h, right: r * it.w, bottom: b * it.h, left: l * it.w, fontSize: it.size, color: it.color }}
      >
        {editing ? (
          <Editable
            key="e"
            className="wb-shape-body"
            value={it.text}
            selectAll={editing.selectAll}
            onChange={(v) => onText(it.id, 'text', v)}
            onDone={onDone}
          />
        ) : (
          <div key="v" className="wb-shape-body">{it.text}</div>
        )}
      </div>
    </div>
  );
});

export const ImageView = memo(function ImageView({ it }) {
  const c = it.crop;
  const style = c && {
    left: `${(-c.x / c.w) * 100}%`, top: `${(-c.y / c.h) * 100}%`,
    width: `${100 / c.w}%`, height: `${100 / c.h}%`,
  };
  return (
    <div className="wb-item wb-image" data-id={it.id} style={{ left: it.x, top: it.y, width: it.w, height: it.h }}>
      <img src={it.src} alt="" draggable={false} style={style} />
    </div>
  );
});

export const FrameView = memo(function FrameView({ it, editing, onText, onDone }) {
  return (
    <div className="wb-frame" style={{ left: it.x, top: it.y, width: it.w, height: it.h, background: it.fill }}>
      <div className="wb-frame-title" data-ftitle={it.id}>
        {editing ? (
          <Editable
            className="wb-frame-title-text"
            value={it.title}
            selectAll
            bullets={false}
            onChange={(v) => onText(it.id, 'title', v.replace(/\n/g, ' '))}
            onDone={onDone}
          />
        ) : (
          <span className="wb-frame-title-text">{it.title}</span>
        )}
      </div>
    </div>
  );
});

function LinkPaths({ l, g, z, selected }) {
  const sw = l.sw || 2;
  return (
    <>
      {selected && <path className="wb-link-halo" d={g.hit} strokeWidth={sw + 6 / z} />}
      <path className="wb-link-hit" d={g.hit} strokeWidth={Math.max(14 / z, sw + 8)} />
      <path
        className="wb-link-line"
        d={g.d}
        stroke={l.stroke}
        strokeWidth={sw}
        strokeDasharray={l.dash ? `${sw * 4} ${sw * 3}` : undefined}
      />
      {l.endHead === 'arrow' && <path className="wb-link-head" d={headPath(g.p2, g.u2, sw)} fill={l.stroke} />}
      {l.startHead === 'arrow' && <path className="wb-link-head" d={headPath(g.p1, g.s1, sw)} fill={l.stroke} />}
    </>
  );
}

export function Links({ items, byId, z, sel, editingId, onText, onDone, temp }) {
  const selSet = new Set(sel);
  const geo = [];
  for (const l of items) {
    if (l.type !== 'connector') continue;
    const g = linkGeometry(l, byId);
    if (g) geo.push([l, g]);
  }
  const tg = temp ? linkGeometry(temp, byId) : null;
  return (
    <>
      <svg className="wb-links" width="1" height="1">
        {geo.map(([l, g]) => (
          <g key={l.id} data-id={l.id} className="wb-link">
            <LinkPaths l={l} g={g} z={z} selected={selSet.has(l.id)} />
          </g>
        ))}
        {tg && <g className="wb-link wb-link--temp"><LinkPaths l={temp} g={tg} z={z} /></g>}
      </svg>
      {geo.map(([l, g]) => {
        const isEditing = editingId === l.id;
        if (!l.label && !isEditing) return null;
        return (
          <div key={l.id} className="wb-link-label" data-id={l.id} style={{ left: g.mid.x, top: g.mid.y, color: l.stroke }}>
            {isEditing ? (
              <Editable
                className="wb-link-label-text"
                value={l.label}
                onChange={(v) => onText(l.id, 'label', v)}
                onDone={onDone}
              />
            ) : (
              <span className="wb-link-label-text">{l.label}</span>
            )}
          </div>
        );
      })}
    </>
  );
}
