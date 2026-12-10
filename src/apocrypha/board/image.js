import { uploadImage } from '../../supabase.js';

const BUCKET = 'board-images';
const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_SIDE = 2560;
const REENCODE_OVER = 1.5 * 1024 * 1024;

export const isImageFile = (f) => !!f && f.type?.startsWith('image/');

// Office apps put a rendered picture next to the copied text, and browsers may
// put the address next to a copied image: real text wins, a bare URL doesn't.
export const preferImage = (files, text) =>
  files.length > 0 && (!text.trim() || /^\s*https?:\/\/\S+\s*$/.test(text));

function decode(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
    img.src = url;
  });
}

// Retina screenshots come off the clipboard as multi-MB PNGs: anything big,
// huge or in a type the bucket refuses is redrawn as WebP. GIFs stay as they
// are so they keep animating.
export async function uploadBoardImage(file) {
  const { img, url } = await decode(file);
  try {
    let w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) throw new Error('bad image');
    let blob = file;
    const gif = file.type === 'image/gif';
    const big = Math.max(w, h) > MAX_SIDE;
    if (!gif && (big || file.size > REENCODE_OVER || !OK_TYPES.includes(file.type))) {
      const k = big ? MAX_SIDE / Math.max(w, h) : 1;
      w = Math.round(w * k); h = Math.round(h * k);
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      blob = await new Promise((r) => c.toBlob(r, 'image/webp', 0.88));
      if (!blob) throw new Error('encode failed');
    }
    const src = await uploadImage(BUCKET, blob);
    return { src, w: img.naturalWidth, h: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Clipboard API read for the context menu (Ctrl+V uses the paste event).
export async function readClipboard() {
  const out = { files: [], text: '' };
  if (navigator.clipboard?.read) {
    for (const ci of await navigator.clipboard.read()) {
      const type = ci.types.find((tp) => tp.startsWith('image/'));
      if (type) out.files.push(new File([await ci.getType(type)], 'clip', { type }));
      if (!out.text && ci.types.includes('text/plain')) out.text = await (await ci.getType('text/plain')).text();
    }
  } else if (navigator.clipboard?.readText) {
    out.text = await navigator.clipboard.readText();
  }
  return out;
}
