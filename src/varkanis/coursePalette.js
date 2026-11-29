// Shared by the viewer and the server-rendered share images (api/_lib).

// [background, text color, plate text color]
export const BACKGROUNDS = {
  dark:   ['#0f0f0f', '#fff', '#0f0f0f'],
  white:  ['#ffffff', '#111', '#fff'],
  wine:   ['#6e2413', '#fff', '#6e2413'],
  blue:   ['#2350ff', '#fff', '#2350ff'],
  yellow: ['#ffd400', '#111', '#ffd400'],
  pink:   ['#ff3d7f', '#fff', '#e0245e'],
  green:  ['#0f8a5f', '#fff', '#0f8a5f'],
  purple: ['#5b2be0', '#fff', '#5b2be0'],
  orange: ['#ff5a1f', '#fff', '#e8480f'],
  sunset: ['linear-gradient(160deg, #ff7a18, #e0245e)', '#fff', '#d8304f'],
  ocean:  ['linear-gradient(160deg, #1f3cff, #00b4ff)', '#fff', '#1f5cff'],
  night:  ['linear-gradient(160deg, #120c2c, #4a1f7a)', '#fff', '#2a1450'],
};
// Free colours for text / plates, picked in the panel.
export const INKS = ['#ffffff', '#111111', '#ffd400', '#ff3d7f', '#00d1ff', '#7dff6b', '#ff5a1f', '#b49cff'];

// Black or white, whichever reads on a solid hex colour.
export function inkOn(hex) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex ?? '');
  if (!m) return '#111';
  const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111' : '#fff';
}

const LEGACY = { paper: 'white', accent: 'wine' };
export const AUTO = ['dark', 'blue', 'wine', 'sunset', 'purple', 'yellow', 'green', 'night', 'pink', 'ocean', 'orange'];

// Resolved colours of a card: tone, then the card's own text/plate picks.
// Text on a background photo defaults to white.
export function cardInks(card, autoIndex = 0, onImage = false) {
  const [bg, toneFg, tonePlateFg] = BACKGROUNDS[toneOf(card, autoIndex)];
  const fg = card?.color ?? (onImage ? '#fff' : toneFg);
  const plate = card?.plate ?? fg;
  const plateFg = card?.color || card?.plate || onImage ? inkOn(plate) : tonePlateFg;
  return { bg, fg, plate, plateFg, stroke: card?.stroke ?? null };
}

export function toneOf(card, autoIndex = 0) {
  if (card?.type === 'chapter' || card?.type === 'end') return 'dark';
  const t = LEGACY[card?.tone] ?? card?.tone;
  return BACKGROUNDS[t] ? t : AUTO[autoIndex % AUTO.length];
}
