const base = { viewBox: '0 0 24 24', 'aria-hidden': true, fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

export function SlidersIcon() {
  return (
    <svg className="icon" {...base}>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </svg>
  );
}

export function ExitIcon() {
  return (
    <svg className="icon" {...base}>
      <path d="M14 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 8l-4 4 4 4M6 12h9" />
    </svg>
  );
}

export function BackIcon() {
  return (
    <svg className="icon" {...base}>
      <path d="M15 5l-7 7 7 7" />
    </svg>
  );
}

export function AgainIcon() {
  return (
    <svg className="icon" {...base}>
      <path d="M19 12a7 7 0 1 1-2.2-5.1M19 4v4h-4" />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg className="icon" {...base} strokeWidth={3}>
      <path d="M6 12.5l4 4 8-9" />
    </svg>
  );
}
