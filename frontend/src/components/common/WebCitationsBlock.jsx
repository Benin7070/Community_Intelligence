import React from 'react';

export function WebCitationsBlock({ citations, maxItems, style }) {
  const list = Array.isArray(citations) ? citations : [];
  if (list.length === 0) return null;

  const visible = typeof maxItems === 'number' ? list.slice(0, maxItems) : list;

  return (
    <div className="web-cites" style={style}>
      <div className="web-cites-head">
        <span>Web sources cited</span>
        <span>
          {list.length} {list.length === 1 ? 'source' : 'sources'}
        </span>
      </div>
      <div className="web-cites-list">
        {visible.map((cit, idx) => (
          <a
            key={`${cit.url}-${idx}`}
            className="web-cite-link"
            href={cit.url}
            target="_blank"
            rel="noopener noreferrer"
            title={cit.url}
          >
            <span className="n">{idx + 1}</span>
            <span className="t">{cit.title || cit.domain || cit.url}</span>
            {cit.domain && <span className="d">{cit.domain}</span>}
          </a>
        ))}
      </div>
    </div>
  );
}
