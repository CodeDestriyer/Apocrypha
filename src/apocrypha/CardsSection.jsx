import { useEffect, useMemo, useRef, useState } from 'react';
import { useProfile } from '../ProfileContext.jsx';
import { useStrings } from '../strings.jsx';
import { uploadCardImage, deleteCardImage, logCardReview } from '../supabase.js';
import SubPage from './SubPage.jsx';
import { readDraft, writeDraft, clearDraft } from '../drafts.js';
import TagInput from './tags.jsx';
import CardsGrowth from './CardsGrowth.jsx';
import CardsRetention from './CardsRetention.jsx';

const newId = () =>
  (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : String(Date.now()) + Math.random().toString(36).slice(2, 8);

const todayISO = () => new Date().toISOString().slice(0, 10);

// Sentinel "deck id" for the cross-deck study session started from the deck
// list — reviews every card across all decks at once.
const ALL_DECKS = '__all__';
// Sentinel "tag" for a study session scoped to the cards carrying NO hashtag —
// the neutral words, for when you want general practice without a specific
// label (e.g. #autoescuela). Used exactly like a real tag in `studyTag`.
const NO_TAG = '__notag__';
const cardHasNoTag = (card) => !((card.tags ?? []).length);

const dueCountFor = (deck) => deck.cards.length;

const cardHasTag = (card, tag) => (card.tags ?? []).includes(tag);

// Synonyms of the back (Spanish) word, e.g. "empezar" → "comenzar". Stored on
// `card.synonyms` with original casing, deduped case-insensitively.
const addSyn = (list, raw) => {
  const v = String(raw).trim();
  return !v || list.some((x) => x.toLowerCase() === v.toLowerCase()) ? list : [...list, v];
};
// Synonyms are symmetric: when card A lists B's word, B gets A's word back,
// and dropping it from A drops it from B. Words are matched against the back
// side, split on "/" ("por lo general / normalmente" is two words).
const backParts = (card) =>
  (card.back ?? '').split('/').map((w) => w.trim()).filter(Boolean);
const linkSynonyms = (decks, card, prevSyns = []) => {
  const lc = (x) => x.toLowerCase();
  const now = (card.synonyms ?? []).map(lc);
  const before = prevSyns.map(lc);
  const added = new Set(now.filter((x) => !before.includes(x)));
  const removed = new Set(before.filter((x) => !now.includes(x)));
  if (!added.size && !removed.size) return decks;
  const mine = backParts(card);
  const mineLc = mine.map(lc);
  return decks.map((d) => ({
    ...d,
    cards: d.cards.map((o) => {
      if (o.id === card.id) return o;
      const parts = backParts(o).map(lc);
      let syns = o.synonyms ?? [];
      if (parts.some((w) => added.has(w))) {
        for (const w of mine) if (!parts.includes(lc(w))) syns = addSyn(syns, w);
      }
      if (parts.some((w) => removed.has(w))) {
        syns = syns.filter((x) => !mineLc.includes(lc(x)));
      }
      return syns === (o.synonyms ?? []) ? o : { ...o, synonyms: syns };
    }),
  }));
};

const deckTagsOf = (deck) => {
  const set = new Set();
  for (const c of deck.cards) for (const tg of (c.tags ?? [])) set.add(tg);
  return [...set].sort((a, b) => a.localeCompare(b));
};

const GEAR_PATH = "M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z";

// Module-level cache so the in-progress deck/study screen survives when the user switches to another sidebar tab and
// comes back (which unmounts/remounts CardsSection). Persisted to
// sessionStorage so it also survives full page reloads (e.g. the SW
// controllerchange reload that fires on tab refocus after a deploy).
const _SS_KEY = 'lr.cards.cache.v1';
const _loadSS = () => {
  try {
    const raw = sessionStorage.getItem(_SS_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch { return null; }
};
const _ssInit = _loadSS() ?? {};
const _nav = {
  openDeckId: _ssInit.nav?.openDeckId ?? null,
  studyDeckId: _ssInit.nav?.studyDeckId ?? null,
  studyTag: _ssInit.nav?.studyTag ?? null,
  growth: _ssInit.nav?.growth ?? false,
};
// Unsaved new card per deck / card edit per card: localStorage, so they outlive the tab.
const newCardKey = (deckId) => `lr:cardDraft:${deckId}`;
const cardEditKey = (cardId) => `lr:cardEdit:${cardId}`;
const _study = new Map(Object.entries(_ssInit.study ?? {}));
const _saveSS = () => {
  try {
    sessionStorage.setItem(_SS_KEY, JSON.stringify({
      nav: _nav,
      study: Object.fromEntries(_study),
    }));
  } catch {}
};

export default function CardsSection({ rootOnBack }) {
  const { profile, update } = useProfile();
  const { t } = useStrings();
  const decks = profile.decks ?? [];

  const [openDeckId, _setOpenDeckId] = useState(_nav.openDeckId);
  const [studyDeckId, _setStudyDeckId] = useState(_nav.studyDeckId);
  // When set, the study session is scoped to cards carrying this hashtag.
  const [studyTag, _setStudyTag] = useState(_nav.studyTag);
  const setOpenDeckId = (v) => { _nav.openDeckId = v; _saveSS(); _setOpenDeckId(v); };
  const setStudyDeckId = (v) => { _nav.studyDeckId = v; _saveSS(); _setStudyDeckId(v); };
  const setStudyTag = (v) => { _nav.studyTag = v; _saveSS(); _setStudyTag(v); };
  const [growth, _setGrowth] = useState(_nav.growth);
  const setGrowth = (v) => { _nav.growth = v; _saveSS(); _setGrowth(v); };
  const startStudy = (id, tag = null) => { setStudyTag(tag); setStudyDeckId(id); };
  const endStudy = () => { setStudyDeckId(null); setStudyTag(null); };
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [deckMenuOpen, setDeckMenuOpen] = useState(false);
  const deckMenuRef = useRef(null);

  useEffect(() => {
    if (!deckMenuOpen) return;
    const onDoc = (e) => { if (deckMenuRef.current && !deckMenuRef.current.contains(e.target)) setDeckMenuOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [deckMenuOpen]);

  const setDecks = (updater) =>
    update((curr) => ({ decks: updater(curr.decks ?? []) }));

  const addDeck = (name) => {
    const n = name.trim();
    if (!n) return;
    setDecks((d) => [...d, { id: newId(), name: n, created_at: new Date().toISOString(), cards: [] }]);
  };
  const removeDeck = (id) => setDecks((d) => d.filter((x) => x.id !== id));
  const renameDeck = (id, name) =>
    setDecks((d) => d.map((x) => (x.id === id ? { ...x, name } : x)));

  const addCard = (deckId, front, back, note, tags, image, synonyms) => {
    const f = front.trim(); const b = back.trim();
    if (!f || !b) return;
    const card = { id: newId(), front: f, back: b, created: todayISO(), box: 1, due: todayISO(), interval: 0, ease: 2.5, reps: 0, lapses: 0 };
    if (note && note.trim()) card.note = note.trim();
    if (tags && tags.length) card.tags = tags;
    if (image) card.backImage = image;
    if (synonyms && synonyms.length) card.synonyms = synonyms;
    setDecks((d) => linkSynonyms(d.map((x) => x.id === deckId
      ? { ...x, cards: [...x.cards, card] }
      : x), card));
  };
  const removeCard = (deckId, cardId) => {
    // Best-effort: drop the card's back-side image from storage before removing
    // the card so it doesn't orphan in the bucket.
    const gone = (decks.find((x) => x.id === deckId)?.cards ?? []).find((c) => c.id === cardId);
    if (gone?.backImage) deleteCardImage(gone.backImage);
    setDecks((d) => d.map((x) => x.id === deckId
      ? { ...x, cards: x.cards.filter((c) => c.id !== cardId) }
      : x));
  };
  // Card ids are unique across decks, so the deck id isn't needed to find it.
  const updateCard = (_deckId, cardId, patch) => updateCardAnywhere(cardId, patch);
  // Grade routing for the cross-deck ("all decks") study session: card ids are
  // unique, so patch the card wherever it lives without needing its deck id.
  const updateCardAnywhere = (cardId, patch) =>
    setDecks((d) => {
      let prev = null, next = null;
      const out = d.map((x) => ({ ...x, cards: x.cards.map((c) => {
        if (c.id !== cardId) return c;
        prev = c; next = { ...c, ...patch };
        return next;
      }) }));
      return next && 'synonyms' in patch ? linkSynonyms(out, next, prev.synonyms ?? []) : out;
    });
  // Same idea for removal — used by the cross-deck search on the deck list.
  const removeCardAnywhere = (cardId) => {
    let gone = null;
    for (const x of decks) { const f = x.cards.find((c) => c.id === cardId); if (f) { gone = f; break; } }
    if (gone?.backImage) deleteCardImage(gone.backImage);
    setDecks((d) => d.map((x) => ({ ...x, cards: x.cards.filter((c) => c.id !== cardId) })));
  };

  // Hashtags are shared across every deck: suggestions come from all decks,
  // not just the one being edited.
  const allDeckTags = useMemo(
    () => deckTagsOf({ cards: decks.flatMap((d) => d.cards) }),
    [decks],
  );

  // Synonym pool: every Spanish word in the collection (card backs, across all
  // decks). Fronts are the native-language side.
  const allWords = useMemo(() => {
    const set = new Set();
    for (const d of decks) for (const c of d.cards) for (const w of backParts(c)) set.add(w);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [decks]);

  // Compute SubPage header dynamically
  const isGlobalStudy = studyDeckId === ALL_DECKS;
  const globalDeck = { id: ALL_DECKS, name: t('cards.allDecks'), cards: decks.flatMap((d) => d.cards) };
  const currentDeck = isGlobalStudy
    ? globalDeck
    : decks.find((d) => d.id === (studyDeckId || openDeckId));
  // Deck the StudyView actually reviews: the whole deck, or — when a hashtag is
  // selected — only the cards carrying it. Persistence key is namespaced by tag
  // so a tag session's progress snapshot never collides with a full-deck one.
  const studyDeck = (studyDeckId && currentDeck)
    ? (studyTag
        ? { ...currentDeck, cards: currentDeck.cards.filter((c) =>
            studyTag === NO_TAG ? cardHasNoTag(c) : cardHasTag(c, studyTag)) }
        : currentDeck)
    : null;
  const studyKey = studyTag ? `${studyDeckId}::${studyTag}` : studyDeckId;
  let title, onBack, headerRight;
  if (studyDeckId && currentDeck) {
    title = (
      <span className="sub-title-deck">
        {currentDeck.name}{studyTag ? <span className="sub-title-tag"> · {studyTag === NO_TAG ? t('cards.noTag') : `#${studyTag}`}</span> : null}
      </span>
    );
    onBack = () => { _study.delete(studyKey); _saveSS(); endStudy(); };
    headerRight = null;
  } else if (openDeckId && currentDeck) {
    if (editingName) {
      title = (
        <input
          className="sub-title-input"
          value={nameDraft}
          autoFocus
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={() => { renameDeck(currentDeck.id, nameDraft.trim() || currentDeck.name); setEditingName(false); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { renameDeck(currentDeck.id, nameDraft.trim() || currentDeck.name); setEditingName(false); }
            if (e.key === 'Escape') { setEditingName(false); }
          }}
        />
      );
    } else {
      title = (
        <span className="sub-title-deck" onClick={() => { setNameDraft(currentDeck.name); setEditingName(true); }}>
          {currentDeck.name}
        </span>
      );
    }
    onBack = () => { setOpenDeckId(null); setEditingName(false); };
    headerRight = (
      <div className="cards-gear" ref={deckMenuRef}>
        <button className="cards-gear-btn" onClick={() => setDeckMenuOpen((o) => !o)} aria-label={t('cards.deckSettings')}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3"/>
            <path d={GEAR_PATH}/>
          </svg>
        </button>
        {deckMenuOpen && (
          <div className="cards-gear-menu cards-gear-menu--right">
            <button className="cards-gear-item" onClick={() => { setDeckMenuOpen(false); setNameDraft(currentDeck.name); setEditingName(true); }}>
              {t('cards.renameDeck')}
            </button>
            <button
              className="cards-gear-item cards-gear-item--danger"
              onClick={() => { setDeckMenuOpen(false); removeDeck(currentDeck.id); setOpenDeckId(null); }}
            >
              {t('cards.deleteDeck')}
            </button>
          </div>
        )}
      </div>
    );
  } else if (growth) {
    title = t('cards.growth');
    onBack = () => setGrowth(false);
    headerRight = null;
  } else {
    title = t('nav.cards');
    onBack = rootOnBack;
    headerRight = (
      <button className="cards-growth-btn" onClick={() => setGrowth(true)} aria-label={t('cards.growth')}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 20V13M12 20V8M18 20V4" />
        </svg>
      </button>
    );
  }

  let body;
  if (studyDeckId && currentDeck) {
    body = (
      <StudyView
        deck={studyDeck}
        studyKey={studyKey}
        onGrade={(cardId, patch) => isGlobalStudy ? updateCardAnywhere(cardId, patch) : updateCard(currentDeck.id, cardId, patch)}
        t={t}
      />
    );
  } else if (openDeckId && currentDeck) {
    body = (
      <DeckView
        deck={currentDeck}
        allDeckTags={allDeckTags}
        allWords={allWords}
        onStudy={() => startStudy(currentDeck.id)}
        onStudyTag={(tag) => startStudy(currentDeck.id, tag)}
        onAddCard={(f, b, n, tags, image, syns) => addCard(currentDeck.id, f, b, n, tags, image, syns)}
        onRemoveCard={(cardId) => removeCard(currentDeck.id, cardId)}
        onEditCard={(cardId, patch) => updateCard(currentDeck.id, cardId, patch)}
        t={t}
      />
    );
  } else if (growth) {
    body = <StatsView decks={decks} allDeckTags={allDeckTags} allWords={allWords} onRemove={removeCardAnywhere} onUpdate={updateCardAnywhere} t={t} />;
  } else {
    body = (
      <DeckList
        decks={decks}
        allDeckTags={allDeckTags}
        allWords={allWords}
        onOpen={(id) => setOpenDeckId(id)}
        onAdd={addDeck}
        onStudyAll={() => startStudy(ALL_DECKS)}
        onStudyAllTag={(tag) => startStudy(ALL_DECKS, tag)}
        onEditCardAnywhere={(cardId, patch) => updateCardAnywhere(cardId, patch)}
        onRemoveCardAnywhere={(cardId) => removeCardAnywhere(cardId)}
        t={t}
      />
    );
  }

  return (
    <SubPage title={title} onBack={onBack} headerRight={headerRight}>
      {body}
    </SubPage>
  );
}

// Cards that keep failing: forgotten 3+ times and still in the bottom boxes.
// Ones that eventually stuck (box 3+) drop off on their own.
const isHard = (c) => (c.lapses ?? 0) >= 3 && (c.box ?? 1) <= 2;

const STATS_TABS = ['retention', 'growth', 'hard'];
const STATS_TAB_KEY = 'lr.cards.statsTab';

function StatsView({ decks, allDeckTags, allWords, onRemove, onUpdate, t }) {
  const [tab, _setTab] = useState(() => {
    const v = localStorage.getItem(STATS_TAB_KEY);
    return STATS_TABS.includes(v) ? v : 'retention';
  });
  const setTab = (v) => { try { localStorage.setItem(STATS_TAB_KEY, v); } catch {} _setTab(v); };

  const hard = useMemo(() => {
    const out = [];
    for (const d of decks) for (const c of d.cards) if (isHard(c)) out.push({ card: c, deckName: d.name });
    return out.sort((a, b) => (b.card.lapses ?? 0) - (a.card.lapses ?? 0));
  }, [decks]);

  return (
    <div className="cstats">
      <div className="cstats-tabs" role="tablist">
        {STATS_TABS.map((id) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`cstats-tab${tab === id ? ' is-active' : ''}`}
            onClick={() => setTab(id)}
          >
            {t(`cards.tab.${id}`)}
            {id === 'hard' && hard.length > 0 && <span className="cstats-tab-n">{hard.length}</span>}
          </button>
        ))}
      </div>
      {tab === 'retention' && <CardsRetention />}
      {tab === 'growth' && <CardsGrowth decks={decks} />}
      {tab === 'hard' && (
        hard.length > 0 && (
          <div className="chard">
            <div className="chard-head">
              <span>{t('cards.hardLapses')}</span>
              <span>{t('cards.hardWord')}</span>
              <span>{t('cards.hardTranslation')}</span>
              <span />
            </div>
            <ul className="cards-list chard-list">
              {hard.map(({ card, deckName }) => (
                <CardRow
                  key={card.id}
                  card={card}
                  deckName={deckName}
                  badge={card.lapses}
                  allTags={allDeckTags}
                  allWords={allWords}
                  onRemove={() => onRemove(card.id)}
                  onUpdate={(patch) => onUpdate(card.id, patch)}
                  t={t}
                />
              ))}
            </ul>
          </div>
        )
      )}
    </div>
  );
}

function DeckList({ decks, allDeckTags = [], allWords = [], onOpen, onAdd, onStudyAll, onStudyAllTag, onEditCardAnywhere, onRemoveCardAnywhere, t }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [studyExpanded, setStudyExpanded] = useState(false);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);

  // Cross-deck search: the deck list gets the same search box as an individual
  // deck, but it looks through the cards of every folder at once. Tapping a tag
  // chip (from a result card or the filter panel) drives the same `query` as
  // typing `#tag`, exactly like the per-deck search.
  const [query, setQuery] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const onFilterTag = (tg) =>
    setQuery((q) => (q.replace(/^#/, '') === tg ? '' : `#${tg}`));

  const totalCards = useMemo(() => decks.reduce((s, d) => s + d.cards.length, 0), [decks]);
  const allTags = useMemo(() => {
    const set = new Set();
    for (const d of decks) for (const c of d.cards) for (const tg of (c.tags ?? [])) set.add(tg);
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [decks]);
  const tagCount = (tg) =>
    decks.reduce((s, d) => s + d.cards.filter((c) => cardHasTag(c, tg)).length, 0);
  const noTagCount = useMemo(
    () => decks.reduce((s, d) => s + d.cards.filter(cardHasNoTag).length, 0),
    [decks],
  );

  const searching = query.trim().length > 0;
  // Flatten every card with the deck it belongs to, then apply the exact same
  // matching used inside a deck (front / back / note / tag).
  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const qTag = q.replace(/^#+/, '');
    const out = [];
    for (const d of decks) {
      for (const c of d.cards) {
        if (
          (c.front ?? '').toLowerCase().includes(q) ||
          (c.back ?? '').toLowerCase().includes(q) ||
          (c.note ?? '').toLowerCase().includes(q) ||
          (c.tags ?? []).some((tg) => tg.includes(qTag))
        ) out.push({ card: c, deckId: d.id, deckName: d.name });
      }
    }
    // Newest first within each deck, mirroring the per-deck list order.
    return out.reverse();
  }, [query, decks]);

  const submit = () => {
    if (!name.trim()) return;
    onAdd(name);
    setName('');
    setAdding(false);
  };

  const newDeckBtn = (
    <button
      className="cards-newdeck-btn"
      onClick={() => setAdding(true)}
      aria-label={t('cards.newDeck')}
      title={t('cards.newDeck')}
    >+</button>
  );

  return (
    <>

      {decks.length > 0 && (
        <div className="cards-global-study">
          <div className="cards-study-row">
            {totalCards > 0 && (
              !studyExpanded ? (
                <button
                  className="cards-study-btn"
                  onClick={() => { if (allTags.length) setStudyExpanded(true); else onStudyAll(); }}
                >
                  {t('cards.study')} · {totalCards}
                </button>
              ) : (
                <div className="cards-study-split">
                  <button className="cards-study-btn" onClick={onStudyAll}>
                    {t('cards.studyAllLabel')} · {totalCards}
                  </button>
                  <button
                    className={`cards-study-btn ${tagPickerOpen ? 'active' : ''}`}
                    onClick={() => setTagPickerOpen((o) => !o)}
                  >
                    {t('cards.studyTag')}
                  </button>
                </div>
              )
            )}
            {!(studyExpanded && totalCards > 0) && newDeckBtn}
          </div>

          {studyExpanded && tagPickerOpen && allTags.length > 0 && (
            <div className="cards-tag-study">
                  <div className="cards-tag-study-chips">
                {noTagCount > 0 && (
                  <button
                    className="cards-tag-study-chip cards-tag-study-chip--none"
                    onClick={() => onStudyAllTag(NO_TAG)}
                  >
                    {t('cards.noTag')}<span className="cards-tag-study-count">{noTagCount}</span>
                  </button>
                )}
                {allTags.map((tg) => (
                  <button
                    key={tg}
                    className="cards-tag-study-chip"
                    onClick={() => onStudyAllTag(tg)}
                  >
                    #{tg}<span className="cards-tag-study-count">{tagCount(tg)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {totalCards > 0 && (
        <div className="search-add-row search-add-row--decklist">
          <div className="cards-search open">
            <svg className="cards-search-glyph" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7"/>
              <path d="m20 20-3.5-3.5"/>
            </svg>
            <input
              className="cards-search-input"
              placeholder={t('cards.searchPlaceholder')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }}
            />
            {query && (
              <button
                className="cards-search-close"
                onClick={() => setQuery('')}
                aria-label={t('cards.close')}
              >×</button>
            )}
          </div>
          {allTags.length > 0 && (
            <button
              className={`search-filter-btn ${filterOpen ? 'active' : ''}`}
              onClick={() => setFilterOpen((o) => !o)}
              aria-label={t('cards.filterTags')}
              title={t('cards.filterTags')}
            >
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z"/>
              </svg>
            </button>
          )}
        </div>
      )}

      {filterOpen && allTags.length > 0 && (
        <div className="cards-tag-study cards-tag-filter">
          <div className="cards-tag-study-chips">
            {allTags.map((tg) => {
              const active = query.replace(/^#/, '') === tg;
              return (
                <button
                  key={tg}
                  className={`cards-tag-study-chip ${active ? 'active' : ''}`}
                  onClick={() => onFilterTag(tg)}
                >
                  #{tg}<span className="cards-tag-study-count">{tagCount(tg)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {searching && (
        <ul className="cards-list">
          {searchResults.length === 0 && (
            <li className="cards-search-empty">{t('cards.searchEmpty')}</li>
          )}
          {searchResults.map(({ card, deckName }) => (
            <CardRow
              key={card.id}
              card={card}
              deckName={deckName}
              allTags={allDeckTags}
              allWords={allWords}
              onTagClick={(tg) => setQuery((q) => (q.replace(/^#/, '') === tg ? '' : `#${tg}`))}
              onRemove={() => onRemoveCardAnywhere(card.id)}
              onUpdate={(patch) => onEditCardAnywhere(card.id, patch)}
              t={t}
            />
          ))}
        </ul>
      )}

      {!searching && adding && (
        <div className="cards-panel">
          <label className="cards-field-label">{t('cards.newDeck')}</label>
          <input
            className="cards-field-input"
            value={name}
            autoFocus
            placeholder={t('cards.deckNamePlaceholder')}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
              if (e.key === 'Escape') { setAdding(false); setName(''); }
            }}
            maxLength={48}
          />
          <div className="cards-panel-actions">
            <button className="cards-secondary-btn" onClick={() => { setAdding(false); setName(''); }}>
              {t('cards.cancel')}
            </button>
            <button className="cards-primary-btn" onClick={submit} disabled={!name.trim()}>
              {t('cards.create')}
            </button>
          </div>
        </div>
      )}

      {!searching && (
        <ul className="skills">
          {decks.map((d) => {
            const due = dueCountFor(d);
            return (
              <li key={d.id} className="skill deck-row" onClick={() => onOpen(d.id)} role="button">
                <div className="skill-head">
                  <span className="skill-name">{d.name}</span>
                  <span className="deck-counts">
                    <span className="deck-due">{due}</span>
                    <span className="deck-total">/ {d.cards.length}</span>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!searching && decks.length === 0 && !adding && (
        <button className="cards-big-add cards-big-add--deck" onClick={() => setAdding(true)}>
          <span className="cards-big-add-plus">+</span>
          <span>{t('cards.newDeck')}</span>
        </button>
      )}
    </>
  );
}

function DeckView({ deck, allDeckTags = [], allWords = [], onStudy, onStudyTag, onAddCard, onRemoveCard, onEditCard, t }) {
  const _draftDefault = { front: '', back: '', note: '', tags: [], image: null, synonyms: [], adding: false, noteOpen: false, tagsOpen: false, imageOpen: false, synsOpen: false };
  const draft = readDraft(newCardKey(deck.id)) ?? _draftDefault;
  const [front, _setFront] = useState(draft.front);
  const [back, _setBack] = useState(draft.back);
  const [note, _setNote] = useState(draft.note);
  const [tags, _setTags] = useState(draft.tags ?? []);
  const [image, _setImage] = useState(draft.image ?? null);
  const [synonyms, _setSynonyms] = useState(draft.synonyms ?? []);
  const [noteOpen, _setNoteOpen] = useState(draft.noteOpen);
  const [tagsOpen, _setTagsOpen] = useState(draft.tagsOpen ?? false);
  const [imageOpen, _setImageOpen] = useState(draft.imageOpen ?? false);
  const [synsOpen, _setSynsOpen] = useState(draft.synsOpen ?? false);
  const [adding, _setAdding] = useState(draft.adding);
  const persist = (patch) => {
    const cur = readDraft(newCardKey(deck.id)) ?? _draftDefault;
    writeDraft(newCardKey(deck.id), { ...cur, ...patch });
  };
  const setFront = (v) => { persist({ front: v }); _setFront(v); };
  const setBack = (v) => { persist({ back: v }); _setBack(v); };
  const setNote = (v) => { persist({ note: v }); _setNote(v); };
  const setTags = (v) => { persist({ tags: v }); _setTags(v); };
  const setImage = (v) => { persist({ image: v }); _setImage(v); };
  const setSynonyms = (v) => { persist({ synonyms: v }); _setSynonyms(v); };
  const setNoteOpen = (v) => { persist({ noteOpen: v }); _setNoteOpen(v); };
  const setTagsOpen = (v) => { persist({ tagsOpen: v }); _setTagsOpen(v); };
  const setImageOpen = (v) => { persist({ imageOpen: v }); _setImageOpen(v); };
  const setSynsOpen = (v) => { persist({ synsOpen: v }); _setSynsOpen(v); };
  const setAdding = (v) => { persist({ adding: v }); _setAdding(v); };
  const dueCount = useMemo(() => dueCountFor(deck), [deck]);
  const deckTags = useMemo(() => deckTagsOf(deck), [deck.cards]);
  const noTagCount = useMemo(() => deck.cards.filter(cardHasNoTag).length, [deck.cards]);
  const [studyExpanded, setStudyExpanded] = useState(false);
  const [tagPickerOpen, setTagPickerOpen] = useState(false);

  const duplicate = useMemo(() => {
    const f = front.trim().toLowerCase();
    if (!f) return null;
    return deck.cards.find((c) => (c.front ?? '').trim().toLowerCase() === f) ?? null;
  }, [front, deck.cards]);

  // Clear the draft without touching storage (used after a successful save,
  // where the uploaded image now belongs to the card).
  const resetAdd = () => {
    setAdding(false);
    setFront(''); setBack(''); setNote(''); setTags([]); setImage(null); setSynonyms([]);
    setNoteOpen(false); setTagsOpen(false); setImageOpen(false); setSynsOpen(false);
    clearDraft(newCardKey(deck.id));
  };
  // Cancel: an image uploaded during this draft was never attached to a card,
  // so delete it from the bucket before discarding the draft.
  const closeAdd = () => {
    if (image) deleteCardImage(image);
    resetAdd();
  };

  const submitCard = () => {
    if (!front.trim() || !back.trim() || duplicate) return;
    onAddCard(front, back, note.trim() || undefined, tags, image, synonyms);
    resetAdd();
  };

  const [query, setQuery] = useState('');
  // Tag filter panel (toggled by the funnel button next to "add"). Tapping a
  // chip drives the same `query` used by the search box (`#tag`), so all the
  // existing list-filtering logic is reused; tapping the active chip clears it.
  const [filterOpen, setFilterOpen] = useState(false);
  const onFilterTag = (tg) =>
    setQuery((q) => (q.replace(/^#/, '') === tg ? '' : `#${tg}`));

  const visibleCards = useMemo(() => {
    // Newest first: cards are appended on add, so show the list reversed.
    const base = [...deck.cards].reverse();
    const q = query.trim().toLowerCase();
    if (!q) return base;
    const qTag = q.replace(/^#+/, '');
    return base.filter((c) =>
      (c.front ?? '').toLowerCase().includes(q) ||
      (c.back ?? '').toLowerCase().includes(q) ||
      (c.note ?? '').toLowerCase().includes(q) ||
      (c.tags ?? []).some((tg) => tg.includes(qTag))
    );
  }, [query, deck.cards]);

  return (
    <div className="cards-deck">
      {!studyExpanded ? (
        <button
          className="cards-study-btn cards-study-btn--outline"
          onClick={() => { if (deckTags.length) setStudyExpanded(true); else onStudy(); }}
          disabled={dueCount === 0}
        >
          {t('cards.study')} · {dueCount}
        </button>
      ) : (
        <div className="cards-study-split">
          <button
            className="cards-study-btn"
            onClick={onStudy}
            disabled={dueCount === 0}
          >
            {t('cards.studyAllLabel')} · {dueCount}
          </button>
          <button
            className={`cards-study-btn ${tagPickerOpen ? 'active' : ''}`}
            onClick={() => setTagPickerOpen((o) => !o)}
          >
            {t('cards.studyTag')}
          </button>
        </div>
      )}

      {studyExpanded && tagPickerOpen && deckTags.length > 0 && (
        <div className="cards-tag-study">
          <div className="cards-tag-study-chips">
            {noTagCount > 0 && (
              <button
                className="cards-tag-study-chip cards-tag-study-chip--none"
                onClick={() => onStudyTag(NO_TAG)}
              >
                {t('cards.noTag')}<span className="cards-tag-study-count">{noTagCount}</span>
              </button>
            )}
            {deckTags.map((tg) => {
              const n = deck.cards.filter((c) => cardHasTag(c, tg)).length;
              return (
                <button
                  key={tg}
                  className="cards-tag-study-chip"
                  onClick={() => onStudyTag(tg)}
                >
                  #{tg}<span className="cards-tag-study-count">{n}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="search-add-row">
        <div className="cards-search open">
          <svg className="cards-search-glyph" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7"/>
            <path d="m20 20-3.5-3.5"/>
          </svg>
          <input
            className="cards-search-input"
            placeholder={t('cards.searchPlaceholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') setQuery(''); }}
          />
          {query && (
            <button
              className="cards-search-close"
              onClick={() => setQuery('')}
              aria-label={t('cards.close')}
            >×</button>
          )}
        </div>
        <button className="search-add-btn" onClick={() => setAdding(true)} aria-label={t('cards.newCard')}>+</button>
        {deckTags.length > 0 && (
          <button
            className={`search-filter-btn ${filterOpen ? 'active' : ''}`}
            onClick={() => setFilterOpen((o) => !o)}
            aria-label={t('cards.filterTags')}
            title={t('cards.filterTags')}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z"/>
            </svg>
          </button>
        )}
      </div>

      {filterOpen && deckTags.length > 0 && (
        <div className="cards-tag-study cards-tag-filter">
          <div className="cards-tag-study-chips">
            {deckTags.map((tg) => {
              const n = deck.cards.filter((c) => cardHasTag(c, tg)).length;
              const active = query.replace(/^#/, '') === tg;
              return (
                <button
                  key={tg}
                  className={`cards-tag-study-chip ${active ? 'active' : ''}`}
                  onClick={() => onFilterTag(tg)}
                >
                  #{tg}<span className="cards-tag-study-count">{n}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {adding && (
        <div className="cards-panel">
          <label className="cards-field-label">{t('cards.frontSide')}</label>
          <textarea
            className={`cards-field-textarea ${duplicate ? 'cards-field-textarea--error' : ''}`}
            value={front}
            autoFocus
            placeholder={t('cards.frontPlaceholder')}
            onChange={(e) => setFront(e.target.value)}
            rows={3}
          />
          {duplicate && (
            <div className="cards-dup-warn">
              <span className="cards-dup-warn-title">{t('cards.dupTitle')}</span>
              <span className="cards-dup-warn-back">{duplicate.back}</span>
            </div>
          )}
          <label className="cards-field-label">{t('cards.backSide')}</label>
          <textarea
            className="cards-field-textarea"
            value={back}
            placeholder={t('cards.backPlaceholder')}
            onChange={(e) => setBack(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submitCard();
            }}
            rows={3}
          />

          {noteOpen && (
            <>
              <div className="cards-note-head">
                <label className="cards-field-label">{t('cards.note')}</label>
                <button className="cards-note-collapse" onClick={() => setNoteOpen(false)} aria-label={t('cards.hide')} title={t('cards.hide')}>×</button>
              </div>
              <textarea
                className="cards-field-textarea cards-field-textarea--note"
                value={note}
                placeholder={t('cards.notePlaceholder')}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                autoFocus
              />
            </>
          )}
          {tagsOpen && (
            <>
              <div className="cards-note-head">
                <label className="cards-field-label">{t('cards.tags')}</label>
                <button className="cards-note-collapse" onClick={() => { setTagsOpen(false); setTags([]); }} aria-label={t('cards.hide')} title={t('cards.hide')}>×</button>
              </div>
              <TagInput tags={tags} onChange={setTags} suggestions={allDeckTags} t={t} />
            </>
          )}
          {synsOpen && (
            <>
              <div className="cards-note-head">
                <label className="cards-field-label">{t('cards.synonyms')}</label>
                <button className="cards-note-collapse" onClick={() => { setSynsOpen(false); setSynonyms([]); }} aria-label={t('cards.hide')} title={t('cards.hide')}>×</button>
              </div>
              <SynonymInput syns={synonyms} onChange={setSynonyms} words={allWords} selfWord={back} t={t} />
            </>
          )}
          {imageOpen && (
            <>
              <div className="cards-note-head">
                <label className="cards-field-label">{t('cards.image')}</label>
                <button
                  className="cards-note-collapse"
                  onClick={() => { if (image) deleteCardImage(image); setImage(null); setImageOpen(false); }}
                 aria-label={t('cards.hide')} title={t('cards.hide')}>×</button>
              </div>
              <CardImageField image={image} onChange={setImage} t={t} />
            </>
          )}
          {(!noteOpen || !tagsOpen || !synsOpen || !imageOpen) && (
            <div className="cards-extra-row">
              {!noteOpen && (
                <button className="cards-extra-btn" onClick={() => setNoteOpen(true)}>
                  <span className="cards-extra-plus">+</span> {t('cards.addNote')}
                </button>
              )}
              {!tagsOpen && (
                <button className="cards-extra-btn" onClick={() => setTagsOpen(true)}>
                  <span className="cards-extra-plus">#</span> {t('cards.addTags')}
                </button>
              )}
              {!synsOpen && (
                <button className="cards-extra-btn" onClick={() => setSynsOpen(true)}>
                  <span className="cards-extra-plus">≈</span> {t('cards.addSynonyms')}
                </button>
              )}
              {!imageOpen && (
                <button className="cards-extra-btn" onClick={() => setImageOpen(true)}>
                  <span className="cards-extra-plus">▣</span> {t('cards.addImage')}
                </button>
              )}
            </div>
          )}

          <div className="cards-panel-actions">
            <button className="cards-secondary-btn" onClick={closeAdd}>
              {t('cards.cancel')}
            </button>
            <button className="cards-primary-btn" onClick={submitCard} disabled={!front.trim() || !back.trim() || !!duplicate}>
              {t('cards.addCard')}
            </button>
          </div>
        </div>
      )}

      <ul className="cards-list">
        {visibleCards.length === 0 && query && (
          <li className="cards-search-empty">{t('cards.searchEmpty')}</li>
        )}
        {visibleCards.map((c) => (
          <CardRow
            key={c.id}
            card={c}
            allTags={allDeckTags}
            allWords={allWords}
            onTagClick={(tg) => setQuery((q) => (q.replace(/^#/, '') === tg ? '' : `#${tg}`))}
            onRemove={() => onRemoveCard(c.id)}
            onUpdate={(patch) => onEditCard(c.id, patch)}
            t={t}
          />
        ))}
      </ul>
    </div>
  );
}

function CardRow({ card, allTags = [], allWords = [], deckName = null, badge = null, onTagClick, onRemove, onUpdate, t }) {
  const [cut] = useState(() => readDraft(cardEditKey(card.id))); // edit the tab was closed on
  const [editing, setEditing] = useState(!!cut);
  const [menuOpen, setMenuOpen] = useState(false);
  const [front, setFront] = useState(cut?.front ?? card.front);
  const [back, setBack] = useState(cut?.back ?? card.back);
  const [note, setNote] = useState(cut?.note ?? card.note ?? '');
  const [tags, setTags] = useState(cut?.tags ?? card.tags ?? []);
  const [image, setImage] = useState(cut ? cut.image : card.backImage ?? null);
  const [synonyms, setSynonyms] = useState(cut?.synonyms ?? card.synonyms ?? []);
  const [noteOpen, setNoteOpen] = useState(!!note);
  const [tagsOpen, setTagsOpen] = useState(tags.length > 0);
  const [imageOpen, setImageOpen] = useState(!!image);
  const [synsOpen, setSynsOpen] = useState(synonyms.length > 0);
  useEffect(() => {
    if (editing) writeDraft(cardEditKey(card.id), { front, back, note, tags, image, synonyms });
  }, [editing, card.id, front, back, note, tags, image, synonyms]);
  const closeEdit = () => { clearDraft(cardEditKey(card.id)); setEditing(false); };
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [menuOpen]);

  const startEdit = () => {
    setFront(card.front); setBack(card.back);
    setNote(card.note ?? ''); setNoteOpen(!!card.note);
    setTags(card.tags ?? []); setTagsOpen((card.tags?.length ?? 0) > 0);
    setImage(card.backImage ?? null); setImageOpen(!!card.backImage);
    setSynonyms(card.synonyms ?? []); setSynsOpen((card.synonyms?.length ?? 0) > 0);
    setEditing(true);
  };
  const save = () => {
    if (!front.trim() || !back.trim()) return;
    // Image changed → the previously saved one is now orphaned; drop it.
    if (card.backImage && card.backImage !== image) deleteCardImage(card.backImage);
    onUpdate({ front: front.trim(), back: back.trim(), note: note.trim() || null, tags, backImage: image || null, synonyms });
    closeEdit();
  };
  // Cancel: an image freshly uploaded during this edit (not the card's saved
  // one) never got attached, so remove it from storage.
  const cancelEdit = () => {
    if (image && image !== card.backImage) deleteCardImage(image);
    closeEdit();
  };

  if (editing) {
    return (
      <li className="card-row card-row-editing">
        <textarea
          className="cards-field-textarea"
          value={front}
          autoFocus
          onChange={(e) => setFront(e.target.value)}
          rows={2}
        />
        <textarea
          className="cards-field-textarea"
          value={back}
          onChange={(e) => setBack(e.target.value)}
          rows={2}
        />
        {noteOpen && (
          <>
            <div className="cards-note-head">
              <label className="cards-field-label">{t('cards.note')}</label>
              <button className="cards-note-collapse" onClick={() => { setNoteOpen(false); setNote(''); }} aria-label={t('cards.hide')} title={t('cards.hide')}>×</button>
            </div>
            <textarea
              className="cards-field-textarea cards-field-textarea--note"
              value={note}
              placeholder={t('cards.notePlaceholder')}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
            />
          </>
        )}
        {tagsOpen && (
          <>
            <div className="cards-note-head">
              <label className="cards-field-label">{t('cards.tags')}</label>
              <button className="cards-note-collapse" onClick={() => { setTagsOpen(false); setTags([]); }} aria-label={t('cards.hide')} title={t('cards.hide')}>×</button>
            </div>
            <TagInput tags={tags} onChange={setTags} suggestions={allTags} t={t} />
          </>
        )}
        {synsOpen && (
          <>
            <div className="cards-note-head">
              <label className="cards-field-label">{t('cards.synonyms')}</label>
              <button className="cards-note-collapse" onClick={() => { setSynsOpen(false); setSynonyms([]); }} aria-label={t('cards.hide')} title={t('cards.hide')}>×</button>
            </div>
            <SynonymInput syns={synonyms} onChange={setSynonyms} words={allWords} selfWord={back} t={t} />
          </>
        )}
        {imageOpen && (
          <>
            <div className="cards-note-head">
              <label className="cards-field-label">{t('cards.image')}</label>
              <button
                className="cards-note-collapse"
                onClick={() => { if (image && image !== card.backImage) deleteCardImage(image); setImage(null); setImageOpen(false); }}
               aria-label={t('cards.hide')} title={t('cards.hide')}>×</button>
            </div>
            <CardImageField image={image} onChange={setImage} t={t} />
          </>
        )}
        {(!noteOpen || !tagsOpen || !synsOpen || !imageOpen) && (
          <div className="cards-extra-row">
            {!noteOpen && (
              <button className="cards-extra-btn" onClick={() => setNoteOpen(true)}>
                <span className="cards-extra-plus">+</span> {t('cards.addNote')}
              </button>
            )}
            {!tagsOpen && (
              <button className="cards-extra-btn" onClick={() => setTagsOpen(true)}>
                <span className="cards-extra-plus">#</span> {t('cards.addTags')}
              </button>
            )}
            {!synsOpen && (
              <button className="cards-extra-btn" onClick={() => setSynsOpen(true)}>
                <span className="cards-extra-plus">≈</span> {t('cards.addSynonyms')}
              </button>
            )}
            {!imageOpen && (
              <button className="cards-extra-btn" onClick={() => setImageOpen(true)}>
                <span className="cards-extra-plus">▣</span> {t('cards.addImage')}
              </button>
            )}
          </div>
        )}
        <div className="cards-panel-actions">
          <button className="cards-secondary-btn" onClick={cancelEdit}>{t('cards.cancel')}</button>
          <button className="cards-primary-btn" onClick={save} disabled={!front.trim() || !back.trim()}>{t('cards.save')}</button>
        </div>
      </li>
    );
  }

  return (
    <li className={`card-row${badge != null ? ' card-row--badged' : ''}`}>
      {badge != null && <span className="card-row-badge">{badge}</span>}
      <div className="card-row-front">{card.front}</div>
      <div className="card-row-back">
        {card.back}
        {(card.synonyms?.length ?? 0) > 0 && (
          <div className="card-row-syns">≈ {card.synonyms.join(', ')}</div>
        )}
      </div>
      <div className="cards-gear card-row-gear" ref={menuRef}>
        <button
          className="cards-gear-btn cards-gear-btn--sm"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label={t('cards.cardSettings')}
        >
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3"/>
            <path d={GEAR_PATH}/>
          </svg>
        </button>
        {menuOpen && (
          <div className="cards-gear-menu cards-gear-menu--right">
            <button className="cards-gear-item" onClick={() => { setMenuOpen(false); startEdit(); }}>
              {t('cards.editCard')}
            </button>
            <button className="cards-gear-item cards-gear-item--danger" onClick={() => { setMenuOpen(false); onRemove(); }}>
              {t('cards.deleteCard')}
            </button>
          </div>
        )}
      </div>
      {(deckName || (card.tags?.length ?? 0) > 0) && (
        <div className="card-row-tags">
          {deckName && <span className="card-row-deck">{deckName}</span>}
          {(card.tags ?? []).map((tg) => (
            <button
              key={tg}
              type="button"
              className="card-row-tag"
              onClick={() => onTagClick?.(tg)}
            >#{tg}</button>
          ))}
        </div>
      )}
    </li>
  );
}

// Synonym chip editor. Like TagInput but picks only from words already in the
// collection (multi-word allowed, original casing kept). The autocomplete filters the
// collection's existing words (`words`) by what you're typing — the way the
// search box narrows results — instead of showing every option up front. The
// card's own back word is excluded so it can't be listed as its own synonym.
function SynonymInput({ syns, onChange, words = [], selfWord = '', t }) {
  const [text, setText] = useState('');
  const commit = (w) => { onChange(addSyn(syns, w)); setText(''); };
  const removeAt = (i) => onChange(syns.filter((_, idx) => idx !== i));
  const q = text.trim().toLowerCase();
  const self = selfWord.split('/').map((w) => w.trim().toLowerCase());
  const matches = q
    ? words.filter((w) => {
        const lw = w.toLowerCase();
        return !self.includes(lw) && lw.includes(q) && !syns.some((s) => s.toLowerCase() === lw);
      }).sort((a, b) => b.toLowerCase().startsWith(q) - a.toLowerCase().startsWith(q)).slice(0, 8)
    : [];
  // Only words already in the collection: exact match wins, else the top hit.
  const exact = matches.find((w) => w.toLowerCase() === q);
  const onKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const pick = exact ?? matches[0];
      if (pick) commit(pick);
    } else if (e.key === 'Backspace' && !text && syns.length) {
      removeAt(syns.length - 1);
    }
  };
  return (
    <div className="cards-syn-field">
      <div className="cards-syn-box">
        {syns.map((s, i) => (
          <span key={s} className="cards-syn-chip">
            {s}
            <button
              type="button"
              className="cards-syn-chip-x"
              onClick={() => removeAt(i)}
              aria-label={t('cards.removeSynonym')}
            >×</button>
          </span>
        ))}
        <input
          className="cards-syn-input"
          value={text}
          placeholder={syns.length ? '' : t('cards.synonymsPlaceholder')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => { if (exact) commit(exact); }}
        />
      </div>
      {matches.length > 0 && (
        <div className="cards-syn-suggest">
          {matches.map((w) => (
            <button
              key={w}
              type="button"
              className="cards-syn-suggest-item"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => commit(w)}
            >{w}</button>
          ))}
        </div>
      )}
    </div>
  );
}

// Back-side image picker for the add/edit forms. Input paths:
//  • "choose file" button → native picker. With accept="image/*" this offers the
//    photo library / gallery on iOS and Android (and the camera on iOS), plus
//    the file dialog on desktop.
//  • "paste" button → reads an image straight from the clipboard via the async
//    Clipboard API, so paste works on touch devices where you can't focus the
//    drop zone and press Ctrl+V;
//  • Ctrl+V into the focusable drop zone (desktop).
// On success the file is uploaded to the `card-images` bucket and the parent
// gets the public URL. Viewing (the <img> preview + StudyView) works anywhere.
function CardImageField({ image, onChange, t }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef(null);

  const handleFile = async (file) => {
    if (!file || !file.type?.startsWith('image/')) return;
    setErr('');
    setBusy(true);
    try {
      const url = await uploadCardImage(file);
      onChange(url);
    } catch (e) {
      console.error('card image upload failed', e);
      setErr(t('cards.imageError'));
    } finally {
      setBusy(false);
    }
  };

  const onPaste = (e) => {
    const items = e.clipboardData?.items ?? [];
    for (const it of items) {
      if (it.type?.startsWith('image/')) {
        const file = it.getAsFile();
        if (file) { e.preventDefault(); handleFile(file); return; }
      }
    }
  };

  // Tappable paste for touch devices: read the first image on the clipboard
  // through the async Clipboard API (needs the user gesture this button
  // provides). Falls back to a hint when the browser blocks it or there's no
  // image to paste.
  const pasteFromClipboard = async () => {
    setErr('');
    try {
      if (!navigator.clipboard?.read) { setErr(t('cards.pasteUnsupported')); return; }
      const items = await navigator.clipboard.read();
      for (const it of items) {
        const type = it.types.find((tp) => tp.startsWith('image/'));
        if (type) {
          const blob = await it.getType(type);
          const ext = type.split('/')[1] || 'png';
          handleFile(new File([blob], `pasted.${ext}`, { type }));
          return;
        }
      }
      setErr(t('cards.pasteEmpty'));
    } catch (e) {
      console.error('clipboard read failed', e);
      setErr(t('cards.pasteUnsupported'));
    }
  };

  if (image) {
    return (
      <div className="card-img-field">
        <div className="card-img-preview">
          <img src={image} alt="" />
          <button
            type="button"
            className="card-img-remove"
            onClick={() => onChange(null)}
            aria-label={t('cards.removeImage')}
          >×</button>
        </div>
      </div>
    );
  }

  return (
    <div className="card-img-field">
      <div
        className={`card-img-drop ${busy ? 'card-img-drop--busy' : ''}`}
        tabIndex={0}
        onPaste={onPaste}
      >
        <span className="card-img-drop-hint">
          {busy ? t('cards.imageUploading') : t('cards.imageHint')}
        </span>
        <div className="card-img-actions">
          <button
            type="button"
            className="cards-secondary-btn card-img-choose"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
          >{t('cards.chooseFile')}</button>
          <button
            type="button"
            className="cards-secondary-btn card-img-choose"
            onClick={pasteFromClipboard}
            disabled={busy}
          >{t('cards.paste')}</button>
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) handleFile(f); }}
      />
      {err && <div className="cards-dup-warn">{err}</div>}
    </div>
  );
}

const BOX_MAX = 5;
// Weight for a given box: box 1 = 16 … box 5 = 1 (halves each box up), so a
// box-1 word is 16× more likely to surface than a box-5 word. Weighting is
// per-card, so the mix self-balances no matter how cards are split across boxes.
const weightForBox = (box) => 2 ** (BOX_MAX - box);
// Weighted random draw. `boxOf` resolves the box a card is *weighted by* — this
// is the frozen session box, not necessarily the card's real box (see below).
// `exclude` is a single id or a list of recently-seen ids (the cooldown window)
// that are kept out of the pool so a small clutch of hard, top-weight words
// can't keep resurfacing back-to-back. If the window covers the whole (tiny)
// deck we fall back to the full set — there must always be a card to draw.
const pickCard = (cards, exclude, boxOf = (c) => c.box ?? 1) => {
  if (!cards.length) return null;
  const ex = exclude == null
    ? null
    : (Array.isArray(exclude) ? new Set(exclude) : new Set([exclude]));
  let pool = cards;
  if (ex && ex.size) {
    const filtered = cards.filter((c) => !ex.has(c.id));
    if (filtered.length) pool = filtered;
  }
  const weights = pool.map((c) => weightForBox(boxOf(c)));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r < 0) return pool[i];
  }
  return pool[pool.length - 1];
};

function StudyView({ deck, studyKey, onGrade, t }) {
  // Persistence key: usually the deck id, but a tag-scoped session namespaces it
  // (`deckId::tag`) so its progress snapshot stays separate from the full deck's.
  const key = studyKey ?? deck.id;
  const saved = _study.get(key);
  // Per-session weighting snapshot (card id → box used for the draw). Grades
  // update the card's real box (persisted for next time), but within THIS
  // session a failed word keeps its old, rarer weight so it doesn't start
  // spamming — the demotion only kicks in next session. A correct answer, by
  // contrast, does lower the weight right away. Snapshot lives with the study
  // state and is wiped when the session ends (Back / all reviewed).
  const [drawBoxes, setDrawBoxes] = useState(() => saved?.drawBoxes ?? {});
  const boxOf = (c) => drawBoxes[c.id] ?? (c.box ?? 1);

  // Anti-spam cooldown: how many other cards must go by before a just-seen card
  // can reappear. Scales with the pool (~half of it), clamped so a 1–2 card deck
  // still works. This is what stops a handful of hard box-1 words from dominating
  // the draw and inflating the "reviewed" count with the same few repeats.
  const cooldown = Math.min(
    Math.max(0, deck.cards.length - 1),
    Math.max(1, Math.floor(deck.cards.length / 2)),
  );

  const [currentId, _setCurrentId] = useState(() => {
    if (saved?.currentId && deck.cards.some((c) => c.id === saved.currentId)) return saved.currentId;
    const first = pickCard(deck.cards, null, (c) => (saved?.drawBoxes?.[c.id]) ?? (c.box ?? 1));
    return first ? first.id : null;
  });
  const [shown, _setShown] = useState(!!saved?.shown);
  // Recently-shown card ids (newest first), capped at `cooldown` — the exclusion
  // window handed to pickCard so the same word can't come back until others have.
  const [recent, setRecent] = useState(() => saved?.recent ?? []);
  // Progress counters count every PASS, not distinct words: `reviewed` bumps on
  // each grade and `known` on each "knew", so the number keeps climbing as you
  // drill — it never freezes once you've been through the pool once. (This
  // matters most on a small hashtag pool, where distinct-word counting would
  // cap the display at the pool size and look stuck.) The anti-spam cooldown
  // below still keeps a handful of hard words from dominating the draw.
  const [reviewed, setReviewed] = useState(saved?.reviewed ?? 0);
  const [known, setKnown] = useState(saved?.known ?? 0);
  // Words marked "No lo sabía" (forgot) during THIS session, newest first, as
  // {id, front, back} snapshots. Lives in the persisted study state so the list
  // survives tab switches / reloads exactly like the rest of the progress, and
  // is wiped when the session ends. `showForgot` is view-only local state, so
  // toggling the panel never touches study progress.
  const [forgot, setForgot] = useState(saved?.forgot ?? []);
  const [showForgot, setShowForgot] = useState(false);
  // Drill only this session's missed words. Each leaves the pool once graded
  // "Lo sabía"; when none are left the session falls back to the full deck.
  const [onlyForgot, setOnlyForgot] = useState(!!saved?.onlyForgot);
  const pendingOf = (list) => {
    const ids = new Set(list.filter((w) => !w.learned).map((w) => w.id));
    return deck.cards.filter((c) => ids.has(c.id));
  };
  const pending = pendingOf(forgot);
  // Even odds: a missed word keeps its old session weight, which would make a
  // formerly well-known one almost never come up here.
  const pickForgot = (pool, recentIds) => {
    const ids = new Set(pool.map((c) => c.id));
    const seen = recentIds.filter((id) => ids.has(id));
    return pickCard(pool, seen.slice(0, Math.ceil(pool.length / 2)), () => 1);
  };

  const [dragX, setDragX] = useState(0);
  const [animDir, setAnimDir] = useState(0);
  const touch = useRef({ x: 0, y: 0, active: false });

  const card = deck.cards.find((c) => c.id === currentId) ?? null;

  // Persist a partial study state, keeping the rest from the current render.
  const persist = (patch) => {
    _study.set(key, { currentId, shown, drawBoxes, forgot, recent, reviewed, known, onlyForgot, ...patch });
    _saveSS();
  };
  const setShown = (v) => {
    const nv = typeof v === 'function' ? v(shown) : v;
    persist({ shown: nv }); _setShown(nv);
  };

  const switchTo = (next, only) => {
    persist({ currentId: next.id, shown: false, onlyForgot: only });
    _setCurrentId(next.id); _setShown(false); setOnlyForgot(only);
  };
  const studyForgot = () => { setShowForgot(false); switchTo(pickForgot(pending, recent), true); };
  const studyDeckAgain = () => switchTo(pickCard(deck.cards, recent, boxOf), false);

  // If the current card vanished (deleted / edited out from the deck view) but
  // the deck still has cards, draw a fresh one.
  useEffect(() => {
    if (!currentId || card) return;
    const only = onlyForgot && pending.length > 0;
    const next = only ? pickForgot(pending, recent) : pickCard(deck.cards, recent, boxOf);
    if (next) switchTo(next, only);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentId, card, deck.cards]);

  if (!card) {
    return (
      <div className="cards-study">
        <div className="cards-study-done">{t('cards.allDone')}</div>
      </div>
    );
  }

  const grade = (knewIt) => {
    const box = card.box ?? 1;
    // Know it → up one box (capped). Don't → straight back to box 1.
    const nextBox = knewIt ? Math.min(BOX_MAX, box + 1) : 1;
    logCardReview(card.id, knewIt, box);
    onGrade(card.id, {
      box: nextBox,
      reps: (card.reps ?? 0) + 1,
      lapses: (card.lapses ?? 0) + (knewIt ? 0 : 1),
    });
    // Update this session's weighting snapshot:
    //  • knew  → drop the weight now (use the promoted box) so it surfaces less
    //            for the rest of the session too;
    //  • forgot → keep the old weight (freeze current) so the demotion doesn't
    //            start spamming — it only takes effect next session, when the
    //            snapshot is gone and the real box-1 is used.
    const nextDraw = {
      ...drawBoxes,
      [card.id]: knewIt ? nextBox : (drawBoxes[card.id] ?? box),
    };
    // Track this session's unknown words: "No lo sabía" adds the card (deduped,
    // newest first). The panel is a log of every word you marked as unknown this
    // session — grading it "Lo sabía" afterwards does NOT drop it, it just flags
    // the entry as learned (shown with a check) so the record of what you missed
    // survives. A word you knew from the start never enters the list.
    const nextForgot = knewIt
      ? forgot.map((w) => (w.id === card.id ? { ...w, learned: true } : w))
      : (forgot.some((w) => w.id === card.id)
          ? forgot.map((w) => (w.id === card.id ? { ...w, learned: false } : w))
          : [{ id: card.id, front: card.front, back: card.back, learned: false }, ...forgot]);
    // Slide the cooldown window forward (this card in front) and keep the whole
    // window out of the next draw, so the same word can't come straight back.
    const nextRecent = [card.id, ...recent.filter((id) => id !== card.id)].slice(0, cooldown);
    // Pass-count progress: every grade bumps `reviewed`; a "knew" also bumps
    // `known`. Counting taps (not distinct cards) keeps the number moving as you
    // repeat the pool.
    const nextReviewed = reviewed + 1;
    const nextKnown = known + (knewIt ? 1 : 0);
    const nextPending = onlyForgot ? pendingOf(nextForgot) : [];
    const nextOnly = nextPending.length > 0;
    const next = nextOnly
      ? pickForgot(nextPending, nextRecent)
      : pickCard(deck.cards, nextRecent, (c) => nextDraw[c.id] ?? (c.box ?? 1));
    const nextState = {
      currentId: next ? next.id : null,
      shown: false,
      drawBoxes: nextDraw,
      forgot: nextForgot,
      recent: nextRecent,
      reviewed: nextReviewed,
      known: nextKnown,
      onlyForgot: nextOnly,
    };
    _study.set(key, nextState);
    _saveSS();
    _setCurrentId(nextState.currentId);
    _setShown(false);
    setDrawBoxes(nextDraw);
    setForgot(nextForgot);
    setRecent(nextRecent);
    setReviewed(nextReviewed);
    setKnown(nextKnown);
    setOnlyForgot(nextOnly);
  };

  // knewIt → swipe right (dir +1); forgot → swipe left (dir -1)
  const commit = (knewIt) => {
    setAnimDir(knewIt ? 1 : -1);
    setTimeout(() => { setDragX(0); setAnimDir(0); grade(knewIt); }, 180);
  };

  const onTouchStart = (e) => {
    if (e.touches.length !== 1) return;
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, active: true, locked: null };
  };
  const onTouchMove = (e) => {
    if (!touch.current.active) return;
    const dx = e.touches[0].clientX - touch.current.x;
    const dy = e.touches[0].clientY - touch.current.y;
    if (touch.current.locked == null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      touch.current.locked = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (touch.current.locked !== 'x') return;
    setDragX(dx);
  };
  const onTouchEnd = () => {
    if (!touch.current.active) return;
    const dx = dragX;
    touch.current.active = false;
    const T = 60;
    if (dx > T) commit(true);
    else if (dx < -T) commit(false);
    else setDragX(0);
  };

  const stageStyle = animDir !== 0
    ? { transform: `translateX(${animDir > 0 ? 110 : -110}%) rotate(${animDir * 8}deg)`, opacity: 0, transition: 'transform 0.18s ease-out, opacity 0.18s ease-out' }
    : dragX !== 0
      ? { transform: `translateX(${dragX}px) rotate(${dragX * 0.02}deg)`, opacity: Math.max(0.3, 1 - Math.abs(dragX) / 350) }
      : { transition: 'transform 0.25s ease-out, opacity 0.25s ease-out' };

  const knewOpacity = Math.max(0, Math.min(1, dragX / 90));
  const forgotOpacity = Math.max(0, Math.min(1, -dragX / 90));

  return (
    <div className="cards-study">
      <button
        type="button"
        className={`cards-progress cards-progress-btn ${showForgot ? 'active' : ''}`}
        onClick={() => setShowForgot((s) => !s)}
        aria-expanded={showForgot}
      >
        {t('cards.reviewed')}: {reviewed} · {known} ✓
        {forgot.length > 0 && <span className="cards-progress-badge">{forgot.length}</span>}
      </button>

      {onlyForgot && (
        <button type="button" className="cards-forgot-mode" onClick={studyDeckAgain} aria-label={t('cards.studyAllLabel')} title={t('cards.studyAllLabel')}>
          {t('cards.forgot')} · {pending.length} <span aria-hidden="true">✕</span>
        </button>
      )}

      {showForgot && !onlyForgot && pending.length > 0 && (
        <button type="button" className="cards-study-btn cards-study-btn--outline cards-forgot-study" onClick={studyForgot}>
          {t('cards.study')} · {pending.length}
        </button>
      )}

      {showForgot && (
        <div className="cards-forgot-panel">
          {forgot.length === 0 ? (
            <div className="cards-forgot-empty">{t('cards.forgotEmpty')}</div>
          ) : (
            <ul className="cards-forgot-list">
              {forgot.map((w) => (
                <li key={w.id} className={`cards-forgot-item ${w.learned ? 'cards-forgot-item--learned' : ''}`}>
                  <span className="cards-forgot-front">
                    {w.learned && <span className="cards-forgot-check" aria-hidden="true">✓</span>}
                    {w.front}
                  </span>
                  <span className="cards-forgot-back">{w.back}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div
        className="study-card-stage"
        style={stageStyle}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
      >
        <div className="study-grade-tag study-grade-tag--knew" style={{ opacity: knewOpacity }}>
          {t('cards.knew')}
        </div>
        <div className="study-grade-tag study-grade-tag--forgot" style={{ opacity: forgotOpacity }}>
          {t('cards.forgot')}
        </div>

        <div
          className={`study-card-inner ${shown ? 'flipped' : ''}`}
          onClick={() => { if (Math.abs(dragX) < 6) setShown((s) => !s); }}
        >
          <div className="study-card-face study-card-front">{card.front}</div>
          <div className="study-card-face study-card-back">
            {(card.tags?.length ?? 0) > 0 && (
              <div className="study-card-tags">
                {card.tags.map((tg) => <span key={tg}>#{tg}</span>)}
              </div>
            )}
            <div className="study-card-back-main">{card.back}</div>
            {(card.synonyms?.length ?? 0) > 0 && (
              <div className="study-card-syns">
                {card.synonyms.map((s) => (
                  <span key={s} className="study-card-syn">{s}</span>
                ))}
              </div>
            )}
            {card.note && <div className="study-card-note">{card.note}</div>}
            {card.backImage && (
              <img className="study-card-img" src={card.backImage} alt="" loading="lazy" />
            )}
          </div>
        </div>
      </div>

      <div className="cards-grade-row">
        <button className="cards-grade-btn cards-grade-btn--forgot" onClick={() => commit(false)}>
          {t('cards.forgot')}
        </button>
        <button className="cards-grade-btn cards-grade-btn--knew" onClick={() => commit(true)}>
          {t('cards.knew')}
        </button>
      </div>
    </div>
  );
}
