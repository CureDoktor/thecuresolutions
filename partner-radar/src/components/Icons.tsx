/** Small authored icons, one stroke weight throughout. */
const base = {
  width: 14,
  height: 14,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

export const ExternalIcon = () => (
  <svg {...base}>
    <path d="M6 3.5H3.5v9h9V10M9 3.5h3.5V7M12.2 3.8 7.5 8.5" />
  </svg>
);

export const BackIcon = () => (
  <svg {...base}>
    <path d="M9.5 3.5 5 8l4.5 4.5" />
  </svg>
);
