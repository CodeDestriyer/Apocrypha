# Apocrypha — personal tracking app

Everything in this folder belongs to **Apocrypha**, the private self-tracking
app: daily tasks, flashcard decks, grammar rules, habits, weight and finances.

It is *not* part of the public Varkanis site (see `../varkanis/`). Apocrypha is
reached via the `#apocrypha` (or `#app`) URL hash, and is always the entry point
when launched as an installed PWA. Both paths are handled by `Shell` in
`../App.jsx`.

Modules:
- `CharacterPage.jsx` — home screen: avatar, Peso/Tareas cubes, module nav grid.
- `TareasSection.jsx` — the per-day to-do list, plus undated Pendientes.
- `IdiomasSection.jsx` — hub over Tarjetas + Reglas.
  - `CardsSection.jsx` — flashcard decks (Leitner boxes, weighted draw).
  - `RulesSection.jsx` — Reglas: Spanish grammar rules in nested folders.
- `SaludSection.jsx` — hub over Peso + Ascesis.
  - `PesoSection.jsx` / `weightChart.jsx` / `WeightRuler.jsx` — weight tracking.
  - `HabitosSection.jsx` — two pages: Dejar (quit-counters) and Hacer (daily
    ones, put on the task list by `habitTasks.js`, synced app-wide from `App.jsx`).
- `FinanzasSection.jsx` — account balances in EUR.
- `ConocimientoSection.jsx` — the personal knowledge base: a tagged
  Zettelkasten of flat, atomic notes, no folders. A SEPARATE section from Reglas on purpose: the
  two hold different material and are free to diverge in layout, copy and
  features. Neither is expected to keep in step with the other.
- **DefinicionesSection.jsx** — Conocimiento › Definiciones (header button): a
  glossary of terms. Stored in `profile.notes` with `kind: 'def'`; the notes feed,
  tags and Repasar skip them.
- **defLinks.jsx** — words in a note tied to a definición (`{{id^text}}`): the
  dotted word with its popup, and the picker the editor's Aa button opens.
- `PizarraSection.jsx` — Pizarras: Miro-style whiteboards (list of boards; each
  opens full-screen in `board/BoardEditor.jsx`). Stored in the `boards` table,
  not on the profile. Editing is desktop-only; narrow screens get pan/zoom view.
  - `board/model.js` — document format and item factories.
  - `board/geometry.js` — outlines, connector routing, resize, smart guides.
  - `board/items.jsx` / `board/chrome.jsx` — item renderers / toolbars.
- `CalendarioSection.jsx` — Calendario: Google-Calendar-style Día / Semana /
  Mes / Año views; events in `calendar_events` with repeat and morning push
  reminders (`calendarStore.js`, `calendarRecur.js`, `../../api/push.js`).
- `SubPage.jsx` — shared header/back chrome for the sub-screens above.

Shared between the two notes sections — narrow, generic pieces only, none of
which constrains how a section looks or behaves:
- `richText.jsx` — the stored marker format (`**bold**`, `[[box]]`, fenced
  blocks, tables) and its renderer.
- `noteTree.js` — folder-tree algebra (Reglas only now).
- `tags.jsx` — hashtag helpers and the chip `TagInput` (also used by Idiomas).
- `RichEditor.jsx` — the WYSIWYG editor for that format. Its toolbar labels live
  under `fmt.*` in strings.jsx; each section owns its own label namespace otherwise.

`../drafts.js` keeps unsaved input in localStorage so closing the tab loses
nothing: `useAutosavedItem` (Reglas, Conocimiento — saved as you type) and
`useStoredState` (forms that still need an explicit save).

Shared infrastructure (auth, profile, UI strings) lives one level up in `../` and is
used by both apps.
