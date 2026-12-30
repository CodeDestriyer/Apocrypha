import { BOARDS_CACHE_KEY, readStoredUser, supabase } from '../../supabase.js';

const LIST_COLS = 'id, title, updated_at, folder_id, pinned';

export async function listBoards() {
  const { data, error } = await supabase
    .from('boards')
    .select(LIST_COLS)
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return data ?? [];
}

export async function createBoard(title, data = { v: 1, items: [] }, folderId = null) {
  const { data: row, error } = await supabase
    .from('boards')
    .insert({ title, data, folder_id: folderId })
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

// Pin / move: organising a board isn't an edit, so updated_at stays put.
export async function setBoardMeta(id, patch) {
  const { error } = await supabase.from('boards').update(patch).eq('id', id);
  if (error) throw error;
}

export async function deleteBoard(id) {
  const { error } = await supabase.from('boards').delete().eq('id', id);
  if (error) throw error;
}

const FOLDER_COLS = 'id, title, pinned, created_at';

export async function listFolders() {
  const { data, error } = await supabase.from('board_folders').select(FOLDER_COLS);
  if (error) throw error;
  return data ?? [];
}

export async function createFolder(title) {
  const { data, error } = await supabase
    .from('board_folders')
    .insert({ title })
    .select(FOLDER_COLS)
    .single();
  if (error) throw error;
  return data;
}

export async function updateFolder(id, patch) {
  const { error } = await supabase.from('board_folders').update(patch).eq('id', id);
  if (error) throw error;
}

// Its boards fall back to the root (FK on delete set null).
export async function deleteFolder(id) {
  const { error } = await supabase.from('board_folders').delete().eq('id', id);
  if (error) throw error;
}

// Last known lists (no board contents), so the section paints instantly and
// refreshes behind.
let lists = null; // { uid, boards, folders }

export function readLists() {
  const uid = readStoredUser()?.id;
  if (!uid) return null;
  if (lists?.uid === uid) return lists;
  try {
    const c = JSON.parse(localStorage.getItem(BOARDS_CACHE_KEY));
    lists = c?.uid === uid && Array.isArray(c.boards) && Array.isArray(c.folders) ? c : null;
  } catch {
    lists = null;
  }
  return lists;
}

export function writeLists(boards, folders) {
  const uid = readStoredUser()?.id;
  if (!uid) return;
  lists = { uid, boards, folders };
  try { localStorage.setItem(BOARDS_CACHE_KEY, JSON.stringify(lists)); } catch {}
}

export async function fetchLists() {
  const [boards, folders] = await Promise.all([listBoards(), listFolders()]);
  return { boards, folders };
}

export async function prefetchLists() {
  const uid = readStoredUser()?.id;
  const before = readLists();
  try {
    const { boards, folders } = await fetchLists();
    // The section may have written something newer meanwhile.
    if (readStoredUser()?.id === uid && readLists() === before) writeLists(boards, folders);
  } catch (e) {
    console.error(e);
  }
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
