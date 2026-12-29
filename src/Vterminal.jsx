import { useEffect } from 'react';

// Separate project (CodeDestriyer/DODAPI, GitHub Pages) proxied by vercel.json
// under /vterminal/. Same origin on purpose: its content plan is in
// localStorage, which browsers partition or purge for third-party iframes.
export default function Vterminal() {
  useEffect(() => {
    window.dispatchEvent(new Event('lr:app-ready'));
    const prev = document.title;
    document.title = 'Vterminal';
    return () => { document.title = prev; };
  }, []);
  return (
    <iframe
      src="/vterminal/index.html"
      title="Vterminal"
      allow="clipboard-write"
      style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', border: 0, background: '#080808', zIndex: 1000 }}
    />
  );
}
