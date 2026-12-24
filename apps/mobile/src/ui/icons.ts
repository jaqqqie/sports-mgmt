/** Icon drawings: 24x24 canvas, drawn as strokes (width and caps set by `Icon`). Our own paths, no icon library (ADR 0020). */
export type IconShape =
  | { kind: "path"; d: string }
  | { kind: "rect"; x: number; y: number; width: number; height: number; rx: number }
  | { kind: "circle"; cx: number; cy: number; r: number };

const path = (d: string): IconShape => ({ kind: "path", d });

export const ICONS = {
  chevron: [path("M9 6l6 6-6 6")],
  // A handset (call a guardian or contact, 048).
  phone: [
    path(
      "M6 4h3l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v3a2 2 0 0 1-2 2A14 14 0 0 1 4 6a2 2 0 0 1 2-2z",
    ),
  ],
  back: [path("M15 6l-6 6 6 6")],
  close: [path("M6 6l12 12M18 6L6 18")],
  add: [path("M12 5v14M5 12h14")],
  check: [path("M5 12.5l4.5 4.5L19 7.5")],
  share: [path("M12 15V4M7.5 8.5L12 4l4.5 4.5M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6")],
  copy: [
    { kind: "rect", x: 9, y: 9, width: 11, height: 11, rx: 2 },
    path("M5 15V6a1 1 0 0 1 1-1h9"),
  ],
  more: [path("M5 12h.01M12 12h.01M19 12h.01")],
  "bell-off": [
    path("M6.3 6.3A6 6 0 0 0 6 8c0 6-2.5 7.5-2.5 7.5h11M18 14.5c.3-1 .5-2.6.5-4.5a6 6 0 0 0-9-5.2"),
    path("M10 19a2 2 0 0 0 4 0M3 3l18 18"),
  ],
  bell: [path("M6 8a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 14 6 8M10 19a2 2 0 0 0 4 0")],
  home: [path("M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z")],
  schedule: [
    { kind: "rect", x: 3, y: 5, width: 18, height: 16, rx: 2 },
    path("M3 10h18M8 3v4M16 3v4"),
  ],
  chat: [path("M4 5h16v11H9l-5 4z")],
  send: [path("M12 19V5M6 11l6-6 6 6")],
  // A payment card (a fee).
  card: [{ kind: "rect", x: 3, y: 6, width: 18, height: 13, rx: 2 }, path("M3 10h18")],
  info: [{ kind: "circle", cx: 12, cy: 12, r: 9 }, path("M12 11v6M12 7.5v.5")],
  // A circle with a slash (cancelled) and a triangle with a bar (changed): status words always carry one.
  cancelled: [{ kind: "circle", cx: 12, cy: 12, r: 8.5 }, path("M6 6l12 12")],
  changed: [path("M12 4l9 16H3z"), path("M12 10v4M12 17h.01")],
  // A ball (a game): a circle with two seams.
  game: [{ kind: "circle", cx: 12, cy: 12, r: 8.5 }, path("M12 3.5v17M3.5 12h17")],
  family: [
    { kind: "circle", cx: 9, cy: 8, r: 3 },
    { kind: "circle", cx: 17, cy: 10, r: 2.5 },
    path("M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M15 20c0-2.2 1-4 3-4s3 1.8 3 4"),
  ],
  // A shield (admin mode), a list with ticks (the season's overview), a shirt (a team) and an arrow down (a chooser).
  admin: [path("M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z")],
  season: [path("M4 6l1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M11 6h9M11 12h9M11 18h9")],
  team: [path("M8 4L3 7l2 4 2-1v10h10V10l2 1 2-4-5-3a4 4 0 0 1-8 0z")],
  // A pencil (rename), two arrows (move), a box (archive) and a bin (delete): a team's settings (040).
  edit: [path("M4 20h4L19 9l-4-4L4 16z")],
  move: [path("M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4")],
  archive: [
    { kind: "rect", x: 3, y: 4, width: 18, height: 5, rx: 1 },
    path("M5 9v11h14V9M10 13h4"),
  ],
  delete: [path("M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13")],
  search: [{ kind: "circle", cx: 11, cy: 11, r: 7 }, path("M20 20l-4-4")],
  down: [path("M6 9l6 6 6-6")],
  eye: [
    path("M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"),
    { kind: "circle", cx: 12, cy: 12, r: 3 },
  ],
  "eye-off": [
    path("M3 3l18 18"),
    path("M10.6 10.6A3 3 0 0 0 12 15a3 3 0 0 0 2.4-4.8"),
    path("M9.9 5.1A11 11 0 0 1 12 5c6.4 0 10 7 10 7a18 18 0 0 1-3.2 3.8"),
    path("M6.1 6.1C3.8 7.8 2 12 2 12s3.6 7 10 7c1.4 0 2.7-.3 3.9-.8"),
  ],
  forward: [path("M5 12h14"), path("M12 5l7 7-7 7")],
  shield: [path("M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"), path("M8.5 12l2.5 2.5 4.5-5")],
  mail: [{ kind: "rect", x: 3, y: 5, width: 18, height: 14, rx: 2 }, path("M3 7l9 6 9-6")],
  manage: [
    { kind: "rect", x: 5, y: 4, width: 14, height: 17, rx: 2 },
    path("M9 4h6v3H9zM9 12h6M9 16h4"),
  ],
} as const satisfies Record<string, readonly IconShape[]>;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];
