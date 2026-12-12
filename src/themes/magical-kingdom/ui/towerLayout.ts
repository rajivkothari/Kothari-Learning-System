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
/** Width over height of the whole tower. */
export const TOWER_ASPECT = 0.62;

export interface Box { x: number; y: number; w: number; h: number }
export interface TowerGeometry {
  /** The crown on top, its band of points, and the stone body under it. */
  crown: Box;
  cap: Box;
  /** The battlements along the top of the body. */
  merlons: Box[];
  body: Box;
  door: Box;
  /** Index 0 is the bottom row's left window; windows light left to right, bottom row first. */
  windows: Box[];
}

const round = (v: number) => Math.round(v * 10) / 10;

/** The tower drawn in a box of `width` by `height`, its bottom at the box's bottom. */
export function towerGeometry(width: number, height: number): TowerGeometry {
  const w = Math.min(width, height * TOWER_ASPECT);
  const h = Math.min(height, width / TOWER_ASPECT);
  const ox = (width - w) / 2;
  const oy = height - h;
  const crownH = h * 0.14;
  const capH = h * 0.07;
  const bodyX = ox + w * 0.1;
  const bodyW = w * 0.8;
  const bodyY = oy + crownH + capH;
  const body: Box = { x: round(bodyX), y: round(bodyY), w: round(bodyW), h: round(oy + h - bodyY) };
  const crown: Box = { x: round(ox + w * 0.24), y: round(oy), w: round(w * 0.52), h: round(crownH) };
  const cap: Box = { x: round(ox), y: round(oy + crownH), w: round(w), h: round(capH) };
  const merlonW = w / 7;
  const merlons = [0, 2, 4, 6].map((i) => ({ x: round(ox + i * merlonW), y: round(oy + crownH - capH * 0.6), w: round(merlonW), h: round(capH * 0.6) }));
  const doorH = body.h * 0.15;
  const door: Box = { x: round(bodyX + bodyW * 0.37), y: round(oy + h - doorH), w: round(bodyW * 0.26), h: round(doorH) };
  // The windows fill the body between a stone margin at the top and the door.
  const padX = bodyW * 0.1;
  const top = bodyY + body.h * 0.05;
  const bottom = oy + h - doorH - body.h * 0.05;
  const cellW = (bodyW - 2 * padX) / TOWER_COLS;
  const cellH = (bottom - top) / TOWER_ROWS;
  // Narrow arched windows with stone between them: a castle tower, not a block of flats (D184).
  const winW = cellW * 0.5;
  const winH = Math.min(cellH * 0.72, winW * 1.9);
  const windows: Box[] = [];
  for (let i = 0; i < TOWER_WINDOWS; i++) {
    const row = Math.floor(i / TOWER_COLS);
    const col = i % TOWER_COLS;
    const cx = bodyX + padX + cellW * (col + 0.5);
    const cy = bottom - cellH * (row + 0.5);
    windows.push({ x: round(cx - winW / 2), y: round(cy - winH / 2), w: round(winW), h: round(winH) });
  }
  return { crown, cap, merlons, body, door, windows };
}

/** An arched opening (a window or the door): straight sides, a round top. */
export function archPath(b: Box): string {
  const r = Math.min(b.w / 2, b.h);
  const f = (v: number) => Math.round(v * 100) / 100;
  return `M${f(b.x)} ${f(b.y + b.h)} L${f(b.x)} ${f(b.y + r)} Q${f(b.x)} ${f(b.y)} ${f(b.x + b.w / 2)} ${f(b.y)} Q${f(b.x + b.w)} ${f(b.y)} ${f(b.x + b.w)} ${f(b.y + r)} L${f(b.x + b.w)} ${f(b.y + b.h)} Z`;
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
