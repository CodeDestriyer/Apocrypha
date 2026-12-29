export default function SubPage({ title, onBack, headerRight, children }) {
  return (
    <div className="card sub-page">
      <header className="sub-header">
        <button className="back-btn" onClick={onBack}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>
        </button>
        {title == null ? <span /> : <h1 className="sub-title">{title}</h1>}
        {headerRight ?? <span className="back-spacer" />}
      </header>
      {children}
    </div>
  );
}
