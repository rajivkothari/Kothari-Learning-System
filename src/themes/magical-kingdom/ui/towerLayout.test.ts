import { ARRIVAL_SINGLE, TOWER_COLS, TOWER_WINDOWS, arrivalPlan, crownEvent, crownLit, litWindows, parseSeen, towerGeometry, type Box } from './towerLayout';

const inside = (a: Box, b: Box) => a.x >= b.x - 0.05 && a.y >= b.y - 0.05 && a.x + a.w <= b.x + b.w + 0.05 && a.y + a.h <= b.y + b.h + 0.05;
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('the lantern tower layout (D238)', () => {
  // The slim tower at 375 and on wide screens, and the full tower in the games room.
  for (const [w, h] of [[44, 96], [72, 96], [72, 64], [110, 180], [170, 440], [200, 360]] as [number, number][]) {
    it(`${w}x${h}: thirty windows in six rows of five, inside the body, apart, lit bottom row first`, () => {
      const g = towerGeometry(w, h);
      const box = { x: 0, y: 0, w, h };
      for (const r of [g.clip, g.crown, g.panel, ...g.windows]) expect(inside(r, box)).toBe(true);
      for (const r of [g.crown, g.panel]) expect(inside(r, g.clip)).toBe(true);
      // A slim tower (a game's corner) cuts the door off so the windows read larger; a tall one shows it all.
      expect(g.clip.h < g.art.h).toBe(h < 240);
      expect(g.windows).toHaveLength(TOWER_WINDOWS);
      for (const r of g.windows) {
        expect(inside(r, g.panel)).toBe(true);
        expect(r.w).toBeGreaterThan(0);
      }
      g.windows.forEach((a, i) => g.windows.forEach((b, j) => { if (i < j) expect(overlaps(a, b)).toBe(false); }));
      // Left to right along a row; each row above the one before.
      expect(g.windows[1]!.x).toBeGreaterThan(g.windows[0]!.x);
      expect(g.windows[TOWER_COLS]!.y).toBeLessThan(g.windows[0]!.y);
      expect(g.windows[TOWER_WINDOWS - 1]!.y).toBeLessThan(g.windows[TOWER_WINDOWS - TOWER_COLS - 1]!.y);
      // The crown sits above the windows; the tower stands on the box's floor.
      expect(g.crown.y + g.crown.h).toBeLessThanOrEqual(g.panel.y + 0.05);
      expect(g.clip.y + g.clip.h).toBeCloseTo(h, 0);
    });
  }

  it('lights one window a right turn, stops at the top, and never goes below none', () => {
    expect(litWindows(0)).toBe(0);
    expect(litWindows(7)).toBe(7);
    expect(litWindows(30)).toBe(30);
    expect(litWindows(55)).toBe(30);
    expect(litWindows(-2)).toBe(0);
    expect(crownLit(29)).toBe(false);
    expect(crownLit(30)).toBe(true);
    expect(crownLit(31)).toBe(true);
  });

  it('pulses the crown once when a row fills, and sparkles it on each right answer at the top', () => {
    expect(crownEvent(3, 4)).toBe('none');
    expect(crownEvent(4, 5)).toBe('row');
    expect(crownEvent(9, 10)).toBe('row');
    expect(crownEvent(29, 30)).toBe('row');
    expect(crownEvent(30, 31)).toBe('sparkle');
    expect(crownEvent(44, 45)).toBe('sparkle');
    // Nothing for no change (a wrong answer adds nothing).
    expect(crownEvent(12, 12)).toBe('none');
  });

  it('on arrival lights at most five one by one, the topmost ones, and the rest together first', () => {
    expect(arrivalPlan(0, 0)).toEqual({ already: 0, together: [], oneByOne: [] });
    expect(arrivalPlan(4, 4)).toEqual({ already: 4, together: [], oneByOne: [] });
    expect(arrivalPlan(4, 7)).toEqual({ already: 4, together: [], oneByOne: [4, 5, 6] });
    const p = arrivalPlan(2, 12);
    expect(p.already).toBe(2);
    expect(p.oneByOne).toHaveLength(ARRIVAL_SINGLE);
    expect(p.together).toEqual([2, 3, 4, 5, 6]);
    expect(p.oneByOne).toEqual([7, 8, 9, 10, 11]);
    // Never past the top, and a seen count above the real one (a new book) animates nothing.
    expect(arrivalPlan(28, 40).oneByOne).toEqual([28, 29]);
    expect(arrivalPlan(9, 3)).toEqual({ already: 3, together: [], oneByOne: [] });
  });

  it('reads a stored seen count safely', () => {
    expect(parseSeen(undefined)).toBe(0);
    expect(parseSeen('12')).toBe(12);
    expect(parseSeen('banana')).toBe(0);
    expect(parseSeen('-3')).toBe(0);
  });
});
