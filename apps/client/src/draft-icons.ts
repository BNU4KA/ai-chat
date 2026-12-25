export const paths = {
  undo: 'M9 5 4 10l5 5M4 10h10a6 6 0 0 1 6 6v2',
  redo: 'm15 5 5 5-5 5m5-5H10a6 6 0 0 0-6 6v2',
  bullet: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  numbered: 'M10 6h11M10 12h11M10 18h11M3 5l2-1v5m-2 0h4m-4 6a2 2 0 1 1 3 1l-3 3h4',
  paragraph: 'M12 20V5H9a4 4 0 0 0 0 8h3m0-8h8m-3 0v15',
  heading: 'M5 5v14M19 5v14M5 12h14',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 14h10l1-14M10 10v6m4-6v6',
  table: 'M3 4h18v16H3zM3 10h18M3 15h18M12 4v16',
  back: 'm15 5-7 7 7 7',
  plus: 'M5 12h14M12 5v14',
  check: 'm4 12 5 5L20 6',
};

export type Icon = keyof typeof paths;
