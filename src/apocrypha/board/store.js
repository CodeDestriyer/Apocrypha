import { supabase } from '../../supabase.js';

const LIST_COLS = 'id, title, updated_at';

export async function listBoards() {
  const { data, error } = await supabase
    .from('boards')
    .select(LIST_COLS)
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function createBoard(title, data = { v: 1, items: [] }) {
  const { data: row, error } = await supabase
    .from('boards')
    .insert({ title, data })
    .select(LIST_COLS)
    .single();
  if (error) throw error;
  return row;
}

export async function loadBoard(id) {
  const { data, error } = await supabase
    .from('boards')
    .select('id, title, data, updated_at')
    .eq('id', id)
    .single();
  if (error) throw error;
  return data;
}

export async function saveBoard(id, patch) {
  const { error } = await supabase
    .from('boards')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw error;
}

export async function deleteBoard(id) {
  const { error } = await supabase.from('boards').delete().eq('id', id);
  if (error) throw error;
}

const camKey = (id) => `lr.board.cam.${id}`;

export function readCam(id) {
  try {
    const c = JSON.parse(localStorage.getItem(camKey(id)));
    return c && Number.isFinite(c.x) && Number.isFinite(c.y) && Number.isFinite(c.z) ? c : null;
  } catch {
    return null;
  }
}

export function writeCam(id, cam) {
  try { localStorage.setItem(camKey(id), JSON.stringify(cam)); } catch {}
}

export function forgetCam(id) {
  try { localStorage.removeItem(camKey(id)); } catch {}
}
