const shapes = {
  play: <path d="M7 4v16l13-8z" fill="currentColor" />,
  pause: <path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="currentColor" />,
  skip: <path d="M5 5v14l11-7zM19 5v14" fill="currentColor" />,
  next: <path d="M5 5l10 7-10 7zM19 5v14" />,
  mix: <path d="M3 6h3c5 0 7 12 12 12h3m-4-4 4 4-4 4M3 18h3q2 0 4-3m4-6q2-3 4-3h3m-4-4 4 4-4 4" />,
  sound: <path d="M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8m3-11q7 7 0 14" />,
  muted: <path d="M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6" />,
  solo: <><path d="M4 15v-3a8 8 0 0 1 16 0v3" /><path d="M3.500 14.500h3.500v5.500h-2a1.500 1.500 0 0 1-1.500-1.500zM20.500 14.500h-3.500v5.500h2a1.500 1.500 0 0 0 1.500-1.500z" fill="currentColor" /></>,
  live: <path d="M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4" />,
  music: <path d="M9 17V6l11-2v11M9 17a3 3 0 1 1-3-3h3m11 1a3 3 0 1 1-3-3h3" />,
  list: <path d="M3 6h12M3 11h9M3 16h6m9 0V7l4 1m-4 8a3 3 0 1 1-3-3h3" />,
  copies: <><path d="M4.5 16A2 2 0 0 1 3 14V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 1.5M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM15 17.5V11l2.5 1" /><circle cx="13.7" cy="17.3" r="1.3" fill="currentColor" /></>,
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
  visuals: <g><path d="M12 2.500 20.200 7.250v9.500L12 21.500 3.800 16.750v-9.500z" /><path d="M12 12V2.500L20.200 7.250zM12 12l8.200 4.750L12 21.500zM12 12l-8.200 4.750v-9.500z" fill="currentColor" /></g>,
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
  through: <path d="M14 4h6v16h-6M3 12h11m-4-4 4 4-4 4" />,
  sampler: <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />,
  studio: <path d="M3 4h9v4H3zM9 10h12v4H9zM3 16h7v4H3z" />,
  bands: <path d="M6 4v16M12 4v16M18 4v16M4 9h4M10 15h4M16 7h4" />,
  effects: <path d="M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0zM12 18v3" />,
  stop: <path d="M6 6h12v12H6z" fill="currentColor" />,
  loop: <path d="M4 12V9a3 3 0 0 1 3-3h12m-3-3 3 3-3 3M20 12v3a3 3 0 0 1-3 3H5m3 3-3-3 3-3" />,
  reverse: <path d="M20 7H4m4-4L4 7l4 4M5 17v1M9.700 16v3M14.300 14.500v6M19 13v9" />,
  snap: <path d="M4 4h5v8a3 3 0 0 0 6 0V4h5v8a8 8 0 0 1-16 0zM4 8.500h5m6 0h5" />,
  fillPads: <g><path d="M12 3v8M8.5 7.500 12 11l3.500-3.500M2.250 16h4v4h-4zM17.750 16h4v4h-4z" /><path d="M10 16h4v4h-4z" fill="currentColor" /></g>,
  cutHere: <g><path d="M12 7v14M3.500 11v5M7.500 9v9M16.500 9v9M20.500 11v5" /><path d="M9 3h6l-3 4z" fill="currentColor" /></g>,
  keyboard: <path d="M3 6h18a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM6 10h.1M10 10h.1M14 10h.1M18 10h.1M7.500 14h9" />,
  onBeat: <g><path d="M3 20h18M4 20v-6M20 20v-6M12 20v-9" /><circle cx="12" cy="5.500" r="2" fill="currentColor" /></g>,
  oneAtATime: <path d="M4 4h16v16H4zM10 9.500 12.500 8v8" />,
  matchTempo: <path d="M3 7.500q2.250-7 4.500 0t4.500 0 4.500 0 4.500 0M3 16.500q2.250-7 4.500 0t4.500 0 4.500 0 4.500 0" />,
  letGo: <g><path d="M3 10v4M7 6v12M11 9v6" /><path d="M15.500 9.250h5.500v5.500h-5.500z" fill="currentColor" /></g>,
  fadeIn: <path d="M3 19 21 5v14z" />,
  fadeOut: <path d="M3 5v14h18z" />,
  pitch: <path d="M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 17V4l4 2.500M18 4v16M15 7l3-3 3 3M15 17l3 3 3-3" />,
  speed: <path d="M4.500 18.500a9 9 0 1 1 15 0M12 14l4-5" />,
  save: <path d="M4 4h12l4 4v12H4zM8 4v5h7V4M7.500 20v-6.500h9V20" />,
  bin: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" />,
  window: <path d="M4 5h16v14H4zM4 9.500h16" />,
  dots: <path d="M5 12h.1M12 12h.1M19 12h.1" strokeWidth="3" />,
  menu: <path d="M4 6.500h16M4 12h16M4 17.500h16" />,
  theme: <g><path d="M12 3s6.500 7 6.500 11.500a6.500 6.500 0 0 1-13 0C5.500 10 12 3 12 3z" /><path d="M12 3v18a6.500 6.500 0 0 1-6.500-6.500C5.500 10 12 3 12 3z" fill="currentColor" /></g>,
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
