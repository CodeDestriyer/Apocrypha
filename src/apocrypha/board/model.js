// Board document stored in public.boards.data:
//   { v: 1, items: Item[] }       array order = paint order (frames paint first)
//
// Item shapes (all coordinates in world units):
//   sticky    { id, type, x, y, w, h, color, text }
//   text      { id, type, x, y, w, h, text, size, color, bold, align }   h is measured
//   shape     { id, type, kind, x, y, w, h, fill, stroke, sw, text, size, color }
//   frame     { id, type, x, y, w, h, title, fill }
//   image     { id, type, x, y, w, h, src, crop? }   src: public board-images URL
//             crop: { x, y, w, h } visible part, as fractions of the full picture
//   connector { id, type, a, b, route, stroke, sw, dash, startHead, endHead, label }
//             a / b: { id, side? } attached to an item (side pins the end to
//             top/right/bottom/left; without it the side is picked automatically),
//             or { x, y } free
// Any item may carry `lock`: a group id shared by the items
// locked together. Locked items can't be moved, resized, edited or deleted.
// Frame membership isn't stored: whatever's centre lies inside a frame when it
// starts moving travels with it.

export const newId = () =>
  Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 10);

export const STICKY_COLORS = [
  '#FFF3A1', '#FFD8A8', '#FFC9D9', '#E5D4FF', '#C9DDFF',
  '#BFEDEA', '#D3F2C2', '#F1EFEA', '#FFFFFF',
];

export const FILLS = [
  'transparent', '#FFFFFF', '#F1EFEA', '#FFF3A1', '#FFD8A8', '#FFC9D9',
  '#E5D4FF', '#C9DDFF', '#BFEDEA', '#D3F2C2', '#1A1A1A', '#6E2413',
];

export const INKS = [
  '#1A1A1A', '#6B6B6B', '#B8B8B8', '#FFFFFF', '#6E2413', '#C0392B',
  '#E67E22', '#D4A017', '#2E8B57', '#2F6FB0', '#6C4AB6',
];

export const FRAME_FILLS = ['#FFFFFF', '#F7F5F2', '#FFF9DB', '#FDEDEF', '#EEF4FF', '#EAF7EE', '#1A1A1A'];

export const SHAPE_KINDS = ['rect', 'round', 'ellipse', 'diamond', 'triangle', 'parallelogram', 'hexagon', 'star', 'arrow'];
export const TEXT_SIZES = [12, 14, 18, 24, 32, 48, 64, 96, 144];
export const LINK_WIDTHS = [1, 2, 4, 6];

export const DEFAULT_SIZE = {
  sticky: { w: 200, h: 200 },
  text: { w: 260, h: 34 },
  shape: { w: 180, h: 120 },
  frame: { w: 960, h: 540 },
};

export const DEFAULT_LINK = { route: 'curve', stroke: '#1A1A1A', sw: 2, dash: false, startHead: 'none', endHead: 'arrow' };

export function createItem(type, rect, opts = {}) {
  const id = newId();
  const base = { id, type, x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  switch (type) {
    case 'sticky':
      return { ...base, color: opts.color || STICKY_COLORS[0], text: opts.text ?? '' };
    case 'text':
      return { ...base, text: opts.text ?? '', size: opts.size || 24, color: opts.color || '#1A1A1A', bold: false, align: 'left' };
    case 'shape':
      return {
        ...base, kind: opts.kind || 'rect', fill: opts.fill ?? '#FFFFFF', stroke: opts.stroke ?? '#1A1A1A',
        sw: opts.sw ?? 2, text: '', size: opts.size || 18, color: opts.color || '#1A1A1A',
      };
    case 'frame':
      return { ...base, title: opts.title || '', fill: opts.fill || '#FFFFFF' };
    case 'image':
      return { ...base, src: opts.src };
    default:
      throw new Error(`unknown item type ${type}`);
  }
}

export function createLink(a, b, style = DEFAULT_LINK) {
  return {
    id: newId(), type: 'connector', a, b,
    route: style.route, stroke: style.stroke, sw: style.sw, dash: style.dash,
    startHead: style.startHead, endHead: style.endHead, label: '',
  };
}

export const isLink = (it) => it.type === 'connector';
export const hasText = (it) => it.type === 'sticky' || it.type === 'text' || it.type === 'shape';
