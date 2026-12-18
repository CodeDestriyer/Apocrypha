import { useState } from 'react';
import { useStrings } from './strings.jsx';
import NavIcon from './navIcons.jsx';

// Héroe is the home tab and also a group; the other parents only expand.
const NAV = [
  { id: 'heroe', label: 'tab.character', home: true, items: [
    { view: 'finanzas', label: 'nav.finanzas' },
    { view: 'gastos', label: 'nav.gastos' },
  ] },
  { id: 'plan', label: 'nav.plan', items: [
    { view: 'tareas', label: 'nav.tareas' },
    { view: 'calendario', label: 'nav.calendario' },
    { view: 'habitos', label: 'habits.title' },
  ] },
  { id: 'cerebro', label: 'nav.cerebro', items: [
    { view: 'conocimiento', label: 'nav.conocimiento' },
    { view: 'pizarras', label: 'nav.pizarras' },
  ] },
  { id: 'idiomas', label: 'nav.idiomas', items: [
    { view: 'cards', label: 'nav.cards' },
    { view: 'reglas', label: 'reglas.title' },
  ] },
  { id: 'salud', label: 'nav.salud', items: [
    { view: 'peso', label: 'weight.title' },
  ] },
];

const groupOf = (view) =>
  NAV.find((g) => (g.home && view === 'home') || g.items.some((it) => it.view === view));

// On the phone the tree unmounts with Héroe each time a section opens; this
// keeps the folder you came from open when you come back.
let lastOpen = null;

// Folder tree shared by the desktop sidebar and the phone's Héroe page.
// Accordion: only one parent group expanded at a time.
export default function NavTree({ view, setView }) {
  const { t } = useStrings();
  const [openGroup, setOpenGroupState] = useState(() => {
    const g = groupOf(view);
    return g && view !== 'home' ? g.id : lastOpen;
  });
  const setOpenGroup = (fn) => setOpenGroupState((cur) => (lastOpen = fn(cur)));
  const toggleGroup = (id) => setOpenGroup((cur) => (cur === id ? null : id));
  const activeGroup = groupOf(view)?.id;

  return (
    <nav className="desktop-nav">
      {NAV.map((g) => {
        const open = openGroup === g.id;
        return (
          <div key={g.id} className={`desktop-nav-group ${open ? 'open' : ''}`}>
            <button
              className={`desktop-nav-item desktop-nav-parent ${activeGroup === g.id ? 'active-parent' : ''}`}
              onClick={() => { if (g.home) setView('home'); toggleGroup(g.id); }}
              aria-expanded={open}
            >
              <span className="desktop-nav-icon"><NavIcon name={g.id} /></span>
              <span className="desktop-nav-label">{t(g.label)}</span>
              <span className={`desktop-nav-caret ${open ? 'open' : ''}`} aria-hidden="true">›</span>
            </button>
            {open && (
              <div className="desktop-subnav">
                {g.items.map((it) => (
                  <button
                    key={it.view}
                    className={`desktop-nav-item desktop-subnav-item ${view === it.view ? 'active' : ''}`}
                    onClick={() => setView(it.view)}
                  >
                    <span className="desktop-nav-icon"><NavIcon name={it.view} size={18} /></span>
                    <span>{t(it.label)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}
