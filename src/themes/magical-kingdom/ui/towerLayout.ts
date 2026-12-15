// The lantern tower (DECISIONS.md D238): a castle tower of stone with 30 windows in 6 rows of 5 and a crown on
// top. One window lights for each royal-game turn finished with a right answer, whatever help it took. Wrong
// answers add nothing and never put a window out. No number is ever shown. Pure: no React.

export const TOWER_ROWS = 6;
export const TOWER_COLS = 5;
export const TOWER_WINDOWS = TOWER_ROWS * TOWER_COLS;
/** The setting (on the base learner) that holds how many windows the games room has already shown lit. Never evidence. */
export const TOWER_SEEN_KEY = 'kingdom.tower.seen';
/** A window that lights in a game: a rising glow alongside the success sound. */
export const RISE_MS = 600;
/** The games room lights at most this many windows one by one on arrival; the rest light together first. */
export const ARRIVAL_SINGLE = 5;
/** Between two windows lit one by one in the games room. */
export const ARRIVAL_STEP_MS = 450;
/** The crown's single pulse when a row fills (one pulse: well under 3 Hz). */
export const CROWN_PULSE_MS = 900;
/**
 * The painted tower (assets/themes/magical-kingdom/tower/, provenance.json): the picture's size in pixels, the plain
 * stone panel the 30 windows stand on, the crown, and the window picture's size. Measured from the art; a new
 * painting needs new numbers here and nothing else.
 */
export const TOWER_ART = {
  width: 549,
  height: 1421,
  panel: { x: 148, y: 290, w: 252, h: 730 },
  crown: { x: 157, y: 0, w: 232, h: 150 },
  window: { width: 160, height: 453 },
  /** A slim tower shows the painting down to here (just under the windows): the door and roses are cut off. */
  slimBottom: 1040,
} as const;
/** A tower box shorter than this is slim (a game's corner): the painting is cut below the windows so they read larger. */
export const TOWER_SLIM_BELOW = 240;
/** Width over height of the whole tower. */
export const TOWER_ASPECT = TOWER_ART.width / TOWER_ART.height;

export interface Box { x: number; y: number; w: number; h: number }
export interface TowerGeometry {
  /** Where the whole painting is drawn: as large as fits, centred, standing on the box's floor (slim: its cut line on the floor). */
  art: Box;
  /** The part of the painting shown: all of it, or for a slim tower the part above `slimBottom`. */
  clip: Box;
  /** The painted crown, and the stone panel that carries the windows. */
  crown: Box;
  panel: Box;
  /** Index 0 is the bottom row's left window; windows light left to right, bottom row first. */
  windows: Box[];
}

const round = (v: number) => Math.round(v * 10) / 10;

/** The tower drawn in a box of `width` by `height`. */
export function towerGeometry(width: number, height: number): TowerGeometry {
  const shown = height < TOWER_SLIM_BELOW ? TOWER_ART.slimBottom : TOWER_ART.height;
  const k = Math.min(width / TOWER_ART.width, height / shown);
  const art: Box = { x: round((width - TOWER_ART.width * k) / 2), y: round(height - shown * k), w: round(TOWER_ART.width * k), h: round(TOWER_ART.height * k) };
  const clip: Box = { x: art.x, y: art.y, w: art.w, h: round(shown * k) };
  const on = (b: Box): Box => ({ x: round(art.x + b.x * k), y: round(art.y + b.y * k), w: round(b.w * k), h: round(b.h * k) });
  const panel = on(TOWER_ART.panel);
  const crown = on(TOWER_ART.crown);
  const cellW = panel.w / TOWER_COLS;
  const cellH = panel.h / TOWER_ROWS;
  const shape = TOWER_ART.window.height / TOWER_ART.window.width;
  const winW = Math.min(cellW * 0.72, (cellH * 0.86) / shape);
  const winH = winW * shape;
  const windows: Box[] = [];
  for (let i = 0; i < TOWER_WINDOWS; i++) {
    const row = Math.floor(i / TOWER_COLS);
    const col = i % TOWER_COLS;
    const cx = panel.x + cellW * (col + 0.5);
    const cy = panel.y + panel.h - cellH * (row + 0.5);
    windows.push({ x: round(cx - winW / 2), y: round(cy - winH / 2), w: round(winW), h: round(winH) });
  }
  return { art, clip, crown, panel, windows };
}

/** How many windows a count of right turns lights: the tower stops at the top. */
export const litWindows = (count: number): number => Math.max(0, Math.min(TOWER_WINDOWS, Math.floor(count)));

/** The crown is lit for good once every window is. */
export const crownLit = (count: number): boolean => litWindows(count) >= TOWER_WINDOWS;

/**
 * What the crown does when the count goes from `before` to `after` in a game: a single pulse when a row fills
 * (the last row included), a sparkle for each right answer once the tower is full, else nothing.
 */
export function crownEvent(before: number, after: number): 'none' | 'row' | 'sparkle' {
  if (after <= before) return 'none';
  if (before >= TOWER_WINDOWS) return 'sparkle';
  const rowsBefore = Math.floor(litWindows(before) / TOWER_COLS);
  const rowsAfter = Math.floor(litWindows(after) / TOWER_COLS);
  return rowsAfter > rowsBefore ? 'row' : 'none';
}

/**
 * The games room on arrival: the windows between what it last showed (`seen`) and the count. At most
 * `ARRIVAL_SINGLE` light one by one, the topmost ones; any before them light together first. Under Reduced
 * Motion the screen lights them all at once instead.
 */
export function arrivalPlan(seen: number, count: number): { already: number; together: number[]; oneByOne: number[] } {
  const from = litWindows(Math.min(seen, count));
  const to = litWindows(count);
  const fresh = Array.from({ length: to - from }, (_, i) => from + i);
  const split = Math.max(0, fresh.length - ARRIVAL_SINGLE);
  return { already: from, together: fresh.slice(0, split), oneByOne: fresh.slice(split) };
}

/** A stored `kingdom.tower.seen`, read safely: anything unreadable is 0 (every lit window animates once more). */
export function parseSeen(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}
