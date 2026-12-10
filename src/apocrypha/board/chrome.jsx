import { FILLS, FRAME_FILLS, INKS, LINK_WIDTHS, SHAPE_KINDS, STICKY_COLORS, TEXT_SIZES } from './model.js';
import { ShapeOutline } from './items.jsx';

const PATHS = {
  select: <path d="M5 3.5l10.5 6-4.6 1.3-2.4 4.7z" />,
  hand: <path d="M7 10.5V5.2a1.3 1.3 0 0 1 2.6 0v4.3M9.6 9.5V4a1.3 1.3 0 0 1 2.6 0v5.5M12.2 9.5V5.4a1.3 1.3 0 0 1 2.6 0V12c0 3.3-2.2 5.5-5.2 5.5-2.2 0-3.6-1-4.7-2.9L3.4 11.6a1.2 1.2 0 0 1 2-1.3L7 12.4" />,
  text: <path d="M5 5h10M10 5v11M8 16h4" />,
  shape: <><rect x="3" y="8.5" width="8" height="8" rx="0.5" /><circle cx="13" cy="7" r="4" /></>,
  connector: <><path d="M4.5 15.5L15 5" /><path d="M9.5 5H15v5.5" /></>,
  frame: <path d="M6.5 3v14M13.5 3v14M3 6.5h14M3 13.5h14" />,
  undo: <><path d="M7.5 5L4 8.5 7.5 12" /><path d="M4 8.5h8a4 4 0 0 1 0 8H9" /></>,
  redo: <><path d="M12.5 5L16 8.5 12.5 12" /><path d="M16 8.5H8a4 4 0 0 0 0 8h3" /></>,
  plus: <path d="M10 4.5v11M4.5 10h11" />,
  minus: <path d="M4.5 10h11" />,
  fit: <path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4" />,
  front: <><rect x="3" y="7.5" width="9" height="9" rx="1" /><rect x="8" y="3.5" width="9" height="9" rx="1" fill="currentColor" /></>,
  back: <><rect x="8" y="3.5" width="9" height="9" rx="1" fill="currentColor" /><rect x="3" y="7.5" width="9" height="9" rx="1" fill="var(--wb-panel)" /></>,
  dup: <><rect x="7" y="7" width="9.5" height="9.5" rx="1.5" /><path d="M13 4.5V4a1 1 0 0 0-1-1H4.5a1 1 0 0 0-1 1v7.5a1 1 0 0 0 1 1H5" /></>,
  trash: <><path d="M3.5 5.5h13M8 5.5V3.5h4v2" /><path d="M5.5 5.5l.8 11h7.4l.8-11" /></>,
  straight: <path d="M4 16L16 4" />,
  elbow: <path d="M4 16v-6h12V4" />,
  curve: <path d="M4 16C4 9 16 11 16 4" />,
  headStart: <><path d="M4 10h12" /><path d="M8 6.5L4 10l4 3.5" /></>,
  headEnd: <><path d="M4 10h12" /><path d="M12 6.5l4 3.5-4 3.5" /></>,
  dash: <path d="M3 10h3.5M8.25 10h3.5M13.5 10H17" />,
  bold: <path d="M6 4h4.8a3 3 0 0 1 0 6H6zM6 10h5.6a3 3 0 0 1 0 6H6z" strokeWidth="2" />,
  left: <path d="M3.5 5h13M3.5 8.3h8.5M3.5 11.7h13M3.5 15h8.5" />,
  center: <path d="M3.5 5h13M5.75 8.3h8.5M3.5 11.7h13M5.75 15h8.5" />,
  right: <path d="M3.5 5h13M8 8.3h8.5M3.5 11.7h13M8 15h8.5" />,
  frames: <><rect x="3" y="4" width="14" height="12" rx="1.5" /><path d="M3 8h14" /></>,
  arrowLeft: <path d="M12 4l-6 6 6 6" />,
  lock: <><rect x="4.5" y="9" width="11" height="8" rx="1.5" /><path d="M7 9V6.5a3 3 0 0 1 6 0V9" /></>,
  unlock: <><rect x="4.5" y="9" width="11" height="8" rx="1.5" /><path d="M7 9V6.5a3 3 0 0 1 5.8-1" /></>,
};

export function Icon({ name, size = 20 }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}

// Toolbar buttons must not take focus away from a text being edited.
const keepFocus = (e) => e.preventDefault();

function Swatch({ c }) {
  return <span className={`wb-swatch${c === 'transparent' ? ' wb-swatch--none' : ''}`} style={{ '--c': c }} />;
}

function SwatchGrid({ colors, value, onPick }) {
  return (
    <div className="wb-swatches">
      {colors.map((c) => (
        <button key={c} type="button" className={`wb-swatch-btn${c === value ? ' on' : ''}`} onClick={() => onPick(c)} aria-label={c}>
          <Swatch c={c} />
        </button>
      ))}
    </div>
  );
}

function Pop({ id, menu, setMenu, title, button, children, className = '' }) {
  const open = menu === id;
  return (
    <div className="wb-pop-anchor">
      <button
        type="button"
        className={`wb-btn${open ? ' on' : ''}`}
        title={title}
        aria-label={title}
        onClick={() => setMenu(open ? null : id)}
      >
        {button}
      </button>
      {open && <div className={`wb-pop ${className}`}>{children}</div>}
    </div>
  );
}

export function ShapeIcon({ kind, size = 22 }) {
  const w = size, h = kind === 'rect' || kind === 'round' || kind === 'parallelogram' || kind === 'arrow' ? size * 0.72 : size;
  return (
    <svg width={size} height={size} viewBox={`-1.5 -1.5 ${size + 3} ${size + 3}`} aria-hidden="true">
      <g transform={`translate(0 ${(size - h) / 2})`}>
        <ShapeOutline kind={kind} w={w} h={h} fill="none" stroke="currentColor" sw={1.5} />
      </g>
    </svg>
  );
}

export function Toolbar({ tool, setTool, shapeKind, setShapeKind, menu, setMenu, t }) {
  const pick = (id, flyout) => {
    setTool(id);
    setMenu(flyout && menu !== flyout ? flyout : null);
  };
  const renderTool = ({ id, icon, label, flyout, children }) => (
    <div className="wb-tool-wrap" key={id}>
      <button
        type="button"
        className={`wb-tool${tool === id ? ' on' : ''}`}
        title={label}
        aria-label={label}
        onClick={() => pick(id, flyout)}
      >
        {children || <Icon name={icon} />}
      </button>
      {flyout && menu === flyout && (
        <div className="wb-flyout">
          {flyout === 'shapes' && (
            <div className="wb-shape-grid">
              {SHAPE_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`wb-btn${shapeKind === k ? ' on' : ''}`}
                  title={t(`pizarra.shape.${k}`)}
                  aria-label={t(`pizarra.shape.${k}`)}
                  onClick={() => { setShapeKind(k); setTool('shape'); setMenu(null); }}
                >
                  <ShapeIcon kind={k} />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
  return (
    <div className="wb-panel wb-tools" onMouseDown={keepFocus}>
      {renderTool({ id: 'select', icon: 'select', label: t('pizarra.tool.select') })}
      {renderTool({ id: 'hand', icon: 'hand', label: t('pizarra.tool.hand') })}
      <span className="wb-sep" />
      {renderTool({ id: 'text', icon: 'text', label: t('pizarra.tool.text') })}
      {renderTool({ id: 'shape', label: t('pizarra.tool.shape'), flyout: 'shapes', children: <ShapeIcon kind={shapeKind} size={20} /> })}
      {renderTool({ id: 'connector', icon: 'connector', label: t('pizarra.tool.connector') })}
      {renderTool({ id: 'frame', icon: 'frame', label: t('pizarra.tool.frame') })}
    </div>
  );
}

export function ContextBar({ items, pos, onPatch, onFront, onBack, onDup, onDelete, locked, onLock, menu, setMenu, t }) {
  if (!items.length || !pos) return null;
  if (locked) {
    return (
      <div className={`wb-panel wb-ctx${pos.up ? ' wb-ctx--up' : ''}`} style={{ left: pos.x, top: pos.y }} onMouseDown={keepFocus}>
        <button type="button" className="wb-btn on" title={t('pizarra.unlock')} aria-label={t('pizarra.unlock')} onClick={onLock}>
          <Icon name="lock" />
        </button>
      </div>
    );
  }
  const types = new Set(items.map((i) => i.type));
  const only = types.size === 1 ? items[0].type : null;
  const f = items[0];
  const patch = (p) => onPatch(only, p);
  const sizeMenu = (
    <Pop id="size" menu={menu} setMenu={setMenu} title={t('pizarra.size')} button={<span className="wb-btn-num">{Math.round(f.size)}</span>}>
      <div className="wb-list">
        {TEXT_SIZES.map((s) => (
          <button key={s} type="button" className={`wb-list-item${Math.round(f.size) === s ? ' on' : ''}`}
            onClick={() => { patch({ size: s }); setMenu(null); }}>{s}</button>
        ))}
      </div>
    </Pop>
  );
  const inkMenu = (key, field, title) => (
    <Pop id={key} menu={menu} setMenu={setMenu} title={title} button={<span className="wb-ink" style={{ '--c': f[field] }}>A</span>}>
      <SwatchGrid colors={INKS} value={f[field]} onPick={(c) => { patch({ [field]: c }); setMenu(null); }} />
    </Pop>
  );

  return (
    <div
      className={`wb-panel wb-ctx${pos.up ? ' wb-ctx--up' : ''}`}
      style={{ left: pos.x, top: pos.y }}
      onMouseDown={keepFocus}
    >
      {only === 'sticky' && (
        <Pop id="color" menu={menu} setMenu={setMenu} title={t('pizarra.color')} button={<Swatch c={f.color} />}>
          <SwatchGrid colors={STICKY_COLORS} value={f.color} onPick={(c) => { patch({ color: c }); setMenu(null); }} />
        </Pop>
      )}

      {only === 'shape' && (
        <>
          <Pop id="kind" menu={menu} setMenu={setMenu} title={t('pizarra.tool.shape')} button={<ShapeIcon kind={f.kind} size={18} />}>
            <div className="wb-shape-grid">
              {SHAPE_KINDS.map((k) => (
                <button key={k} type="button" className={`wb-btn${f.kind === k ? ' on' : ''}`} title={t(`pizarra.shape.${k}`)}
                  onClick={() => { patch({ kind: k }); setMenu(null); }}>
                  <ShapeIcon kind={k} />
                </button>
              ))}
            </div>
          </Pop>
          <Pop id="fill" menu={menu} setMenu={setMenu} title={t('pizarra.fill')} button={<Swatch c={f.fill} />}>
            <SwatchGrid colors={FILLS} value={f.fill} onPick={(c) => { onPatch('shape', (it) => fillPatch(it, c)); setMenu(null); }} />
          </Pop>
          <Pop id="stroke" menu={menu} setMenu={setMenu} title={t('pizarra.border')}
            button={<span className={`wb-ring${f.stroke === 'transparent' ? ' wb-swatch--none' : ''}`} style={{ '--c': f.stroke }} />}>
            <SwatchGrid colors={['transparent', ...INKS]} value={f.stroke} onPick={(c) => patch({ stroke: c })} />
            <div className="wb-row">
              {LINK_WIDTHS.map((w) => (
                <button key={w} type="button" className={`wb-btn${f.sw === w ? ' on' : ''}`} title={`${w}`} onClick={() => patch({ sw: w })}>
                  <span className="wb-width" style={{ height: w }} />
                </button>
              ))}
            </div>
          </Pop>
          <span className="wb-sep" />
          {sizeMenu}
          {inkMenu('ink', 'color', t('pizarra.color'))}
        </>
      )}

      {only === 'text' && (
        <>
          {sizeMenu}
          <button type="button" className={`wb-btn${f.bold ? ' on' : ''}`} title={t('pizarra.bold')} onClick={() => patch({ bold: !f.bold })}>
            <Icon name="bold" />
          </button>
          <button type="button" className="wb-btn" title={t('pizarra.align')}
            onClick={() => patch({ align: f.align === 'left' ? 'center' : f.align === 'center' ? 'right' : 'left' })}>
            <Icon name={f.align || 'left'} />
          </button>
          {inkMenu('ink', 'color', t('pizarra.color'))}
        </>
      )}

      {only === 'connector' && (
        <>
          {['straight', 'elbow', 'curve'].map((r) => (
            <button key={r} type="button" className={`wb-btn${f.route === r ? ' on' : ''}`} title={t(`pizarra.route.${r}`)} onClick={() => patch({ route: r })}>
              <Icon name={r} />
            </button>
          ))}
          <span className="wb-sep" />
          <button type="button" className={`wb-btn${f.startHead === 'arrow' ? ' on' : ''}`} title={t('pizarra.startHead')}
            onClick={() => patch({ startHead: f.startHead === 'arrow' ? 'none' : 'arrow' })}>
            <Icon name="headStart" />
          </button>
          <button type="button" className={`wb-btn${f.endHead === 'arrow' ? ' on' : ''}`} title={t('pizarra.endHead')}
            onClick={() => patch({ endHead: f.endHead === 'arrow' ? 'none' : 'arrow' })}>
            <Icon name="headEnd" />
          </button>
          <button type="button" className={`wb-btn${f.dash ? ' on' : ''}`} title={t('pizarra.dashed')} onClick={() => patch({ dash: !f.dash })}>
            <Icon name="dash" />
          </button>
          <Pop id="lw" menu={menu} setMenu={setMenu} title={t('pizarra.width')} button={<span className="wb-btn-num">{f.sw}</span>}>
            <div className="wb-row">
              {LINK_WIDTHS.map((w) => (
                <button key={w} type="button" className={`wb-btn${f.sw === w ? ' on' : ''}`} title={`${w}`} onClick={() => { patch({ sw: w }); setMenu(null); }}>
                  <span className="wb-width" style={{ height: w }} />
                </button>
              ))}
            </div>
          </Pop>
          <Pop id="lc" menu={menu} setMenu={setMenu} title={t('pizarra.color')} button={<Swatch c={f.stroke} />}>
            <SwatchGrid colors={INKS} value={f.stroke} onPick={(c) => { patch({ stroke: c }); setMenu(null); }} />
          </Pop>
        </>
      )}

      {only === 'frame' && (
        <Pop id="ff" menu={menu} setMenu={setMenu} title={t('pizarra.fill')} button={<Swatch c={f.fill} />}>
          <SwatchGrid colors={FRAME_FILLS} value={f.fill} onPick={(c) => { patch({ fill: c }); setMenu(null); }} />
        </Pop>
      )}

      {only && only !== 'connector' && only !== 'image' && <span className="wb-sep" />}
      {only === 'connector' && <span className="wb-sep" />}
      <button type="button" className="wb-btn" title={t('pizarra.front')} onClick={onFront}><Icon name="front" /></button>
      <button type="button" className="wb-btn" title={t('pizarra.sendBack')} onClick={onBack}><Icon name="back" /></button>
      <button type="button" className="wb-btn" title={t('pizarra.duplicate')} onClick={onDup}><Icon name="dup" /></button>
      <button type="button" className="wb-btn" title={t('pizarra.lock')} aria-label={t('pizarra.lock')} onClick={onLock}><Icon name="unlock" /></button>
      <button type="button" className="wb-btn wb-btn--danger" title={t('pizarra.delete')} onClick={onDelete}><Icon name="trash" /></button>
    </div>
  );
}

// Dark fills flip a dark label to white (and back) so it stays readable.
function fillPatch(it, fill) {
  const darkFill = fill === '#1A1A1A' || fill === '#6E2413';
  if (darkFill && it.color === '#1A1A1A') return { fill, color: '#FFFFFF' };
  if (!darkFill && it.color === '#FFFFFF') return { fill, color: '#1A1A1A' };
  return { fill };
}
