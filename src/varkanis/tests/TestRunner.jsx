import { useEffect, useMemo, useRef, useState } from 'react';
import { useStrings } from '../../strings.jsx';
import { isForSale } from '../purchase.js';
import { ADHD, DARK_TRIAD, ARCHETYPE_TEST, PSYCH_AGE, SILICON_MIND, FREQ5, AGREE5, AGREE3, scoreAdhd, scoreDarkTriad, scoreArchetypes, scorePsychAge, scoreSilicon } from './data.js';

const SCALE_LABELS = { freq5: FREQ5, agree5: AGREE5, agree3: AGREE3 };

const CALC_MIN_MS = 850;
const CALC_MAX_MS = 2500;

// Counts answers 1..total with ease-out, holding one short of the end until
// `done` so the last tick coincides with the reveal.
function CalcCounter({ total, done }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    // Scaled so tick total-1 lands just before CALC_MIN_MS.
    const span = (CALC_MIN_MS - 70) / (1 - Math.sqrt(1 / total));
    const ids = [];
    for (let i = 1; i < total; i++) {
      const at = span * (1 - Math.sqrt(1 - i / total));
      ids.push(setTimeout(() => setN((v) => Math.max(v, i)), at));
    }
    return () => ids.forEach(clearTimeout);
  }, [total]);
  useEffect(() => { if (done) setN(total); }, [done, total]);
  const w = String(total).length;
  return (
    <span className="test-calc-num">
      {String(n).padStart(w, '0')}
      <span className="test-calc-total">/{total}</span>
    </span>
  );
}


// Short one-line summary of a finished test, for the saved history.
function summarizeResult(test, answers) {
  if (test.id === ADHD.id) {
    const { pct, band } = scoreAdhd(test, answers);
    return { score: `${pct}%`, label: test.bands[band] };
  }
  if (test.id === DARK_TRIAD.id) {
    const { subscales } = scoreDarkTriad(test, answers);
    const order = ['M', 'N', 'P'];
    const top = order.reduce((a, b) => (subscales[b].pct > subscales[a].pct ? b : a), order[0]);
    return { score: `${subscales[top].sum}/${subscales[top].max}`, label: test.subscales[top] };
  }
  if (test.id === ARCHETYPE_TEST.id) {
    const { core } = scoreArchetypes(test, answers);
    return { score: `${core.sum}/${core.max}`, label: test.archetypes[core.key] };
  }
  if (test.id === PSYCH_AGE.id) {
    const { age, band } = scorePsychAge(test, answers);
    const yearsWord = 'años';
    return { score: `${age} ${yearsWord}`, label: test.bands[band] };
  }
  if (test.id === SILICON_MIND.id) {
    const { pct, band } = scoreSilicon(test, answers);
    return { score: `${pct}%`, label: test.bands[band] };
  }
  return { score: '', label: '' };
}

function RegisterCta({ onRegister }) {
  if (!onRegister) return null;
  return (
    <div className="test-register">
      <span className="test-register-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="8" r="3.7" />
          <path d="M4.6 20c0-4 3.3-6.6 7.4-6.6S19.4 16 19.4 20" />
        </svg>
      </span>
      <div className="test-register-text">
        <strong>Guarda tu resultado</strong>
        <span>Crea tu cuenta para guardar este resultado y seguir tu evolución.</span>
      </div>
      <button className="test-register-btn" onClick={onRegister}>Regístrate</button>
    </div>
  );
}

const BAND_OF = { [ADHD.id]: scoreAdhd, [SILICON_MIND.id]: scoreSilicon, [PSYCH_AGE.id]: scorePsychAge };

function pickUpsell(test, answers) {
  return test.upsell?.find((u) => !u.bands || u.bands.includes(BAND_OF[test.id]?.(test, answers).band))?.product ?? null;
}

function UpsellCard({ product, onOpen }) {
  const { t } = useStrings();
  const forSale = isForSale(product.id);
  const book = product.kind === 'book';
  const name = product.name ?? product.title;
  return (
    <section className="test-upsell">
      <span className="test-upsell-kicker">{t(book ? 'upsell.book' : 'upsell.course')}</span>
      <div className="test-upsell-row">
        <img className="test-upsell-cover" src={product.cover ?? product.logo} alt={name} />
        <div className="test-upsell-body">
          <strong className="test-upsell-title">{name}</strong>
          <span className="test-upsell-short">{product.short}</span>
          <button className="promo-cta-btn test-upsell-btn" type="button" disabled={!forSale} onClick={() => onOpen(product.view)}>
            {product.price.currency}{product.price.amount} · {forSale ? t(book ? 'book.view' : 'course.view') : t('course.soon')}
          </button>
        </div>
      </div>
    </section>
  );
}

function AdhdResult({ test, answers, onClose, onRestart }) {
  const { t } = useStrings();
  const { pct, band, subscales } = useMemo(() => scoreAdhd(test, answers), [test, answers]);
  const order = ['I', 'H', 'P'];
  return (
    <div className="test-result">
      <h3 className="test-result-title">{test.title}</h3>
      {test.images?.[band] && (
        <img className="test-result-image" src={test.images[band]} alt={test.bands[band]} />
      )}
      <div className="rosenberg-score">
        <div className="rosenberg-score-num">{pct}<span>%</span></div>
        <div className="rosenberg-score-band">{test.bands[band]}</div>
      </div>
      <div className="big5-bar-track" style={{ marginTop: 12 }}>
        <div className="big5-bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <p className="big5-bar-desc" style={{ marginTop: 14 }}>{test.bandDesc[band]}</p>
      <div className="big5-bars" style={{ marginTop: 18 }}>
        {order.map((k) => {
          const s = subscales[k];
          return (
            <div key={k} className="big5-bar">
              <div className="big5-bar-head">
                <span className="big5-bar-name">{test.subscales[k]}</span>
                <span className="big5-bar-pct">{s.sum}/{s.max}</span>
              </div>
              <div className="big5-bar-track">
                <div className="big5-bar-fill" style={{ width: `${s.pct}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const DT_BAND_LABEL = {
  low:  'Bajo',
  mid:  'Medio',
  high: 'Alto',
};

function DarkTriadResult({ test, answers, onClose, onRestart }) {
  const { t } = useStrings();
  const { subscales } = useMemo(() => scoreDarkTriad(test, answers), [test, answers]);
  const order = ['M', 'N', 'P'];
  const dom = order.reduce((a, b) => (subscales[b].sum > subscales[a].sum ? b : a), order[0]);
  const sums = order.map((k) => subscales[k].sum);
  // Balanced only when there's no single leader: two or more traits tie for the top.
  const maxSum = Math.max(...sums);
  const balanced = sums.filter((s) => s === maxSum).length >= 2;
  const imgKey = balanced ? 'balanced' : dom;
  const domLabel = 'Rasgo dominante';
  return (
    <div className="test-result">
      <h3 className="test-result-title">{test.title}</h3>

      <div className={`dt-dominant dt-${subscales[dom].band}`}>
        <span className="dt-dominant-label">{domLabel}</span>
        <span className="dt-dominant-name">{test.subscales[dom]}</span>
        <span className="dt-dominant-tag">{test.subscaleBands[dom][subscales[dom].band]}</span>
      </div>

      {test.images?.[imgKey] && (
        <img className="test-result-image" src={test.images[imgKey]} alt={test.title} />
      )}

      <div className="dt-traits">
        {order.map((k) => {
          const s = subscales[k];
          return (
            <div key={k} className={`dt-trait dt-${s.band}`}>
              <div className="dt-trait-head">
                <span className="dt-trait-name">{test.subscales[k]}</span>
                <span className="dt-trait-level">{DT_BAND_LABEL[s.band]}</span>
                <span className="dt-trait-score">{s.sum}<i>/{s.max}</i></span>
              </div>
              <div className="dt-meter"><span style={{ width: `${s.pct}%` }} /></div>
              <p className="dt-trait-desc">{test.subscaleDesc[k][s.band]}</p>
            </div>
          );
        })}
      </div>

    </div>
  );
}

function ArchetypeResult({ test, answers, onClose, onRestart }) {
  const { t } = useStrings();
  const { ranked, core, shadow } = useMemo(() => scoreArchetypes(test, answers), [test, answers]);
  const rest = ranked.slice(2);
  return (
    <div className="test-result">
      <h3 className="test-result-title">{test.title}</h3>

      <div className="archetype-duo">
        <div className="archetype-card archetype-core">
          <span className="archetype-tag">{test.coreLabel}</span>
          <h4 className="archetype-name">{test.archetypes[core.key]}</h4>
          <p className="archetype-desc">{test.descriptions[core.key]}</p>
          <span className="archetype-score">{core.sum}/{core.max}</span>
        </div>
        <div className="archetype-card archetype-shadow">
          <span className="archetype-tag">{test.shadowLabel}</span>
          <h4 className="archetype-name">{test.archetypes[shadow.key]}</h4>
          <p className="archetype-desc">{test.descriptions[shadow.key]}</p>
          <span className="archetype-score">{shadow.sum}/{shadow.max}</span>
        </div>
      </div>

      <ul className="archetype-list">
        {rest.map((r, i) => (
          <li key={r.key} className="archetype-row">
            <span className="archetype-row-rank">{i + 3}</span>
            <span className="archetype-row-name">{test.archetypes[r.key]}</span>
            <span className="archetype-row-bar"><span style={{ width: `${r.pct}%` }} /></span>
            <span className="archetype-row-score">{r.sum}/{r.max}</span>
          </li>
        ))}
      </ul>

    </div>
  );
}

function PsychAgeResult({ test, answers, onClose, onRestart }) {
  const { t } = useStrings();
  const { total, min, max, band, age } = useMemo(() => scorePsychAge(test, answers), [test, answers]);
  const pct = Math.round(((total - min) / (max - min)) * 100);
  const yearsWord = 'años';
  const caption = 'Tu edad psicológica';
  return (
    <div className="test-result">
      <h3 className="test-result-title">{test.title}</h3>
      {test.images?.[band] && (
        <img className="test-result-image" src={test.images[band]} alt={test.bands[band]} />
      )}
      <p className="psychage-caption">{caption}</p>
      <div className="rosenberg-score">
        <div className="rosenberg-score-num psychage-num">{age}<span>{yearsWord}</span></div>
        <div className="rosenberg-score-band">{test.bands[band]}</div>
      </div>
      <div className="big5-bar-track" style={{ marginTop: 12 }}>
        <div className="big5-bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <p className="big5-bar-desc" style={{ marginTop: 14 }}>{test.bandDesc[band]}</p>
    </div>
  );
}

function SiliconResult({ test, answers, onClose, onRestart }) {
  const { t } = useStrings();
  const { pct, band } = useMemo(() => scoreSilicon(test, answers), [test, answers]);
  const caption = 'Optimización neurodivergente';
  return (
    <div className="test-result">
      <h3 className="test-result-title">{test.title}</h3>
      {test.images?.[band] && (
        <img className="test-result-image" src={test.images[band]} alt={test.bands[band]} />
      )}
      <p className="psychage-caption">{caption}</p>
      <div className="rosenberg-score">
        <div className="rosenberg-score-num psychage-num">{pct}<span>%</span></div>
        <div className="rosenberg-score-band">{test.bands[band]}</div>
      </div>
      <div className="big5-bar-track" style={{ marginTop: 12 }}>
        <div className="big5-bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <p className="big5-bar-desc" style={{ marginTop: 14 }}>{test.bandDesc[band]}</p>
    </div>
  );
}

export default function TestRunner({ test, onClose, onRegister, onSaveResult, onOpenProduct }) {
  const { t } = useStrings();
  const isChoice = test.scale === 'choice';
  const labels = SCALE_LABELS[test.scale] ?? FREQ5;

  const total = test.items.length;
  const [answers, setAnswers] = useState(() => new Array(total).fill(null));
  const [index, setIndex] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [calcDone, setCalcDone] = useState(false);
  const [transition, setTransition] = useState(null); // 'out-left' | 'in-right' | null
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const advanceTimer = useRef(null);
  const savedRef = useRef(false);

  // For choice-scale tests, shuffle each item's a/b/c options once per attempt so
  // the "mature" answer isn't always in the same position. Points travel with the
  // option, so scoring stays order-independent. Reshuffled on restart via seed.
  const shuffledOptions = useMemo(() => {
    if (!isChoice) return null;
    return test.items.map((it) => {
      const opts = it.options.slice();
      for (let i = opts.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [opts[i], opts[j]] = [opts[j], opts[i]];
      }
      return opts;
    });
  }, [test, isChoice, shuffleSeed]);

  useEffect(() => () => clearTimeout(advanceTimer.current), []);

  // Fetch + decode every outcome image while the user answers, so the result
  // renders with its image already sized instead of shifting the text down.
  const imagesReady = useMemo(() => {
    const srcs = Object.values(test.images ?? {});
    return Promise.all(srcs.map((src) => {
      const img = new Image();
      img.src = src;
      return img.decode ? img.decode().catch(() => {}) : Promise.resolve();
    }));
  }, [test]);

  useEffect(() => {
    if (!submitted) return;
    setCalcDone(false);
    let alive = true;
    const minWait = new Promise((r) => setTimeout(r, CALC_MIN_MS));
    const cap = new Promise((r) => setTimeout(r, CALC_MAX_MS));
    Promise.race([Promise.all([minWait, imagesReady]), cap]).then(() => {
      if (!alive) return;
      setCalcDone(true);
    });
    return () => { alive = false; };
  }, [submitted, imagesReady]);

  // Counter lands on its final value before the result replaces it.
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    if (!calcDone) return setRevealed(false);
    const id = setTimeout(() => setRevealed(true), 220);
    return () => clearTimeout(id);
  }, [calcDone]);

  // Persist the finished test to the logged-in user's history (once).
  useEffect(() => {
    if (!submitted || !onSaveResult || savedRef.current) return;
    savedRef.current = true;
    const { score, label } = summarizeResult(test, answers);
    onSaveResult({
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      testId: test.id,
      title: test.title,
      date: new Date().toISOString(),
      score,
      label,
    });
  }, [submitted, onSaveResult, test, answers]);

  const progressPct = Math.round(((submitted ? total : index) / total) * 100);
  const complete = answers.every((a) => a != null);

  const goTo = (next, dir = 'forward') => {
    if (next < 0 || next > total) return;
    clearTimeout(advanceTimer.current);
    setTransition(dir === 'forward' ? 'out-left' : 'out-right');
    advanceTimer.current = setTimeout(() => {
      if (next === total) {
        setSubmitted(true);
        setTransition(null);
      } else {
        setIndex(next);
        setTransition(dir === 'forward' ? 'in-right' : 'in-left');
        requestAnimationFrame(() => requestAnimationFrame(() => setTransition(null)));
      }
    }, 180);
  };

  const pick = (val) => {
    setAnswers((prev) => {
      const next = prev.slice();
      next[index] = val;
      return next;
    });
    goTo(index + 1, 'forward');
  };

  const restart = () => {
    clearTimeout(advanceTimer.current);
    savedRef.current = false;
    setAnswers(new Array(total).fill(null));
    setIndex(0);
    setSubmitted(false);
    setTransition(null);
    setShuffleSeed((s) => s + 1);
  };

  const item = test.items[index];
  const upsell = submitted ? pickUpsell(test, answers) : null;

  return (
    <div className="test-overlay" role="dialog" aria-modal="true">
      <div className="test-stack">
        <div className={`test-modal test-modal-card ${submitted ? 'test-modal-result' : ''}`}>
          <header className="test-header">
            {!submitted && <h2 className="test-title">{test.title}</h2>}
            <button className="test-close" onClick={onClose} aria-label={t('test.close')}>×</button>
          </header>

          {!submitted ? (
            <>
              <div className="test-progress">
                <div className="test-progress-bar"><div style={{ width: `${progressPct}%` }} /></div>
                <span>{index + 1} / {total}</span>
              </div>

              <div className="qcard-stage">
                <div className={`qcard ${transition ? `qcard-${transition}` : ''}`}>
                  <div className="qcard-num"><span>{String(index + 1).padStart(2, '0')}</span></div>
                  <p className="qcard-question">{item.text}</p>
                  <div className="qcard-options">
                    {isChoice
                      ? shuffledOptions[index].map((opt, i) => {
                          const val = opt.points;
                          const active = answers[index] === val;
                          return (
                            <button
                              key={i}
                              type="button"
                              className={`qcard-option qcard-option--choice opt-${i} ${active ? 'active' : ''}`}
                              onClick={() => pick(val)}
                            >
                              <span className="qcard-option-dot" />
                              <span className="qcard-option-label">{opt.text}</span>
                            </button>
                          );
                        })
                      : labels.map((label, i) => {
                          const val = i + 1;
                          const active = answers[index] === val;
                          return (
                            <button
                              key={val}
                              type="button"
                              className={`qcard-option opt-${i} ${active ? 'active' : ''}`}
                              onClick={() => pick(val)}
                            >
                              <span className="qcard-option-dot" />
                              <span className="qcard-option-label">{label}</span>
                            </button>
                          );
                        })}
                  </div>
                </div>
              </div>

              <div className="qcard-nav">
                <button
                  className="qcard-nav-btn"
                  onClick={() => goTo(index - 1, 'back')}
                  disabled={index === 0}
                >
                  {t('test.back')}
                </button>
                {complete && (
                  <button
                    className="test-submit qcard-nav-result"
                    onClick={() => setSubmitted(true)}
                  >
                    {t('test.result')}
                  </button>
                )}
              </div>
            </>
          ) : !revealed ? (
            <div className={`test-calc ${calcDone ? 'test-calc--done' : ''}`} aria-live="polite">
              <CalcCounter total={total} done={calcDone} />
              <span className="test-calc-label">{t('test.calculating')}</span>
            </div>
          ) : (
            <div className="test-result-panel">
              {test.id === ADHD.id && (
                <AdhdResult test={test} answers={answers} onClose={onClose} onRestart={restart} />
              )}
              {test.id === DARK_TRIAD.id && (
                <DarkTriadResult test={test} answers={answers} onClose={onClose} onRestart={restart} />
              )}
              {test.id === ARCHETYPE_TEST.id && (
                <ArchetypeResult test={test} answers={answers} onClose={onClose} onRestart={restart} />
              )}
              {test.id === PSYCH_AGE.id && (
                <PsychAgeResult test={test} answers={answers} onClose={onClose} onRestart={restart} />
              )}
              {test.id === SILICON_MIND.id && (
                <SiliconResult test={test} answers={answers} onClose={onClose} onRestart={restart} />
              )}
              <RegisterCta onRegister={onRegister} />
              {!upsell && (
                <div className="test-done-row">
                  <button className="test-submit" onClick={onClose}>
                    {t('test.done')}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        {revealed && upsell && <UpsellCard product={upsell} onOpen={onOpenProduct} />}
      </div>
    </div>
  );
}
