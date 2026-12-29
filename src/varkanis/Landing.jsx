import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStrings } from '../strings.jsx';
import './landing.css';
import { useProfile } from '../ProfileContext.jsx';
import { getSession, signInWithGoogle, signOut } from '../supabase.js';
import { isInAppBrowser } from '../inAppBrowser.js';
import { TESTS } from './tests/data.js';
import TestRunner from './tests/TestRunner.jsx';
import PeopleCarousel from './PeopleCarousel.jsx';
import NetworkStrip from './NetworkStrip.jsx';
import { BOOK_PAGE } from './books.js';
import Book3D from './Book3D.jsx';
import { hasPurchase, bookUrl, openCheckout, waitForPurchase, isForSale } from './purchase.js';
import { saveBuyIntent, readBuyIntent, clearBuyIntent } from './buyIntent.js';
import { CARD_COURSES, MENTES } from './products.js';
import CourseViewer from './CourseViewer.jsx';
import Panel from './Panel.jsx';
import TakeView from './TakeView.jsx';
import { isAdmin } from './admin.js';
import { loadTestTexts } from './tests/texts.js';
// Worker is emitted as a separate asset (its URL only) — the pdfjs library
// itself is dynamically imported inside PdfBook so it stays out of the main bundle.
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

function PersonIcon({ size = 24 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="3.7" />
      <path d="M4.6 20c0-4 3.3-6.6 7.4-6.6S19.4 16 19.4 20" />
    </svg>
  );
}

const readTake = () => window.location.hash.match(/^#t\/([a-f0-9]{12})$/)?.[1] ?? null;

const VIEWS = ['home', 'tests', 'courses', 'libro', 'panel', ...CARD_COURSES.map((c) => c.view)];

// Face strip under the header, off for now.
const SHOW_PEOPLE = false;

const COURSES = [MENTES];

// `resume`: back from the sign-in that "Comprar" asked for — go on to checkout.
function BuyPanel({ course, authed, onRegister, onOwned, resume = false, onResumed }) {
  const { t } = useStrings();
  const [phase, setPhase] = useState('idle'); // 'idle' | 'confirming'
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');

  useEffect(() => {
    if (!authed) { setEmail(''); return undefined; }
    let cancelled = false;
    getSession().then((s) => { if (!cancelled) setEmail(s?.user?.email ?? ''); }).catch(() => {});
    return () => { cancelled = true; };
  }, [authed]);

  const label = `${t('preview.buy')} · ${course.price.currency}${course.price.amount}`;

  const buy = async () => {
    setError('');
    try {
      await openCheckout(course.id, async () => {
        setPhase('confirming');
        const ok = await waitForPurchase(course.id);
        setPhase('idle');
        if (ok) onOwned();
        else setError(t('preview.buySlow'));
      });
    } catch {
      setPhase('idle');
      setError(t('preview.buyError'));
    }
  };

  const resumed = useRef(false);
  useEffect(() => {
    if (!resume || !authed || resumed.current) return;
    resumed.current = true;
    onResumed();
    // The account may already own it, bought on another device.
    hasPurchase(course.id).then((ok) => (ok ? onOwned() : buy())).catch(() => {});
  }, [resume, authed]);

  // A purchase is tied to an account, so signing in has to come first — but the
  // button still says what it's for: registering alone unlocks nothing.
  if (!authed) {
    return (
      <button className="promo-cta-btn" type="button" onClick={() => onRegister(course)}>
        {label}
      </button>
    );
  }

  return (
    <>
      <button className="promo-cta-btn" type="button" onClick={buy} disabled={phase === 'confirming'}>
        {phase === 'confirming' ? t('preview.buyWait') : label}
      </button>
      {error && <p className="promo-gate-error">{error}</p>}
      {email && <p className="promo-account">{email}</p>}
    </>
  );
}

// pdf.js plus a running worker, shared by every reader open. Started as soon as
// a book is on screen so the tap on "read" only waits for the PDF itself.
let readerPromise = null;
function loadReader() {
  readerPromise ??= import('pdfjs-dist')
    .then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      return { pdfjs, worker: new pdfjs.PDFWorker() };
    })
    .catch((e) => { readerPromise = null; throw e; });
  return readerPromise;
}

// The free fragment, downloaded in the background while the book page is
// open so "Leer un fragmento" has nothing left to wait for.
const previews = new Map(); // productId -> Promise<Uint8Array>
function loadPreview(productId) {
  let p = previews.get(productId);
  if (!p) {
    p = bookUrl(productId, 'preview')
      // Low priority: the cover and the rest of the page load first.
      .then((url) => fetch(url, { priority: 'low' }))
      .then((r) => {
        if (!r.ok) throw new Error('preview_failed');
        return r.arrayBuffer();
      })
      .then((buf) => new Uint8Array(buf));
    previews.set(productId, p);
    p.catch(() => previews.delete(productId));
  }
  return p;
}

function warmReader(productId, owned) {
  // Data saver on: don't spend the reader's megabytes on a maybe.
  if (navigator.connection?.saveData) return;
  loadReader().catch(() => {});
  if (!owned) loadPreview(productId).catch(() => {});
}

function PdfBook({ course, onClose, owned, onOwned, authed, onRegister }) {
  const { t } = useStrings();
  const pagesRef = useRef(null);
  const [status, setStatus] = useState('loading'); // 'loading' | 'ready' | 'error'
  const [gate, setGate] = useState(false); // buy gate shown after the preview

  // The preview comes from bytes already fetched in the background; the full
  // book is streamed from a signed URL, since it's only fetched once paid for.
  useEffect(() => {
    let cancelled = false;
    let task = null;
    setStatus('loading');
    setGate(false);

    (async () => {
      try {
        const [{ pdfjs, worker }, source] = await Promise.all([
          loadReader(),
          owned
            ? bookUrl(course.id, 'full').then((url) => ({ url }))
            // pdf.js takes ownership of the buffer, so it gets a copy.
            : loadPreview(course.id).then((data) => ({ data: data.slice() })),
        ]);
        if (cancelled) return;
        task = pdfjs.getDocument({ ...source, worker });
        const pdfDoc = await task.promise;
        if (cancelled) return;

        const container = pagesRef.current;
        if (!container) return;
        container.replaceChildren(); // the file swaps when a purchase lands
        const cw = Math.min(container.clientWidth || 780, 780);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        for (let n = 1; n <= pdfDoc.numPages; n++) {
          if (cancelled) return;
          const page = await pdfDoc.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: (cw / base.width) * dpr });

          const canvas = document.createElement('canvas');
          canvas.className = 'promo-page-img';
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.style.width = '100%';
          canvas.style.height = 'auto';

          const wrap = document.createElement('div');
          wrap.className = 'promo-page';
          wrap.appendChild(canvas);
          container.appendChild(wrap);

          await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
          if (n === 1 && !cancelled) setStatus('ready');
        }

        if (cancelled) return;
        setGate(!owned);
        setStatus('ready');
      } catch (e) {
        if (!cancelled) setStatus('error');
      }
    })();

    return () => {
      cancelled = true;
      task?.destroy().catch(() => {});
    };
  }, [course.id, owned]);

  // Portal to the landing root: `.landing > *` makes every page section its own
  // stacking context, which would trap the overlay under the header and footer.
  // Staying inside `.landing` keeps its CSS variables.
  return createPortal(
    <div className="promo-overlay" role="dialog" aria-modal="true">
      <header className="promo-bar">
        <span className="promo-bar-title">{course.title}</span>
        <button className="promo-close" onClick={onClose} aria-label="Cerrar">×</button>
      </header>
      <div className="promo-scroll">
        <div className="promo-pages">
          {/* Canvases are appended imperatively here; React never manages this node's children. */}
          <div className="promo-canvas-col" ref={pagesRef} />
          {status === 'loading' && (
            <p className="promo-status">{t('preview.loading')}</p>
          )}
          {status === 'error' && (
            <p className="promo-status">{t('preview.error')}</p>
          )}
          {gate && (
            <div className="promo-gate">
              <h3 className="promo-gate-title">{t('preview.gateTitle')}</h3>
              <BuyPanel
                course={course}
                authed={authed}
                onRegister={onRegister}
                onOwned={onOwned}
              />
            </div>
          )}
        </div>
      </div>
    </div>,
    document.querySelector('.landing') ?? document.body
  );
}

// Sign-up is hidden for now; the corner shows the author instead. Purchase
// still prompts for Google sign-in, since Paddle ties the book to an account.
const SHOW_ACCOUNT = false;

// Double tap on the photo opens #panel, for admins only.
function AuthorBadge({ onDoubleTap }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const lastTap = useRef(0);
  const onTap = () => {
    const now = Date.now();
    if (onDoubleTap && now - lastTap.current < 350) {
      lastTap.current = 0;
      setOpen(false);
      onDoubleTap();
      return;
    }
    lastTap.current = now;
    setOpen((o) => !o);
  };
  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  return (
    <div className="landing-account-wrap" ref={ref}>
      <button
        className="landing-account landing-account-authed"
        onClick={onTap}
        aria-label="Stepan Kulunuch"
        aria-expanded={open}
      >
        <img className="landing-account-img" src="/author.jpg" alt="Stepan Kulunuch" />
      </button>
      {open && (
        <div className="landing-account-menu landing-author-card">
          <span className="landing-account-name">Stepan Kulunuch</span>
          <ul className="landing-author-creds">
            <li>Graduado en Psicología por la Universidad Hryhorii Skovoroda</li>
            <li>International Coaching Federation — Level 3 (ACSTH)</li>
          </ul>
        </div>
      )}
    </div>
  );
}

function AccountButton({ authed, avatarUrl, name, onRegister, onOpenProfile }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  if (!authed) {
    return (
      <button className="landing-account" onClick={onRegister} aria-label="Cuenta">
        <PersonIcon />
      </button>
    );
  }

  const onAvatarClick = () => setOpen((o) => !o);

  return (
    <div className="landing-account-wrap" ref={ref}>
      <button
        className="landing-account landing-account-authed"
        onClick={onAvatarClick}
        aria-label="Cuenta"
      >
        {avatarUrl
          ? <img className="landing-account-img" src={avatarUrl} alt="" referrerPolicy="no-referrer" />
          : <PersonIcon />}
      </button>
      {open && (
        <div className="landing-account-menu">
          <div className="landing-account-head">
            <span className="landing-account-name">{name || 'Tu cuenta'}</span>
            <span className="landing-plan-badge">Gratis</span>
          </div>
          <button
            className="landing-account-menu-item"
            onClick={() => { setOpen(false); onOpenProfile(); }}
          >
            Mi perfil
          </button>
          <button
            className="landing-account-menu-item landing-account-logout"
            onClick={() => { setOpen(false); signOut(); }}
          >
            Cerrar sesión
          </button>
        </div>
      )}
    </div>
  );
}

function formatResultDate(iso) {
  try {
    return new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return '';
  }
}

function ProfileModal({ onClose }) {
  const { profile, googleAvatar } = useProfile();
  const name = profile?.name || 'Tu cuenta';
  const history = Array.isArray(profile?.test_results) ? profile.test_results : [];
  const [histOpen, setHistOpen] = useState(false);

  return (
    <div className="reg-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="prof-modal" onClick={(e) => e.stopPropagation()}>
        <button className="reg-close" onClick={onClose} aria-label="Cerrar">×</button>
        <div className="prof-head">
          <span className="prof-avatar" aria-hidden="true">
            {googleAvatar
              ? <img className="landing-account-img" src={googleAvatar} alt="" referrerPolicy="no-referrer" />
              : <PersonIcon size={24} />}
          </span>
          <div className="prof-id">
            <span className="prof-name">{name}</span>
            <span className="landing-plan-badge">Gratis</span>
          </div>
        </div>

        {history.length === 0 ? (
          <>
            <h3 className="prof-hist-title">Historial de tests</h3>
            <p className="prof-empty">Aún no has guardado ningún test. Completa uno para verlo aquí.</p>
          </>
        ) : (
          <>
            <button
              type="button"
              className="prof-hist-toggle"
              onClick={() => setHistOpen((o) => !o)}
              aria-expanded={histOpen}
            >
              <span className="prof-hist-title">Historial de tests</span>
              <span className="prof-hist-count">{history.length}</span>
              <span className={`prof-hist-chevron${histOpen ? ' is-open' : ''}`} aria-hidden="true">▾</span>
            </button>
            {histOpen && (
              <ul className="prof-hist">
                {history.map((r) => (
                  <li key={r.id} className="prof-hist-row">
                    <div className="prof-hist-main">
                      <span className="prof-hist-test">{r.title}</span>
                      <span className="prof-hist-date">{formatResultDate(r.date)}</span>
                    </div>
                    {(r.score || r.label) && (
                      <span className="prof-hist-score">
                        {r.score}{r.score && r.label ? ' · ' : ''}{r.label}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function RegisterModal({ product, onClose }) {
  const { t } = useStrings();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [copied, setCopied] = useState(false);
  const inApp = isInAppBrowser();

  const onGoogle = async () => {
    setBusy(true);
    setErr(null);
    if (product) saveBuyIntent(product.view);
    try { await signInWithGoogle(); }
    catch (e) { setErr(e.message); setBusy(false); }
  };

  const copyLink = async () => {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch {}
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  };

  return (
    <div className="reg-overlay" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="reg-modal" onClick={(e) => e.stopPropagation()}>
        <button className="reg-close" onClick={onClose} aria-label="Cerrar">×</button>
        {product ? (
          <div className="reg-product">
            <img src={product.cover ?? product.logo} alt="" />
            <div>
              <strong>{product.name ?? product.title}</strong>
              <span>{product.price.currency}{product.price.amount}</span>
            </div>
          </div>
        ) : (
          <span className="reg-icon" aria-hidden="true"><PersonIcon size={26} /></span>
        )}
        {inApp ? (
          <>
            <h2 className="reg-title">Abre en tu navegador</h2>
            <p className="reg-sub">
              Esta app no permite entrar con Google desde su navegador interno. Para {product ? 'comprar' : 'crear tu cuenta'}, abre esta página en <strong>Chrome</strong> o <strong>Safari</strong>.
            </p>
            <ol className="gate-steps">
              <li>Toca el menú <strong>⋯</strong> arriba en la esquina.</li>
              <li>Elige <strong>«Abrir en el navegador»</strong>.</li>
            </ol>
            <button className="reg-google" onClick={copyLink}>
              <span>{copied ? '✓ Enlace copiado' : 'Copiar enlace'}</span>
            </button>
            {!product && <p className="reg-fine">Ahí podrás registrarte con Google en un toque.</p>}
          </>
        ) : (
          <>
            <h2 className="reg-title">{product ? t('buy.signinTitle') : 'Crea tu cuenta'}</h2>
            <p className="reg-sub">
              {product ? t('buy.signinSub') : 'Regístrate para guardar tus resultados y seguir tu evolución.'}
            </p>
            <button className="reg-google" onClick={onGoogle} disabled={busy}>
              <span className="reg-google-g">G</span>
              <span>{busy ? '…' : 'Continuar con Google'}</span>
            </button>
            {err && <p className="reg-err">{err}</p>}
            {!product && <p className="reg-fine">Al continuar, tu progreso se guardará en tu cuenta.</p>}
          </>
        )}
      </div>
    </div>
  );
}


function TestsPage({ onStart }) {
  const { t } = useStrings();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const filtered = q
    ? TESTS.filter((test) => {
        const hay = `${test.title} ${test.short} ${test.author ?? ''}`.toLowerCase();
        return hay.includes(q);
      })
    : TESTS;
  return (
    <main className="landing-main landing-tests-page">
      <div className="landing-test-search">
        <span className="landing-test-search-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <line x1="16.5" y1="16.5" x2="21" y2="21" />
          </svg>
        </span>
        <input
          type="search"
          className="landing-test-search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('landing.searchPlaceholder')}
          aria-label={t('landing.searchPlaceholder')}
        />
        {query && (
          <button
            type="button"
            className="landing-test-search-clear"
            onClick={() => setQuery('')}
            aria-label={t('cards.close')}
          >×</button>
        )}
      </div>
      {filtered.length === 0 ? (
        <p className="landing-test-empty">{t('landing.searchEmpty')}</p>
      ) : (
        <ul className="landing-test-list">
          {filtered.map((test) => (
            <li key={test.id} className="landing-test-card">
              {test.featured && (
                <svg className="landing-test-star" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" fill="currentColor" />
                </svg>
              )}
              <div className="landing-test-body">
                {test.logo && (
                  <img
                    className="landing-test-logo"
                    src={test.logo}
                    alt={`${test.title} — Varkanis, comunidad de psicología y desarrollo personal`}
                  />
                )}
                <div className="landing-test-meta">
                  <h3 className="landing-test-title">{test.title}</h3>
                  <div className="landing-test-byline">
                    <span className="landing-test-count">
                      {test.count ?? test.items.length} {t('landing.questions')}
                    </span>
                    {test.author && (
                      <span className="landing-test-author">{test.author}</span>
                    )}
                  </div>
                </div>
              </div>
              {test.url ? (
                <a className="landing-test-go" href={test.url} target="_blank" rel="noopener">
                  {t('landing.takeTest')}
                </a>
              ) : (
                <button className="landing-test-go" onClick={() => onStart(test)}>
                  {t('landing.takeTest')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

function CoursesPage({ authed, onRegister }) {
  const { t } = useStrings();
  const [viewer, setViewer] = useState(null);
  const [owned, setOwned] = useState({});
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!authed) { setOwned({}); return undefined; }
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(
        COURSES.map(async (course) => [course.id, await hasPurchase(course.id)]),
      );
      if (!cancelled) setOwned(Object.fromEntries(entries));
    })();
    return () => { cancelled = true; };
  }, [authed]);

  useEffect(() => {
    COURSES.forEach((course) => warmReader(course.id, !!owned[course.id]));
  }, [owned]);

  const q = query.trim().toLowerCase();
  const filtered = q
    ? COURSES.filter((course) => {
        const hay = `${course.title} ${course.short} ${course.author ?? ''}`.toLowerCase();
        return hay.includes(q);
      })
    : COURSES;
  return (
    <main className="landing-main landing-tests-page">
      <div className="landing-test-search landing-course-search">
        <span className="landing-test-search-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <line x1="16.5" y1="16.5" x2="21" y2="21" />
          </svg>
        </span>
        <input
          type="search"
          className="landing-test-search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('landing.searchCoursesPlaceholder')}
          aria-label={t('landing.searchCoursesPlaceholder')}
        />
        {query && (
          <button
            type="button"
            className="landing-test-search-clear"
            onClick={() => setQuery('')}
            aria-label={t('cards.close')}
          >×</button>
        )}
      </div>
      {filtered.length === 0 ? (
        <p className="landing-test-empty">{t('landing.searchEmpty')}</p>
      ) : (
      <ul className="landing-test-list">
        {filtered.map((course) => (
          <li key={course.id} className="landing-test-card landing-course-card">
            {course.logo && (
              <div className="landing-course-cover">
                {course.logo && (
                  <img
                    className="landing-course-logo"
                    src={course.logo}
                    alt={`${course.title} — Varkanis, academia de análisis social y leyes de la influencia`}
                  />
                )}
                {course.price && !owned[course.id] && (
                  <span className="landing-course-price">
                    {course.price.currency}{course.price.amount}
                  </span>
                )}
              </div>
            )}
            <div className="landing-course-content">
              <div className="landing-test-meta">
                <h3 className="landing-test-title">{course.title}</h3>
                <p className="landing-test-short">{course.short}</p>
                {course.author && (
                  <div className="landing-test-byline">
                    <span className="landing-test-author">{course.author}</span>
                  </div>
                )}
              </div>
              <div className="landing-course-actions">
                <button
                  className="landing-test-go"
                  onClick={() => setViewer(course)}
                >
                  {owned[course.id] ? t('landing.read') : t('landing.preview')}
                </button>
              </div>
              {course.details && (
                <p className="landing-course-details">{course.details.join(' · ')}</p>
              )}
            </div>
          </li>
        ))}
      </ul>
      )}
      {viewer && (
        <PdfBook
          course={viewer}
          onClose={() => setViewer(null)}
          owned={!!owned[viewer.id]}
          onOwned={() => setOwned((prev) => ({ ...prev, [viewer.id]: true }))}
          authed={authed}
          onRegister={(c) => { setViewer(null); onRegister(c); }}
        />
      )}
    </main>
  );
}

function BookPage({ course, authed, onRegister, resume, onResumed }) {
  const book = BOOK_PAGE[course.id];
  const [owned, setOwned] = useState(false);
  const [viewer, setViewer] = useState(false);

  useEffect(() => {
    if (!authed) { setOwned(false); return undefined; }
    let cancelled = false;
    hasPurchase(course.id).then((ok) => { if (!cancelled) setOwned(ok); });
    return () => { cancelled = true; };
  }, [authed, course.id]);

  useEffect(() => { warmReader(course.id, owned); }, [course.id, owned]);

  return (
    <main className="landing-main book-page">
      <section className="book-hero">
        <Book3D
          className="book-cover"
          src={course.logo}
          alt={`${book.title} — ${book.subtitle}`}
          spine={`${book.title} · S. Varkanis`}
        />
        <div className="book-buy">
          <h1 className="book-title">{book.title}</h1>
          <p className="book-subtitle">{book.subtitle}</p>
          <p className="book-author">{course.author}</p>
          {!owned && (
            <p className="book-price">{course.price.currency}{course.price.amount}</p>
          )}
          <div className="book-actions">
            {owned ? (
              <button className="promo-cta-btn" type="button" onClick={() => setViewer(true)}>
                Leer
              </button>
            ) : (
              <>
                <BuyPanel course={course} authed={authed} onRegister={onRegister} onOwned={() => setOwned(true)} resume={resume} onResumed={onResumed} />
                <button className="landing-test-go book-sample" type="button" onClick={() => setViewer(true)}>
                  Leer un fragmento
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="book-section">
        {book.description.map((p, i) => <p key={i} className="book-text">{p}</p>)}
      </section>

      {book.learn.length > 0 && (
        <section className="book-section">
          <h2 className="book-h">Qué aprenderás</h2>
          <ul className="book-learn">
            {book.learn.map((item, i) => <li key={i}>{item}</li>)}
          </ul>
        </section>
      )}

      {book.toc.length > 0 && (
        <section className="book-section">
          <h2 className="book-h">Contenido</h2>
          <ol className="book-toc">
            {book.toc.map((item, i) => <li key={i}>{item}</li>)}
          </ol>
        </section>
      )}

      {book.reviews.length > 0 && (
        <section className="book-section">
          <h2 className="book-h">Lectores</h2>
          <ul className="book-reviews">
            {book.reviews.map((r, i) => (
              <li key={i} className="book-review">
                <p className="book-review-text">{r.text}</p>
                <span className="book-review-name">{r.name}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="book-section">
        <h2 className="book-h">Detalles</h2>
        <dl className="book-details">
          {book.details.map(([k, v]) => (
            <div key={k} className="book-detail">
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
          <div className="book-detail">
            <dt>Reembolsos</dt>
            <dd><a href="/refunds.html">Condiciones</a></dd>
          </div>
        </dl>
      </section>

      {viewer && (
        <PdfBook
          course={course}
          onClose={() => setViewer(false)}
          owned={owned}
          onOwned={() => setOwned(true)}
          authed={authed}
          onRegister={(c) => { setViewer(false); onRegister(c); }}
        />
      )}
    </main>
  );
}

function CardCoursePage({ course, authed, onRegister, resume, onResumed }) {
  const { t } = useStrings();
  const [owned, setOwned] = useState(false);
  const [open, setOpen] = useState(false);
  const { profile } = useProfile();
  const started = (profile?.course_progress?.[course.id] ?? 0) > 0;

  useEffect(() => {
    if (!authed) { setOwned(false); return undefined; }
    let cancelled = false;
    hasPurchase(course.id).then((ok) => { if (!cancelled) setOwned(ok); });
    return () => { cancelled = true; };
  }, [authed, course.id]);

  return (
    <main className="landing-main book-page">
      <section className="book-hero">
        <img className="book-cover course-cover" src={course.cover} alt={course.title} />
        <div className="book-buy">
          <h1 className="book-title">{course.title}</h1>
          <p className="book-subtitle">{course.short}</p>
          <p className="book-author">{course.author}</p>
          {!owned && <p className="book-price">{course.price.currency}{course.price.amount}</p>}
          <div className="book-actions">
            {owned ? (
              <button className="promo-cta-btn" type="button" onClick={() => setOpen(true)}>
                {started ? t('course.continue') : t('course.open')}
              </button>
            ) : isForSale(course.id) ? (
              <BuyPanel course={course} authed={authed} onRegister={onRegister} onOwned={() => { setOwned(true); setOpen(true); }} resume={resume} onResumed={onResumed} />
            ) : (
              <button className="promo-cta-btn" type="button" disabled>{t('course.soon')}</button>
            )}
          </div>
          <p className="landing-course-details">{course.details.join(' · ')}</p>
        </div>
      </section>
      {open && <CourseViewer course={course} onClose={() => setOpen(false)} />}
    </main>
  );
}

export default function Landing() {
  const { t } = useStrings();
  const { status, googleAvatar, profile, update } = useProfile();
  const authed = status === 'ready';
  // The landing is a single page, but the catalogue needs a shareable URL —
  // a payments review asks for a link that shows the price, and so does anyone
  // linking to the book. Hash only: no server rewrite to get wrong.
  const [view, setView] = useState(() => {
    const hash = window.location.hash.slice(1);
    if (VIEWS.includes(hash)) return hash;
    const intent = readTake() ? null : readBuyIntent();
    return VIEWS.includes(intent) ? intent : 'home';
  });

  // Kept in storage until the session is up: a slow sign-in can remount the
  // landing, and the URL still carries the OAuth tokens before that.
  const [resumeBuy, setResumeBuy] = useState(false);
  useEffect(() => {
    if (!authed) return;
    const intent = readBuyIntent();
    clearBuyIntent();
    if (!intent || intent !== view) return;
    history.replaceState(null, '', `#${intent}`);
    setResumeBuy(true);
  }, [authed]);

  const [takeToken, setTakeToken] = useState(readTake);

  useEffect(() => {
    const onHash = () => {
      const next = window.location.hash.slice(1);
      setView(VIEWS.includes(next) ? next : 'home');
      setTakeToken(readTake());
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // `.landing` is the scroll container, and it keeps its offset across views:
  // a tap near the bottom of home would open the book page at its bottom.
  const rootRef = useRef(null);
  useLayoutEffect(() => {
    if (rootRef.current) rootRef.current.scrollTop = 0;
  }, [view]);

  const goTo = (next) => {
    clearBuyIntent();
    setResumeBuy(false);
    setView(next);
    const hash = next === 'home' ? ' ' : `#${next}`;
    history.replaceState(null, '', next === 'home' ? window.location.pathname : hash);
  };

  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    if (status === 'ready' || status === 'need-name') isAdmin().then(setAdmin);
  }, [status]);

  // Edited test wording from #panel; re-render once it's applied.
  const [, setTextsVersion] = useState(0);
  useEffect(() => {
    loadTestTexts().then(() => setTextsVersion((v) => v + 1)).catch(() => {});
  }, []);

  const [activeTest, setActiveTest] = useState(null);
  const [showRegister, setShowRegister] = useState(false);
  const [registerFor, setRegisterFor] = useState(null); // product being bought, if any
  const signInToBuy = (product) => { setRegisterFor(product); setShowRegister(true); };
  const [showProfile, setShowProfile] = useState(false);

  const saveResult = (record) => {
    update((curr) => ({
      test_results: [record, ...(Array.isArray(curr?.test_results) ? curr.test_results : [])].slice(0, 100),
    }));
  };

  const isHome = view === 'home';
  const isPhone = window.matchMedia('(max-width: 640px)').matches;

  return (
    <div className="landing" ref={rootRef}>
      <header className="landing-nav">
        {isHome ? (
          <span className="landing-brand">Varkanis</span>
        ) : (
          <button className="landing-back" onClick={() => goTo('home')}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="20" y1="12" x2="4" y2="12" />
              <polyline points="10 6 4 12 10 18" />
            </svg>
            {t('landing.back')}
          </button>
        )}
        {SHOW_ACCOUNT ? (
          <AccountButton
            authed={authed}
            avatarUrl={googleAvatar}
            name={profile?.name}
            onRegister={() => setShowRegister(true)}
            onOpenProfile={() => setShowProfile(true)}
          />
        ) : <AuthorBadge onDoubleTap={admin ? () => goTo('panel') : null} />}
      </header>

      {isHome && SHOW_PEOPLE && <PeopleCarousel dir="rtl" speed={isPhone ? 0.7 : 0.3} />}
      {isHome && <NetworkStrip />}

      {isHome && (
        <main className="landing-main landing-tree">

          <h1 className="landing-title">Plataforma para mentes pensantes</h1>

          <div className="landing-links">
            <button className="landing-link" onClick={() => goTo('tests')}>
              <span className="landing-link-text">{t('landing.btn.test')}</span>
              <img
                className="landing-link-icon landing-link-icon-test"
                src="/hacereltestlogo.jpg"
                alt="Varkanis — Comunidad de psicología y tests de análisis del comportamiento"
              />
            </button>
            <button className="landing-link" onClick={() => goTo('libro')}>
              <span className="landing-link-text">{t('landing.btn.book')}</span>
              <img
                className="landing-link-icon landing-link-icon-cover"
                src={COURSES[0].logo}
                alt="Mentes Bajo Control — Manipulación Social, Nivel 1"
              />
            </button>
          </div>
        </main>
      )}
      {view === 'tests' && <TestsPage onStart={setActiveTest} />}
      {view === 'courses' && <CoursesPage authed={authed} onRegister={signInToBuy} />}
      {view === 'panel' && <Panel />}
      {view === 'libro' && <BookPage course={COURSES[0]} authed={authed} onRegister={signInToBuy} resume={resumeBuy} onResumed={() => setResumeBuy(false)} />}
      {CARD_COURSES.filter((c) => c.view === view).map((c) => (
        <CardCoursePage key={c.id} course={c} authed={authed} onRegister={signInToBuy} resume={resumeBuy} onResumed={() => setResumeBuy(false)} />
      ))}

      <footer className="landing-foot">
        <a href="/tos.html">Términos</a>
        <a href="/privacy.html">Privacidad</a>
        <a href="/refunds.html">Reembolsos</a>
        <a className="landing-foot-contact" href="mailto:oficalstepasik@gmail.com">Contacto</a>
      </footer>

      {activeTest && (
        <TestRunner
          test={activeTest}
          onClose={() => setActiveTest(null)}
          onRegister={authed || !SHOW_ACCOUNT ? null : () => setShowRegister(true)}
          onSaveResult={authed ? saveResult : null}
          onOpenProduct={(view) => { setActiveTest(null); goTo(view); }}
        />
      )}

      {takeToken && (
        <TakeView
          token={takeToken}
          onClose={() => { setTakeToken(null); goTo('home'); }}
          onOpenCourse={(v) => { setTakeToken(null); goTo(v); }}
        />
      )}

      {showRegister && <RegisterModal product={registerFor} onClose={() => { setShowRegister(false); setRegisterFor(null); }} />}
      {showProfile && <ProfileModal onClose={() => setShowProfile(false)} />}
    </div>
  );
}
