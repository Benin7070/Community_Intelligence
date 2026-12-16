import React from 'react';

export default function Icon({ name, size = 'sm', className = '', ...rest }) {
  const cls = ['i', size === 'lg' ? 'i-lg' : '', className].filter(Boolean).join(' ');
  return (
    <svg className={cls} aria-hidden="true" focusable="false" {...rest}>
      <use href={`#i-${name}`} />
    </svg>
  );
}
