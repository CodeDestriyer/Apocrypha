import { useEffect, useMemo, useRef, useState } from 'react';
import { useProfile } from '../ProfileContext.jsx';
import { useStrings } from '../strings.jsx';
import SubPage from './SubPage.jsx';
import RichEditor from './RichEditor.jsx';
import { renderBody } from './richText.jsx';
import {
  nodeKey, toTree, reconcileTree, sameTree, findNode, nodeContains,
  removeNode, insertNode, dissolveGroup, collectItemIds, childDropIndex,
} from './noteTree.js';
import { readRuleDraft, writeRuleDraft, clearRuleDraft } from './ruleDraft.js';

const newId = () =>
  (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : String(Date.now()) + Math.random().toString(36).slice(2, 8);

const GEAR_PATH = "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z";

// A rule block: tap the title to open its isolated page; drag the grip to move
// it around the list — reorder among its siblings, or into any group folder.
// `data-node-key` marks it as a direct child of its container so the drop index
// can measure it (nested cards deeper down are skipped by the :scope selector).
function RuleCard({ rule, dragging, onGrip, onOpen, t }) {
  return (
    <div
      className={`rule-card${dragging ? ' dragging' : ''}`}
      data-rule-id={rule.id}
      data-node-key={'r:' + rule.id}
    >
      <button className="rule-card-open" onClick={() => onOpen(rule.id)}>
        <span className="rule-card-title">{rule.title || t('reglas.noBody')}</span>
      </button>
      {onGrip && (
        <button
          className="rule-card-grip"
          aria-label={t('reglas.reorder')}
          onPointerDown={(e) => onGrip(e, rule)}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
            <circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/>
            <circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/>
            <circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/>
          </svg>
        </button>
      )}
    </div>
  );
}

// A group "visor" (козырёк): a collapsible header that holds rules. Clicking the
// header folds/unfolds it (like the nav menu); its own gear renames/deletes it.
// The whole visor is a drop zone — dragging a rule onto it assigns the group.
function GroupVisor({ group, count, empty, collapsed, isDrop, dragging, renaming, nameDraft, menuOpen,
  onGrip, onToggle, onMenu, onStartRename, onRenameChange, onCommitRename, onDelete, children, t }) {
  return (
    <section className={`rule-koz${isDrop ? ' drop' : ''}${dragging ? ' dragging' : ''}`} data-group-id={group.id} data-node-key={'g:' + group.id}>
      <div className="rule-koz-head">
        <button className="rule-koz-toggle" onClick={() => onToggle(group.id)} aria-expanded={!collapsed}>
          <svg className={`rule-koz-chevron${collapsed ? '' : ' open'}`} viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m9 6 6 6-6 6" />
          </svg>
          {renaming ? (
            <input
              className="rule-koz-rename"
              value={nameDraft}
              autoFocus
              placeholder={t('reglas.newGroup')}
              maxLength={40}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => onRenameChange(e.target.value)}
              onBlur={onCommitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') onCommitRename();
                if (e.key === 'Escape') onCommitRename();
              }}
            />
          ) : (
            <span className="rule-koz-name">{group.name}</span>
          )}
          <span className="rule-koz-count">{count}</span>
        </button>
        <div className="cards-gear rule-koz-gear">
          <button className="cards-gear-btn cards-gear-btn--sm" onClick={() => onMenu(menuOpen ? null : group.id)} aria-label={t('cards.deckSettings')}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3"/>
              <path d={GEAR_PATH}/>
            </svg>
          </button>
          {menuOpen && (
            <div className="cards-gear-menu cards-gear-menu--right">
              <button className="cards-gear-item" onClick={() => onStartRename(group)}>{t('cards.renameDeck')}</button>
              <button className="cards-gear-item cards-gear-item--danger" onClick={() => onDelete(group.id)}>{t('reglas.deleteGroup')}</button>
            </div>
          )}
        </div>
        {onGrip && (
          <button
            className="rule-koz-grip"
            aria-label={t('reglas.reorder')}
            onPointerDown={(e) => onGrip(e, group)}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
              <circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/>
              <circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/>
              <circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/>
            </svg>
          </button>
        )}
      </div>
      {!collapsed && (
        <div className="rule-koz-body">
          {empty ? <div className="rule-koz-empty">{t('reglas.groupEmpty')}</div> : children}
        </div>
      )}
    </section>
  );
}

// Rules ("Reglas", Español › Reglas) — Spanish grammar rules laid out as a tree of
// folders. Group folders nest inside group folders to any depth; rules are
// leaves that live at the top level or inside any folder. Drag a grip to reorder
// a node among its siblings, or drop it onto a folder's header to file it inside
// that folder. Tap a rule to open its isolated page.
// Rule:   { id, title, body, created_at }                        on profile.rules
// Group:  { id, name }                                           on profile.rule_groups
// Layout: [ { t:'r', id } | { t:'g', id, children:[…] } ] (tree) on profile.rule_layout
//
// Conocimiento is a SEPARATE section (ConocimientoSection.jsx) over its own
// columns. The two only share the pure helpers in richText.jsx and
// the RichEditor widget — nothing about this section's layout, copy or features
// is expected to stay in step with it.
export default function RulesSection({ rootOnBack }) {
  const { profile, update } = useProfile();
  const { t } = useStrings();
  const rules = profile.rules ?? [];
  const groups = profile.rule_groups ?? [];
  const layout = profile.rule_layout ?? [];

  const setRules = (updater) =>
    update((curr) => ({ rules: updater(curr.rules ?? []) }));
  const setGroups = (updater) =>
    update((curr) => ({ rule_groups: updater(curr.rule_groups ?? []) }));
  const setLayout = (updater) =>
    update((curr) => ({ rule_layout: updater(curr.rule_layout ?? []) }));

  const removeRule = (id) => {
    setRules((r) => r.filter((x) => x.id !== id));
    setLayout((l) => removeNode(l, 'r:' + id));
  };
  const upsertRule = (rule) =>
    setRules((r) => (r.some((x) => x.id === rule.id)
      ? r.map((x) => (x.id === rule.id ? { ...x, ...rule } : x))
      : [{ groupId: null, ...rule }, ...r]));
  const renameRule = (id, name) =>
    setRules((r) => r.map((x) => (x.id === id ? { ...x, title: name } : x)));

  const renameGroup = (id, name) =>
    setGroups((g) => g.map((x) => (x.id === id ? { ...x, name } : x)));
  const removeGroup = (id) => {
    // Delete the folder but keep everything inside it: its children move up into
    // its own slot one level higher (see dissolveGroup).
    setGroups((g) => g.filter((x) => x.id !== id));
    setLayout((l) => dissolveGroup(toTree(l, rules, groups), id));
  };

  // Reconciled tree actually rendered; persisted back if it drifted (a new
  // rule/group appeared, one was removed elsewhere, or an old flat layout was
  // migrated to the nested tree).
  const renderLayout = useMemo(() => reconcileTree(toTree(layout, rules, groups), rules, groups), [layout, rules, groups]);
  useEffect(() => {
    if (!sameTree(renderLayout, layout)) setLayout(() => renderLayout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderLayout]);

  // An edit cut short (tab closed, section left) reopens where it stopped.
  const [restored] = useState(() => {
    const d = readRuleDraft(profile.id);
    if (!d) return null;
    const live = rules.find((r) => r.id === d.id);
    return live?.edited_at > d.at ? { ...d, title: live.title, body: live.body, at: live.edited_at } : d;
  });
  const draftRef = useRef(restored);
  const [open, setOpen] = useState(restored ? (restored.orig ? restored.id : 'new') : null); // null (list) | 'new' | ruleId (editing)
  const [reading, setReading] = useState(null);    // null | ruleId (isolated full-page read)
  const [title, setTitle] = useState(restored?.title ?? '');
  const [body, setBody] = useState(restored?.body ?? '');
  const [editorRev, setEditorRev] = useState(0);
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false); // rule-page / list-header gear
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const menuRef = useRef(null);

  // Group gear menu + inline rename (keyed by group id)
  const [groupMenu, setGroupMenu] = useState(null);
  const [groupRenaming, setGroupRenaming] = useState(null);
  const [groupNameDraft, setGroupNameDraft] = useState('');

  // Collapsed visors, persisted per-device
  const [collapsed, setCollapsed] = useState(() => {
    try { return new Set(JSON.parse(localStorage.getItem('lr:ruleGroupsCollapsed') || '[]')); }
    catch { return new Set(); }
  });
  const toggleCollapse = (id) => setCollapsed((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    try { localStorage.setItem('lr:ruleGroupsCollapsed', JSON.stringify([...next])); } catch { /* ignore */ }
    return next;
  });

  useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [menuOpen]);
  useEffect(() => {
    if (!groupMenu) return;
    const onDoc = (e) => { if (!e.target.closest || !e.target.closest('.rule-koz-gear')) setGroupMenu(null); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [groupMenu]);

  // ── Unified drag (window listeners so events survive DOM reshuffles) ──
  // Grab a grip → drag a rule ('r') or a group ('g'). Two drop intents:
  //  • NEST  — the pointer is over a folder's header (.rule-koz-head): the node
  //            is appended inside that folder.
  //  • REORDER — otherwise: the node lands among the DIRECT children of whatever
  //            container the pointer is in (a folder's body, or the top level),
  //            at the gap the pointer sits in.
  // The dragged node's whole subtree gets `pointer-events:none` (the .dragging
  // class) so it's invisible to hit-testing — you can't hover, and therefore
  // can't drop, a folder into itself or its own descendants. commitDrop keeps a
  // nodeContains guard as a belt-and-braces check. Nothing relies on capture.
  const dragRef = useRef({ kind: null, id: null, started: false });
  const dropRef = useRef(null);              // { mode:'nest', groupId } | { mode:'reorder', containerId, index }
  const [dragKey, setDragKey] = useState(null); // 'r:<id>' | 'g:<id>' being dragged
  const [ghost, setGhost] = useState(null);     // { x, y, title }
  const [dropGroup, setDropGroup] = useState(null); // highlighted folder being nested into

  const resetDrag = () => {
    dragRef.current = { kind: null, id: null, started: false };
    dropRef.current = null;
    setDragKey(null); setGhost(null); setDropGroup(null);
  };

  const startDrag = (e, kind, id, title) => {
    if (e.button != null && e.button !== 0) return;
    e.preventDefault();
    dragRef.current = { kind, id, started: false };
    const selfKey = (kind === 'group' ? 'g:' : 'r:') + id;

    const onMove = (ev) => {
      const d = dragRef.current;
      if (!d.kind) return;
      if (!d.started) { d.started = true; setDragKey(selfKey); }
      setGhost({ x: ev.clientX, y: ev.clientY, title });
      let info = null;
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      // Over a folder header → nest inside it.
      const head = el && el.closest ? el.closest('.rule-koz-head') : null;
      if (head) {
        const koz = head.closest('.rule-koz[data-group-id]');
        const gid = koz && koz.getAttribute('data-group-id');
        if (gid) info = { mode: 'nest', groupId: gid };
      }
      // Otherwise reorder within the container the pointer is inside.
      if (!info) {
        const bodyEl = el && el.closest ? el.closest('.rule-koz-body') : null;
        const koz = bodyEl ? bodyEl.closest('.rule-koz[data-group-id]') : null;
        const containerId = koz ? koz.getAttribute('data-group-id') : null;
        const zone = bodyEl || document.querySelector('.rules-list');
        info = { mode: 'reorder', containerId, index: childDropIndex(zone, ev.clientY, selfKey) };
      }
      dropRef.current = info;
      setDropGroup(info.mode === 'nest' ? info.groupId : null);
    };
    const onUp = () => {
      const d = dragRef.current;
      const info = dropRef.current;
      if (d.started && info) commitDrop(kind, id, info);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      resetDrag();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const commitDrop = (kind, id, info) => {
    const selfKey = (kind === 'group' ? 'g:' : 'r:') + id;
    const dragged = findNode(renderLayout, selfKey);
    if (!dragged) return;
    const containerId = info.mode === 'nest' ? info.groupId : info.containerId;
    // Never drop a folder into itself or one of its own descendants.
    if (kind === 'group' && containerId != null && nodeContains(dragged, 'g:' + containerId)) return;
    const without = removeNode(renderLayout, selfKey);
    // Nest → append to the end of the folder; reorder → the measured gap.
    const index = info.mode === 'nest' ? Infinity : info.index;
    setLayout(() => insertNode(without, containerId ?? null, index, dragged));
  };
  const anyDrag = dragKey != null;

  const currentRule = (open && open !== 'new') ? (rules.find((r) => r.id === open) ?? null) : null;
  const readingRule = reading ? (rules.find((r) => r.id === reading) ?? null) : null;
  const isEditing = open === 'new' || !!currentRule;

  // ── Autosave: the rule exists from the first character typed ──
  const hasText = (d) => !!(d.title.trim() || d.body.trim());
  const persistDraft = (d) => {
    if (!hasText(d)) return;
    upsertRule({ id: d.id, title: d.title.trim(), body: d.body.trim(), created_at: d.created_at, edited_at: d.at });
  };
  const beginDraft = (rule) => {
    draftRef.current = {
      user: profile.id,
      id: rule?.id ?? newId(),
      title: rule?.title ?? '',
      body: rule?.body ?? '',
      created_at: rule?.created_at ?? new Date().toISOString(),
      at: rule?.edited_at ?? '',
      orig: rule ? { title: rule.title ?? '', body: rule.body ?? '' } : null,
    };
    setTitle(draftRef.current.title);
    setBody(draftRef.current.body);
  };
  const editDraft = (patch) => {
    if ('title' in patch) setTitle(patch.title);
    if ('body' in patch) setBody(patch.body);
    const d = draftRef.current;
    // The editor also reports changes that leave the text as it was.
    if (!d || Object.keys(patch).every((k) => patch[k] === d[k])) return;
    draftRef.current = { ...d, ...patch, at: new Date().toISOString() };
    writeRuleDraft(draftRef.current);
    persistDraft(draftRef.current);
  };
  const endDraft = () => { draftRef.current = null; clearRuleDraft(); };

  useEffect(() => {
    if (!restored) return;
    const live = rules.find((r) => r.id === restored.id);
    if (!live || (live.edited_at ?? '') < restored.at) persistDraft(restored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A newer version of the open rule arrived from another device.
  const liveDraft = open && draftRef.current ? rules.find((r) => r.id === draftRef.current.id) : null;
  useEffect(() => {
    const d = draftRef.current;
    if (!d || !liveDraft || !(liveDraft.edited_at > d.at)) return;
    draftRef.current = { ...d, title: liveDraft.title, body: liveDraft.body, at: liveDraft.edited_at };
    setTitle(liveDraft.title);
    setBody(liveDraft.body);
    setEditorRev((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveDraft?.edited_at]);

  const openNew = () => { setReading(null); setMenuOpen(false); beginDraft(null); setOpen('new'); };
  const openFull = (id) => { setMenuOpen(false); setEditingName(false); setReading(id); };
  const editRule = (r) => { setMenuOpen(false); setEditingName(false); setReading(null); beginDraft(r); setOpen(r.id); };
  const backToList = () => { setOpen(null); setReading(null); setMenuOpen(false); setEditingName(false); };

  const addGroup = () => {
    const id = newId();
    setGroups((g) => [...g, { id, name: t('reglas.newGroup') }]);
    setMenuOpen(false);
    setGroupNameDraft(t('reglas.newGroup'));
    setGroupRenaming(id);
  };
  const commitGroupRename = () => {
    if (!groupRenaming) return;
    const nm = groupNameDraft.trim();
    if (nm) renameGroup(groupRenaming, nm);
    setGroupRenaming(null);
  };

  const commitRename = () => {
    if (!readingRule) return;
    renameRule(readingRule.id, nameDraft.trim() || readingRule.title);
    setEditingName(false);
  };

  const cancelEdit = () => {
    const d = draftRef.current;
    if (d && rules.some((r) => r.id === d.id)) {
      if (!d.orig) removeRule(d.id);
      else if (d.title !== d.orig.title || d.body !== d.orig.body) {
        upsertRule({ id: d.id, ...d.orig, edited_at: new Date().toISOString() });
      }
    }
    endDraft();
    backToList();
  };
  // Every edit is already saved; an emptied rule counts as cancelled.
  const finishEdit = () => {
    if (draftRef.current && !hasText(draftRef.current)) { cancelEdit(); return; }
    endDraft();
    backToList();
  };

  // Search filter. While searching we show a flat list of every matching rule
  // (across all folders) and turn off drag/nesting — the tree only makes sense
  // in the unfiltered view.
  const q = query.trim().toLowerCase();
  const matches = (r) =>
    !q || (r.title ?? '').toLowerCase().includes(q) || (r.body ?? '').toLowerCase().includes(q);

  // ── Header (title / back / gear) ─────────────────────────────
  let pageTitle, onBack, headerRight = null;
  if (open === 'new') {
    pageTitle = t('reglas.new');
    onBack = finishEdit;
  } else if (currentRule) {
    pageTitle = <span className="sub-title-deck rule-title-plain">{currentRule.title || t('reglas.title')}</span>;
    onBack = finishEdit;
  } else if (readingRule) {
    onBack = backToList;
    pageTitle = editingName ? (
      <input
        className="sub-title-input"
        value={nameDraft}
        autoFocus
        placeholder={t('reglas.titlePlaceholder')}
        maxLength={80}
        onChange={(e) => setNameDraft(e.target.value)}
        onBlur={commitRename}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commitRename();
          if (e.key === 'Escape') setEditingName(false);
        }}
      />
    ) : (
      <span className="sub-title-deck rule-title-plain">{readingRule.title || t('reglas.title')}</span>
    );
    headerRight = (
      <div className="cards-gear" ref={menuRef}>
        <button className="cards-gear-btn" onClick={() => setMenuOpen((o) => !o)} aria-label={t('cards.cardSettings')}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3"/>
            <path d={GEAR_PATH}/>
          </svg>
        </button>
        {menuOpen && (
          <div className="cards-gear-menu cards-gear-menu--right">
            <button className="cards-gear-item" onClick={() => editRule(readingRule)}>{t('cards.editCard')}</button>
            <button className="cards-gear-item" onClick={() => { setMenuOpen(false); setNameDraft(readingRule.title ?? ''); setEditingName(true); }}>{t('cards.renameDeck')}</button>
            <button className="cards-gear-item cards-gear-item--danger" onClick={() => { setMenuOpen(false); removeRule(readingRule.id); backToList(); }}>{t('cards.deleteCard')}</button>
          </div>
        )}
      </div>
    );
  } else {
    pageTitle = t('reglas.title');
    onBack = rootOnBack;
    headerRight = (
      <div className="cards-gear" ref={menuRef}>
        <button className="cards-gear-btn" onClick={() => setMenuOpen((o) => !o)} aria-label={t('cards.cardSettings')}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3"/>
            <path d={GEAR_PATH}/>
          </svg>
        </button>
        {menuOpen && (
          <div className="cards-gear-menu cards-gear-menu--right">
            <button className="cards-gear-item" onClick={addGroup}>{t('reglas.addGroup')}</button>
          </div>
        )}
      </div>
    );
  }

  // ── Body ─────────────────────────────────────────────────────
  let content;
  if (isEditing) {
    content = (
      <div className="cards-panel">
        <label className="cards-field-label">{t('reglas.titleLabel')}</label>
        <input
          className="cards-field-input"
          value={title}
          autoFocus
          placeholder={t('reglas.titlePlaceholder')}
          onChange={(e) => editDraft({ title: e.target.value })}
          maxLength={80}
        />
        <label className="cards-field-label">{t('reglas.bodyLabel')}</label>
        <RichEditor
          editKey={`${open}:${editorRev}`}
          initialValue={body}
          onChange={(v) => editDraft({ body: v })}
          onSubmit={finishEdit}
          placeholder={t('reglas.bodyPlaceholder')}
        />
        <div className="cards-panel-actions">
          <button className="cards-secondary-btn" onClick={cancelEdit}>{t('cards.cancel')}</button>
          <button className="cards-primary-btn" onClick={finishEdit} disabled={!title.trim() && !body.trim()}>
            {t('cards.save')}
          </button>
        </div>
      </div>
    );
  } else if (readingRule) {
    content = (
      <div className="rule-read">
        {readingRule.body
          ? <div className="rule-read-body">{renderBody(readingRule.body)}</div>
          : <div className="empty-hint">{t('reglas.noBody')}</div>}
      </div>
    );
  } else {
    const ruleById = new Map(rules.map((r) => [r.id, r]));
    const groupById = new Map(groups.map((g) => [g.id, g]));
    const gripRule = q ? null : (e, r) => startDrag(e, 'rule', r.id, r.title || t('reglas.noBody'));
    const gripGroup = q ? null : (e, g) => startDrag(e, 'group', g.id, g.name);

    // Recursively render a list of tree nodes: rule leaves as cards, group nodes
    // as folders whose children are rendered the same way (any depth).
    const renderNodes = (nodes) => nodes.map((n) => {
      if (n.t === 'r') {
        const r = ruleById.get(n.id);
        if (!r) return null;
        return <RuleCard key={'r:' + n.id} rule={r} dragging={dragKey === 'r:' + n.id} onGrip={gripRule} onOpen={openFull} t={t} />;
      }
      const g = groupById.get(n.id);
      if (!g) return null;
      return (
        <GroupVisor
          key={'g:' + g.id}
          group={g}
          count={collectItemIds(n.children).length}
          empty={(n.children || []).length === 0}
          collapsed={collapsed.has(g.id)}
          isDrop={dropGroup === g.id}
          dragging={dragKey === 'g:' + g.id}
          renaming={groupRenaming === g.id}
          nameDraft={groupNameDraft}
          menuOpen={groupMenu === g.id}
          onGrip={gripGroup}
          onToggle={toggleCollapse}
          onMenu={setGroupMenu}
          onStartRename={(grp) => { setGroupMenu(null); setGroupNameDraft(grp.name); setGroupRenaming(grp.id); }}
          onRenameChange={setGroupNameDraft}
          onCommitRename={commitGroupRename}
          onDelete={(id) => { setGroupMenu(null); removeGroup(id); }}
          t={t}
        >
          {renderNodes(n.children || [])}
        </GroupVisor>
      );
    });

    // Flat list of matching rules while searching (hierarchy hidden).
    const searchHits = q ? rules.filter(matches) : [];
    const nothing = q ? searchHits.length === 0 : renderLayout.length === 0;

    content = (
      <>
        <div className="search-add-row">
          {rules.length > 0 && (
            <div className="cards-search open">
              <svg className="cards-search-glyph" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7"/>
                <path d="m20 20-3.5-3.5"/>
              </svg>
              <input
                className="cards-search-input"
                placeholder={t('reglas.searchPlaceholder')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }}
              />
              {query && (
                <button className="cards-search-close" onClick={() => setQuery('')} aria-label={t('cards.close')}>×</button>
              )}
            </div>
          )}
          <button className="search-add-btn" onClick={openNew} aria-label={t('reglas.new')}>+</button>
        </div>

        {rules.length === 0 && groups.length === 0 ? (
          <div className="empty-hint">{t('reglas.empty')}</div>
        ) : nothing && q ? (
          <div className="cards-search-empty">{t('cards.searchEmpty')}</div>
        ) : q ? (
          <div className="rules-list">
            {searchHits.map((r) => (
              <RuleCard key={'r:' + r.id} rule={r} dragging={false} onGrip={null} onOpen={openFull} t={t} />
            ))}
          </div>
        ) : (
          <div className={`rules-list${anyDrag ? ' dragging' : ''}`}>
            {renderNodes(renderLayout)}
          </div>
        )}

        {ghost && (
          <div className="rule-drag-ghost" style={{ left: ghost.x, top: ghost.y }}>
            {ghost.title}
          </div>
        )}
      </>
    );
  }

  return (
    <SubPage title={pageTitle} onBack={onBack} headerRight={headerRight}>
      {content}
    </SubPage>
  );
}
