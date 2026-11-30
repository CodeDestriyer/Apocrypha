import { useEffect, useRef, useState } from 'react';
import { useStrings } from '../strings.jsx';
import SubPage from './SubPage.jsx';
import BoardEditor from './board/BoardEditor.jsx';
import { createBoard, deleteBoard, forgetCam, listBoards, loadBoard, saveBoard } from './board/store.js';

const GEAR_PATH = "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z";

const fmtDate = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
};

// Héroe › Pizarras: list of whiteboards; each opens full-screen in BoardEditor.
export default function PizarraSection({ rootOnBack }) {
  const { t } = useStrings();
  const [boards, setBoards] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [menuId, setMenuId] = useState(null);
  const [renaming, setRenaming] = useState(null); // { id, title }
  const [busy, setBusy] = useState(false);
  const menuRef = useRef(null);

  const refresh = () => listBoards().then(setBoards).catch((e) => { console.error(e); setBoards([]); });
  useEffect(() => { refresh(); }, []);

  useEffect(() => {
    if (menuId == null) return undefined;
    const onDoc = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuId(null); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [menuId]);

  const add = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const row = await createBoard('');
      setBoards((list) => [row, ...(list || [])]);
      setOpenId(row.id);
    } catch (e) {
      console.error(e);
    } finally {
      setBusy(false);
    }
  };

  const duplicate = async (b) => {
    setMenuId(null);
    try {
      const full = await loadBoard(b.id);
      const title = `${b.title || t('pizarra.untitled')} ${t('pizarra.copySuffix')}`;
      const row = await createBoard(title, full.data);
      setBoards((list) => [row, ...(list || [])]);
    } catch (e) {
      console.error(e);
    }
  };

  const remove = async (b) => {
    setMenuId(null);
    if (!window.confirm(t('pizarra.deleteConfirm', { title: b.title || t('pizarra.untitled') }))) return;
    try {
      await deleteBoard(b.id);
      forgetCam(b.id);
      setBoards((list) => (list || []).filter((x) => x.id !== b.id));
    } catch (e) {
      console.error(e);
    }
  };

  const commitRename = async () => {
    const r = renaming;
    setRenaming(null);
    if (!r) return;
    const title = r.title.trim();
    setBoards((list) => (list || []).map((x) => (x.id === r.id ? { ...x, title } : x)));
    try { await saveBoard(r.id, { title }); } catch (e) { console.error(e); }
  };

  const addBtn = <button className="search-add-btn" onClick={add} disabled={busy} aria-label={t('pizarra.new')}>+</button>;

  return (
    <SubPage title={t('nav.pizarras')} onBack={rootOnBack} headerRight={addBtn}>
      <ul className="pizarras-list">
        {(boards || []).map((b) => (
          <li key={b.id} className={`pizarra-card${menuId === b.id ? ' menu-open' : ''}`}>
            {renaming?.id === b.id ? (
              <input
                className="cards-field-input pizarra-rename"
                autoFocus
                value={renaming.title}
                placeholder={t('pizarra.untitled')}
                maxLength={80}
                onChange={(e) => setRenaming({ ...renaming, title: e.target.value })}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename();
                  if (e.key === 'Escape') setRenaming(null);
                }}
              />
            ) : (
              <button type="button" className="pizarra-open" onClick={() => setOpenId(b.id)}>
                <span className={`pizarra-name${b.title ? '' : ' untitled'}`}>{b.title || t('pizarra.untitled')}</span>
                <span className="pizarra-date">{fmtDate(b.updated_at)}</span>
              </button>
            )}
            <div className="pizarra-gear" ref={menuId === b.id ? menuRef : null}>
              <button
                className="cards-gear-btn cards-gear-btn--sm"
                onClick={() => setMenuId((c) => (c === b.id ? null : b.id))}
                aria-label={b.title || t('pizarra.untitled')}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="3" />
                  <path d={GEAR_PATH} />
                </svg>
              </button>
              {menuId === b.id && (
                <div className="cards-gear-menu cards-gear-menu--right">
                  <button className="cards-gear-item" onClick={() => { setMenuId(null); setRenaming({ id: b.id, title: b.title || '' }); }}>
                    {t('pizarra.rename')}
                  </button>
                  <button className="cards-gear-item" onClick={() => duplicate(b)}>{t('pizarra.duplicate')}</button>
                  <button className="cards-gear-item cards-gear-item--danger" onClick={() => remove(b)}>{t('pizarra.delete')}</button>
                </div>
              )}
            </div>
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
