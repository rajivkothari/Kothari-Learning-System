/// <reference types="node" />
// The four picture games over the real runtime (node:sqlite) and the shipped kingdom content: only an
// answering tap is an answer (a second tap on a lifted picture, or a chest or claps); lifting a picture,
// hearing again, reminders, the toy, NEXT and PLAY AGAIN record nothing; the hold covers only what must be
// heard and a picture tapped during it lifts silently; how to play is never said; a story is told until
// heard to its end; leaving, an app restart and a lost play save resume the same turn.
import { readRoyalCompletions, royalProgress } from '../wardrobe';
import { CHOICE_GAMES, GUIDED_SORT, clip, findItem, lineText, questTurns, rhymeAskId, wordKey, type ChoiceGameId, type PlayId } from './choiceContent';
import { BEAT_MS, BRAKE_MS, LIFT_MS, MAX_PLAYS, createChoiceFlow, idleChoiceView, type ChoiceFlow } from './choiceFlow';
import { GAME_REMINDERS as MAX_REMINDERS, GAME_REMIND_MS as REMIND_MS, GAP_MS, HELP_GUARD_MS, SPEECH_CAP_MS, STAGE_GUARD_MS, STORY_GAP_MS } from './flow';
import { LEARNER, hearOut, helped, testAudio, testClock, testWorld } from './testing';

/** The how-to line: recorded and kept in the pack, never said (D237). */
const HOW = clip('line.shared.hearThenStar');
/** Each flow's clock, so a test can let a lifted picture's word sound before the tap that answers. */
const clocks = new WeakMap<ChoiceFlow, { advance(ms: number): void }>();

/** `guard`: with the guard after a stage change, as the game runs it. Tests of other things run without it, so they need not wait it out. */
async function world(options: { whenReady?: boolean; recorded?: (key: string) => boolean; guard?: boolean } = {}) {
  const w = await testWorld();
  const clock = testClock();
  const a = testAudio(options);
  const open = async (play: PlayId) => {
    const flow = createChoiceFlow({ runtime: w.runtime(), learnerId: LEARNER, play, now: w.now, audio: a.audio, wait: clock.wait, guardMs: options.guard ? undefined : 0 });
    clocks.set(flow, clock);
    await flow.start();
    return flow;
  };
  return { ...w, clock, a, open };
}
type World = Awaited<ReturnType<typeof world>>;

/** The test knows the answers from the authored items (the flow never reads them). */
const right = (f: ChoiceFlow) => {
  const t = f.view().task!;
  return t.options.find((o) => o.value === String(findItem(t.itemId)!.correct))!.id;
};
const wrong = (f: ChoiceFlow) => f.view().task!.options.filter((o) => o.id !== right(f) && !f.view().tried.includes(o.id)).map((o) => o.id);
/** Answer the way this turn's kind is played: tap to hear, let the word sound, tap again; or just the tap. */
const commit = async (f: ChoiceFlow, id: string) => {
  await f.tap(id);
  if (!f.view().task?.pickUp || f.view().stage !== 'ask' || f.view().held !== id) return;
  clocks.get(f)!.advance(LIFT_MS);
  await f.tap(id);
};
/** Open a game on a turn of its own with the first ask heard. */
const ready = async (w: World, play: PlayId) => {
  const f = await w.open(play);
  hearOut(w);
  return f;
};
/** The short ask of the turn on screen, with every clip recorded (a rhyme's is its whole recorded sentence). */
const short = (f: ChoiceFlow) => {
  const t = f.view().task!;
  return t.kind === 'story' ? [clip(t.question!)] : t.kind === 'rhyme' ? [clip(rhymeAskId(t.word!))] : [wordKey(t.word!), clip(`line.${t.kind}.ask`)];
};

describe('the four picture games', () => {
  it.each<[ChoiceGameId, number, string]>([['rhyme', 4, 'rhyme-turn'], ['sort', 6, 'sort-turn'], ['hop', 4, 'hop-turn'], ['story', 3, 'story-turn']])('a whole game of %s is %i attempts (independent, but for the first two rhymes, which show the words), never the same item twice; nothing else records', async (play, turns, activity) => {
    const w = await world();
    try {
      expect(idleChoiceView(play)).toMatchObject({ play, stage: 'loading', turns, path: Array.from({ length: turns }, () => play), quest: null, task: null, listening: false });
      const f = await w.open(play);
      const items: string[] = [];
      for (let turn = 1; turn <= turns; turn++) {
        const t = f.view().task!;
        items.push(t.itemId);
        expect(f.view()).toMatchObject({ play, stage: 'ask', turn, turns, quest: null, listening: true, task: { kind: play, pickUp: play === 'rhyme' || play === 'story' } });
        expect(f.view().path).toEqual(Array.from({ length: turns }, () => play));
        expect(t.options).toHaveLength(3);
        expect(questTurns(CHOICE_GAMES.games[play].mission)[turn - 1]!.items.map((i) => i.id)).toContain(t.itemId);
        hearOut(w);
        // The ear and a lifted picture are never answers.
        f.hear();
        hearOut(w);
        if (t.pickUp) {
          await f.tap(wrong(f)[0]!);
          await f.tap(right(f));
          expect(f.view().held).toBe(right(f));
          w.clock.advance(LIFT_MS);
        }
        expect(await w.attempts()).toHaveLength(turn - 1);
        const pick = right(f);
        await commit(f, pick);
        expect(f.view()).toMatchObject({ stage: 'reward', turn, answer: { kind: play, itemId: t.itemId, optionId: pick }, held: null, plays: 0, listening: false });
        // The turn stays on screen through the celebration.
        expect(f.view().task!.itemId).toBe(t.itemId);
        const events = await w.events();
        f.toy();
        f.hear();
        expect(await w.events()).toBe(events);
        await f.next();
      }
      expect(f.view()).toMatchObject({ stage: 'done', task: null, answer: null, line: 'line.shared.done' });
      expect(w.a.last()).toEqual([clip('line.shared.done')]);
      expect(new Set(items).size).toBe(turns);
      // The first two rhyme turns print the words as help (D234): visual support, never independent.
      expect(await w.rows()).toEqual(Array.from({ length: turns }, (_, i) => ['correct', 0, play === 'rhyme' && i < 2 ? 'visualSupport' : 'independent']));
      expect((await w.attempts()).map((x) => x.activityId)).toEqual(Array.from({ length: turns }, (_, i) => `${activity}-${i + 1}`));
      // A finished game counts toward the garden's royal gifts; PLAY AGAIN is a new game, not an answer.
      expect(royalProgress(await readRoyalCompletions(w.db(), LEARNER)).garden).toBe(1);
      await f.again();
      expect(f.view()).toMatchObject({ stage: 'ask', turn: 1, listening: true });
      expect(await w.attempts()).toHaveLength(turns);
      f.dispose();
    } finally {
      await w.done();
    }
  });

  it('rhymes: a first tap lifts a picture, says its word and records nothing; a second tap on the lifted picture answers; a miss greys it and says only the word, held', async () => {
    const w = await world();
    try {
      const f = await ready(w, 'rhyme');
      const t = f.view().task!;
      expect(f.view().line).toBe('ask.rhyme');
      // Print after sound: the printed ask never names the word.
      expect(lineText(f.view().line)).not.toContain(t.word!);
      const [miss, other] = wrong(f) as [string, string];
      const value = (id: string) => t.options.find((o) => o.id === id)!.value;
      await f.tap(miss);
      // The first lift of the visit carries the cue (ring and arrow).
      expect(f.view()).toMatchObject({ held: miss, cue: miss, stage: 'ask', listening: false });
      expect(w.a.last()).toEqual([wordKey(value(miss))]);
      // Lifting another just swaps it, and the cue stays with the first lift only.
      await f.tap(other);
      expect(f.view()).toMatchObject({ held: other, cue: null });
      await f.tap(miss);
      w.clock.advance(LIFT_MS);
      expect(await w.events()).toBe(0);
      // The second tap on the lifted picture answers.
      await f.tap(miss);
      expect(f.view()).toMatchObject({ stage: 'ask', tried: [miss], held: null, miss: 1, line: 'line.shared.retry', listening: true });
      // Only the word again, held (D236): the spoken retry line is dropped, the printed one stays.
      expect(w.a.last()).toEqual(['effect:retry', wordKey(t.word!)]);
      // A picture tapped while the word is said lifts silently: nothing is cut, nothing recorded.
      await f.tap(right(f));
      expect(f.view()).toMatchObject({ held: right(f), stage: 'ask', listening: true });
      expect(w.a.last()).toEqual(['effect:retry', wordKey(t.word!)]);
      w.a.finish();
      // The hold ended: its word now.
      expect(w.a.last()).toEqual([wordKey(value(right(f)))]);
      // A greyed picture cannot be lifted again.
      await f.tap(miss);
      expect(f.view().held).toBe(right(f));
      expect(f.view().task!.itemId).toBe(t.itemId);
      const pick = right(f);
      w.clock.advance(LIFT_MS);
      await f.tap(pick);
      expect(f.view()).toMatchObject({ stage: 'reward', line: 'line.rhyme.right', answer: { value: value(pick) } });
      expect(w.a.last()).toEqual(['effect:success', wordKey(t.word!), wordKey(value(pick)), clip('line.rhyme.right'), clip('line.rhyme.play')]);
      // The pair is printed now, never before.
      expect(f.view().answer!.print.map((p) => p.word)).toEqual([t.word, value(pick)]);
      // The ear in the celebration says the line that is printed, then what the toy does.
      f.hear();
      expect(lineText(f.view().line)).toBe('They rhyme!');
      expect(w.a.last()).toEqual([clip('line.rhyme.right'), clip('line.rhyme.play')]);
      // A first rhyme turn shows the words (D234): the right answer after a miss is recorded with that help.
      expect(await w.rows()).toEqual([['correct', 1, 'visualSupport']]);
      f.dispose();
    } finally {
      await w.done();
    }
  });

  it('chests and claps: the tap answers; the hold ends after the word, and a tap during the instruction answers and cuts it; a right chest says its sound', async () => {
    const w = await world();
    try {
      const f = await w.open('sort');
      const t = f.view().task!;
      // The word holds; the instruction is a tail after it.
      expect(w.a.last()).toEqual([wordKey(t.word!)]);
      expect(f.view().listening).toBe(true);
      expect(t.options.map((o) => o.value)).toEqual([...t.options.map((o) => o.value)].sort());
      expect(CHOICE_GAMES.sets.map((s) => s.join())).toContain(t.options.map((o) => o.value).join());
      hearOut(w);
      const miss = wrong(f)[0]!;
      await f.tap(miss);
      expect(f.view()).toMatchObject({ stage: 'ask', tried: [miss], held: null, listening: true });
      expect(w.a.last()).toEqual(['effect:retry', wordKey(t.word!)]);
      w.a.finish();
      await f.tap(right(f));
      const letter = t.word![0]!;
      expect(w.a.last()).toEqual(['effect:success', `slot:sound:${letter}`, wordKey(t.word!), clip('line.sort.right'), clip('line.sort.play')]);
      expect(f.view().answer).toMatchObject({ value: letter, print: [{ word: t.word, gold: [0, 1] }] });
      f.dispose();
      const g = await w.open('hop');
      const h = g.view().task!;
      expect(w.a.last()).toEqual([wordKey(h.word!)]);
      expect(g.view().listening).toBe(true);
      expect(h.options.map((o) => o.value)).toEqual(['1', '2', '3']);
      // Held through the word: a tap does nothing.
      await g.tap(right(g));
      expect(g.view().stage).toBe('ask');
      // The word ends: the hold ends, and "How many claps?" follows as a tail.
      w.a.finish();
      expect(g.view().listening).toBe(false);
      w.clock.advance(GAP_MS);
      expect(w.a.last()).toEqual([clip('line.hop.ask')]);
      expect(w.a.speaking()).toBe(true);
      // A tap during the tail answers, and the celebration cuts it.
      await g.tap(right(g));
      const beats = CHOICE_GAMES.beats[h.word!]!;
      expect(w.a.last()).toEqual(['effect:success', clip(`line.hop.right${beats}`), clip('line.hop.play')]);
      expect(g.view()).toMatchObject({ line: `line.hop.right${beats}`, answer: { beats, print: [{ word: h.word, gold: null }] } });
      expect(await w.rows()).toEqual([['correct', 1, 'retry'], ['correct', 0, 'independent']]);
      g.dispose();
    } finally {
      await w.done();
    }
  });

  it('a tap during the ask lifts a picture silently and its word plays when the ask ends; a 150 ms double tap does not answer before the word; how to play is never said', async () => {
    const w = await world();
    try {
      const f = await w.open('rhyme');
      const ask = short(f);
      const value = (id: string) => f.view().task!.options.find((o) => o.id === id)!.value;
      // The ask holds (the whole recorded sentence ends on the word). The ear during it starts it again, still held.
      expect(w.a.last()).toEqual(ask);
      expect(f.view().listening).toBe(true);
      f.hear();
      expect(w.a.last()).toEqual(ask);
      // A tap during the hold lifts the picture with nothing said and nothing cut; a second tap during it is not an answer.
      const pick = right(f);
      await f.tap(pick);
      await f.tap(pick);
      w.clock.advance(150);
      await f.tap(pick);
      expect(f.view()).toMatchObject({ held: pick, cue: pick, listening: true, stage: 'ask' });
      expect(w.a.last()).toEqual(ask);
      expect(w.a.speaking()).toBe(true);
      // The ask ends: the word plays at once. A 150 ms double tap does not answer before the word has sounded.
      w.a.finish();
      expect(w.a.last()).toEqual([wordKey(value(pick))]);
      expect(f.view().listening).toBe(false);
      w.clock.advance(150);
      await f.tap(pick);
      expect(f.view().stage).toBe('ask');
      expect(await w.events()).toBe(0);
      // Once the word has been sounding LIFT_MS, the second tap answers.
      w.clock.advance(LIFT_MS - 150);
      await f.tap(pick);
      expect(f.view().stage).toBe('reward');
      expect(await w.rows()).toEqual([['correct', 0, 'visualSupport']]);
      f.dispose();
      // Nothing after an ask, nothing for the idle nudge, nothing on any kind of turn: how to play is never said.
      for (const play of ['rhyme', 'story', 'sort', 'hop'] as const) {
        const k = await w.open(play);
        // The rhyme game comes back to the celebration left above: on to its next turn.
        if (k.view().stage === 'reward') await k.next();
        const from = w.a.said.length - 1;
        hearOut(w);
        w.clock.advance(REMIND_MS);
        hearOut(w);
        w.clock.advance(REMIND_MS * 3);
        expect(k.view().nudge).toBe(true);
        expect(w.a.said.slice(from).flat()).not.toContain(HOW);
        k.dispose();
      }
    } finally {
      await w.done();
    }
  });

  it('Story Corner: the hold covers the story and its question and ends with the question; a page lights as each sentence begins; a story heard to its end is not told again', async () => {
    const w = await world();
    try {
      const f = await w.open('story');
      const t = f.view().task!;
      const [one, two, three] = t.sentences.map(clip) as [string, string, string];
      const question = clip(t.question!);
      expect(t.sentences).toEqual([1, 2, 3].map((n) => `story.${t.story}.${n}`));
      // The first telling begins with the story itself: no "Listen to the story." in front of it.
      expect(w.a.said).toEqual([[one]]);
      expect(f.view()).toMatchObject({ listening: true, page: 1 });
      // The cover shows who the story is about, never an answer, and the line printed is the question.
      expect(t.pictures).toEqual(CHOICE_GAMES.stories[t.story!]!.cover);
      for (const o of t.options) expect(t.pictures).not.toContain(o.value);
      expect(f.view().line).toBe(t.question);
      // A tap on a picture during the telling lifts it silently; Help is held. The telling is not cut, nothing is recorded.
      const early = right(f);
      await f.tap(early);
      await f.help();
      expect(w.a.said).toHaveLength(1);
      expect(f.view()).toMatchObject({ listening: true, held: early, help: [] });
      // Sentences are 300 ms apart (D236), held through the gaps; each lights its page as it begins.
      w.a.finish();
      expect(f.view()).toMatchObject({ listening: true, page: 1 });
      w.clock.advance(STORY_GAP_MS - 1);
      expect(w.a.said).toHaveLength(1);
      w.clock.advance(1);
      expect(w.a.last()).toEqual([two]);
      expect(f.view()).toMatchObject({ listening: true, page: 2 });
      w.a.finish();
      w.clock.advance(STORY_GAP_MS);
      expect(w.a.last()).toEqual([three]);
      expect(f.view().page).toBe(3);
      // The ear during the telling tells it again from the start, announced, and still held.
      f.hear();
      expect(w.a.last()).toEqual([clip('line.story.intro')]);
      expect(f.view()).toMatchObject({ listening: true, page: 0 });
      w.a.finish();
      w.clock.advance(STORY_GAP_MS);
      expect(w.a.last()).toEqual([one]);
      expect(f.view().page).toBe(1);
      // Cut from outside: not heard, so the ear tells it again.
      w.a.cut();
      const from = w.a.said.length;
      f.hear();
      for (let part = 0; part < 4; part++) {
        w.a.finish();
        w.clock.advance(STORY_GAP_MS);
      }
      expect(w.a.said.slice(from)).toEqual([[clip('line.story.intro')], [one], [two], [three], [question]]);
      // The question ends: everything is live at once, and the picture lifted during the telling says its word. No how-to.
      w.a.finish();
      expect(f.view()).toMatchObject({ listening: false, page: 3, held: early });
      expect(w.a.last()).toEqual([wordKey(t.options.find((o) => o.id === early)!.value)]);
      w.a.finish();
      w.clock.advance(STORY_GAP_MS);
      expect(w.a.said.flat()).not.toContain(HOW);
      expect(await w.events()).toBe(0);
      // Heard to its end: the ear asks only the question now.
      f.hear();
      expect(w.a.last()).toEqual([question]);
      expect(w.a.gaps.at(-1)).toBe(400);
      hearOut(w);
      expect(w.a.last()).toEqual([question]);
      // A miss says only the question again, held: not the whole story.
      const miss = wrong(f)[0]!;
      await commit(f, miss);
      expect(w.a.last()).toEqual(['effect:retry', question]);
      expect(f.view().listening).toBe(true);
      w.a.finish();
      const pick = right(f);
      const word = t.options.find((o) => o.id === pick)!.value;
      await commit(f, pick);
      expect(w.a.last()).toEqual(['effect:success', clip('line.shared.yes'), wordKey(word), clip('line.story.play')]);
      expect(f.view().answer!.print).toEqual([{ word, gold: null }]);
      expect(f.view().page).toBe(3);
      // The next question: its story is told unless it is the one just heard.
      await f.next();
      const u = f.view().task!;
      expect(w.a.last()).toEqual(u.story === t.story ? [clip(u.question!)] : [clip(u.sentences[0]!)]);
      expect(f.view().page).toBe(u.story === t.story ? 3 : 1);
      f.dispose();
    } finally {
      await w.done();
    }
  });

  it('a telling is a picture book: each sentence shows its own picture while it is told, never a choice, and the cover comes back for the question', async () => {
    const w = await world();
    try {
      const f = await w.open('story');
      const t = f.view().task!;
      // The pictures come from the content: one set a sentence, the story's characters and one prop.
      expect(t.scenes).toEqual(CHOICE_GAMES.stories[t.story!]!.scenes);
      expect(t.scenes).toHaveLength(t.sentences.length);
      for (const scene of t.scenes) {
        expect(scene.some((p) => t.pictures.includes(p))).toBe(true);
        // The answer is heard, never seen: no picture of the telling is a choice of this question.
        for (const o of t.options) expect(scene).not.toContain(o.value);
      }
      for (let n = 1; n <= 3; n++) {
        expect(f.view()).toMatchObject({ scene: n, page: n, listening: true });
        w.a.finish();
        // The picture stays through the gap, until the next sentence brings its own.
        expect(f.view().scene).toBe(n);
        w.clock.advance(STORY_GAP_MS);
      }
      // The question: the cover again, every page lit, still held until it ends.
      expect(w.a.last()).toEqual([clip(t.question!)]);
      expect(f.view()).toMatchObject({ scene: 0, page: 3, listening: true });
      w.a.finish();
      expect(f.view()).toMatchObject({ scene: 0, listening: false });
      // A sentence cut from outside leaves no picture of it behind; neither does a newer say.
      hearOut(w);
      f.retell();
      w.a.finish();
      w.clock.advance(STORY_GAP_MS);
      expect(f.view().scene).toBe(1);
      w.a.cut();
      expect(f.view()).toMatchObject({ scene: 0, listening: false });
      f.retell();
      w.a.finish();
      w.clock.advance(STORY_GAP_MS);
      expect(f.view().scene).toBe(1);
      f.hear();
      expect(f.view().scene).toBe(0);
      f.dispose();
    } finally {
      await w.done();
    }
  });

  it('the book tells the whole story again, pictures and all, then the question: it records nothing and holds the choices only while it tells; the ear still says the question', async () => {
    const w = await world();
    try {
      const f = await ready(w, 'story');
      const t = f.view().task!;
      const question = clip(t.question!);
      const telling = [[clip('line.story.intro')], ...t.sentences.map((x) => [clip(x)]), [question]];
      // Heard to its end: the ear asks only the question.
      f.hear();
      expect(w.a.last()).toEqual([question]);
      hearOut(w);
      // The book: the whole story, announced, held while it is told.
      const from = w.a.said.length;
      f.retell();
      expect(w.a.last()).toEqual([clip('line.story.intro')]);
      expect(f.view()).toMatchObject({ listening: true, page: 0, scene: 0 });
      // Held: a picture lifts silently, nothing is answered or helped, and a second tap on the book does not start it over.
      const pick = right(f);
      await f.tap(pick);
      await f.tap(pick);
      await f.help();
      f.retell();
      expect(w.a.said).toHaveLength(from + 1);
      expect(f.view()).toMatchObject({ held: pick, help: [], stage: 'ask' });
      w.a.finish();
      w.clock.advance(STORY_GAP_MS);
      for (let n = 1; n <= 3; n++) {
        expect(f.view()).toMatchObject({ scene: n, page: n, listening: true });
        w.a.finish();
        w.clock.advance(STORY_GAP_MS);
      }
      expect(f.view()).toMatchObject({ scene: 0, listening: true });
      w.a.finish();
      // Told: everything is live again at once; the picture lifted during it says its word, and nothing else follows.
      expect(w.a.said.slice(from)).toEqual([...telling, [wordKey(t.options.find((o) => o.id === pick)!.value)]]);
      expect(f.view().listening).toBe(false);
      w.a.finish();
      w.clock.advance(STORY_GAP_MS * 2);
      expect(w.a.said).toHaveLength(from + telling.length + 1);
      // Decorative: no learning record, and the answer after it is as independent as before.
      expect(await w.events()).toBe(0);
      await commit(f, right(f));
      expect(await w.rows()).toEqual([['correct', 0, 'independent']]);
      // Not a book any more once the question is answered, and never on another kind of turn.
      const said = w.a.said.length;
      f.retell();
      expect(w.a.said).toHaveLength(said);
      f.dispose();
      const g = await ready(w, 'rhyme');
      const before = w.a.said.length;
      g.retell();
      expect(w.a.said).toHaveLength(before);
      g.dispose();
    } finally {
      await w.done();
    }
  });

  it('a story heard earlier in this game is not told again when it comes round: only its question holds, and the book offers the story; a new game tells afresh', async () => {
    const w = await world();
    try {
      const f = await w.open('story');
      let sawEarlier = false;
      let sawFresh = false;
      for (let game = 0; game < 24 && !(sawEarlier && game > 1); game++) {
        const told: string[] = [];
        for (let turn = 1; turn <= 3; turn++) {
          const t = f.view().task!;
          const known = told.includes(t.story!);
          // Told two turns ago with another story between: the case the last-story-only rule retold.
          if (known && told.at(-1) !== t.story) sawEarlier = true;
          if (game > 0 && turn === 1) sawFresh = true;
          expect(w.a.last()).toEqual(known ? [clip(t.question!)] : [clip(t.sentences[0]!)]);
          expect(f.view()).toMatchObject({ listening: true, offered: known, page: known ? 3 : 1, scene: known ? 0 : 1 });
          hearOut(w);
          expect(f.view().listening).toBe(false);
          if (known) {
            // The book is on offer, and takes the offer away once touched.
            f.retell();
            expect(w.a.last()).toEqual([clip('line.story.intro')]);
            expect(f.view().offered).toBe(false);
            hearOut(w);
          } else told.push(t.story!);
          await commit(f, right(f));
          await f.next();
        }
        expect(f.view().stage).toBe('done');
        await f.again();
      }
      expect([sawEarlier, sawFresh]).toEqual([true, true]);
      f.dispose();
    } finally {
      await w.done();
    }
  });

  it('the masher brake: two misses each within 1.5 s of the hold ending put the rest of the turn on the full hold; slow misses do not; the next turn starts light', async () => {
    const w = await world();
    try {
      const f = await w.open('sort');
      const t = f.view().task!;
      const ask = [wordKey(t.word!), clip('line.sort.ask')];
      const [one, two] = wrong(f) as [string, string];
      // The word ends; she taps at once, twice.
      w.a.finish();
      await f.tap(one);
      expect(f.view()).toMatchObject({ braked: false, listening: true });
      expect(w.a.last()).toEqual(['effect:retry', wordKey(t.word!)]);
      w.a.finish();
      w.clock.advance(BRAKE_MS - 1);
      await f.tap(two);
      // Braked: the whole ask holds, the choices with it.
      expect(f.view()).toMatchObject({ braked: true, listening: true, tried: [one, two] });
      expect(w.a.last()).toEqual(['effect:retry', ...ask]);
      await f.tap(right(f));
      expect(f.view().stage).toBe('ask');
      w.a.finish();
      // The ear now holds the instruction too, for the rest of this turn.
      f.hear();
      w.a.finish();
      expect(f.view().listening).toBe(false);
      await f.tap(right(f));
      // The misses are real and recorded as retries; nothing was made easier.
      expect(await w.rows()).toEqual([['correct', 2, 'retry']]);
      await f.next();
      expect(f.view()).toMatchObject({ braked: false, listening: true });
      expect(w.a.last()).toEqual([wordKey(f.view().task!.word!)]);
      f.dispose();

      // Slow misses (after BRAKE_MS) never brake.
      const g = await w.open('hop');
      const [a, b] = wrong(g) as [string, string];
      hearOut(w);
      w.clock.advance(BRAKE_MS);
      await g.tap(a);
      hearOut(w);
      w.clock.advance(BRAKE_MS);
      await g.tap(b);
      expect(g.view()).toMatchObject({ braked: false, tried: [a, b] });
      g.dispose();

      // A braked picture turn: during the hold nothing lifts, and the choices are held.
      const h = await ready(w, 'rhyme');
      const [x, y] = wrong(h) as [string, string];
      await commit(h, x);
      w.a.finish();
      w.clock.advance(STORY_GAP_MS);
      await commit(h, y);
      expect(h.view()).toMatchObject({ braked: true, listening: true });
      await h.tap(right(h));
      expect(h.view().held).toBeNull();
      h.dispose();
    } finally {
      await w.done();
    }
  });

  it('help climbs clue, guided, then SHOW ME after two misses; after it only the shown choice can be picked up', async () => {
    const w = await world();
    try {
      // Rhymes, a first turn: the words are printed as help from the start (D234). Help never steps down,
      // so its first press pairs the words, and SHOW ME comes after two misses.
      const f = await ready(w, 'rhyme');
      const t = f.view().task!;
      const word = wordKey(t.word!);
      const choices = t.options.map((o) => wordKey(o.value));
      expect(f.view()).toMatchObject({ help: ['printedWords'], words: true });
      await f.help();
      expect(f.view()).toMatchObject({ help: ['printedWords', 'guidedSteps'], line: 'line.rhyme.guided', nextHelp: null, listening: false });
      expect(w.a.gaps.at(-1)).toBe(450);
      expect(w.a.last()).toEqual([clip('line.rhyme.guided'), ...choices.flatMap((c) => [word, c])]);
      helped(w);
      for (const id of wrong(f)) {
        await commit(f, id);
        w.a.finish();
      }
      expect(f.view().nextHelp).toEqual({ kind: 'showAnswer', demonstrated: true });
      await f.help();
      expect(f.view()).toMatchObject({ shown: right(f), line: 'line.shared.shown' });
      expect(w.a.last()).toEqual([clip('line.shared.shown')]);
      await commit(f, right(f));
      expect(await w.rows()).toEqual([['correct', 2, 'demonstrated']]);
      f.dispose();

      // Chests: the first sound, then the first letter shown beside the picture and said.
      const g = await ready(w, 'sort');
      const s = g.view().task!;
      await g.help();
      expect(w.a.last()).toEqual([clip('line.sort.clue'), wordKey(s.word!), wordKey(s.word!)]);
      expect(g.view().hint).toBeNull();
      helped(w);
      await g.help();
      expect(g.view()).toMatchObject({ hint: s.word![0], line: 'guided.sort' });
      expect(w.a.last()).toEqual([GUIDED_SORT, `slot:sound:${s.word![0]}`, wordKey(s.word!)]);
      helped(w);
      // SHOW ME: the other chest left cannot be chosen.
      await g.tap(wrong(g)[0]!);
      w.a.finish();
      const last = wrong(g)[0]!;
      await g.tap(last);
      w.a.finish();
      await g.help();
      expect(g.view().shown).toBe(right(g));
      await g.tap(g.view().tried[0]!);
      expect(g.view().tried).toHaveLength(2);
      await g.tap(right(g));
      expect((await w.rows()).at(-1)).toEqual(['correct', 2, 'demonstrated']);
      g.dispose();

      // Stories: the part that holds the answer, then that part and the question.
      const h = await ready(w, 'story');
      const q = h.view().task!;
      const part = clip(q.sentences[q.clue! - 1]!);
      await h.help();
      expect(h.view().line).toBe('line.story.clue');
      expect(w.a.last()).toEqual([clip('line.story.clue'), part]);
      helped(w);
      await h.help();
      // Print and sound agree: "Listen to this part again." is said before the part and the question.
      expect(w.a.last()).toEqual([clip('line.story.clue'), part, clip(q.question!)]);
      // The printed line never shows the sentence that holds the answer.
      expect(h.view().line).toBe('line.story.clue');
      helped(w);
      // After SHOW ME a picture that is not the shown one cannot be picked up.
      await commit(h, wrong(h)[0]!);
      w.a.finish();
      await commit(h, wrong(h)[0]!);
      w.a.finish();
      await h.help();
      await h.tap(h.view().tried[0]!);
      expect(h.view().held).toBeNull();
      await commit(h, right(h));
      expect((await w.rows()).at(-1)).toEqual(['correct', 2, 'demonstrated']);
      h.dispose();
    } finally {
      await w.done();
    }
  });

  it('one press of Help is one rung: Help is held while the rung is being said, and for a short guard when nothing can sound', async () => {
    const w = await world();
    try {
      const f = await ready(w, 'sort');
      await f.help();
      expect(f.view()).toMatchObject({ help: ['highlightGiven'], helping: true, listening: false });
      const said = w.a.said.length;
      // A double tap, 120 ms and 250 ms after the first: the clue is not cut and no second rung is spent.
      w.clock.advance(120);
      await f.help();
      w.clock.advance(130);
      await f.help();
      expect(f.view()).toMatchObject({ help: ['highlightGiven'], hint: null, helping: true });
      expect(w.a.said).toHaveLength(said);
      expect(w.a.speaking()).toBe(true);
      // The guard running out does not release Help while the clue is still being said.
      w.clock.advance(HELP_GUARD_MS * 3);
      await f.help();
      expect(f.view()).toMatchObject({ help: ['highlightGiven'], helping: true });
      // The clue ends: Help is live again. The record shows the one rung the child asked for.
      w.a.finish();
      expect(f.view().helping).toBe(false);
      await f.tap(right(f));
      expect(await w.rows()).toEqual([['correct', 0, 'clue']]);
      await f.next();
      w.a.finish();

      // Sound that cannot play (off, or nothing recorded) never locks Help: it is held for the guard only.
      w.a.silence(true);
      await f.help();
      expect(w.a.speaking()).toBe(false);
      expect(f.view()).toMatchObject({ help: ['highlightGiven'], helping: true });
      w.clock.advance(HELP_GUARD_MS - 1);
      await f.help();
      expect(f.view().help).toEqual(['highlightGiven']);
      w.clock.advance(1);
      expect(f.view().helping).toBe(false);
      await f.help();
      expect(f.view()).toMatchObject({ help: ['highlightGiven', 'guidedSteps'], helping: true });
      w.a.silence(false);
      f.dispose();
      expect(w.clock.pending()).toBe(0);

      // A rung cut short by picking a picture up releases Help once the guard has run; a lost end report holds it to the cap at most.
      const g = await ready(w, 'story');
      await g.help();
      w.clock.advance(300);
      await g.tap(wrong(g)[0]!);
      expect(g.view().helping).toBe(true);
      w.clock.advance(HELP_GUARD_MS - 300);
      expect(g.view().helping).toBe(false);
      await g.help();
      expect(g.view()).toMatchObject({ help: ['highlightGiven', 'guidedSteps'], helping: true });
      w.a.lose();
      w.clock.advance(SPEECH_CAP_MS);
      expect(g.view().helping).toBe(false);
      g.dispose();
    } finally {
      await w.done();
    }
  });

  it('Next appears under her finger: the answering tap of a double tap does not skip the celebration; the end does not take the second tap of the last Next', async () => {
    const w = await world({ guard: true });
    try {
      const f = await ready(w, 'rhyme');
      const first = f.view().task!.itemId;
      await f.tap(right(f));
      w.a.finish();
      w.clock.advance(LIFT_MS);
      await f.tap(right(f));
      expect(f.view()).toMatchObject({ stage: 'reward', plays: 0, settling: true });
      const said = w.a.said.length;
      // The second tap of the double tap lands on Next, 120 ms and 250 ms later: the pair is still being said.
      w.clock.advance(120);
      await f.next();
      w.clock.advance(130);
      await f.next();
      expect(f.view()).toMatchObject({ stage: 'reward', turn: 1, task: { itemId: first } });
      expect(w.a.said).toHaveLength(said);
      expect(w.a.speaking()).toBe(true);
      // The toy is not Next: it plays at once.
      f.toy();
      expect(f.view().plays).toBe(1);
      w.clock.advance(STAGE_GUARD_MS - 250);
      expect(f.view().settling).toBe(false);
      await f.next();
      expect(f.view()).toMatchObject({ stage: 'ask', turn: 2, settling: true });
      // Help does not take a press at the start of an item either, whatever the voice is doing.
      w.a.cut();
      await f.help();
      // Only the words the turn gives itself (D234): no press was taken.
      expect(f.view().help).toEqual(['printedWords']);
      for (let turn = 2; turn <= 4; turn++) {
        w.clock.advance(STAGE_GUARD_MS);
        hearOut(w);
        await commit(f, right(f));
        w.clock.advance(STAGE_GUARD_MS);
        await f.next();
      }
      expect(f.view()).toMatchObject({ stage: 'done', settling: true });
      await f.again();
      expect(f.view().stage).toBe('done');
      w.clock.advance(STAGE_GUARD_MS);
      await f.again();
      expect(f.view()).toMatchObject({ stage: 'ask', turn: 1 });
      expect(await w.rows()).toEqual(Array.from({ length: 4 }, (_, i) => ['correct', 0, i < 2 ? 'visualSupport' : 'independent']));
      f.dispose();
      expect(w.clock.pending()).toBe(0);
    } finally {
      await w.done();
    }
  });

  it('an app restart on the end screen comes back to the end screen, not to a new game; leaving it, the card starts a new game', async () => {
    const w = await world();
    try {
      const play = async () => {
        const g = await w.open('hop');
        while (g.view().stage === 'ask') {
          hearOut(w);
          await g.tap(right(g));
          await g.next();
        }
        expect(g.view().stage).toBe('done');
        return g;
      };
      let f = await play();
      // The app is killed there (a reload in the browser): nothing says the child left.
      await f.flush();
      f.dispose();
      await w.restart();
      const events = await w.events();
      f = await w.open('hop');
      expect(f.view()).toMatchObject({ stage: 'done', turn: 4, turns: 4, task: null, line: 'line.shared.done', quest: null });
      expect(w.a.last()).toEqual([clip('line.shared.done')]);
      // No new game was started behind it, and nothing was recorded.
      expect(await w.runtime().findActiveMission(LEARNER, CHOICE_GAMES.games.hop.mission)).toBeNull();
      expect(await w.events()).toBe(events);
      // Play again from there is a new game.
      await f.again();
      expect(f.view()).toMatchObject({ stage: 'ask', turn: 1 });
      f.dispose();
      // Finished again, and this time she leaves for the games room: the card starts a new game.
      f = await play();
      await f.leave();
      f.dispose();
      await w.restart();
      f = await w.open('hop');
      expect(f.view()).toMatchObject({ stage: 'ask', turn: 1 });
      f.dispose();
    } finally {
      await w.done();
    }
  });

  it('Bunny Hop: guided help counts the hops out with a tick each, and the toy hops the word’s beats', async () => {
    const w = await world();
    try {
      const f = await ready(w, 'hop');
      const t = f.view().task!;
      const beats = CHOICE_GAMES.beats[t.word!]!;
      await f.help();
      expect(w.a.last()).toEqual([clip('line.hop.clue'), wordKey(t.word!)]);
      helped(w);
      await f.help();
      expect(f.view()).toMatchObject({ line: 'line.hop.guided', beat: 0 });
      expect(w.a.last()).toEqual([clip('line.hop.guided'), wordKey(t.word!)]);
      // The hops start when the line has been said.
      w.clock.advance(BEAT_MS * 5);
      expect(f.view().beat).toBe(0);
      const ticks = w.a.effects.length;
      w.a.finish();
      for (let n = 1; n <= beats; n++) {
        expect(f.view().beat).toBe(n);
        expect(w.a.effects.slice(ticks)).toEqual(Array.from({ length: n }, () => 'place'));
        w.clock.advance(BEAT_MS);
      }
      expect(f.view().beat).toBe(beats);
      expect(await w.events()).toBe(0);
      await f.tap(right(f));
      expect(f.view()).toMatchObject({ stage: 'reward', beat: 0, plays: 0, pulse: 0 });
      expect((await w.rows()).at(-1)).toEqual(['correct', 0, 'guided']);
      // The toy: three plays at most, each hopping the beats again.
      w.a.finish();
      for (let play = 1; play <= MAX_PLAYS + 2; play++) {
        f.toy();
        expect(f.view()).toMatchObject({ plays: Math.min(play, MAX_PLAYS), pulse: Math.min(play, MAX_PLAYS) });
        if (play <= MAX_PLAYS) expect(f.view().beat).toBe(1);
        w.clock.advance(BEAT_MS * 3);
        expect(f.view().beat).toBe(beats);
      }
      expect(await w.attempts()).toHaveLength(1);
      // NEXT stops the hopping.
      await f.next();
      expect(f.view().beat).toBe(0);
      w.clock.advance(BEAT_MS * 4);
      expect(f.view().beat).toBe(0);
      f.dispose();
    } finally {
      await w.done();
    }
  });

  it('the toy plays three times at most and bumps the pulse each time; NEXT is there from the start', async () => {
    const w = await world();
    try {
      const f = await ready(w, 'sort');
      // No toy while the question is open.
      f.toy();
      expect(f.view()).toMatchObject({ plays: 0, pulse: 0 });
      await f.tap(right(f));
      w.a.finish();
      for (let play = 1; play <= 5; play++) f.toy();
      expect(f.view()).toMatchObject({ plays: MAX_PLAYS, pulse: MAX_PLAYS });
      expect(w.a.effects.filter((e) => e === 'place').length).toBeGreaterThanOrEqual(MAX_PLAYS);
      await f.next();
      expect(f.view()).toMatchObject({ stage: 'ask', turn: 2, plays: 0, answer: null });
      w.a.finish();
      // NEXT without the toy.
      await f.tap(right(f));
      await f.next();
      expect(f.view()).toMatchObject({ stage: 'ask', turn: 3 });
      expect(await w.attempts()).toHaveLength(2);
      f.dispose();
    } finally {
      await w.done();
    }
  });

  it('reminds with the short ask once, after 20 s of quiet, then the ear glows silently; a lift is a touch', async () => {
    const w = await world();
    try {
      const f = await w.open('story');
      const question = short(f);
      // Nothing while the story is being told.
      w.clock.advance(REMIND_MS * 2);
      expect(w.a.said).toHaveLength(1);
      hearOut(w);
      const told = w.a.said.length;
      w.clock.advance(REMIND_MS);
      expect(w.a.said.slice(told)).toEqual([question]);
      expect([REMIND_MS, MAX_REMINDERS]).toEqual([20_000, 1]);
      expect(f.view().listening).toBe(false);
      w.a.finish();
      // One reminder: then the ear glows, and nothing is said (no how-to).
      expect(f.view().nudge).toBe(true);
      w.clock.advance(REMIND_MS * 4);
      expect(w.a.said).toHaveLength(told + 1);
      // Lifting a picture is a touch: the glow goes, and the quiet is counted again.
      await f.tap(right(f));
      expect(f.view().nudge).toBe(false);
      w.a.finish();
      w.clock.advance(REMIND_MS);
      expect(w.a.last()).toEqual(question);
      w.a.finish();
      await commit(f, right(f));
      w.a.finish();
      // No reminder during the celebration.
      const said = w.a.said.length;
      w.clock.advance(REMIND_MS * 4);
      expect(w.a.said).toHaveLength(said);
      expect(await w.attempts()).toHaveLength(1);
      f.dispose();
      expect(w.clock.pending()).toBe(0);
    } finally {
      await w.done();
    }
  });

  it('leaving, coming back and an app restart resume the same item with its greyed and lifted pictures, and the celebration with its print', async () => {
    const w = await world();
    try {
      let f = await ready(w, 'rhyme');
      const item = f.view().task!.itemId;
      const miss = wrong(f)[0]!;
      await commit(f, miss);
      w.a.finish();
      const pick = right(f);
      await f.tap(pick);
      await f.flush();
      f.dispose();
      await w.restart();
      f = await w.open('rhyme');
      expect(f.view()).toMatchObject({ stage: 'ask', turn: 1, tried: [miss], held: pick, listening: true, task: { itemId: item } });
      w.a.finish();
      // A picture restored from a save is heard again before a tap may answer.
      await commit(f, pick);
      const answer = f.view().answer!;
      f.toy();
      f.toy();
      await f.flush();
      f.dispose();
      await w.restart();
      f = await w.open('rhyme');
      // Mid-celebration: the same pair in print, the toy where it was, and the toy line said again.
      expect(f.view()).toMatchObject({ stage: 'reward', turn: 1, answer, plays: 2, pulse: 0, task: { itemId: item }, listening: false });
      expect(w.a.last()).toEqual([clip('line.rhyme.right'), clip('line.rhyme.play')]);
      f.toy();
      f.toy();
      expect(f.view().plays).toBe(MAX_PLAYS);
      await f.next();
      expect(f.view()).toMatchObject({ stage: 'ask', turn: 2 });
      // A first rhyme turn shows the words (D234).
      expect(await w.rows()).toEqual([['correct', 1, 'visualSupport']]);
      f.dispose();
    } finally {
      await w.done();
    }
  });

  it('a lost play save costs only the picture of what was answered: NEXT goes on, and an open item starts clean', async () => {
    const w = await world();
    try {
      let f = await ready(w, 'sort');
      await f.tap(right(f));
      await f.flush();
      f.dispose();
      await w.runtime().putSetting(LEARNER, 'kingdom.play.sort', '{ not json');
      f = await w.open('sort');
      expect(f.view()).toMatchObject({ stage: 'reward', turn: 1, task: null, answer: null });
      f.toy();
      expect(f.view().plays).toBe(1);
      await f.next();
      expect(f.view()).toMatchObject({ stage: 'ask', turn: 2 });
      w.a.finish();
      const miss = wrong(f)[0]!;
      await f.tap(miss);
      await f.flush();
      f.dispose();
      // A save from another instance is not this game's.
      await w.runtime().putSetting(LEARNER, 'kingdom.play.sort', JSON.stringify({ v: 1, instance: 'someone-else', key: 'x', tried: [miss], held: null, task: null, answer: null, plays: 0 }));
      f = await w.open('sort');
      expect(f.view()).toMatchObject({ stage: 'ask', turn: 2, tried: [] });
      w.a.finish();
      // The runtime still knows the miss: the answer is a retry.
      await f.tap(right(f));
      expect(await w.rows()).toEqual([['correct', 0, 'independent'], ['correct', 1, 'retry']]);
      f.dispose();
    } finally {
      await w.done();
    }
  });

  it('while sound cannot play a story is owed: nothing is lifted, answered or helped, and it is told from the start when sound can play; with no game clips recorded the game still plays', async () => {
    const w = await world({ whenReady: true });
    try {
      w.a.silence(true);
      const f = await w.open('story');
      const t = f.view().task!;
      const telling = [...t.sentences.map(clip), clip(t.question!)];
      expect(f.view().listening).toBe(true);
      expect(w.a.waiting()).toBe(1);
      await f.tap(right(f));
      await f.help();
      expect(f.view()).toMatchObject({ stage: 'ask', held: null, help: [], listening: true });
      // Sound can play: the telling starts, held.
      w.a.touch();
      expect(w.a.last()).toEqual([telling[0]]);
      expect(f.view()).toMatchObject({ listening: true, page: 1 });
      expect(w.a.waiting()).toBe(0);
      w.a.finish();
      w.clock.advance(STORY_GAP_MS);
      // The app goes behind another in the middle of the story: it is cut. The choices do not open.
      w.a.mute();
      expect(f.view().listening).toBe(true);
      await f.tap(right(f));
      expect(f.view().held).toBeNull();
      // Twelve seconds later no reminder asks the bare question, and none is spent.
      const said = w.a.said.length;
      w.clock.advance(REMIND_MS * 3);
      expect(w.a.said).toHaveLength(said);
      expect(f.view().nudge).toBe(false);
      // Back in the app: the story is told again from its first sentence, then asked, before anything can be chosen.
      w.a.touch();
      for (let part = 0; part < telling.length; part++) {
        expect(f.view().listening).toBe(true);
        w.a.finish();
        w.clock.advance(STORY_GAP_MS);
      }
      expect(w.a.said.slice(said, said + telling.length).flat()).toEqual(telling);
      expect(f.view().listening).toBe(false);
      await commit(f, right(f));
      expect(await w.rows()).toEqual([['correct', 0, 'independent']]);
      f.dispose();
      expect(w.clock.pending()).toBe(0);
    } finally {
      await w.done();
    }
    // No `game:` clip exists yet: words the Word Garden recorded still play, everything else is text.
    const quiet = await world({ recorded: (key) => !key.startsWith('game:') });
    try {
      const f = await quiet.open('sort');
      for (let turn = 1; turn <= 6; turn++) {
        // An ask with nothing recorded holds nothing.
        if (!quiet.a.speaking()) expect(f.view().listening).toBe(false);
        quiet.a.finish();
        await f.help();
        helped(quiet);
        await f.help();
        quiet.a.finish();
        await f.tap(right(f));
        expect(f.view().stage).toBe('reward');
        expect(lineText(f.view().line)).toBe('Into the chest!');
        quiet.a.finish();
        f.toy();
        await f.next();
      }
      expect(f.view().stage).toBe('done');
      f.dispose();
      const g = await quiet.open('hop');
      quiet.a.finish();
      await g.help();
      helped(quiet);
      await g.help();
      // The guided line could not be said (or was only the word): the hops are still counted out.
      quiet.a.finish();
      expect(g.view().beat).toBeGreaterThanOrEqual(1);
      g.dispose();
    } finally {
      await quiet.done();
    }
  });

  it('Rhyme Carousel asks in one recorded sentence when it is recorded, and the fragment then the word when it is not', async () => {
    const whole = await world();
    try {
      const f = await whole.open('rhyme');
      const word = f.view().task!.word!;
      expect(whole.a.last()).toEqual([clip(rhymeAskId(word))]);
      hearOut(whole);
      expect(whole.a.said).toHaveLength(1);
      whole.clock.advance(REMIND_MS);
      expect(whole.a.last()).toEqual([clip(rhymeAskId(word))]);
      f.dispose();
    } finally {
      await whole.done();
    }
    const stitched = await world({ recorded: (key) => !key.startsWith('game:line.rhyme.ask.') });
    try {
      const f = await stitched.open('rhyme');
      const word = f.view().task!.word!;
      expect(stitched.a.last()).toEqual([clip('line.rhyme.ask'), wordKey(word)]);
      stitched.a.finish();
      await commit(f, wrong(f)[0]!);
      expect(stitched.a.last()).toEqual(['effect:retry', wordKey(word)]);
      f.dispose();
      // The quest's rhyme turns follow the same rule.
      const q = await stitched.open('quest');
      expect(q.view().task!.kind).toBe('rhyme');
      expect(stitched.a.last()).toEqual([clip('line.rhyme.ask'), wordKey(q.view().task!.word!)]);
      q.dispose();
    } finally {
      await stitched.done();
    }
  });

  it('with no game clips a line is never counted as heard: the story comes back at every ask, and nothing holds the choices', async () => {
    const quiet = await world({ recorded: (key) => !key.startsWith('game:') });
    try {
      // Stories: nothing of the telling is recorded, so nothing is held and the question is on screen.
      const f = await quiet.open('story');
      const t = f.view().task!;
      // The telling ends at its first part: nothing of it can sound.
      expect(quiet.a.said).toEqual([[clip(t.sentences[0]!)]]);
      expect(f.view()).toMatchObject({ listening: false, line: t.question });
      expect(lineText(f.view().line)).not.toBe('');
      expect(quiet.a.speaking()).toBe(false);
      f.hear();
      expect(quiet.a.last()).toEqual([clip('line.story.intro')]);
      expect(f.view().listening).toBe(false);
      // Choices work at once: tap to hear (nothing sounds), and LIFT_MS later tap again to answer.
      await commit(f, right(f));
      expect(f.view().stage).toBe('reward');
      expect(await quiet.rows()).toEqual([['correct', 0, 'independent']]);
      f.dispose();
      // Rhymes on a Word Garden word: only the word sounds.
      const g = await quiet.open('rhyme');
      const ask = quiet.a.last();
      expect(ask.at(-1)).toBe(wordKey(g.view().task!.word!));
      // A Word Garden word sounds (and holds); any other word of the ask has no recording yet.
      const sounds = quiet.a.speaking();
      expect(g.view().listening).toBe(sounds);
      hearOut(quiet);
      g.hear();
      expect(quiet.a.last()).toEqual(ask);
      hearOut(quiet);
      expect(quiet.a.said.flat()).not.toContain(HOW);
      g.dispose();
    } finally {
      await quiet.done();
    }
    // The same games once the clips appear: heard to its end, the story is not told again.
    const recorded = await world();
    try {
      const f = await recorded.open('story');
      const t = f.view().task!;
      expect(f.view().listening).toBe(true);
      hearOut(recorded);
      f.hear();
      expect(recorded.a.last()).toEqual([clip(t.question!)]);
      f.dispose();
    } finally {
      await recorded.done();
    }
  });

  it('leaving for the games room hushes the game at once: no clip of a line starts while the save is being written', async () => {
    const w = await world();
    try {
      const f = await w.open('sort');
      w.a.finish();
      // A miss: the retry sound, then the word. She leaves while it is said.
      const first = f.view().task!.options.find((o) => o.id !== right(f))!.id;
      await f.tap(first);
      expect(w.a.speaking()).toBe(true);
      const hushes = w.a.hushes();
      const said = w.a.said.length;
      const leaving = f.leave();
      expect([w.a.hushes(), w.a.speaking()]).toEqual([hushes + 1, false]);
      await leaving;
      w.clock.advance(REMIND_MS * 3);
      expect(w.a.said).toHaveLength(said);
      // The miss is kept for when she comes back.
      f.dispose();
      const g = await w.open('sort');
      expect(g.view().tried).toEqual([first]);
      g.dispose();
    } finally {
      await w.done();
    }
  });

  it('a closing game hushes only its own speech', async () => {
    const w = await world();
    try {
      let f = await w.open('rhyme');
      f.dispose();
      expect(w.a.hushes()).toBe(1);
      f = await ready(w, 'rhyme');
      w.a.others(true);
      f.dispose();
      expect(w.a.hushes()).toBe(1);
      const seen = w.a.said.length;
      f.hear();
      await f.tap('a');
      await f.tap('a');
      f.toy();
      w.clock.advance(REMIND_MS * 3);
      expect(w.a.said).toHaveLength(seen);
      expect(await w.events()).toBe(0);
    } finally {
      await w.done();
    }
  });
});
