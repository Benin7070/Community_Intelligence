import React from 'react';

export default function BrandMark() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      {/* Left sheet: baseline draft */}
      <rect x="3" y="5" width="12" height="22" rx="1" fill="none" stroke="var(--rail-text, #E3EAF8)" strokeWidth="1.6" opacity="0.65" />
      <path d="M6 10h6M6 14h6M6 18h4" stroke="var(--rail-text, #E3EAF8)" strokeWidth="1.5" strokeLinecap="square" opacity="0.7" />
      {/* Right sheet: verified evidence brief with highlighter band */}
      <rect x="13" y="3" width="16" height="24" rx="1" fill="#FDFDFC" />
      <rect x="15.5" y="7.5" width="11" height="4.5" fill="var(--mark, #FFE53B)" />
      <path d="M16.5 9.8h9M16.5 15.5h9M16.5 19.5h6.5" stroke="#14203F" strokeWidth="1.6" strokeLinecap="square" />
      {/* Collation convergence notch */}
      <path d="M10.5 24.5h5" stroke="var(--pen, #2347D5)" strokeWidth="2" strokeLinecap="square" />
    </svg>
  );
}
