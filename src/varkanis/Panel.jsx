import { useEffect, useRef, useState } from 'react';
import { useStrings } from '../strings.jsx';
import { getSession, signInWithGoogle } from '../supabase.js';
import { CARD_COURSES } from './products.js';
import CourseViewer, { Slide, BACKGROUNDS, toneOf } from './CourseViewer.jsx';
import { isAdmin, loadCourseAdmin, saveDraft, publishCourse, uploadMedia } from './admin.js';
import { resolveMediaLink } from './gifLink.js';
import { INKS } from './coursePalette.js';
import { EDITABLE_TESTS, originalTexts, currentOverrides, saveTestTexts } from './tests/texts.js';
import { readDraft, writeDraft, clearDraft } from '../drafts.js';
import './panel.css';

const TYPES = ['big', 'text', 'stat', 'poll', 'reveal', 'task', 'quote', 'list', 'media'];
const newId = () => Math.random().toString(36).slice(2, 10);

const BLANK = {
  big: { text: '' },
  text: { body: '' },
  stat: { items: [{ value: '', label: '' }] },
  poll: { q: '', options: ['', ''], reply: '' },
  reveal: { q: '', a: '' },
  task: { text: '' },
  quote: { text: '' },
  list: { items: [''] },
  media: { src: '' },
};

const snippet = (c) => (c.text || c.body || c.q || c.title || c.caption || c.src
  || c.items?.map((x) => x.value ?? x).join(' · ') || '').replace(/\*\*/g, '');

export default function Panel() {
  const { t } = useStrings();
  const [admin, setAdmin] = useState(null);
  const [signedIn, setSignedIn] = useState(true);
  const [tab, setTab] = useState('courses');
  const [open, setOpen] = useState(null);

  useEffect(() => {
    isAdmin().then(setAdmin);
    getSession().then((s) => setSignedIn(!!s && !s.user?.is_anonymous));
  }, []);

  if (admin === false && !signedIn) {
    return (
      <main className="landing-main pn">
        <button className="promo-cta-btn pn-signin" type="button" onClick={signInWithGoogle}>{t('panel.signin')}</button>
      </main>
    );
  }
  if (!admin) return <main className="landing-main pn" />;

  if (open?.kind === 'course') return <CourseEditor course={open.item} onBack={() => setOpen(null)} />;
  if (open?.kind === 'test') return <TestEditor test={open.item} onBack={() => setOpen(null)} />;

  return (
    <main className="landing-main pn">
      <h1 className="pn-h1">{t('panel.title')}</h1>
      <div className="pn-tabs">
        {['courses', 'tests'].map((k) => (
          <button key={k} type="button" className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>{t(`panel.${k}`)}</button>
        ))}
      </div>
      <div className="pn-grid">
        {(tab === 'courses' ? CARD_COURSES : EDITABLE_TESTS).map((item) => (
          <button
            key={item.id}
            type="button"
            className="pn-tile"
            onClick={() => setOpen({ kind: tab === 'courses' ? 'course' : 'test', item })}
          >
            <img src={item.cover ?? item.logo} alt="" />
            <span>{item.title}</span>
          </button>
        ))}
      </div>
    </main>
  );
}

/* ── Courses ─────────────────────────────────────────────── */

function CourseEditor({ course, onBack }) {
  const { t } = useStrings();
  const [content, setContent] = useState(null);
  const [published, setPublished] = useState(null);
  const [sel, setSel] = useState(null); // { ch, i } — i null = the chapter itself
  const [status, setStatus] = useState('');
  const [preview, setPreview] = useState(false);
  const [open, setOpenRaw] = useState(() => readOpen(course.id)); // expanded chapter indices
  const loaded = useRef(false);
  const flush = useRef(() => {});

  const setOpen = (fn) => setOpenRaw((prev) => {
    const next = fn(new Set(prev));
    try { localStorage.setItem(`pn-open:${course.id}`, JSON.stringify([...next])); } catch { /* private mode */ }
    return next;
  });
  const expand = (ci) => setOpen((o) => o.add(ci));
  const toggle = (ci) => setOpen((o) => { if (!o.delete(ci)) o.add(ci); return o; });

  useEffect(() => {
    loadCourseAdmin(course.id)
      .then(({ draft, published: p }) => { setContent(draft); setPublished(p); })
      .catch(() => setStatus('error'));
  }, [course.id]);

  // Autosave the draft; buyers only see it after Publicar.
  useEffect(() => {
    if (!content) return undefined;
    if (!loaded.current) { loaded.current = true; return undefined; }
    setStatus('saving');
    const save = () => {
      clearTimeout(id);
      flush.current = () => {};
      return saveDraft(course.id, content).then(() => setStatus('saved')).catch(() => setStatus('error'));
    };
    const id = setTimeout(save, 700);
    flush.current = save;
    return () => clearTimeout(id);
  }, [content, course.id]);

  // Leaving within those 700ms must not drop the last edit.
  useEffect(() => {
    const f = () => flush.current();
    const vis = () => { if (document.visibilityState === 'hidden') f(); };
    window.addEventListener('pagehide', f);
    document.addEventListener('visibilitychange', vis);
    return () => {
      window.removeEventListener('pagehide', f);
      document.removeEventListener('visibilitychange', vis);
      f();
    };
  }, []);

  if (!content) return <main className="landing-main pn">{status === 'error' && <p className="pn-err">{t('panel.error')}</p>}</main>;

  const chapters = content.chapters ?? [];
  const dirty = JSON.stringify(content) !== JSON.stringify(published);
  const edit = (fn) => setContent((c) => { const next = structuredClone(c); fn(next.chapters); return next; });

  const publish = async () => {
    setStatus('publishing');
    try {
      await publishCourse(course.id, content);
      setPublished(structuredClone(content));
      setStatus('published');
    } catch { setStatus('error'); }
  };

  const addCard = (ch) => {
    const i = chapters[ch].cards.length;
    edit((cs) => { cs[ch].cards.push({ id: newId(), type: 'text', body: '' }); });
    setSel({ ch, i });
  };
  const addChapter = () => {
    edit((cs) => { cs.push({ title: '', cards: [] }); });
    expand(chapters.length);
    setSel({ ch: chapters.length, i: null });
  };

  const card = sel && sel.i != null ? chapters[sel.ch]?.cards[sel.i] : null;
  // Same running position the viewer uses for auto backgrounds.
  const autoOf = (ch, i) => chapters.slice(0, ch).reduce((n, c) => n + c.cards.length, 0) + i;
  const chapter = sel ? chapters[sel.ch] : null;

  return (
    <main className={`pn pn-editor${sel ? ' has-sel' : ''}`}>
      <div className="pn-head">
        <button className="pn-link" type="button" onClick={onBack}>← {t('panel.title')}</button>
        <h1 className="pn-h2">{course.title}</h1>
        <span className={`pn-status pn-status--${status}`}>{status && t(`panel.status.${status}`)}</span>
        <button className="pn-btn" type="button" onClick={() => setPreview(true)}>{t('panel.preview')}</button>
        <button className="pn-btn pn-btn--main" type="button" disabled={!dirty || status === 'publishing'} onClick={publish}>
          {dirty ? t('panel.publish') : t('panel.published')}
        </button>
      </div>

      <div className="pn-cols">
        <aside className="pn-list">
          {chapters.map((ch, ci) => (
            <div key={ci} className={`pn-chapter${open.has(ci) ? ' is-open' : ''}`}>
              <div className="pn-chrow">
                <button type="button" className="pn-fold" aria-expanded={open.has(ci)} onClick={() => toggle(ci)}>▸</button>
                <button
                  type="button"
                  className={`pn-row pn-row--chapter${sel?.ch === ci && sel.i == null ? ' is-sel' : ''}`}
                  onClick={() => { expand(ci); setSel({ ch: ci, i: null }); }}
                >
                  <span className="pn-n">{ci + 1}</span>
                  <span className="pn-snip">{ch.title || '—'}</span>
                  <span className="pn-count">{ch.cards.length}</span>
                </button>
              </div>
              {open.has(ci) && ch.cards.map((c, i) => (
                <button
                  key={i}
                  type="button"
                  className={`pn-row${sel?.ch === ci && sel.i === i ? ' is-sel' : ''}`}
                  onClick={() => setSel({ ch: ci, i })}
                >
                  <span className="pn-swatch" style={{ background: BACKGROUNDS[toneOf(c, autoOf(ci, i))][0] }} />
                  <span className="pn-type">{c.type}</span>
                  <span className="pn-snip">{snippet(c) || '—'}</span>
                </button>
              ))}
              {open.has(ci) && <button type="button" className="pn-add" onClick={() => addCard(ci)}>+ {t('panel.card')}</button>}
            </div>
          ))}
          <button type="button" className="pn-add pn-add--chapter" onClick={addChapter}>+ {t('panel.chapter')}</button>
        </aside>

        <section className="pn-form">
          {sel && <button className="pn-link pn-back" type="button" onClick={() => setSel(null)}>← {t('panel.cards')}</button>}
          {card && (
            <CardForm
              key={`${sel.ch}-${sel.i}`}
              card={card}
              autoIndex={autoOf(sel.ch, sel.i)}
              courseId={course.id}
              onChange={(next) => edit((cs) => { cs[sel.ch].cards[sel.i] = next; })}
              onMove={(d) => {
                const j = sel.i + d;
                if (j < 0 || j >= chapter.cards.length) return;
                edit((cs) => { const a = cs[sel.ch].cards; [a[sel.i], a[j]] = [a[j], a[sel.i]]; });
                setSel({ ch: sel.ch, i: j });
              }}
              onDuplicate={() => {
                edit((cs) => { cs[sel.ch].cards.splice(sel.i + 1, 0, { ...structuredClone(card), id: newId() }); });
                setSel({ ch: sel.ch, i: sel.i + 1 });
              }}
              onDelete={() => {
                if (!window.confirm(t('panel.confirmDelete'))) return;
                edit((cs) => { cs[sel.ch].cards.splice(sel.i, 1); });
                setSel(null);
              }}
            />
          )}
          {chapter && sel.i == null && (
            <ChapterForm
              chapter={chapter}
              n={sel.ch + 1}
              onTitle={(title) => edit((cs) => { cs[sel.ch].title = title; })}
              onMove={(d) => {
                const j = sel.ch + d;
                if (j < 0 || j >= chapters.length) return;
                edit((cs) => { [cs[sel.ch], cs[j]] = [cs[j], cs[sel.ch]]; });
                setOpen((o) => {
                  const a = o.has(sel.ch); const b = o.has(j);
                  o.delete(sel.ch); o.delete(j);
                  if (a) o.add(j);
                  if (b) o.add(sel.ch);
                  return o;
                });
                setSel({ ch: j, i: null });
              }}
              onDelete={() => {
                if (!window.confirm(t('panel.confirmDeleteChapter'))) return;
                edit((cs) => { cs.splice(sel.ch, 1); });
                setOpen((o) => new Set([...o].filter((x) => x !== sel.ch).map((x) => (x > sel.ch ? x - 1 : x))));
                setSel(null);
              }}
            />
          )}
        </section>
      </div>

      {preview && (
        <CourseViewer
          course={course}
          preview={content}
          onClose={() => setPreview(false)}
        />
      )}
    </main>
  );
}

function readOpen(courseId) {
  try { return new Set(JSON.parse(localStorage.getItem(`pn-open:${courseId}`)) ?? []); } catch { return new Set(); }
}

function ChapterForm({ chapter, n, onTitle, onMove, onDelete }) {
  const { t } = useStrings();
  return (
    <div className="pn-edit">
      <div className="pn-fields">
        <Field label={t('panel.f.title')}>
          <input value={chapter.title} onChange={(e) => onTitle(e.target.value)} />
        </Field>
        <Actions onMove={onMove} onDelete={onDelete} />
      </div>
      <Phone card={{ type: 'chapter', n, title: chapter.title }} />
    </div>
  );
}

function CardForm({ card, autoIndex, courseId, onChange, onMove, onDuplicate, onDelete }) {
  const { t } = useStrings();
  const set = (k, v) => onChange({ ...card, [k]: v });
  const setOpt = (k, v) => { const { [k]: _, ...rest } = card; onChange(v ? { ...rest, [k]: v } : rest); };
  const setType = (type) => {
    const keep = Object.fromEntries(['tone', 'color', 'plate', 'stroke', 'image', 'imageMode'].filter((k) => card[k]).map((k) => [k, card[k]]));
    // Carry over whichever text the old card had into the new type's main field.
    const carry = snippet(card);
    const next = { id: card.id ?? newId(), type, ...structuredClone(BLANK[type]), ...keep };
    const main = { big: 'text', text: 'body', poll: 'q', reveal: 'q', task: 'text', quote: 'text' }[type];
    if (main && carry) next[main] = carry;
    onChange(next);
  };

  const text = (k, label, rows = 3) => (
    <Field label={label}>
      <textarea rows={rows} value={card[k] ?? ''} onChange={(e) => set(k, e.target.value)} />
    </Field>
  );
  const line = (k, label) => (
    <Field label={label}>
      <input value={card[k] ?? ''} onChange={(e) => set(k, e.target.value)} />
    </Field>
  );
  const lines = (k, label) => (
    <Field label={label} hint={t('panel.f.perLine')}>
      <textarea rows={4} value={(card[k] ?? []).join('\n')} onChange={(e) => set(k, e.target.value.split('\n'))} />
    </Field>
  );

  return (
    <div className="pn-edit">
      <div className="pn-fields">
        <div className="pn-pills">
          {TYPES.map((ty) => (
            <button key={ty} type="button" className={card.type === ty ? 'is-on' : ''} onClick={() => card.type !== ty && setType(ty)}>{ty}</button>
          ))}
        </div>
        <div className="pn-pills pn-tones">
          <button
            type="button"
            className={`pn-auto${card.tone ? '' : ' is-on'}`}
            onClick={() => { const { tone, ...rest } = card; onChange(rest); }}
          >
            auto
          </button>
          {Object.entries(BACKGROUNDS).map(([key, [bg]]) => (
            <button
              key={key}
              type="button"
              style={{ background: bg }}
              className={card.tone === key ? 'is-on' : ''}
              onClick={() => onChange({ ...card, tone: key })}
              aria-label={key}
            />
          ))}
        </div>
        <InkRow label={t('panel.f.textColor')} value={card.color} onChange={(v) => setOpt('color', v)} />
        <InkRow label={t('panel.f.plateColor')} value={card.plate} onChange={(v) => setOpt('plate', v)} />
        <InkRow label={t('panel.f.stroke')} none={t('panel.f.none')} value={card.stroke} onChange={(v) => setOpt('stroke', v)} />

        {card.type === 'big' && text('text', t('panel.f.text'), 3)}
        {card.type === 'text' && <>{line('kicker', t('panel.f.kicker'))}{line('title', t('panel.f.title'))}{text('body', t('panel.f.body'), 6)}</>}
        {card.type === 'stat' && (
          <Field label={t('panel.f.stats')}>
            {(card.items ?? []).map((s, i) => (
              <div key={i} className="pn-stat">
                <input placeholder="0:47" value={s.value} onChange={(e) => set('items', card.items.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                <input value={s.label} onChange={(e) => set('items', card.items.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <button type="button" className="pn-x" onClick={() => set('items', card.items.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
            <button type="button" className="pn-add" onClick={() => set('items', [...(card.items ?? []), { value: '', label: '' }])}>+</button>
          </Field>
        )}
        {card.type === 'poll' && <>{text('q', t('panel.f.question'), 2)}{lines('options', t('panel.f.options'))}{text('reply', t('panel.f.reply'), 3)}</>}
        {card.type === 'reveal' && <>{text('q', t('panel.f.question'), 2)}{text('a', t('panel.f.answer'), 4)}</>}
        {card.type === 'task' && <>{text('text', t('panel.f.text'), 3)}{line('done', t('panel.f.button'))}</>}
        {card.type === 'quote' && <>{text('text', t('panel.f.text'), 3)}{line('by', t('panel.f.by'))}</>}
        {card.type === 'list' && <>{line('title', t('panel.f.title'))}{lines('items', t('panel.f.items'))}</>}
        {card.type === 'media' && <>
          <MediaField courseId={courseId} value={card.src} onChange={(v) => set('src', v)} />
          {text('caption', t('panel.f.caption'), 2)}
        </>}
        {card.type !== 'media' && (
          <MediaField label={t('panel.f.image')} courseId={courseId} value={card.image} onChange={(v) => {
            const { image, imageMode, ...rest } = card;
            onChange(v ? { ...rest, image: v, ...(imageMode ? { imageMode } : {}) } : rest);
          }} />
        )}
        {(card.type === 'media' ? card.src : card.image) && (
          <div className="pn-pills">
            {['bg', 'inline'].map((m) => (
              <button
                key={m}
                type="button"
                className={(card.imageMode ?? 'bg') === m ? 'is-on' : ''}
                onClick={() => { const { imageMode, ...rest } = card; onChange(m === 'bg' ? rest : { ...rest, imageMode: m }); }}
              >
                {t(`panel.f.mode.${m}`)}
              </button>
            ))}
          </div>
        )}
        <p className="pn-hint">{t('panel.f.bold')}</p>
        <Actions onMove={onMove} onDuplicate={onDuplicate} onDelete={onDelete} />
      </div>
      <Phone card={card} autoIndex={autoIndex} courseId={courseId} />
    </div>
  );
}

// Auto, a few presets, or anything from the native picker.
function InkRow({ label, none = 'auto', value, onChange }) {
  const custom = value && !INKS.includes(value);
  return (
    <div className="pn-ink">
      <span className="pn-label">{label}</span>
      <div className="pn-pills pn-tones">
        <button type="button" className={`pn-auto${value ? '' : ' is-on'}`} onClick={() => onChange(null)}>{none}</button>
        {INKS.map((c) => (
          <button key={c} type="button" style={{ background: c }} className={value === c ? 'is-on' : ''} onClick={() => onChange(c)} aria-label={c} />
        ))}
        <label className={`pn-pick${custom ? ' is-on' : ''}`} style={custom ? { background: value } : undefined}>
          <input type="color" value={value ?? '#111111'} onChange={(e) => onChange(e.target.value)} />
        </label>
      </div>
    </div>
  );
}

const imageFrom = (dt) => [...(dt?.items ?? [])]
  .find((it) => it.kind === 'file' && /^(image|video)\//.test(it.type))?.getAsFile() ?? null;

function MediaField({ label, courseId, value, onChange }) {
  const { t } = useStrings();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [over, setOver] = useState(false);
  const [draft, setDraft] = useState(value ?? '');
  useEffect(() => { setDraft(value ?? ''); }, [value]);

  const run = async (fn, errKey) => {
    setBusy(true); setErr('');
    try { onChange(await fn()); } catch { setErr(errKey); }
    setBusy(false);
  };
  const upload = (file) => run(() => uploadMedia(courseId, file), 'panel.error');
  const onFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) upload(file);
  };
  // A Giphy/Tenor/Imgur page link becomes the file behind it.
  const commit = (raw) => {
    if ((raw ?? '') === (value ?? '')) return;
    if (!raw.trim()) { onChange(''); return; }
    run(() => resolveMediaLink(raw), 'panel.linkError');
  };

  // Ctrl/Cmd+V of a copied image anywhere on the form, unless the cursor is in
  // a text field (that paste is text).
  const uploadRef = useRef(upload);
  uploadRef.current = upload;
  useEffect(() => {
    const onPaste = (e) => {
      if (e.target.closest?.('input, textarea, [contenteditable]')) return;
      const file = imageFrom(e.clipboardData);
      if (!file) return;
      e.preventDefault();
      uploadRef.current(file);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);

  return (
    <Field label={label ?? t('panel.f.media')}>
      <div
        className={`pn-media-row${over ? ' is-over' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer.files?.[0];
          if (file) upload(file);
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={(e) => {
            const file = imageFrom(e.clipboardData);
            if (file) { e.preventDefault(); upload(file); return; }
            const v = e.clipboardData.getData('text');
            if (v) { e.preventDefault(); setDraft(v); commit(v); }
          }}
          onBlur={() => commit(draft)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(draft); } }}
          placeholder="Ctrl+V · giphy.com · tenor.com"
          disabled={busy}
        />
        <label className="pn-btn pn-upload">
          {busy ? '…' : t('panel.upload')}
          <input type="file" accept="image/*,video/mp4" onChange={onFile} disabled={busy} hidden />
        </label>
        {value && <button type="button" className="pn-x" onClick={() => onChange('')} aria-label={t('panel.delete')}>×</button>}
      </div>
      {err && <span className="pn-err">{t(err)}</span>}
    </Field>
  );
}

function Field({ label, hint, children }) {
  return (
    <label className="pn-field">
      <span className="pn-label">{label}{hint && <em> · {hint}</em>}</span>
      {children}
    </label>
  );
}

function Actions({ onMove, onDuplicate, onDelete }) {
  const { t } = useStrings();
  return (
    <div className="pn-actions">
      <button type="button" className="pn-btn" onClick={() => onMove(-1)} aria-label={t('panel.up')}>↑</button>
      <button type="button" className="pn-btn" onClick={() => onMove(1)} aria-label={t('panel.down')}>↓</button>
      {onDuplicate && <button type="button" className="pn-btn" onClick={onDuplicate}>{t('panel.duplicate')}</button>}
      <button type="button" className="pn-btn pn-btn--danger" onClick={onDelete}>{t('panel.delete')}</button>
    </div>
  );
}

// The card exactly as the viewer draws it, at phone size.
function Phone({ card, autoIndex = 0, courseId }) {
  const { t } = useStrings();
  return (
    <div className="pn-phone">
      <Slide card={card} autoIndex={autoIndex} courseId={courseId} t={t} onClose={() => {}} onNext={() => {}} className="is-active" />
    </div>
  );
}

/* ── Tests ───────────────────────────────────────────────── */

function labelFor(path, t) {
  const m = path.match(/^items\.(\d+)\.text$/);
  if (m) return `${t('panel.t.q')} ${+m[1] + 1}`;
  const o = path.match(/^items\.(\d+)\.options\.(\d+)\.text$/);
  if (o) return `${t('panel.t.q')} ${+o[1] + 1} · ${t('panel.t.opt')} ${+o[2] + 1}`;
  if (path === 'title') return t('panel.f.title');
  if (path === 'short') return t('panel.t.short');
  return path.split('.').join(' · ');
}

function TestEditor({ test, onBack }) {
  const { t } = useStrings();
  const orig = originalTexts(test.id);
  const draftKey = `pn-test:${test.id}`; // unpublished edits, per device
  const [values, setValues] = useState(() => {
    const base = { ...orig, ...currentOverrides(test.id) };
    const cut = Object.entries(readDraft(draftKey) ?? {}).filter(([p]) => p in orig);
    return { ...base, ...Object.fromEntries(cut) };
  });
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');

  const overrides = Object.fromEntries(Object.entries(values).filter(([p, v]) => v !== orig[p]));
  const saved = currentOverrides(test.id);
  const dirty = JSON.stringify(overrides) !== JSON.stringify(saved);

  useEffect(() => {
    const edits = Object.entries(values).filter(([p, v]) => v !== (saved[p] ?? orig[p]));
    if (edits.length) writeDraft(draftKey, Object.fromEntries(edits));
    else clearDraft(draftKey);
  }, [values, saved]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setStatus('saving');
    try { await saveTestTexts(test.id, overrides); setStatus('published'); } catch { setStatus('error'); }
  };

  const q = query.trim().toLowerCase();
  const paths = Object.keys(orig).filter((p) => !q || values[p].toLowerCase().includes(q) || labelFor(p, t).toLowerCase().includes(q));

  return (
    <main className="landing-main pn">
      <div className="pn-head">
        <button className="pn-link" type="button" onClick={onBack}>← {t('panel.title')}</button>
        <h1 className="pn-h2">{test.title}</h1>
        <span className={`pn-status pn-status--${status}`}>{status && t(`panel.status.${status}`)}</span>
        <button className="pn-btn pn-btn--main" type="button" disabled={!dirty || status === 'saving'} onClick={save}>
          {dirty ? t('panel.publish') : t('panel.published')}
        </button>
      </div>
      <input className="pn-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('panel.search')} />
      <div className="pn-texts">
        {paths.map((p) => (
          <label key={p} className={`pn-field${values[p] !== orig[p] ? ' is-changed' : ''}`}>
            <span className="pn-label">
              {labelFor(p, t)}
              {values[p] !== orig[p] && (
                <button type="button" className="pn-reset" onClick={(e) => { e.preventDefault(); setValues((v) => ({ ...v, [p]: orig[p] })); }}>
                  {t('panel.reset')}
                </button>
              )}
            </span>
            <textarea
              rows={Math.min(6, Math.max(1, Math.ceil(values[p].length / 70)))}
              value={values[p]}
              onChange={(e) => setValues((v) => ({ ...v, [p]: e.target.value }))}
            />
          </label>
        ))}
      </div>
    </main>
  );
}
