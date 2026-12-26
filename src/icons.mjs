const strokes = {
  open: 'M4 18v2h16v-2M12 16V3m-5 5 5-5 5 5',
  save: 'M4 16v4h16v-4M12 3v12m-5-5 5 5 5-5',
  next: 'm9 6 6 6-6 6', prev: 'm15 6-6 6 6 6', down: 'm6 9 6 6 6-6',
  close: 'M6 6l12 12M18 6 6 18',
  link: 'M13 5h6v6M18.5 5.5 7 17M10 5H5v14h14v-5',
  copy: 'M9 9h11v12H9zM15 6V3H4v12h2',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 15v2',
  check: 'm4 12 5 5L20 6',
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9.5 9a2.5 2.5 0 1 1 3.7 2.2c-1 .6-1.2 1.1-1.2 2.3M12 16.5v.1',
  alert: 'M12 3 2 20h20L12 3Zm0 6v5m0 3v.1',
  shell: 'm4 6 6 6-6 6m8 0h8',
  code: 'm8 6-6 6 6 6m8-12 6 6-6 6m-3-14-2 16',
  read: 'M5 3h9l5 5v13H5zM14 3v5h5M9 12h6m-6 4h4',
  write: 'M4 16 17 3l4 4L8 20l-5 1 1-5Zm10-10 4 4',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  web: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3q-8 9 0 18 8-9 0-18Z',
  mcp: 'M8 7V3m8 4V3M5 7h14v3a7 7 0 0 1-14 0Zm7 10v4',
  agent: 'M8 5a3 3 0 1 0 0 .1M5 8v9h5m6-1a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM5 11h11m6 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  input: 'M3 4h18v13H9l-5 4v-4H3ZM8 10h8',
  wait: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
  plan: 'M9 5h12M9 12h12M9 19h12M3 5h1m-1 7h1m-1 7h1',
  other: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
  sliders: 'M3 8h3m4 0h11M3 16h10m4 0h4M6 6h4v4H6zm7 8h4v4h-4z',
  wave: 'M3 12h3l3-8 5 16 3-8h4',
  play: 'M7 4v16l13-8Z', chart: 'M4 5h7M8 12h12M4 19h13'
}
export const icon = (name, size = 17) =>
  '<svg aria-hidden="true" focusable="false" width="' + size + '" height="' + size +
  '" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  (strokes[name] || strokes.other) + '"/></svg>'
