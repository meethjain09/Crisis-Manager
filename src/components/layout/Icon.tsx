const iconPaths = {
  brand: 'M2 12h5l3-7 4 14 3-7h5',
  overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  table: 'M5 4h14v16H5z M8 8h8 M8 12h8 M8 16h5',
  grid: 'M3 4h18v16H3z M3 10h18 M9 10v10 M15 10v10',
  changes: 'M3 12h4l3-7 4 14 3-7h4',
  volunteers: 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M17 15a4 4 0 0 1 4 4v2 M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0m3-4a4 4 0 0 1 0 8',
  editor: 'M6 3v5 M6 12v9 M12 3v11 M12 18v3 M18 3v3 M18 10v11 M3 10h6 M9 16h6 M15 8h6',
  plus: 'M12 5v14 M5 12h14',
  bolt: 'm13 2-9 12h7l-1 8 10-12h-7z',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  files: 'M8 4h8l4 4v12H8z M16 4v4h4 M4 7v13',
  next: 'm9 5 7 7-7 7',
  back: 'm15 5-7 7 7 7',
  check: 'm4 12 5 5L20 6',
  sun: 'M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5 19 19 M5 19l1.5-1.5 M17.5 6.5 19 5 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  moon: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z',
  wallet: 'M3 6h18v13H3z M21 10h-6v5h6 M16.5 12.5h.1',
  close: 'm6 6 12 12 M18 6 6 18',
};

export type IconName = keyof typeof iconPaths;
const paths = new Map(Object.entries(iconPaths));

export function Icon({ name }: { name: IconName }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths.get(name)} /></svg>;
}
