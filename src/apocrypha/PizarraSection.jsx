import { useEffect, useMemo, useRef, useState } from 'react';
import { useStrings } from '../strings.jsx';
import SubPage from './SubPage.jsx';
import BoardEditor from './board/BoardEditor.jsx';
import {
  createBoard, createFolder, deleteBoard, deleteFolder, fetchLists, forgetCam,
  loadBoard, readLists, saveBoard, setBoardMeta, updateFolder, writeLists,
} from './board/store.js';

const GEAR_PATH = "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z";
const FOLDER_PATH = 'M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2z';
const DRAG_TYPE = 'application/x-pizarra';

const fmtDate = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
};

const byPinThen = (cmp) => (a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || cmp(a, b);
const folderOrder = byPinThen((a, b) => (a.title || '').localeCompare(b.title || '', 'es', { sensitivity: 'base' }));
const boardOrder = byPinThen((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));

function PinIcon() {
  return (
    <svg className="nota-pin" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 17v5" />
      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
    </svg>
  );
}

// Héroe › Pizarras: whiteboards, optionally sorted into one level of folders.
// Pinned items head their own list (root or folder).
export default function PizarraSection({ rootOnBack }) {
  const { t } = useStrings();
  const [boards, setBoards] = useState(() => readLists()?.boards ?? null);
  const [folders, setFolders] = useState(() => readLists()?.folders ?? []);
  const [folderId, setFolderId] = useState(null); // folder being viewed; null = root
  const [openId, setOpenId] = useState(null);
  const [menu, setMenu] = useState(null); // { id, moving? }
  const [renaming, setRenaming] = useState(null); // { id, kind: 'board'|'folder', title }
  const [dropId, setDropId] = useState(null);
  const [busy, setBusy] = useState(false);
  const menuRef = useRef(null);

  const edits = useRef(0);
  const editBoards = (fn) => { edits.current += 1; setBoards(fn); };
  const editFolders = (fn) => { edits.current += 1; setFolders(fn); };

  const alive = useRef(true);
  const refresh = async () => {
    try {
      let seen, fresh;
      // An edit made while the lists were in flight isn't in them: read again.
      do {
        seen = edits.current;
        fresh = await fetchLists();
      } while (alive.current && seen !== edits.current);
      if (!alive.current) return;
      setBoards(fresh.boards);
      setFolders(fresh.folders);
    } catch (e) {
      console.error(e);
    }
  };
  useEffect(() => {
    alive.current = true;
    refresh();
    return () => { alive.current = false; };
  }, []);

  useEffect(() => { if (boards) writeLists(boards, folders); }, [boards, folders]);

  useEffect(() => {
    if (menu == null) return undefined;
    const onDoc = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenu(null); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [menu]);

  const folder = folders.find((f) => f.id === folderId) || null;
  // A folder that vanished (deleted elsewhere) shouldn't strand the view.
  useEffect(() => { if (folderId && folders.length && !folder) setFolderId(null); }, [folderId, folders, folder]);

  const counts = useMemo(() => {
    const m = {};
    for (const b of boards || []) if (b.folder_id) m[b.folder_id] = (m[b.folder_id] || 0) + 1;
    return m;
  }, [boards]);

  const visibleBoards = useMemo(
    () => (boards || []).filter((b) => (b.folder_id || null) === folderId).sort(boardOrder),
    [boards, folderId],
  );
  const visibleFolders = folderId ? [] : [...folders].sort(folderOrder);

  const patchBoard = (id, patch) => editBoards((list) => (list || []).map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const patchFolder = (id, patch) => editFolders((list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const add = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const row = await createBoard('', undefined, folderId);
      editBoards((list) => [row, ...(list || [])]);
      setOpenId(row.id);
    } catch (e) {
      console.error(e);
    } finally {
      setBusy(false);
    }
  };

  const addFolder = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const row = await createFolder('');
      editFolders((list) => [...list, row]);
      setRenaming({ id: row.id, kind: 'folder', title: '' });
    } catch (e) {
      console.error(e);
    } finally {
      setBusy(false);
    }
  };

  const duplicate = async (b) => {
    setMenu(null);
    try {
      const full = await loadBoard(b.id);
      const title = `${b.title || t('pizarra.untitled')} ${t('pizarra.copySuffix')}`;
      const row = await createBoard(title, full.data, b.folder_id || null);
      editBoards((list) => [row, ...(list || [])]);
    } catch (e) {
      console.error(e);
    }
  };

  const togglePinBoard = async (b) => {
    setMenu(null);
    patchBoard(b.id, { pinned: !b.pinned });
    try { await setBoardMeta(b.id, { pinned: !b.pinned }); } catch (e) { console.error(e); patchBoard(b.id, { pinned: b.pinned }); }
  };

  const togglePinFolder = async (f) => {
    setMenu(null);
    patchFolder(f.id, { pinned: !f.pinned });
    try { await updateFolder(f.id, { pinned: !f.pinned }); } catch (e) { console.error(e); patchFolder(f.id, { pinned: f.pinned }); }
  };

  const move = async (b, to) => {
    setMenu(null);
    const from = b.folder_id || null;
    if (from === to) return;
    patchBoard(b.id, { folder_id: to });
    try { await setBoardMeta(b.id, { folder_id: to }); } catch (e) { console.error(e); patchBoard(b.id, { folder_id: from }); }
  };

  const remove = async (b) => {
    setMenu(null);
    if (!window.confirm(t('pizarra.deleteConfirm', { title: b.title || t('pizarra.untitled') }))) return;
    try {
      await deleteBoard(b.id);
      forgetCam(b.id);
      editBoards((list) => (list || []).filter((x) => x.id !== b.id));
    } catch (e) {
      console.error(e);
    }
  };

  const removeFolder = async (f) => {
    setMenu(null);
    if (!window.confirm(t('pizarra.folderDeleteConfirm', { title: f.title || t('pizarra.untitled') }))) return;
    try {
      await deleteFolder(f.id);
      editFolders((list) => list.filter((x) => x.id !== f.id));
      editBoards((list) => (list || []).map((x) => (x.folder_id === f.id ? { ...x, folder_id: null } : x)));
      if (folderId === f.id) setFolderId(null);
    } catch (e) {
      console.error(e);
    }
  };

  const commitRename = async () => {
    const r = renaming;
    setRenaming(null);
    if (!r) return;
    const title = r.title.trim();
    try {
      if (r.kind === 'folder') {
        patchFolder(r.id, { title });
        await updateFolder(r.id, { title });
      } else {
        patchBoard(r.id, { title });
        await saveBoard(r.id, { title });
      }
    } catch (e) {
      console.error(e);
    }
  };

  const renameInput = (
    <input
      className="cards-field-input pizarra-rename"
      autoFocus
      value={renaming?.title ?? ''}
      placeholder={t('pizarra.untitled')}
      maxLength={80}
      onChange={(e) => setRenaming({ ...renaming, title: e.target.value })}
      onBlur={commitRename}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commitRename();
        if (e.key === 'Escape') setRenaming(null);
      }}
    />
  );

  const gear = (id, label, items) => (
    <div className="pizarra-gear" ref={menu?.id === id ? menuRef : null}>
      <button
        className="cards-gear-btn cards-gear-btn--sm"
        onClick={() => setMenu((c) => (c?.id === id ? null : { id }))}
        aria-label={label}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d={GEAR_PATH} />
        </svg>
      </button>
      {menu?.id === id && <div className="cards-gear-menu cards-gear-menu--right">{items}</div>}
    </div>
  );

  const boardMenu = (b) => {
    if (menu?.moving) {
      const here = b.folder_id || null;
      const targets = [{ id: null, title: t('pizarra.root') }, ...[...folders].sort(folderOrder)];
      return targets.map((f) => (
        <button
          key={f.id ?? 'root'}
          className={`cards-gear-item${f.id === here ? ' is-current' : ''}`}
          disabled={f.id === here}
          onClick={() => move(b, f.id)}
        >
          {f.title || t('pizarra.untitled')}
        </button>
      ));
    }
    return (
      <>
        <button className="cards-gear-item" onClick={() => { setMenu(null); setRenaming({ id: b.id, kind: 'board', title: b.title || '' }); }}>
          {t('pizarra.rename')}
        </button>
        <button className="cards-gear-item" onClick={() => togglePinBoard(b)}>{t(b.pinned ? 'pizarra.unpin' : 'pizarra.pin')}</button>
        {(folders.length > 0) && (
          <button className="cards-gear-item" onClick={() => setMenu({ id: b.id, moving: true })}>{t('pizarra.move')}</button>
        )}
        <button className="cards-gear-item" onClick={() => duplicate(b)}>{t('pizarra.duplicate')}</button>
        <button className="cards-gear-item cards-gear-item--danger" onClick={() => remove(b)}>{t('pizarra.delete')}</button>
      </>
    );
  };

  const folderMenu = (f) => (
    <>
      <button className="cards-gear-item" onClick={() => { setMenu(null); setRenaming({ id: f.id, kind: 'folder', title: f.title || '' }); }}>
        {t('pizarra.rename')}
      </button>
      <button className="cards-gear-item" onClick={() => togglePinFolder(f)}>{t(f.pinned ? 'pizarra.unpin' : 'pizarra.pin')}</button>
      <button className="cards-gear-item cards-gear-item--danger" onClick={() => removeFolder(f)}>{t('pizarra.delete')}</button>
    </>
  );

  // Desktop shortcut for "Mover a…": drag a board onto a folder.
  const dropProps = (fid) => ({
    onDragOver: (e) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      setDropId(fid);
    },
    onDragLeave: () => setDropId((c) => (c === fid ? null : c)),
    onDrop: (e) => {
      e.preventDefault();
      setDropId(null);
      const b = (boards || []).find((x) => x.id === e.dataTransfer.getData(DRAG_TYPE));
      if (b) move(b, fid);
    },
  });

  const addBtn = <button className="search-add-btn" onClick={add} disabled={busy} aria-label={t('pizarra.new')}>+</button>;
  const headerRight = folderId ? addBtn : (
    <span className="pizarra-head-actions">
      <button className="search-add-btn search-add-btn--ghost" onClick={addFolder} disabled={busy} aria-label={t('pizarra.newFolder')} title={t('pizarra.newFolder')}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={FOLDER_PATH} />
          <path d="M12 10v6M9 13h6" />
        </svg>
      </button>
      {addBtn}
    </span>
  );

  return (
    <SubPage
      title={folder ? (folder.title || t('pizarra.untitled')) : t('nav.pizarras')}
      onBack={folderId ? () => { setMenu(null); setFolderId(null); } : rootOnBack}
      headerRight={headerRight}
    >
      <ul className="pizarras-list">
        {visibleFolders.map((f) => (
          <li
            key={f.id}
            className={`pizarra-card pizarra-card--folder${menu?.id === f.id ? ' menu-open' : ''}${dropId === f.id ? ' drop-over' : ''}`}
            {...dropProps(f.id)}
          >
            {renaming?.id === f.id ? renameInput : (
              <button type="button" className="pizarra-open" onClick={() => { setMenu(null); setFolderId(f.id); }}>
                <svg className="pizarra-folder-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={FOLDER_PATH} />
                </svg>
                <span className={`pizarra-name${f.title ? '' : ' untitled'}`}>{f.title || t('pizarra.untitled')}</span>
                {f.pinned && <PinIcon />}
                <span className="pizarra-date">{counts[f.id] || ''}</span>
              </button>
            )}
            {gear(f.id, f.title || t('pizarra.untitled'), folderMenu(f))}
          </li>
        ))}
        {visibleBoards.map((b) => (
          <li key={b.id} className={`pizarra-card${menu?.id === b.id ? ' menu-open' : ''}`}>
            {renaming?.id === b.id ? renameInput : (
              <button
                type="button"
                className="pizarra-open"
                onClick={() => setOpenId(b.id)}
                draggable={folders.length > 0}
                onDragStart={(e) => { e.dataTransfer.setData(DRAG_TYPE, b.id); e.dataTransfer.effectAllowed = 'move'; }}
                onDragEnd={() => setDropId(null)}
              >
                <span className={`pizarra-name${b.title ? '' : ' untitled'}`}>{b.title || t('pizarra.untitled')}</span>
                {b.pinned && <PinIcon />}
                <span className="pizarra-date">{fmtDate(b.updated_at)}</span>
              </button>
            )}
            {gear(b.id, b.title || t('pizarra.untitled'), boardMenu(b))}
          </li>
        ))}
      </ul>
      {openId && (
        <BoardEditor
          key={openId}
          boardId={openId}
          onClose={() => { setOpenId(null); refresh(); }}
        />
      )}
    </SubPage>
  );
}
