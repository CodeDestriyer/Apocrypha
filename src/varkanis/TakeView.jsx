import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '../supabase.js';
import { useStrings } from '../strings.jsx';
import { CARD_COURSES } from './products.js';
import { Slide, isLightCard } from './CourseViewer.jsx';

// A shared take (/t/<token> -> #t/<token>): one card, no feed, a way to the course.
export default function TakeView({ token, onClose, onOpenCourse }) {
  const { t } = useStrings();
  const [share, setShare] = useState(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    supabase.rpc('get_share', { p_token: token }).then(({ data, error }) => {
      if (error || !data?.[0]) setMissing(true);
      else setShare(data[0]);
    });
  }, [token]);

  const course = CARD_COURSES.find((c) => c.id === share?.product_id);
  const light = share && isLightCard(share.card, share.auto);

  return createPortal(
    <div className={`cv-overlay cv-take${light ? ' is-light' : ''}`} role="dialog" aria-modal="true">
      <div className="cv-top">
        <button className="cv-icon" type="button" onClick={onClose} aria-label={t('test.close')}>
          <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      {missing && <p className="cv-status">{t('course.takeMissing')}</p>}
      {share && (
        <Slide
          card={share.card}
          autoIndex={share.auto}
          courseId={share.product_id}
          t={t}
          onClose={onClose}
          onNext={() => {}}
          className="is-active"
        />
      )}
      {share && (
        <div className="cv-take-bar">
          <div className="cv-take-who">
            <strong>@varkanis</strong>
            {course && <span>{course.title}</span>}
          </div>
          {course && (
            <button type="button" className="cv-take-cta" onClick={() => onOpenCourse(course.view)}>
              {t('course.view')}
            </button>
          )}
        </div>
      )}
    </div>,
    document.querySelector('.landing') ?? document.body,
  );
}
