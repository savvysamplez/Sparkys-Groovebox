const shapes = {
  play: <path d="M7 4v16l13-8z" fill="currentColor" />,
  pause: <path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="currentColor" />,
  skip: <path d="M5 5v14l11-7zM19 5v14" fill="currentColor" />,
  next: <path d="M5 5l10 7-10 7zM19 5v14" />,
  mix: <path d="M3 6h3c5 0 7 12 12 12h3m-4-4 4 4-4 4M3 18h3q2 0 4-3m4-6q2-3 4-3h3m-4-4 4 4-4 4" />,
  sound: <path d="M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8m3-11q7 7 0 14" />,
  muted: <path d="M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6" />,
  live: <path d="M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4" />,
  music: <path d="M9 17V6l11-2v11M9 17a3 3 0 1 1-3-3h3m11 1a3 3 0 1 1-3-3h3" />,
  list: <path d="M3 6h12M3 11h9M3 16h6m9 0V7l4 1m-4 8a3 3 0 1 1-3-3h3" />,
  online: <path d="M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18" />,
  plus: <path d="M5 12h14M12 5v14" />,
  minus: <path d="M5 12h14" />,
  folder: <path d="M2 7V5a1 1 0 0 1 1-1h6l3 3h9a1 1 0 0 1 1 1v11H2zM8 13h8m-4-4v8" />,
  open: <path d="M2 19V5a1 1 0 0 1 1-1h6l3 3h8v3M2 19l3-9h17l-3 9z" />,
  search: <path d="M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6" />,
  down: <path d="M12 4v16m-6-6 6 6 6-6" />,
  up: <path d="M12 20V4m-6 6 6-6 6 6" />,
  check: <path d="M4 12l5 5L20 6" />,
  wait: <path d="M20 12a8 8 0 1 1-8-8m4 1 1 .5m2 2 .5 1" />,
  none: <path d="M4 12a8 8 0 1 1 16 0 8 8 0 1 1-16 0M7 12h10" />,
  warn: <path d="M12 4 2.5 20h19zM12 10v5m0 2v.5" />,
  close: <path d="M6 6l12 12M6 18 18 6" />,
  options: <path d="M4 7h9m4 0h3M4 17h3m4 0h9M17 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0" />,
  turntable: <path d="M18 12a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M12 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0M21 4v8l-5 5" />,
  visuals: <path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.2 2.2m8.4 8.4 2.2 2.2m0-12.8-2.2 2.2m-8.4 8.4-2.2 2.2M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0" />,
  make: <path d="M4 20 15 9m-3-3 6 6M18 3v4m-2-2h4M6 4v3M4.5 5.5h3M20 14v3m-1.5-1.5h3" />,
  undo: <path d="M4 9h11a5 5 0 0 1 0 10H8M4 9l5-5M4 9l5 5" />,
  dice: <path d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8.500 8.500h.1M15.500 8.500h.1M12 12h.1M8.500 15.500h.1M15.500 15.500h.1" />,
  more: <path d="M9 6l6 6-6 6" />,
  popOut: <path d="M13 4h7v7M20 4l-9 9M18 14v6H4V6h6" />,
  putBack: <path d="M18 14v6H4V6h6M20 4l-9 9m0-7v7h7" />,
  pin: <path d="M8 3h8l-1 7 3 4H6l3-4zM12 14v7" />,
  grow: <path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5" />,
  shrink: <path d="M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5" />,
  layout: <path d="M4 4h16v16H4zM9 4v16M9 13h11" />,
  fit: <path d="M3 5v14M21 5v14M7 12h10M10 9l-3 3 3 3M14 9l3 3-3 3" />,
  cut: <path d="M9 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0M8.500 8.800 21 18M8.500 15.200 21 6" />,
  sampler: <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />,
  studio: <path d="M3 4h9v4H3zM9 10h12v4H9zM3 16h7v4H3z" />,
  bands: <path d="M6 4v16M12 4v16M18 4v16M4 9h4M10 15h4M16 7h4" />,
  effects: <path d="M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0zM12 18v3" />,
  stop: <path d="M6 6h12v12H6z" fill="currentColor" />,
  loop: <path d="M4 12V9a3 3 0 0 1 3-3h12m-3-3 3 3-3 3M20 12v3a3 3 0 0 1-3 3H5m3 3-3-3 3-3" />,
  grip: <path d="M9 5h.1M15 5h.1M9 12h.1M15 12h.1M9 19h.1M15 19h.1" strokeWidth="3" />,
};

export type IconName = keyof typeof shapes;

export function Icon({ name }: { name: IconName }) {
  return (
    <i>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {shapes[name]}
      </svg>
    </i>
  );
}

export function Logo() {
  return (
    <svg width="34" height="32" viewBox="0 0 34 32" strokeWidth="3.4" strokeLinecap="round" fill="none" aria-hidden="true">
      <path stroke="#7cbcff" d="M2 14v5M8 8v16M14 3v26" />
      <path stroke="#ffb066" d="M20 10v12M26 6v20M32 13v6" />
    </svg>
  );
}
