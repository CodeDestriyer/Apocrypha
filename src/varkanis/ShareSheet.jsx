import { useEffect, useState } from 'react';
import { supabase } from '../supabase.js';
import { useStrings } from '../strings.jsx';

// Share one card ("take"). The snapshot and the story image are prepared as
// soon as the sheet opens: iOS only allows navigator.share() straight from a
// tap, so nothing may be awaited between the tap and the call.
export default function ShareSheet({ course, cardKey, onClose, flash }) {
  const { t } = useStrings();
  const [token, setToken] = useState(null);
  const [file, setFile] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error: e } = await supabase.rpc('create_share', { p_product: course.id, p_card: cardKey });
      if (cancelled) return;
      if (e || !data) { setError(true); return; }
      setToken(data);
      try {
        const r = await fetch(`/api/take?t=${data}&img=story`);
        if (!r.ok) throw new Error();
        const blob = await r.blob();
        if (!cancelled) setFile(new File([blob], `varkanis-${data}.png`, { type: 'image/png' }));
      } catch { /* the link still works without the image */ }
    })();
    return () => { cancelled = true; };
  }, [course.id, cardKey]);

  const url = token ? `${window.location.origin}/t/${token}` : '';

  const shareLink = () => {
    if (navigator.share) navigator.share({ title: course.title, url }).catch(() => {});
    else copyLink();
  };
  const copyLink = () => {
    navigator.clipboard?.writeText(url).then(() => { flash(t('course.copied')); onClose(); }).catch(() => {});
  };
  const shareImage = () => {
    if (navigator.canShare?.({ files: [file] })) {
      navigator.share({ files: [file] }).catch(() => {});
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className="cv-sheet-wrap" onClick={onClose}>
      <div className="cv-sheet" onClick={(e) => e.stopPropagation()}>
        <p className="cv-sheet-title">{t('course.share')}</p>
        {error ? (
          <p className="cv-sheet-err">{t('course.shareError')}</p>
        ) : (
          <div className="cv-share-opts">
            <button type="button" className="cv-share-opt" disabled={!file} onClick={shareImage}>
              <svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="2" /><path d="M21 15l-5-5L5 21" /></svg>
              <span>{t('course.share.image')}</span>
            </button>
            <button type="button" className="cv-share-opt" disabled={!token} onClick={shareLink}>
              <svg viewBox="0 0 24 24"><path d="M13 4.5V9C6.5 9.5 3.5 13.5 3 20c2-3.3 5-5 10-5v4.5l8-7.5-8-7.5z" /></svg>
              <span>{t('course.share.link')}</span>
            </button>
            <button type="button" className="cv-share-opt" disabled={!token} onClick={copyLink}>
              <svg viewBox="0 0 24 24"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" /><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" /></svg>
              <span>{t('course.share.copy')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
