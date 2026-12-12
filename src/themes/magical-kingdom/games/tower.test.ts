/// <reference types="node" />
// The lantern tower's count (D238) over the real runtime (node:sqlite) and the shipped kingdom content: one
// window for each royal-game turn finished right, whatever help it took; a retried turn lights one; wrong answers
// light none; the count survives an app restart; `kingdom.tower.seen` is a setting and writes no learning record.
import { createTowerSource } from '../tower';
import { TOWER_SEEN_KEY } from '../ui/towerLayout';
import { readTowerLights } from '../wardrobe';
import { findItem, type PlayId } from './choiceContent';
import { createChoiceFlow, type ChoiceFlow } from './choiceFlow';
import { LEARNER, hearOut, testAudio, testClock, testWorld } from './testing';

async function world() {
  const w = await testWorld();
  const clock = testClock();
  const a = testAudio();
  const open = async (play: PlayId) => {
    const flow = createChoiceFlow({ runtime: w.runtime(), learnerId: LEARNER, play, now: w.now, audio: a.audio, wait: clock.wait, guardMs: 0 });
    await flow.start();
    hearOut({ a, clock });
    return flow;
  };
  const lights = () => readTowerLights(w.db(), LEARNER);
  return { ...w, clock, a, open, lights };
}

const right = (f: ChoiceFlow) => {
  const t = f.view().task!;
  return t.options.find((o) => o.value === String(findItem(t.itemId)!.correct))!.id;
};
const wrong = (f: ChoiceFlow) => f.view().task!.options.find((o) => o.id !== right(f) && !f.view().tried.includes(o.id))!.id;

describe('the lantern tower count', () => {
  it('right answers in two games light two windows; a retried turn lights one; wrong answers light none; it survives a restart', async () => {
    const w = await world();
    try {
      expect(await w.lights()).toBe(0);
      // Treasure Chests: a right answer at once.
      let f = await w.open('sort');
      await f.tap(right(f));
      expect(f.view().stage).toBe('reward');
      expect(await w.lights()).toBe(1);
      // The next turn: two wrong answers light nothing...
      await f.next();
      hearOut(w);
      await f.tap(wrong(f));
      hearOut(w);
      expect(await w.lights()).toBe(1);
      await f.tap(wrong(f));
      hearOut(w);
      expect(await w.lights()).toBe(1);
      // ...and the right one after them lights one window for the turn.
      await f.tap(right(f));
      expect(f.view().stage).toBe('reward');
      expect(await w.lights()).toBe(2);
      f.dispose();
      // Bunny Hop, another game: one more.
      f = await w.open('hop');
      await f.tap(right(f));
      expect(await w.lights()).toBe(3);
      f.dispose();
      expect((await w.rows()).filter(([outcome]) => outcome === 'correct')).toHaveLength(3);
      // The app is killed and reopened: the count is read again from what was committed.
      await w.restart();
      expect(await w.lights()).toBe(3);
    } finally {
      await w.done();
    }
  });

  it('kingdom.tower.seen is a setting on the learner and writes no learning record', async () => {
    const w = await world();
    try {
      const f = await w.open('sort');
      await f.tap(right(f));
      f.dispose();
      const tower = createTowerSource(w.db(), w.runtime(), LEARNER);
      const events = await w.events();
      expect(await tower.seen()).toBe(0);
      await tower.markSeen(await tower.lights());
      expect(await tower.seen()).toBe(1);
      expect((await w.runtime().settings(LEARNER))[TOWER_SEEN_KEY]).toBe('1');
      expect(await w.events()).toBe(events);
      expect(await tower.lights()).toBe(1);
      await w.restart();
      expect(await createTowerSource(w.db(), w.runtime(), LEARNER).seen()).toBe(1);
    } finally {
      await w.done();
    }
  });
});
