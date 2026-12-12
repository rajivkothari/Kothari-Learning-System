#!/usr/bin/env node
/* global __dirname, Buffer */
// End-to-end check of the browser playtest build in a real Chromium (playwright-core).
//   npm run web:export && npm run web:e2e
// 1. Plays Floor 15 as a child would (default learner, normal game screen), with a page reload
//    mid-mission, answering the hall calls between jobs, to the in-world completion; reloads
//    again and checks the completion persisted (free ride, rank plate).
//    Each correct answer waits on NEXT JOB, which the script presses (at least five per run).
//    The run covers one job from each step: moves, the shaft map, two orders, a two-part trip, where did
//    the crew get on, the trip meter (FEWER/MORE/GO) or calls in order, the beacon or another stretch
//    job, the express, a lamp pattern or the ten-floor express, and the encounter (M8: pool steps pick
//    one job per run, so a single run sees a subset of the job kinds).
//    Reading jobs (M8, four per run): the note shows first (`reading-note`); nothing on screen shows
//    the answer before it is given, except as an option's own name; the note is folded and the job
//    answered on the landing (`landing-touch-<thing>`), on the cards (`reading-choice-<value>`), or on
//    the panel (a ride). The first reading job uses CLUE (the note's key line is labelled "Clue: ");
//    the second is missed once on purpose, comes back the same, and is then answered.
// 1b. Exploration: touches two landings, opens the Engineer Log, reloads, and finds the
//    discoveries still there. Then opens and closes the Log five times and rides two floors: the
//    Log adds at most one canvas, no WebGL context is lost, and the landing and cabin canvases still
//    draw (D179; before it, twenty emblem canvases blanked the cabin in Chromium).
// 2. Developer tools: enters a Concept Rescue on a test learner, works the test run, returns to
//    the real job, and checks the tools wrote no learning records doing so.
// 3. Opens the playtest report from the tools and checks it names the simulated viewport.
// 4. Art pipeline (development calibration art): the images load (no 404, no decode failure
//    reported), and the Floor 15 core is still touchable through the art's own touch area.
// 5. Reading on an illustrated landing (Review art): a touch job answered by touching the thing, and
//    a landing that cannot offer every thing (the lobby's plant and bench are not on the art)
//    answered with cards instead.
// 6. Rooftop golf (M8.1), read from the pixels: during a job that waits at Floor 20, the golf ball is
//    found where it is drawn, tapped there, and followed frame by frame: it leaves at once, rolls to
//    the hole, drops out of sight, and comes back to where it started. On the illustrated landing and
//    on the vector one. (Before M8.1 nothing on a landing reacted while a job waited.)
// 7. The floor walkthrough (M8.2), production art, iPad landscape, one free ride on a fresh test
//    learner: for each floor visited, from the page (never from the data alone): the art hook in
//    CabinScene says the floor's background drew (`landing-art:<floor>:art`, not "vector" or
//    "loading"), the developer tools' art line lists no failed image, the live sign reads the
//    catalog's "<floor> · <NAME>" (a vector landing shows the bare name), whole (on one or two lines,
//    never cut off), the doorway's canvas is as
//    rich as a painting (hundreds of colours; a vector landing has a few dozen flat bands), every
//    explore spot is touchable as `landing-spot-<object>` inside the doorway, and a touch there changes
//    the drawn thing inside that touch area within E2E_REACT_MS (CDP screencast, canvases only: the
//    DOM rings and words hidden); the first touch in free ride is a discovery (Lifty's line). No
//    record is written (attempts, completions and unlocks in the developer panel are unchanged), and
//    no two floors share a sign. By default it visits one floor in five; E2E_FLOORS=all visits every
//    catalog floor (about seven minutes), E2E_FLOORS=3,4,8 those floors. Then once during a job
//    (`golf-job`, D161): the same checks, the touch quiet (no line, no NEXT JOB, the job still on).
// 8. Mini-games (M9), the owner's playthrough, from ?open=quest on a fresh learner (with ?e2e=1, the
//    read-only probe in minigames/hostProbe.web.ts): Floor 15 played to the free ride, then 1-13:
//    ride to Floor 20 on the panel, PLAY WORD GOLF (the elevator screen is gone), spell the hole's word
//    (worked out from the item's word id in the spelling pack, never read off the screen, which never
//    shows it), aim at the flag and putt (the ball rolls: course pixels change), finish the hole (MOVE
//    CLOSER taken if offered), BACK TO ELEVATOR (Floor 20, doors open), ride to Floor 4, PLAY CARGO
//    COMMANDER, load (crates, or sacks and boxes) the load worked out from the item's numbers, WEIGH
//    (right: the freight runs), BACK TO ELEVATOR (Floor 4, doors open); the elevator's mission is the
//    same instance at the same step with the same records, and each answered game item has exactly
//    one committed attempt.
// Options: E2E_ONLY=<words> runs only the checks whose name contains them (a|b: either); E2E_DIST=<dir> serves
// another export than dist-web; E2E_REACT_MS, E2E_MIN_COLOURS tune the walkthrough.
// The math answers are worked out from Lifty's on-screen line (the givens), as a person would. A
// reading job is recognised from its note's words, and its answer comes from the content data
// (content/packs/reading.json: item id -> right value), never from the screen.
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { serve } = require('./serve-web');
const { launchBrowser, waitForStatus } = require('./lib/browser');
const { LANDING_FLOORS, signFor, landingNow, rideToFloor, waitForLandingArt } = require('./lib/landingWalk');
const MG = require('./lib/miniGames');

const step = (m) => console.log(`- ${m}`);
const ROOT = path.join(__dirname, '..');
const json = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));

// Reading items (M8): the right value and the wrong options from the pack, the words from the theme.
const READING_WORDS = json('content/themes/elevator-quest/reading.json').items;
const READING_ITEMS = json('content/packs/reading.json').activities.flatMap((a) =>
  a.params.items.map((it) => ({ id: it.id, correct: it.correct, wrong: it.distractors.map((d) => d.value), words: READING_WORDS[it.id] })),
);
/** A landing's first exploration spot, and what it is called before it is found (content/landings.ts spotLabel). */
const firstSpotLabel = (floor) => {
  const spot = LANDING_FLOORS.find((f) => f.floor === floor).explore[0];
  return spot.action ?? `Inspect the ${spot.object}`;
};
/** Whitespace and case aside (a style may set the case): the words as a reader sees them. */
const norm = (t) => t.replace(/\s+/g, ' ').trim().toLowerCase();
const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Which item a note shows: the one whose every sentence is on it, as a person reads it. */
function noteItem(noteText) {
  const t = norm(noteText);
  const hits = READING_ITEMS.filter((it) => it.words.passage.every((line) => t.includes(norm(line))));
  if (hits.length !== 1) throw new Error(`the note matches ${hits.length} reading items: ${t.slice(0, 200)}`);
  return hits[0];
}

const tap = (locator) => (process.env.E2E_TOUCH ? locator.tap() : locator.click());
const visible = async (locator) => (await locator.count()) > 0 && (await locator.first().isVisible());
async function waitVisible(page, locators, label, ms = 30_000) {
  const end = Date.now() + ms;
  for (;;) {
    for (const l of locators) if (await visible(l)) return l.first();
    if (Date.now() > end) throw new Error(`timeout waiting for ${label}\n${(await text(page)).slice(0, 600)}`);
    await page.waitForTimeout(200);
  }
}

/**
 * Before an answer, nothing on screen gives the reading job away: no SHOW ME glow, and outside the
 * note itself and the options' own names, no words naming the right thing, card or floor.
 */
async function checkNoAnswerShown(page, item) {
  if (await page.locator('[data-testid$="-shown"]').count()) throw new Error(`${item.id}: an answer is marked before SHOW ME`);
  const outside = await page.evaluate(() => {
    const skip = (el) => el.closest('[data-testid="reading-note"],[data-testid="reading-choices"]');
    // The game only: in the developer tools, the simulated device (the panel beside it names jobs).
    const root = document.querySelector('[data-testid="device-frame"]') ?? document.body;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const out = [];
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement;
      if (el && !skip(el) && el.getClientRects().length) out.push(n.textContent);
    }
    return out.join(' ');
  });
  const words = item.words.mode === 'ride' ? new RegExp(`\\bFloor ${item.correct}(?!\\d)`) : new RegExp(`\\b${escapeRe(item.words.options[item.correct])}\\b`, 'i');
  // The instruction itself may name the word a vocabulary item teaches ("Touch the crank."): Lifty says
  // it as well as the note. Saying the question is not the answer; a label on the thing would be.
  const unasked = outside.split(item.words.ask).join(' ');
  if (words.test(unasked)) throw new Error(`${item.id}: the answer shows on screen before it is given (${words})`);
  for (const raw of [item.id, String(item.correct)]) if (raw.includes('-') && outside.includes(raw)) throw new Error(`${item.id}: an internal id shows on screen: ${raw}`);
}

/** Fold the note and give `value`: the thing on the landing, else its card (touch); a card; or a floor (ride). */
async function answerReading(page, item, value) {
  const note = page.getByTestId('reading-note');
  if (await visible(note)) await tap(page.getByTestId('reading-note-close').first());
  if (item.words.mode === 'ride') return rideTo(page, value);
  const target = await waitVisible(page, [page.getByTestId(`landing-touch-${value}`), page.getByTestId(`reading-choice-${value}`)], `a way to answer ${value}`);
  return tap(target);
}

/**
 * One reading job, from its open note to the answer. `miss`: give a wrong answer first, see the same
 * job come back (CLUE now offered). `clue`: (after that miss, D227) ask for CLUE and find the note's
 * key line marked. Then answer. Returns what it did, for the run's own checks.
 */
async function playReading(page, { clue, miss }) {
  const note = page.getByTestId('reading-note').first();
  const item = noteItem(await note.innerText());
  if (!norm(await note.innerText()).includes(norm(item.words.source))) throw new Error(`${item.id}: the note has no title`);
  await checkNoAnswerShown(page, item);
  // CLUE comes with the first miss (D227): a job that asks for CLUE misses once first.
  if (miss || clue) {
    const wrong = item.words.mode === 'ride' ? (item.correct === 20 ? 19 : item.correct + 1) : item.wrong[0];
    await answerReading(page, item, wrong);
    // The same job waits again: no NEXT JOB, CLUE offered, and its note is the same note.
    await waitVisible(page, [page.getByLabel('Help ready: CLUE', { exact: true })], 'CLUE offered after the miss', 40_000);
    if (/NEXT JOB/.test(await text(page))) throw new Error(`${item.id}: a miss moved on`);
    if (!(await visible(page.getByTestId('reading-note')))) await tap(page.getByTestId('reading-note-open').first());
    const again = noteItem(await (await waitVisible(page, [page.getByTestId('reading-note')], 'the note again')).innerText());
    if (again.id !== item.id) throw new Error(`a miss on ${item.id} brought ${again.id}, not the same job`);
    await checkNoAnswerShown(page, item);
  }
  if (clue) {
    await tap(page.getByLabel(/^Help( ready)?: CLUE$/).first());
    await waitVisible(page, [page.locator('[data-testid="reading-note"] [aria-label^="Clue: "]')], 'the clue line in the note');
    const marked = await page.locator('[data-testid="reading-note"] [aria-label^="Clue: "]').count();
    if (marked !== 1) throw new Error(`${item.id}: ${marked} lines marked as the clue`);
  }
  await answerReading(page, item, item.correct);
  return item;
}

/**
 * Small white discs on green (the golf ball), in a PNG of the device frame, decoded in the page (no
 * image library needed). Each: centre, pixel count, size.
 */
async function ballsIn(page, png) {
  return page.evaluate(async (b64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const g = canvas.getContext('2d');
    g.drawImage(bitmap, 0, 0);
    const { width, height, data } = g.getImageData(0, 0, bitmap.width, bitmap.height);
    const white = (x, y) => {
      const i = (y * width + x) * 4;
      return Math.min(data[i], data[i + 1], data[i + 2]) > 200 && Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) < 45;
    };
    const seen = new Uint8Array(width * height);
    const out = [];
    for (let y = Math.floor(height * 0.3); y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (seen[y * width + x] || !white(x, y)) continue;
        const stack = [[x, y]];
        seen[y * width + x] = 1;
        let n = 0, sx = 0, sy = 0, x0 = x, x1 = x, y0 = y, y1 = y;
        while (stack.length) {
          const [px, py] = stack.pop();
          n += 1;
          sx += px;
          sy += py;
          x0 = Math.min(x0, px);
          x1 = Math.max(x1, px);
          y0 = Math.min(y0, py);
          y1 = Math.max(y1, py);
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const qx = px + dx, qy = py + dy;
            if (qx < 0 || qy < 0 || qx >= width || qy >= height || seen[qy * width + qx] || !white(qx, qy)) continue;
            seen[qy * width + qx] = 1;
            stack.push([qx, qy]);
          }
        }
        const w = x1 - x0 + 1, h = y1 - y0 + 1;
        if (n < 6 || w > 40 || h > 40 || n < 0.45 * w * h || Math.abs(w - h) > Math.max(3, 0.5 * Math.max(w, h))) continue;
        // On the green: most of a ring around it is green.
        const cx = sx / n, cy = sy / n, r = Math.max(w, h) / 2 + 3;
        let green = 0, total = 0;
        for (let a = 0; a < 24; a++) {
          const qx = Math.round(cx + r * Math.cos((a / 12) * Math.PI)), qy = Math.round(cy + r * Math.sin((a / 12) * Math.PI));
          if (qx < 0 || qy < 0 || qx >= width || qy >= height) continue;
          const i = (qy * width + qx) * 4;
          total++;
          if (data[i + 1] > data[i] + 8 && data[i + 1] > data[i + 2] + 8) green++;
        }
        if (total && green / total >= 0.6) out.push({ x: cx, y: cy, n });
      }
    }
    // Not lettering (a sign's white letters sit in a row on its plate): a ball is on its own.
    return out.filter((b) => out.filter((o) => o !== b && Math.abs(o.y - b.y) < 4 && Math.abs(o.x - b.x) < 60).length < 2);
  }, png.toString('base64'));
}

/**
 * Tap the golf ball where it is drawn and follow it in the screencast for ~4.4 s. Returns the
 * ball's start and, per frame, its time after the tap and where it is (null: out of sight).
 */
async function followPutt(page) {
  const frame = page.getByTestId('device-frame');
  const fb = await frame.boundingBox();
  const balls = await ballsIn(page, await page.screenshot({ clip: fb }));
  if (balls.length !== 1) throw new Error(`expected one golf ball on the green, found ${balls.length}: ${JSON.stringify(balls)}`);
  const start = balls[0];
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', (f) => {
    frames.push({ data: f.data, at: f.metadata.timestamp * 1000 });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  await page.waitForTimeout(200);
  const tappedAt = Date.now();
  if (process.env.E2E_TOUCH) await page.touchscreen.tap(fb.x + start.x, fb.y + start.y);
  else await page.mouse.click(fb.x + start.x, fb.y + start.y);
  await page.waitForTimeout(4400);
  await cdp.send('Page.stopScreencast');
  await cdp.detach();
  const viewport = page.viewportSize();
  const track = [];
  let last = start;
  for (const f of frames) {
    const t = Math.round(f.at - tappedAt);
    if (t < 0) continue;
    // The screencast is the whole viewport: crop it to the device frame in the page.
    const crop = await page.evaluate(async ([b64, box, vw]) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
      const k = bitmap.width / vw;
      const canvas = new OffscreenCanvas(Math.round(box.width), Math.round(box.height));
      canvas.getContext('2d').drawImage(bitmap, box.x * k, box.y * k, box.width * k, box.height * k, 0, 0, canvas.width, canvas.height);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(s);
    }, [f.data, fb, viewport.width]);
    const found = await ballsIn(page, Buffer.from(crop, 'base64'));
    // The ball is the disc nearest where it was last seen (it moves a little each frame).
    const near = found.sort((a, b) => Math.hypot(a.x - last.x, a.y - last.y) - Math.hypot(b.x - last.x, b.y - last.y))[0] ?? null;
    track.push({ t, at: near ? { x: Math.round(near.x), y: Math.round(near.y) } : null });
    if (near) last = near;
  }
  return { start, track };
}

/** The putt as the learner sees it: away at once, to the hole, out of sight in it, then back at rest. */
function checkPutt({ start, track }, label) {
  const away = (p) => (p ? Math.hypot(p.x - start.x, p.y - start.y) : null);
  const say = () => `${label}: ${JSON.stringify(track.map((f) => [f.t, f.at && [f.at.x, f.at.y]]))}`;
  if (track.length < 8) throw new Error(`too few frames to follow the ball (${track.length}). ${say()}`);
  // Leaves at once: visibly moved in a frame within 700 ms of the tap (slow software rendering allowed).
  if (!track.some((f) => f.t <= 700 && away(f.at) >= 4)) throw new Error(`the ball did not move at once. ${say()}`);
  // Rolls to the hole: it gets far from where it rested.
  const farthest = Math.max(...track.map((f) => away(f.at) ?? 0));
  if (farthest < 40) throw new Error(`the ball did not roll to the hole (farthest ${Math.round(farthest)} px). ${say()}`);
  // Drops in: out of sight for a while after the roll.
  if (!track.some((f) => f.t > 1300 && f.t < 3000 && f.at === null)) throw new Error(`the ball never dropped out of sight. ${say()}`);
  // Comes back to rest where it started.
  const end = track.filter((f) => f.t >= 4000);
  if (!end.length || end.some((f) => !f.at || away(f.at) > 3)) throw new Error(`the ball is not back at rest. ${say()}`);
}

// ---------- the floor walkthrough (M8.2): every floor illustrated, named, reacting, nothing recorded ----------

/** Which floors the walkthrough visits: E2E_FLOORS=all (every catalog floor), a list (3,4,8), or a sample of one in five. */
function walkFloors() {
  const all = LANDING_FLOORS.map((f) => f.floor).sort((a, b) => a - b);
  const want = process.env.E2E_FLOORS;
  if (want === 'all' || want === '1') return all;
  if (want) return want.split(',').map(Number).filter((f) => all.includes(f));
  return all.filter((_, i) => i % 5 === 0);
}
/** Walkthrough thresholds. A touch must show within REACT_MS (a frame after the tap; slower is a failure). */
const WALK = {
  // The aim is about 150 ms; this headless, software-rendered Chromium measures 100 to 220 ms for a
  // healthy reaction (eased starts move a few pixels first), with an occasional stalled frame: a slow touch
  // is filmed once more, and fails only when it is slow twice. E2E_REACT_MS=150 for the strict aim.
  REACT_MS: Number(process.env.E2E_REACT_MS ?? 250),
  /** A pixel has changed when one channel moved this much (screencast PNGs are exact; this ignores dithering). */
  PIXEL_TOL: 24,
  /** A reaction changes at least this many pixels in the thing's touch area, and well above the idle change before the tap. */
  MIN_CHANGED: 10,
  /** An illustrated doorway is rich: at least this many distinct colours (4 bits a channel). A vector landing is a few flat bands. */
  MIN_COLOURS: Number(process.env.E2E_MIN_COLOURS ?? 250),
  /** Room for the iPad landscape frame and the panel, and no more: a smaller page films faster. */
  viewport: { width: 1640, height: 940 },
  /** Long enough for the slowest reaction to end before the next touch (a putt: roll, drop, rest, back). */
  settleAfter: (reaction) => (reaction === 'putt' ? 3800 : reaction === 'open' ? 700 : 1400),
};
/**
 * Only the Skia canvases show in the device frame: every DOM overlay (touch rings, Lifty's words, the
 * live sign, cards) is hidden, so a pixel change in a thing's box is the drawn landing's own. The touch
 * areas stay touchable (transparent, never hidden: a hidden element takes no touches).
 */
const CANVAS_ONLY = '[data-testid="device-frame"] * { visibility: hidden !important; } [data-testid="device-frame"] canvas { visibility: visible !important; } [data-testid^="landing-spot-"], [data-testid^="landing-touch-"] { visibility: visible !important; opacity: 0 !important; }';
async function canvasOnly(page, on) {
  await page.evaluate(([css, on]) => {
    document.getElementById('e2e-canvas-only')?.remove();
    if (!on) return;
    const s = document.createElement('style');
    s.id = 'e2e-canvas-only';
    // The game alone (?open=quest) has no device frame: the whole page is the frame.
    s.textContent = document.querySelector('[data-testid="device-frame"]') ? css : css.replaceAll('[data-testid="device-frame"]', 'body');
    document.head.appendChild(s);
  }, [CANVAS_ONLY, on]);
  await page.waitForTimeout(150);
}

/** Distinct colours (4 bits a channel) inside a box of a PNG of the page, counted in the page. */
async function colourCount(page, png, box) {
  return page.evaluate(async ([b64, box]) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(Math.max(1, Math.round(box.width)), Math.max(1, Math.round(box.height)));
    const g = c.getContext('2d');
    g.drawImage(bmp, box.x, box.y, box.width, box.height, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const seen = new Set();
    for (let i = 0; i < d.length; i += 4) seen.add(((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4));
    return seen.size;
  }, [png.toString('base64'), box]);
}

/**
 * The device frame's canvases (D179): how many there are, how many WebGL contexts the page has lost
 * since it loaded (an init script counts "webglcontextlost" in the capture phase), and the distinct
 * colours the canvases alone draw inside the doorway and over the whole frame. A canvas whose context
 * was lost goes blank, so its colours collapse.
 */
async function canvasHealth(page) {
  const l = await landingNow(page);
  const device = page.getByTestId('device-frame');
  const frame = (await device.count()) ? await device.boundingBox() : { x: 0, y: 0, ...page.viewportSize() };
  await canvasOnly(page, true);
  const png = await page.screenshot();
  const doorway = l.door ? await colourCount(page, png, l.door) : 0;
  const whole = frame ? await colourCount(page, png, frame) : 0;
  await canvasOnly(page, false);
  const { count, lost } = await page.evaluate(() => ({ count: document.querySelectorAll('canvas').length, lost: window.__e2eLostContexts ?? 0 }));
  return { floor: l.floor, count, lost, doorway, whole };
}

/**
 * Touch a thing where its touch area is and film the frame: returns, per screencast frame, its time
 * after the touch and how many pixels inside the touch area differ from the last frame before it.
 */
async function filmTouch(page, box, ms = 700) {
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', (f) => {
    frames.push({ data: f.data, at: f.metadata.timestamp * 1000 });
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  // JPEG frames: much cheaper to encode than PNG, so filming slows the page less (an unchanged block encodes the same).
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, everyNthFrame: 1 });
  await page.waitForTimeout(350);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  let touchedAt;
  if (process.env.E2E_TOUCH) {
    touchedAt = Date.now();
    await page.touchscreen.tap(x, y);
  } else {
    await page.mouse.move(x, y);
    touchedAt = Date.now();
    await page.mouse.down();
    await page.mouse.up();
  }
  await page.waitForTimeout(ms);
  await cdp.send('Page.stopScreencast');
  await cdp.detach();
  frames.sort((a, b) => a.at - b.at); // frames can arrive out of order after a stall
  const before = frames.filter((f) => f.at < touchedAt);
  const after = frames.filter((f) => f.at >= touchedAt);
  if (!before.length) throw new Error('no frame before the touch');
  const list = [...before.slice(-4), ...after];
  const counts = await page.evaluate(async ([frames, box, vw]) => {
    const read = async (b64) => {
      const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${b64}`)).blob());
      const k = bmp.width / vw;
      const c = new OffscreenCanvas(Math.max(1, Math.round(box.width * k)), Math.max(1, Math.round(box.height * k)));
      c.getContext('2d').drawImage(bmp, box.x * k, box.y * k, box.width * k, box.height * k, 0, 0, c.width, c.height);
      bmp.close();
      return c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    };
    const decoded = [];
    for (const f of frames.list) decoded.push(await read(f));
    const ref = decoded[decoded.length - 1 - frames.after];
    return decoded.map((d) => {
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (Math.max(Math.abs(d[i] - ref[i]), Math.abs(d[i + 1] - ref[i + 1]), Math.abs(d[i + 2] - ref[i + 2])) > frames.tol) n++;
      return n;
    });
  }, [{ list: list.map((f) => f.data), after: after.length, tol: WALK.PIXEL_TOL }, box, page.viewportSize().width]);
  return list.map((f, i) => ({ t: Math.round(f.at - touchedAt), changed: counts[i] }));
}

/** When the touch first showed: the first frame after it that changed well above the idle change before it. */
function reactionTime(film) {
  const idle = Math.max(0, ...film.filter((f) => f.t < 0).map((f) => f.changed));
  const enough = Math.max(WALK.MIN_CHANGED, idle * 3);
  return { idle, enough, first: film.find((f) => f.t >= 0 && f.changed >= enough)?.t ?? null };
}

/** The developer panel's record counts for the test learner (Inspect > Refresh): attempts, completions, unlocks. */
async function records(page) {
  await page.getByLabel('Refresh', { exact: true }).click();
  await page.waitForTimeout(600);
  const t = await text(page);
  const counts = t.match(/attempts\s+(\d+) · mission completions (\d+)/);
  const unlocks = t.match(/unlocks\s+(.*?)\s+settings\s/);
  if (!counts || !unlocks) throw new Error('the developer panel shows no record counts');
  return `attempts ${counts[1]}, completions ${counts[2]}, unlocks ${unlocks[1]}`;
}

/**
 * One landing, checked from the page: the art drew (the art hook says so, the developer tools list no
 * failed image, the doorway is as rich as a painting), the live sign names this floor, every explore
 * spot is touchable as `landing-spot-<object>`, and a touch changes the drawn thing within REACT_MS.
 * `quiet`: a job waits (D161): the touch reacts, but says nothing and never moves the job on.
 * Returns the problems found (empty when the floor passes) and what it measured.
 */
async function checkLanding(page, floor, { quiet = false } = {}) {
  const entry = LANDING_FLOORS.find((f) => f.floor === floor);
  const problems = [];
  const frame = page.getByTestId('device-frame');
  // The art: the hook names this floor's background as drawn (it may still be loading for a moment).
  let l = await waitForLandingArt(page);
  if (l.floor !== floor) problems.push(`the landing shown is floor ${l.floor}`);
  if (l.state !== 'art') problems.push(`no illustrated landing: the art hook says "${l.state}" (vector fallback)`);
  await page.waitForTimeout(900); // the doors and the layers settle
  const status = (await page.getByTestId('art-status').textContent()) ?? '';
  if (/Missing or failed/.test(status)) problems.push(`an image failed: ${status.replace(/.*Missing or failed: /, '').replace(/\(vector shown\).*/, '').trim()}`);
  // The live sign: this floor's own name (and number, on an illustrated landing), in the open doorway.
  l = await landingNow(page);
  const sign = signFor(floor, entry.name);
  if (l.sign !== sign) problems.push(`the sign reads "${l.sign}", not "${sign}"`);
  if (l.signCut) problems.push(`the sign "${l.sign}" is cut off`);
  if (!l.signBox || !l.door || l.signBox.x < l.door.x - 1 || l.signBox.x + l.signBox.width > l.door.x + l.door.width + 1 || l.signBox.y < l.door.y - 1) problems.push(`the sign is not in the doorway (${JSON.stringify(l.signBox)})`);
  // The doorway, canvases only: a painting has hundreds of colours, the vector landing a few flat bands.
  await canvasOnly(page, true);
  const colours = l.door ? await colourCount(page, await page.screenshot(), l.door) : 0;
  await canvasOnly(page, false);
  if (colours < WALK.MIN_COLOURS) problems.push(`the doorway has ${colours} colours (vector landings have a few dozen; art at least ${WALK.MIN_COLOURS})`);
  const spots = [];
  for (const spot of entry.explore ?? []) {
    const id = `landing-spot-${spot.target}`;
    const hot = frame.getByTestId(id);
    const n = await hot.count();
    if (n !== 1) {
      problems.push(`${id}: ${n} on screen`);
      continue;
    }
    const box = await hot.boundingBox();
    if (!box || !l.door || box.x + box.width / 2 < l.door.x || box.x + box.width / 2 > l.door.x + l.door.width) {
      problems.push(`${id}: its touch area is not in the doorway (${JSON.stringify(box)})`);
      continue;
    }
    const before = await frame.innerText();
    await canvasOnly(page, true);
    let film = await filmTouch(page, box);
    let r = reactionTime(film);
    const slow = r.first === null || r.first > WALK.REACT_MS ? r.first : undefined;
    if (slow !== undefined) {
      // Once more (a stalled frame is the browser's, not the game's): slow twice is a failure.
      await page.waitForTimeout(WALK.settleAfter(spot.reaction));
      film = await filmTouch(page, box);
      r = reactionTime(film);
      if (slow !== null) r.first = r.first === null ? slow : Math.min(r.first, slow);
    }
    spots.push({ id: spot.id, reaction: spot.reaction, first: r.first, idle: r.idle, peak: Math.max(...film.map((f) => f.changed)) });
    if (process.env.E2E_VERBOSE) step(`floor ${floor} ${spot.id} (${spot.reaction}): ${JSON.stringify(film.map((f) => [f.t, f.changed]))}`);
    if (r.first === null) problems.push(`${spot.id} (${spot.reaction}): a touch changed nothing in its box within ${film.at(-1)?.t ?? 0} ms (idle ${r.idle} px, needed ${r.enough})`);
    else if (r.first > WALK.REACT_MS) problems.push(`${spot.id} (${spot.reaction}): the reaction showed after ${r.first} ms (over ${WALK.REACT_MS} ms)`);
    await page.waitForTimeout(WALK.settleAfter(spot.reaction));
    await canvasOnly(page, false);
    const after = await frame.innerText();
    // A first touch in free ride is a discovery: Lifty says its line. During a job it is quiet (D161).
    if (quiet) {
      if (after.includes(spot.line) || /NEXT JOB/.test(after)) problems.push(`${spot.id}: a touch during a job spoke or moved the job on`);
    } else if (!after.includes(spot.line) && !before.includes(spot.line) && !/inspected/i.test(await hot.getAttribute('aria-label'))) problems.push(`${spot.id}: no discovery after the touch`);
    if (spot.card && (await visible(page.getByTestId('reading-card-close')))) await tap(page.getByTestId('reading-card-close').first());
  }
  return { problems, colours, sign: l.sign, spots };
}

async function text(page) {
  return (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
}
async function waitText(page, re, ms = 40_000) {
  const end = Date.now() + ms;
  for (;;) {
    const t = await text(page);
    const m = t.match(re);
    if (m) return m;
    if (Date.now() > end) throw new Error(`timeout waiting for ${re}\n${t.slice(0, 600)}`);
    await page.waitForTimeout(200);
  }
}
/**
 * D201: a floor answer on the panel. When the job takes a plan, the shaft map's row for that floor is
 * marked first (its accessible row), then the panel button is pressed. Without a plan the press is refused.
 */
async function rideTo(page, floor) {
  const row = page.getByTestId(`shaft-floor-${floor}`).first();
  if (await visible(row)) {
    await tap(row);
    await page.getByTestId(`shaft-plan-${floor}`).first().waitFor({ state: 'visible', timeout: 5000 });
  }
  return click(page, `Floor ${floor}`);
}

const click = (page, label) => {
  const control = page.getByLabel(label, { exact: true }).first();
  return process.env.E2E_TOUCH ? control.tap() : control.click();
};

/** Work out the job from Lifty's line. */
function job(t) {
  let m;
  if ((m = t.match(/We're on Floor (\d+)\. The repair kit is (\d+) floors (up|down)/)) || (m = t.match(/Floor (\d+)\. The toolbox is (\d+) floors (up|down)/))) return { kind: 'panel', target: m[3] === 'up' ? +m[1] + +m[2] : +m[1] - +m[2], key: m[0] };
  if ((m = t.match(/We're at Floor (\d+)\. The spare parts are (\d+) floors (up|down)/))) return { kind: 'panel', target: m[3] === 'up' ? +m[1] + +m[2] : +m[1] - +m[2], key: m[0] };
  if ((m = t.match(/We're (\d+) floors (above|below) the beacon\." The beacon is on Floor (\d+)/))) return { kind: 'panel', target: m[2] === 'above' ? +m[3] + +m[1] : +m[3] - +m[1], key: m[0] };
  if ((m = t.match(/(?:loading dock|supply deck) is (\d+) floors (above|below) Floor (\d+)/))) return { kind: 'panel', target: m[2] === 'above' ? +m[3] + +m[1] : +m[3] - +m[1], key: m[0] };
  if ((m = t.match(/It can carry (\d+) units\. (\d+) are already aboard/))) return { kind: 'cargo', target: +m[1] - +m[2], key: m[0] };
  // The wider arithmetic (D148).
  if ((m = t.match(/Two orders: (\d+) crates for the crew, (\d+) for the roof/))) return { kind: 'cargo', target: +m[1] + +m[2], key: m[0] };
  if ((m = t.match(/from Floor (\d+), go (\d+) floors (up|down), then (\d+) floors (up|down)/))) return { kind: 'panel', target: +m[1] + (m[3] === 'up' ? +m[2] : -m[2]), key: m[0] };
  if ((m = t.match(/First part done: Floor (\d+)\. Now (\d+) floors (up|down)/))) return { kind: 'panel', target: +m[1] + (m[3] === 'up' ? +m[2] : -m[2]), key: m[0] };
  if ((m = t.match(/rode (\d+) floors (up|down) and got off here, on Floor (\d+)/))) return { kind: 'panel', target: m[2] === 'up' ? +m[3] - +m[1] : +m[3] + +m[1], key: m[0] };
  if ((m = t.match(/(\d+) floors at a time\. The repair kit is at stop (\d+)/))) return { kind: 'panel', target: +m[1] * +m[2], key: m[0] };
  if ((m = t.match(/We're on Floor (\d+)\. The crew is on Floor (\d+)\. How many floors/))) return { kind: 'meter', target: Math.abs(+m[2] - +m[1]), key: m[0] };
  // The M8 jobs: a lamp pattern with a gap, the ten-floor express, calls in the order of travel.
  if ((m = t.match(/the hall lamps go ((?:\d+|\?)(?:, (?:\d+|\?))+)\. One lamp is out/))) {
    const terms = m[1].split(', ').map((x) => (x === '?' ? null : +x));
    const gap = terms.indexOf(null);
    const known = terms.findIndex((x, i) => x !== null && terms[i + 1] != null);
    const step = terms[known + 1] - terms[known];
    return { kind: 'panel', target: gap > 0 ? terms[gap - 1] + step : terms[gap + 1] - step, key: m[0] };
  }
  if ((m = t.match(/From Floor (\d+): one 10-floor jump (up|down), then (\d+) more floors/))) return { kind: 'panel', target: +m[1] + (m[2] === 'up' ? 1 : -1) * (10 + +m[3]), key: m[0] };
  if ((m = t.match(/From Floor (\d+): one jump of 10 floors (up|down)/))) return { kind: 'panel', target: +m[1] + (m[2] === 'up' ? 10 : -10), key: m[0] };
  if ((m = t.match(/from the bottom: one 10-floor jump up, then (\d+) more floors/))) return { kind: 'panel', target: 10 + +m[1], key: m[0] };
  if ((m = t.match(/Calls on Floors (\d+)(?:, (\d+))? and (\d+)\. Going (up|down) from Floor \d+, which do we reach (first|second|third)\?/))) {
    const calls = [m[1], m[2], m[3]].filter(Boolean).map(Number).sort((a, b) => (m[4] === 'up' ? a - b : b - a));
    return { kind: 'panel', target: calls[['first', 'second', 'third'].indexOf(m[5])], key: m[0] };
  }
  if ((m = t.match(/We've got a call on Floor (\d+)/))) return { kind: 'panel', target: +m[1], key: m[0] };
  if (/Take us to Floor 15/.test(t)) return { kind: 'panel', target: 15, key: 'finale' };
  if (/Press DOOR OPEN to wake/.test(t)) return { kind: 'wake', key: 'wake' };
  return null;
}

/** The in-world completion: Lifty's rank line (first time) or the replay line. There is no card. */
const COMPLETE = /Engineer Rank 1\. Your Engineer Log is on the clipboard|is running again\. Ride anywhere/;

async function playToEnd(page, { reloadAfterJobs }) {
  let done = 0;
  let last = '';
  let reloaded = false;
  let nextJobs = 0;
  const read = [];
  let clued = false;
  let missed = false;
  const maybeReload = async () => {
    if (reloaded || done !== reloadAfterJobs) return;
    // Wait for the commit, then reload: the save must bring us back to the next job.
    await page.waitForTimeout(9000);
    step(`reload after ${done} actions`);
    await page.reload({ waitUntil: 'load' });
    reloaded = true;
    last = '';
    await waitText(page, /Welcome back|We're on Floor|Floor \d+\. The toolbox|shaft map|beacon|loading dock|supply deck|Load the car|got a call|Two orders|Two-part trip|got off here|Express service|Lamp check|Ten-floor express|Calls on Floors/);
  };
  for (let guard = 0; guard < 1500; guard++) {
    await page.waitForTimeout(250);
    const t = await text(page);
    if (COMPLETE.test(t)) {
      if (nextJobs < 5) throw new Error(`expected a NEXT JOB after each job, saw ${nextJobs}`);
      if (read.length !== 4 || !clued || !missed) throw new Error(`expected four reading jobs, one with CLUE and one missed once: ${JSON.stringify({ read, clued, missed })}`);
      return;
    }
    // A reading job (M8): its note is open. Read it, then answer it (see playReading).
    if (last !== 'reading' && (await visible(page.getByTestId('reading-note')))) {
      await page.waitForTimeout(400);
      const clue = !clued;
      const miss = clued && !missed;
      const item = await playReading(page, { clue, miss });
      clued ||= clue;
      missed ||= miss;
      read.push(`${item.id} (${item.words.mode})`);
      if (process.env.E2E_VERBOSE) step(`reading ${item.words.mode} ${item.id}${clue ? ' with CLUE' : ''}${miss ? ' after a miss' : ''}`);
      last = 'reading';
      done += 1;
      await maybeReload();
      continue;
    }
    // A success waits for the child (D122): nothing moves on until NEXT JOB is pressed.
    if (/NEXT JOB/.test(t)) {
      await page.waitForTimeout(400);
      await click(page, 'NEXT JOB');
      nextJobs += 1;
      last = '';
      continue;
    }
    const j = job(t);
    if (!j || j.key === last) continue;
    last = j.key;
    await page.waitForTimeout(500);
    if (j.kind === 'wake') await click(page, 'DOOR OPEN');
    else if (j.kind === 'meter') {
      for (let i = 0; i < j.target; i++) await click(page, 'More floors');
      await click(page, 'GO');
    } else if (j.kind === 'cargo') {
      for (let i = 0; i < j.target; i++) await click(page, 'Load crate');
      await click(page, 'DOOR CLOSE');
    } else await rideTo(page, j.target);
    done += 1;
    if (process.env.E2E_VERBOSE) step(`${j.kind} ${j.target ?? ''}: ${j.key}`);
    await maybeReload();
  }
  throw new Error('Mission did not complete');
}

(async () => {
  const dist = process.env.E2E_DIST ? path.resolve(process.env.E2E_DIST) : path.join(__dirname, '..', 'dist-web');
  const server = await serve(dist, 0);
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await launchBrowser();
  const preset = process.env.E2E_TOUCH ? 'fire-hd8' : 'ipad';
  const failures = [];
  const errors = [];
  const external = [];
  // `viewport`: a larger window for a check that drives the developer tools' simulated device (the
  // tools' own panel must not cover the device frame).
  const newContext = async (viewport) => {
    const ctx = await browser.newContext({
      // Same approximate logical window as the Fire HD 8 preset, not its physical pixels.
      viewport: viewport ?? (process.env.E2E_TOUCH ? { width: 960, height: 600 } : { width: 1180, height: 820 }),
      hasTouch: !!process.env.E2E_TOUCH,
      reducedMotion: process.env.E2E_REDUCED ? 'reduce' : 'no-preference',
    });
    // Installation assets are served locally; gameplay must never need another origin.
    await ctx.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(base) || /^(data|blob):/.test(url)) return route.continue();
      external.push(url);
      return route.abort();
    });
    ctx.on('page', (p) => p.on('pageerror', (e) => errors.push({ name: e.name, message: e.message })));
    // Lost WebGL contexts, counted for canvasHealth (the event does not bubble; capture still sees it).
    await ctx.addInitScript(() => {
      window.__e2eLostContexts = 0;
      document.addEventListener('webglcontextlost', () => (window.__e2eLostContexts += 1), true);
    });
    return ctx;
  };
  const check = async (name, fn) => {
    if (process.env.E2E_ONLY && !process.env.E2E_ONLY.split('|').some((part) => name.includes(part))) return;
    try {
      await fn();
      console.log(`ok   ${name}`);
    } catch (e) {
      failures.push(name);
      console.log(`FAIL ${name}: ${e.message}`);
    }
  };

  const context = await newContext();
  const page = await context.newPage();

  await check('Floor 15 plays end to end in the browser, with a reload mid-mission', async () => {
    await page.goto(`${base}?open=quest`, { waitUntil: 'load' });
    await waitText(page, /Press DOOR OPEN to wake/);
    await playToEnd(page, { reloadAfterJobs: 4 });
  });

  await check('completion persists after a reload: free ride at the restored floor, with the rank plate', async () => {
    await page.reload({ waitUntil: 'load' });
    await waitText(page, /The lift is all yours/);
    await waitText(page, /ENGINEER RANK 1/);
    if (/MISSION COMPLETE/.test(await text(page))) throw new Error('a completion card is still shown');
  });

  await check('exploration: touch two landings, read them in the Engineer Log, and keep them after a reload', async () => {
    await click(page, firstSpotLabel(15));
    await waitText(page, /Primary power\. The core is running again/);
    await click(page, 'Floor 6');
    // The one-time express introduction (D192) waits for the first quiet moment after a reload; when
    // that is this arrival it takes Lifty's line instead of the hint (seen in a full run, 2026-10-12).
    await waitText(page, /Try tapping the traction motor wheel|Want to visit a game\? Tap DIRECTORY/);
    await click(page, firstSpotLabel(6));
    await waitText(page, /This motor turns the big wheel/);
    await page.waitForTimeout(1500); // let the world-memory write land
    await page.reload({ waitUntil: 'load' });
    await waitText(page, /The lift is all yours/);
    await click(page, 'Engineer Log');
    await waitText(page, /ENGINEER LOG/);
    await waitText(page, /The sheave moves the cables/);
    await waitText(page, /This core sends power/);
    if (/These fans move fresh air/.test(await text(page))) throw new Error('an undiscovered fact is shown');
    await click(page, 'CLOSE');
  });

  await check('the hub in the child UI (D194): B1 from the panel, the directory and the map; a note on every touch; an Engineer Secret found and kept; nothing recorded', async () => {
    // The same learner and save, now with the read-only probe (?e2e=1) to count records.
    await page.goto(`${base}?open=quest&e2e=1`, { waitUntil: 'load' });
    await waitText(page, /The lift is all yours/);
    const before = (await page.evaluate(() => globalThis.__eqProbe.records())).length;
    const shot = async (name) => {
      if (!process.env.E2E_SHOTS) return;
      fs.mkdirSync(process.env.E2E_SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(process.env.E2E_SHOTS, `${process.env.E2E_TOUCH ? 'fire' : 'ipad'}${process.env.E2E_REDUCED ? '-reduced' : ''}-${name}.png`) });
    };
    const hook = () => page.evaluate(() => document.querySelector('[data-testid^="landing-art:"]')?.getAttribute('data-testid') ?? '');
    const atB1 = async () => {
      const end = Date.now() + 30_000;
      while (!(await hook()).startsWith('landing-art:B1:') || (await page.evaluate(() => globalThis.__eqProbe.elevator().phase)) !== 'idleOpen') {
        if (Date.now() > end) throw new Error(`never reached B1 (${await hook()})`);
        await page.waitForTimeout(200);
      }
    };
    const inView = async (id) => {
      const el = page.getByTestId(id).first();
      const box = await el.boundingBox();
      const vp = page.viewportSize();
      return Boolean(box && box.y >= 0 && box.y + box.height <= vp.height && box.x >= 0 && box.x + box.width <= vp.width && (await el.isVisible()));
    };
    // 1. The panel: B1 is its own button below Floor 1, and rides down in free play.
    const b1 = page.getByTestId('panel-b1');
    const f1 = page.getByLabel('Floor 1', { exact: true }).first();
    const [b1Box, f1Box] = [await b1.boundingBox(), await f1.boundingBox()];
    if (!b1Box || !f1Box || b1Box.y <= f1Box.y + f1Box.height - 2 || Math.abs(b1Box.x - f1Box.x) > 4) throw new Error(`B1 is not directly below Floor 1: ${JSON.stringify({ b1Box, f1Box })}`);
    if ((await page.getByTestId('panel-game-B1').count()) !== 1) throw new Error('the B1 button carries no game beacon');
    await click(page, 'B1, bowling');
    await atB1();
    await waitText(page, /Strike Lab is right here/);
    await page.waitForTimeout(600);
    await shot('b1-panel');
    const v = await page.evaluate(() => globalThis.__eqProbe.elevator());
    if (!v.basement || v.floor !== 1) throw new Error(`B1 is not the basement at the bottom of the shaft: ${JSON.stringify(v)}`);
    await click(page, 'Floor 1');
    await page.waitForFunction(() => document.querySelector('[data-testid^="landing-art:1:"]') && globalThis.__eqProbe.elevator().phase === 'idleOpen', null, { timeout: 30_000 });
    // 2. The directory: B1 · Bowling is in view without scrolling, with its game, and EXPRESS RIDE takes the lift there.
    await tap(page.getByTestId('directory-button'));
    await waitVisible(page, [page.getByTestId('directory-sheet')], 'the directory');
    await page.waitForTimeout(500);
    if (!(await inView('directory-row-B1'))) throw new Error('the directory opens with B1 out of view');
    if ((await page.getByTestId('directory-game-B1').count()) !== 1) throw new Error('the directory B1 row has no game marker');
    await shot('b1-directory');
    // 3. The map: B1 under the ground line, physically below Floor 1, in view; the secrets count.
    await tap(page.getByTestId('directory-view'));
    await page.waitForTimeout(600);
    if (!(await inView('map-B1')) || !(await inView('map-1'))) throw new Error('the map opens with the lobby or B1 out of view');
    const [m1, mb] = [await page.getByTestId('map-1').boundingBox(), await page.getByTestId('map-B1').boundingBox()];
    if (mb.y <= m1.y + m1.height) throw new Error('B1 is not below Floor 1 on the map');
    await waitText(page, /ENGINEER SECRETS FOUND: 0 OF 3/);
    await shot('b1-map');
    await tap(page.getByTestId('directory-view'));
    await tap(page.getByTestId('directory-row-B1'));
    await tap(page.getByTestId('directory-express'));
    await atB1();
    // 4. Notes: a thing found before says its next note; a new one says its line, then a note.
    await rideToFloor(page, 2, { touch: !!process.env.E2E_TOUCH });
    await waitForLandingArt(page);
    await page.waitForTimeout(900);
    const toolbox = LANDING_FLOORS.find((f) => f.floor === 2).explore[0];
    await tap(page.getByTestId('landing-spot-toolbox'));
    await waitText(page, new RegExp(escapeRe(toolbox.line)));
    await page.waitForTimeout(700);
    await tap(page.getByTestId('landing-spot-toolbox'));
    await waitText(page, new RegExp(escapeRe(toolbox.notes[0])));
    await page.waitForTimeout(400);
    await shot('note');
    // 5. An Engineer Secret: nothing marks it; a touch finds it once; the map counts it after a reload.
    if ((await page.locator('[data-testid^="sparkle:secret"], [data-testid^="hinted:secret"]').count()) !== 0) throw new Error('the secret is marked before it is found');
    await tap(page.getByTestId('secret-lucky-hammer'));
    await waitText(page, /Engineer Secret 1 of 3/);
    await page.waitForTimeout(process.env.E2E_REDUCED ? 120 : 250);
    await shot('secret');
    await page.waitForTimeout(2500); // the world-memory write lands
    await page.reload({ waitUntil: 'load' });
    await waitText(page, /The lift is all yours/);
    await tap(page.getByTestId('directory-button'));
    await waitVisible(page, [page.getByTestId('directory-sheet')], 'the directory');
    await tap(page.getByTestId('directory-view'));
    await waitText(page, /ENGINEER SECRETS FOUND: 1 OF 3/);
    await tap(page.getByTestId('directory-back'));
    const after = (await page.evaluate(() => globalThis.__eqProbe.records())).length;
    if (after !== before) throw new Error(`exploring wrote ${after - before} learning record(s)`);
    step(`B1 by panel, directory and map; note and secret on Floor 2; records ${before} -> ${after}`);
  });

  await check('Engineer Log: five open and close cycles and two rides; the cabin and landing canvases keep drawing and no WebGL context is lost (D179)', async () => {
    const start = await canvasHealth(page);
    if (start.lost) throw new Error(`${start.lost} WebGL context(s) lost before the Log opened`);
    if (start.doorway < WALK.MIN_COLOURS) throw new Error(`the landing draws ${start.doorway} colours before the Log opened`);
    let most = start.count;
    for (let i = 0; i < 5; i++) {
      await click(page, 'Engineer Log');
      await waitText(page, /ENGINEER LOG/);
      await page.waitForTimeout(400);
      most = Math.max(most, await page.evaluate(() => document.querySelectorAll('canvas').length));
      await click(page, 'CLOSE');
      await page.waitForTimeout(300);
    }
    // The Log adds one canvas for all its emblems (before D179 it added one per row: twenty).
    if (most > start.count + 1) throw new Error(`the open Log added ${most - start.count} canvases (expected at most 1)`);
    const closed = await canvasHealth(page);
    for (const floor of [9, 6]) {
      await rideToFloor(page, floor, { touch: !!process.env.E2E_TOUCH });
      await waitForLandingArt(page);
      await page.waitForTimeout(900);
    }
    const rode = await canvasHealth(page);
    step(`canvases ${start.count} (open Log at most ${most}); doorway colours ${start.doorway} -> ${closed.doorway} -> ${rode.doorway} (floor ${rode.floor}); frame colours ${start.whole} -> ${closed.whole} -> ${rode.whole}; lost contexts ${rode.lost}`);
    if (rode.lost) throw new Error(`${rode.lost} WebGL context(s) lost`);
    for (const [when, h] of [['after closing the Log', closed], ['after riding', rode]]) {
      if (h.doorway < WALK.MIN_COLOURS) throw new Error(`the landing went blank ${when}: ${h.doorway} colours in the doorway`);
      if (h.whole < start.whole / 2) throw new Error(`the cabin canvases went blank ${when}: ${h.whole} colours over the frame (${start.whole} before)`);
    }
  });

  await check('replay from the Engineer Log returns to a usable new mission', async () => {
    await click(page, 'Engineer Log');
    await waitText(page, /ENGINEER LOG/);
    await click(page, 'RUN FLOOR 15 AGAIN');
    await waitText(page, /Press DOOR OPEN to wake/);
    await click(page, 'DOOR OPEN');
    await waitText(page, /We've got a call on Floor/);
  });

  await check('start over from the options sheet: a fresh game after replay, still fresh after a reload (D143)', async () => {
    await click(page, 'Settings');
    await page.getByText('Start over (clear progress)', { exact: true }).click();
    await page.getByText('Press again to clear progress and start over', { exact: true }).click();
    await waitText(page, /Press DOOR OPEN to wake/);
    if (/ENGINEER RANK 1/.test(await text(page))) throw new Error('the rank plate survived the start over');
    await page.reload({ waitUntil: 'load' });
    await waitText(page, /Press DOOR OPEN to wake/);
    if (/The lift is all yours/.test(await text(page))) throw new Error('the finished save came back after a reload');
  });

  const dev = await context.newPage();
  await check('the default learner is untouched by the developer tools, and test learners start empty', async () => {
    // Same browser profile, same save. The tools open a test learner, not the default one.
    await dev.goto(`${base}?open=devtools&preset=${preset}&learner=learner-test-a`, { waitUntil: 'load' });
    await page.close(); // one tab at a time (the save is held by one page)
    await dev.reload({ waitUntil: 'load' });
    await waitForStatus(dev, 'game');
    await waitText(dev, /attempts\s+0 · mission completions 0/);
    await waitText(dev, /unlocks\s+none/);
  });

  // A practice miss is corrected on the learner's own job (D149): the board, then a fresh job. The
  // missed job is the one record (written by the runtime when the correction ends, not by the tools).
  await check('a correction runs from the tools on the learner\'s own job, a fresh job follows, and only the miss is on record', async () => {
    await dev.getByLabel('Enter rescue (general)', { exact: true }).click();
    await waitForStatus(dev, 'scenario:rescue-generic');
    await waitText(dev, /LET'S COUNT/);
    await waitText(dev, /Correction \(their own job\): start \d+/);
    await dev.getByLabel('Answer the test run', { exact: true }).click();
    await waitForStatus(dev, 'answer test run');
    await waitText(dev, /New job\./, 30_000);
    await waitText(dev, /attempts\s+1 · mission completions 0/);
  });

  await check('the playtest report opens on web and names the simulated viewport', async () => {
    await dev.getByLabel('Open playtest report', { exact: true }).click();
    await waitText(dev, /Playtest report \(developer only, local\)/);
    await waitText(dev, /\(simulated\)/);
    await waitText(dev, /browser: /);
  });

  await check('calibration art loads in the browser and the art-drawn landing stays touchable', async () => {
    const art = [];
    dev.on('response', (r) => {
      if (r.url().includes('/assets/dev/art/')) art.push(r.status());
    });
    await dev.goto(`${base}?open=devtools&preset=${preset}&scenario=explore-15&art=calibration&overlay=hitboxes`, { waitUntil: 'load' });
    await waitForStatus(dev, 'scenario:explore-15');
    await dev.getByTestId('device-frame').getByLabel(firstSpotLabel(15), { exact: true }).click();
    await waitText(dev, /Primary power\. The core is running again/);
    const status = await dev.getByTestId('art-status').textContent();
    if (/Missing or failed/.test(status)) throw new Error(`art failed to load: ${status}`);
    if (art.length < 10 || art.some((code) => code !== 200)) throw new Error(`calibration art requests: ${art.join(', ')}`);
  });

  await check('a newer tab takes over the save; the older tab stops saving and says where the game is', async () => {
    // One browser profile, two tabs: the newest tab plays; the older one never overwrites it.
    const profile = await newContext();
    const older = await profile.newPage();
    await older.goto(`${base}?open=quest`, { waitUntil: 'load' });
    await waitText(older, /Press DOOR OPEN to wake/);
    const newer = await profile.newPage();
    await newer.goto(`${base}?open=quest`, { waitUntil: 'load' });
    await waitText(newer, /Press DOOR OPEN to wake/);
    if (/Saving did not work/.test(await text(newer))) throw new Error('the newer tab was refused');
    // The older tab is told at once, stops, and offers to take the game back.
    await waitText(older, /The game is open in another tab/);
    await click(newer, 'DOOR OPEN');
    await waitText(newer, /We're on Floor|Floor \d+\. The toolbox|got a call/);
    if (/Saving did not work/.test(await text(newer))) throw new Error('the newer tab could not save');
    // PLAY HERE in the older tab reloads it and takes the save back; the newer tab is told in turn.
    await older.getByText('PLAY HERE', { exact: true }).click();
    await waitText(older, /We're on Floor|Floor \d+\. The toolbox|got a call/);
    await waitText(newer, /The game is open in another tab/);
    await profile.close();
  });

  await check('an old delayed tab claim cannot stop the current save owner', async () => {
    const profile = await newContext();
    try {
      const older = await profile.newPage();
      await older.addInitScript(() => {
        const send = BroadcastChannel.prototype.postMessage;
        BroadcastChannel.prototype.postMessage = function (message) {
          window.releaseOldClaim = () => send.call(this, message);
        };
      });
      await older.goto(`${base}?open=quest`, { waitUntil: 'load' });
      await waitText(older, /Press DOOR OPEN to wake/);
      const newer = await profile.newPage();
      await newer.goto(`${base}?open=quest`, { waitUntil: 'load' });
      await waitText(newer, /Press DOOR OPEN to wake/);
      await waitText(older, /The game is open in another tab/);
      await older.evaluate(() => window.releaseOldClaim());
      // Allow the notification and its IndexedDB ownership check to settle.
      await newer.waitForTimeout(500);
      if (/The game is open in another tab/.test(await text(newer))) throw new Error('delayed claim stopped the newer owner');
      await click(newer, 'DOOR OPEN');
      await waitText(newer, /We're on Floor|Floor \d+\. The toolbox|got a call/);
    } finally {
      await profile.close();
    }
  });

  await check('every approved and pending image decodes at its declared dimensions', async () => {
    const root = path.join(__dirname, '..');
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'content/themes/elevator-quest/art/manifest.json'), 'utf8'));
    const rights = JSON.parse(fs.readFileSync(path.join(root, 'content/themes/elevator-quest/art/rights.json'), 'utf8'));
    const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => f.isDirectory() ? files(path.join(dir, f.name)) : [path.join(dir, f.name)]);
    const exported = files(path.join(dist, 'assets'));
    for (const asset of manifest.assets) {
      if (rights.assets.find((r) => r.asset === asset.id)?.approval === 'rejected') continue;
      const md5 = crypto.createHash('md5').update(fs.readFileSync(path.join(root, 'assets/themes/elevator-quest/art', asset.file))).digest('hex');
      const file = exported.find((f) => path.basename(f).includes(md5));
      if (!file) throw new Error(`missing exported image: ${asset.id}`);
      const url = base + path.relative(dist, file).split(path.sep).join('/');
      const size = await dev.evaluate(async (url) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`image fetch failed: ${response.status}`);
        const bitmap = await createImageBitmap(await response.blob());
        const size = [bitmap.width, bitmap.height];
        bitmap.close();
        return size;
      }, url);
      if (size[0] !== asset.width || size[1] !== asset.height) throw new Error(`${asset.id}: decoded ${size}, expected ${asset.width},${asset.height}`);
    }
  });

  await check('Review candidates render and preserve the landing interaction', async () => {
    await dev.goto(`${base}?open=devtools&preset=${preset}&scenario=explore-15&art=review`, { waitUntil: 'load' });
    await waitForStatus(dev, 'scenario:explore-15');
    await dev.getByTestId('device-frame').getByLabel(firstSpotLabel(15), { exact: true }).click();
    await waitText(dev, /Primary power\. The core is running again/);
    const status = await dev.getByTestId('art-status').textContent();
    if (/Missing or failed/.test(status)) throw new Error(`Review art failed: ${status}`);
  });

  await check('reading on an illustrated landing: a touch job is answered by touching the thing; a landing that cannot offer every thing answers it with cards', async () => {
    const frame = dev.getByTestId('device-frame');
    // Floor 13 (Review art): every thing the note names is on the art, so the things are touched there.
    await dev.goto(`${base}?open=devtools&preset=${preset}&scenario=read-touch&art=review`, { waitUntil: 'load' });
    await waitForStatus(dev, 'scenario:read-touch');
    const item = noteItem(await frame.getByTestId('reading-note').innerText());
    if (item.words.mode !== 'touch') throw new Error(`${item.id} is not a touch job`);
    await checkNoAnswerShown(dev, item);
    await tap(frame.getByTestId('reading-note-close'));
    await waitVisible(dev, [frame.getByTestId(`landing-touch-${item.correct}`)], 'the thing to touch on the landing');
    if (await visible(frame.getByTestId('reading-choices'))) throw new Error('cards shown although every thing is on the art');
    for (const other of item.wrong) if (!(await visible(frame.getByTestId(`landing-touch-${other}`)))) throw new Error(`${other} cannot be touched: the job would show the answer by elimination`);
    await tap(frame.getByTestId(`landing-touch-${item.correct}`));
    await waitVisible(dev, [frame.getByLabel('NEXT JOB', { exact: true })], 'NEXT JOB after the touch');
    // The lobby (Review art): the plant and the bench are not drawn on it, so the same job takes cards.
    await dev.goto(`${base}?open=devtools&preset=${preset}&scenario=read-touch-cards&art=review`, { waitUntil: 'load' });
    await waitForStatus(dev, 'scenario:read-touch-cards');
    await tap(frame.getByTestId('reading-note-open'));
    const lobby = noteItem(await (await waitVisible(dev, [frame.getByTestId('reading-note')], 'the note')).innerText());
    await tap(frame.getByTestId('reading-note-close'));
    await waitVisible(dev, [frame.getByTestId(`reading-choice-${lobby.correct}`)], 'the cards');
    if (await frame.locator('[data-testid^="landing-touch-"]').count()) throw new Error('a lobby thing is touchable although the job is on the cards');
    await tap(frame.getByTestId(`reading-choice-${lobby.correct}`));
    await waitVisible(dev, [frame.getByLabel('NEXT JOB', { exact: true })], 'NEXT JOB after the card');
  });

  await check('rooftop golf during a job: the drawn ball rolls to the hole, drops in, and comes back (pixels; illustrated and vector)', async () => {
    for (const art of ['review', 'vector']) {
      const profile = await browser.newContext({ viewport: { width: 1800, height: 1500 }, hasTouch: !!process.env.E2E_TOUCH });
      try {
        const golf = await profile.newPage();
        golf.on('pageerror', (e) => errors.push({ name: e.name, message: e.message }));
        await golf.goto(`${base}?open=devtools&preset=ipad&orientation=landscape&scenario=golf-job&art=${art}`, { waitUntil: 'load' });
        await waitForStatus(golf, 'scenario:golf-job');
        await golf.waitForTimeout(1500); // the art in place, Lifty's words settled
        if (!/Going down from Floor 20/.test(await text(golf))) throw new Error(`${art}: not the rooftop job: ${(await text(golf)).slice(0, 300)}`);
        checkPutt(await followPutt(golf), art);
        // Still the job (in the game, not the tools beside it): no NEXT JOB, no discovery line.
        const game = (await golf.getByTestId('device-frame').innerText()).replace(/\s+/g, ' ');
        if (!/Going down from Floor 20/.test(game) || /NEXT JOB|Rooftop golf, at the very top/.test(game)) throw new Error(`${art}: the putt moved the job on or spoke: ${game.slice(0, 300)}`);
      } finally {
        await profile.close();
      }
    }
  });

  // The floor walkthrough (M8.2), from the page: one free ride to every floor visited, production art.
  const walked = walkFloors();
  await check(`walkthrough: every floor illustrated, its own name, its things react, nothing recorded (floors ${walked.join(', ')}${process.env.E2E_FLOORS ? '' : '; E2E_FLOORS=all for all of them'})`, async () => {
    const profile = await browser.newContext({ viewport: WALK.viewport, hasTouch: !!process.env.E2E_TOUCH });
    try {
      const walk = await profile.newPage();
      walk.on('pageerror', (e) => errors.push({ name: e.name, message: e.message }));
      // A fresh test learner, the mission completed by the tools (one completion record), then free ride.
      await walk.goto(`${base}?open=devtools&preset=ipad&orientation=landscape&scenario=floor-${walked[0]}&art=production`, { waitUntil: 'load' });
      await waitForStatus(walk, `scenario:floor-${walked[0]}`);
      const recorded = await records(walk);
      const problems = [];
      const signs = [];
      let warm = false;
      for (const floor of walked) {
        await rideToFloor(walk, floor, { touch: !!process.env.E2E_TOUCH });
        // One touch before any is timed: on a fresh page the first discovery stalls Linux Chromium for about
        // a second (a font lookup, docs/WEB_PLAYTEST.md "Known limitations"), which is not the game's latency.
        const first = LANDING_FLOORS.find((f) => f.floor === floor).explore?.[0];
        if (!warm && first) {
          const hot = walk.getByTestId('device-frame').getByTestId(`landing-spot-${first.target}`);
          if (await hot.count()) {
            await tap(hot.first());
            await walk.waitForTimeout(WALK.settleAfter(first.reaction));
            warm = true;
          }
        }
        const r = await checkLanding(walk, floor);
        signs.push(r.sign);
        if (process.env.E2E_VERBOSE) step(`floor ${floor}: ${r.colours} colours, sign "${r.sign}"${r.spots.map((x) => `, ${x.id} (${x.reaction}) at ${x.first} ms, ${x.peak} px`).join('')}`);
        problems.push(...r.problems.map((p) => `floor ${floor}: ${p}`));
      }
      if (new Set(signs).size !== signs.length) problems.push(`two floors share a sign: ${signs.join(' | ')}`);
      const now = await records(walk);
      if (now !== recorded) problems.push(`something was recorded on the walk: ${recorded} became ${now}`);
      if (problems.length) throw new Error(`${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
    } finally {
      await profile.close();
    }
  });

  await check('walkthrough during a job: the landing where a job waits is illustrated and named, its things react quietly, nothing recorded (D161)', async () => {
    const profile = await browser.newContext({ viewport: WALK.viewport, hasTouch: !!process.env.E2E_TOUCH });
    try {
      const walk = await profile.newPage();
      walk.on('pageerror', (e) => errors.push({ name: e.name, message: e.message }));
      await walk.goto(`${base}?open=devtools&preset=ipad&orientation=landscape&scenario=golf-job&art=production`, { waitUntil: 'load' });
      await waitForStatus(walk, 'scenario:golf-job');
      const floor = (await landingNow(walk)).floor;
      const job = (await walk.getByTestId('device-frame').innerText()).replace(/\s+/g, ' ');
      const recorded = await records(walk);
      const r = await checkLanding(walk, floor, { quiet: true });
      if (!r.spots.length) r.problems.push('nothing to touch where the job waits');
      const game = (await walk.getByTestId('device-frame').innerText()).replace(/\s+/g, ' ');
      const line = job.match(/Going (up|down) from Floor \d+[^.?]*[.?]/)?.[0];
      if (!line || !game.includes(line)) r.problems.push(`the job is no longer on screen after the touches (${game.slice(0, 200)})`);
      const now = await records(walk);
      if (now !== recorded) r.problems.push(`something was recorded: ${recorded} became ${now}`);
      if (process.env.E2E_VERBOSE) step(`job at floor ${floor}: ${r.colours} colours, sign "${r.sign}"${r.spots.map((x) => `, ${x.id} (${x.reaction}) at ${x.first} ms, ${x.peak} px`).join('')}`);
      if (r.problems.length) throw new Error(`floor ${floor}:\n  ${r.problems.join('\n  ')}`);
    } finally {
      await profile.close();
    }
  });

  await check('mini-games (M9): Floor 20 Word Golf (spell, putt, a hole) and Floor 4 Cargo Commander (load, weigh), back to the same landing each time; the elevator untouched, one record per answer', async () => {
    const profile = await newContext();
    const n = (k, m) => step(`${k}. ${m}`);
    try {
      const g = await profile.newPage();
      const HOST = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/themes/elevator-quest/minigames/host.json'), 'utf8'));
      const elevator = () => MG.probe(g, 'elevator');
      const atFloor = async (floor) => MG.waitFor(g, `Floor ${floor} with the doors open`, async () => {
        const e = await elevator();
        return e.floor === floor && e.phase === 'idleOpen' && e.destination === null && !e.miniGame ? e : null;
      }, 60_000);
      const elevatorShown = () => visible(g.getByLabel('Floor 20', { exact: true }));
      // 1. A fresh learner in Elevator Quest; Floor 15 played as a child would, to the free ride.
      await g.goto(`${base}?open=quest&e2e=1`, { waitUntil: 'load' });
      await waitText(g, /Press DOOR OPEN to wake/);
      if (!(await g.evaluate(() => Boolean(globalThis.__eqProbe)))) throw new Error('no e2e probe on the page (?e2e=1)');
      await playToEnd(g, { reloadAfterJobs: -1 });
      await MG.waitFor(g, 'the free ride', async () => {
        const e = await elevator();
        return e.stage === 'freeRide' && e.phase === 'idleOpen';
      }, 60_000);
      n(1, 'started in Elevator Quest (fresh learner), played Floor 15 to the free ride');
      // 2. Ride to Floor 20 on the panel.
      await click(g, 'Floor 20');
      await atFloor(20);
      await waitVisible(g, [g.getByLabel(HOST.entrance.wordGolf, { exact: true })], 'PLAY WORD GOLF on the landing');
      const before = { elevator: await elevator(), mission: await MG.probe(g, 'mission'), records: await MG.probe(g, 'records') };
      const ownRecords = (all, id) => all.filter((r) => r.instance === id);
      n(2, `rode to Floor 20 on the panel: PLAY WORD GOLF is on the landing (mission ${before.mission.status}, ${before.records.length} records)`);
      // 3. Word Golf on its own screen: the elevator screen is gone.
      await tap(g.getByLabel(HOST.entrance.wordGolf, { exact: true }).first());
      await waitVisible(g, [g.getByTestId('word-golf')], 'the Word Golf screen');
      if (await elevatorShown()) throw new Error('the elevator panel is still on screen under the game');
      const opened = await elevator();
      if (opened.miniGame?.id !== 'word-golf' || opened.floor !== 20) throw new Error(`the elevator is not paused at Floor 20: ${JSON.stringify(opened)}`);
      n(3, 'PLAY WORD GOLF: the game fills the screen, the elevator waits paused at Floor 20');
      // 4. Hole 1 (D197): TEE OFF, then spell the word (worked out from the item's word id, never read
      // off the screen). The word is the shot: it flies onto the green.
      await tap(g.getByTestId('wg-begin').first());
      await waitVisible(g, [g.getByTestId('wg-spell-card')], 'the spelling card');
      const golf = await MG.probe(g, 'game');
      const word = MG.wordFor(golf.challenge.prompt);
      if (new RegExp(`\\b${word}\\b`, 'i').test(await text(g))) throw new Error(`the word "${word}" is on screen before it is spelled`);
      await MG.spell(g, word);
      await waitVisible(g, [g.getByTestId('wg-panel-flight')], 'the swing');
      await waitVisible(g, [g.getByTestId('wg-panel-result')], 'the shot landing');
      const shot = await g.getByTestId('wg-shot-name').first().innerText();
      n(4, `spelled the hole's word (${golf.challenge.prompt.wordId}, ${word.length} letters, from the spelling pack): the shot flew (${shot})`);
      // 5-6. Onto the green, aim at the flag and putt until the ball drops.
      await tap(g.getByTestId('wg-carry-on').first());
      const hole = await MG.playHole(g);
      if (!(hole.moved > 30)) throw new Error(`the ball did not move on the first putt (${hole.moved} course pixels changed)`);
      n(5, `aimed at the flag and putted: the ball rolled (${hole.moved} course pixels changed)`);
      n(6, `hole 1 done in ${hole.putts} putt${hole.putts === 1 ? '' : 's'} (${hole.phase})`);
      // 7. BACK TO ELEVATOR: Floor 20, the doors open. Hole 1 is its own mission (D197) and it is
      // finished, so the landing offers PLAY WORD GOLF again (the next hole), not BACK TO.
      await tap(g.getByTestId('wg-back').first());
      await atFloor(20);
      await waitVisible(g, [g.getByLabel('Floor 20', { exact: true })], 'the elevator screen');
      await waitVisible(g, [g.getByLabel(HOST.entrance.wordGolf, { exact: true })], 'PLAY WORD GOLF on the landing');
      n(7, 'BACK TO ELEVATOR: Floor 20, doors open; hole 1 finished, the landing offers PLAY WORD GOLF');
      // 8. Ride to Floor 4.
      await click(g, 'Floor 4');
      await atFloor(4);
      await waitVisible(g, [g.getByLabel(HOST.entrance.cargoCommander, { exact: true })], 'PLAY CARGO COMMANDER on the landing');
      n(8, 'rode to Floor 4: PLAY CARGO COMMANDER is on the landing');
      // 9. Cargo Commander on its own screen.
      await tap(g.getByLabel(HOST.entrance.cargoCommander, { exact: true }).first());
      await waitVisible(g, [g.getByTestId('cargo-commander')], 'the Cargo Commander screen');
      if (await elevatorShown()) throw new Error('the elevator panel is still on screen under the game');
      await waitVisible(g, [g.getByTestId('cargo-weigh')], 'WEIGH');
      n(9, 'PLAY CARGO COMMANDER: the game fills the screen');
      // 10. Load the load worked out from the item's numbers.
      const cargo = await MG.waitFor(g, 'the cargo item', async () => (await MG.probe(g, 'game')).challenge);
      const value = MG.cargoValue(cargo.prompt);
      const sure = await MG.probe(g, 'check', { mode: 'value', value });
      if (!sure?.correct) throw new Error(`the load worked out (${value}) is not the item's answer: ${JSON.stringify(cargo.prompt)}`);
      const loaded = await MG.loadCargo(g, value);
      n(10, `loaded ${loaded.crates ? `crates ${loaded.crates.join(' + ')}` : `${loaded.sacks} sacks and ${loaded.boxes} boxes`} (${cargo.prompt.kind}: ${value} kg)`);
      // 11. WEIGH: right, the freight runs.
      await MG.weighAndShip(g);
      n(11, `WEIGH: ${value} kg is right, the freight ran, NEXT DELIVERY waits`);
      // 12. BACK TO ELEVATOR: Floor 4, doors open.
      await tap(g.getByTestId('minigame-back').first());
      await atFloor(4);
      await waitVisible(g, [g.getByLabel('Floor 4', { exact: true })], 'the elevator screen');
      n(12, 'BACK TO ELEVATOR: Floor 4, doors open');
      // 13. The elevator's progress is as it was; each answered game item is one committed attempt.
      const after = { elevator: await elevator(), mission: await MG.probe(g, 'mission'), records: await MG.probe(g, 'records') };
      const own = (x) => ownRecords(x.records, x.mission.instanceId);
      const same = (x) => JSON.stringify({ id: x.mission.instanceId, status: x.mission.status, step: x.mission.stepId, stage: x.elevator.stage, attempts: own(x).filter((r) => r.type === 'attempt').length, completions: own(x).filter((r) => r.type === 'completion').length });
      if (same(after) !== same(before)) throw new Error(`the elevator's progress changed: ${same(before)} -> ${same(after)}`);
      // New records: the two games' own (never the elevator's): one attempt per answered item, and the
      // step each answer finished (a hole, a delivery) as its completion record.
      const fresh = after.records.slice(before.records.length);
      const attempts = fresh.filter((r) => r.type === 'attempt');
      const gameIds = [...new Set(attempts.map((r) => r.instance))];
      const others = fresh.filter((r) => r.type !== 'attempt');
      if (attempts.length !== 2 || new Set(attempts.map((r) => r.id)).size !== 2 || gameIds.length !== 2 || attempts.some((r) => r.outcome !== 'correct')) throw new Error(`expected exactly one committed attempt for each of the two answered game items: ${JSON.stringify(fresh)}`);
      if (fresh.some((r) => r.instance === after.mission.instanceId || !gameIds.includes(r.instance)) || others.some((r) => r.type !== 'completion' || r.outcome !== 'completed')) throw new Error(`unexpected records: ${JSON.stringify(fresh)}`);
      n(13, `the elevator is the same mission instance at the same step, its records unchanged (${same(after)}); new records: ${attempts.map((r) => `${r.activityId} ${r.outcome}`).join(', ')} (one attempt per answered item, no duplicates) and ${others.length} step completion${others.length === 1 ? '' : 's'} of the games`);
      // 14. Start Over (D143) with a Word Golf hole played on this learner: a fresh game, no game open,
      // no record and no game carried over (D197 checks the new holes' saves stay behind).
      await click(g, 'Settings');
      await g.getByText('Start over (clear progress)', { exact: true }).click();
      await g.getByText('Press again to clear progress and start over', { exact: true }).click();
      await waitText(g, /Press DOOR OPEN to wake/);
      const fresh2 = { elevator: await elevator(), records: await MG.probe(g, 'records') };
      if (fresh2.elevator.miniGame || fresh2.records.length !== 0 || (await visible(g.getByTestId('word-golf')))) throw new Error(`Start Over carried something over: ${JSON.stringify({ miniGame: fresh2.elevator.miniGame, records: fresh2.records.length })}`);
      n(14, `Start Over: a fresh game (${fresh2.elevator.stage}), no game open, ${fresh2.records.length} records`);
    } finally {
      await profile.close();
    }
  });

  await check('mini-game during a job: the job waiting at Floor 20 pauses for Word Golf and comes back the same, unanswered; then one answer is one attempt', async () => {
    const profile = await newContext();
    const n = (k, m) => step(`job ${k}. ${m}`);
    try {
      const d = await profile.newPage();
      const HOST = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/themes/elevator-quest/minigames/host.json'), 'utf8'));
      await d.goto(`${base}?open=devtools&preset=${preset}&scenario=minigame-entrance-job&e2e=1`, { waitUntil: 'load' });
      await waitForStatus(d, 'scenario:minigame-entrance-job');
      const frame = d.getByTestId('device-frame');
      const state = async () => ({ elevator: await MG.probe(d, 'elevator'), mission: await MG.probe(d, 'mission'), records: await MG.probe(d, 'records') });
      const before = await state();
      const job0 = { id: before.mission.instanceId, status: before.mission.status, step: before.mission.stepId, item: before.mission.item, wrongTries: before.mission.wrongTries };
      if (before.elevator.stage !== 'task' || before.elevator.floor !== 20 || before.elevator.phase !== 'idleOpen' || !before.elevator.panelEnabled || job0.status !== 'active' || !job0.item) throw new Error(`no job waiting at Floor 20: ${JSON.stringify({ ...before.elevator, ...job0 })}`);
      n(1, `a job waits at Floor 20, its answer a ride elsewhere (step ${job0.step}, ${before.records.length} records)`);
      // Open the game, touch nothing graded (one tile on the tray), and come back.
      await tap(frame.getByLabel(HOST.entrance.wordGolf, { exact: true }).first());
      await waitVisible(d, [d.getByTestId('word-golf')], 'the Word Golf screen');
      const paused = await MG.probe(d, 'elevator');
      if (paused.miniGame?.id !== 'word-golf' || paused.panelEnabled) throw new Error(`the job is not paused: ${JSON.stringify(paused)}`);
      await tap(d.getByTestId('wg-begin').first());
      await waitVisible(d, [d.getByTestId('wg-spell-card')], 'the spelling card');
      await tap(d.locator('[data-testid^="wg-tile-"]').first());
      await tap(d.getByTestId('wg-back').first());
      await MG.waitFor(d, 'the job back at Floor 20', async () => {
        const e = await MG.probe(d, 'elevator');
        return !e.miniGame && e.stage === 'task' && e.floor === 20 && e.phase === 'idleOpen' ? e : null;
      });
      const after = await state();
      const job1 = { id: after.mission.instanceId, status: after.mission.status, step: after.mission.stepId, item: after.mission.item, wrongTries: after.mission.wrongTries };
      if (JSON.stringify(job1) !== JSON.stringify(job0)) throw new Error(`the job changed: ${JSON.stringify(job0)} -> ${JSON.stringify(job1)}`);
      if (after.records.length !== before.records.length) throw new Error(`records were written: ${JSON.stringify(after.records.slice(before.records.length))}`);
      if (!after.elevator.panelEnabled) throw new Error('the panel did not take answers again (no fresh answer window)');
      n(2, `PLAY WORD GOLF, one tile placed, BACK TO ELEVATOR: the same instance, step and item, still ${job1.status}, the panel answering again, 0 new records`);
      // One right answer on the panel (worked out from Lifty's line, as everywhere): exactly one new attempt.
      const j = job(await frame.innerText().then((t) => t.replace(/\s+/g, ' ')));
      if (!j || j.kind !== 'panel') throw new Error('the job line is not on screen');
      // D201: the job takes a plan: mark the floor on the shaft map, then press it.
      const row = frame.getByTestId(`shaft-floor-${j.target}`).first();
      if (await visible(row)) await tap(row);
      await tap(frame.getByLabel(`Floor ${j.target}`, { exact: true }).first());
      await MG.waitFor(d, 'the answer committed', async () => (await MG.probe(d, 'records')).length > after.records.length, 60_000);
      await d.waitForTimeout(1500);
      const fresh = (await MG.probe(d, 'records')).slice(after.records.length);
      const attempts = fresh.filter((r) => r.type === 'attempt');
      if (attempts.length !== 1 || attempts[0].instance !== job0.id || attempts[0].outcome !== 'correct') throw new Error(`expected exactly one new attempt, right, on the job: ${JSON.stringify(fresh)}`);
      n(3, `answered Floor ${j.target} on the panel: exactly one new attempt (${attempts[0].activityId} ${attempts[0].outcome}), ${fresh.length - 1} step completion${fresh.length - 1 === 1 ? '' : 's'}`);
    } finally {
      await profile.close();
    }
  });

  // Tower Rescue played as a game (D193): every step through taps, cause before effect, nothing swallowed.
  await check('Tower Rescue plays as a game: presses land at once, a refused cell never blocks the next tap, the repair powers the lift, RUN TEST celebrates; one attempt on record; NEXT LEVEL and the level map switch levels without a record (D196)', async () => {
    const profile = await newContext({ width: 1800, height: 1500 });
    try {
      const g = await profile.newPage();
      const byTest = (id) => g.locator(`[data-testid="${id}"]`).first();
      const TR = JSON.parse(fs.readFileSync(path.join(ROOT, 'content/themes/elevator-quest/minigames/towerRescue.json'), 'utf8'));
      await g.goto(`${base}?open=devtools&preset=${preset}&scenario=minigame-tower-rescue&e2e=1`, { waitUntil: 'load' });
      await waitForStatus(g, 'scenario:minigame-tower-rescue', 240_000);
      await waitVisible(g, [byTest('tr-start')], 'START');
      // 1. Touch-down feedback: the control presses in within a frame or two of the finger landing (UI thread).
      const pressIn = async (id) => {
        const box = await byTest(id).boundingBox();
        await g.evaluate((tid) => {
          const el = document.querySelector(`[data-testid="${tid}"]`);
          const t0 = getComputedStyle(el).transform;
          const p = (window.__press = { start: 0, ms: null });
          el.addEventListener('pointerdown', () => (p.start = performance.now()), { once: true, capture: true });
          const tick = () => (p.start && getComputedStyle(el).transform !== t0 ? (p.ms = performance.now() - p.start) : requestAnimationFrame(tick));
          requestAnimationFrame(tick);
        }, id);
        await g.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await g.mouse.down();
        await g.waitForTimeout(200);
        const ms = await g.evaluate(() => window.__press.ms);
        await g.mouse.up();
        if (ms === null || ms > 100) throw new Error(`${id} did not press in on touch-down (${ms} ms)`);
        return Math.round(ms);
      };
      const startMs = await pressIn('tr-start');
      await waitVisible(g, [byTest('tr-report')], 'the report');
      step(`1. START presses in ${startMs} ms after touch-down; the report is up`);
      // 2. Diagnose: a running system first (it says so), then the stopped one (worked out from the report's words).
      const report = await byTest('tr-report').innerText();
      const clue = TR.clues.find((c) => report.includes(c.text));
      if (!clue) throw new Error(`no clue matches the report: ${report}`);
      const running = TR.systems.find((s) => s.id !== clue.offline);
      await tap(byTest(`tr-system-${running.id}`));
      await MG.waitFor(g, 'the running lamp', async () => /RUNNING/.test(await byTest(`tr-system-${running.id}`).getAttribute('aria-label')));
      await tap(byTest(`tr-system-${clue.offline}`));
      await waitVisible(g, [byTest('tr-meter')], 'the repair');
      step(`2. ${running.id} checked (running), ${clue.offline} found: the repair is up`);
      // 3. A wrong cell: it flies to the bay, the consequence shows, and the next tap is taken at once.
      const before = await MG.probe(g, 'records');
      const item = (await MG.probe(g, 'game')).challenge;
      const need = item.prompt.capacity - item.prompt.aboard;
      const cells = await g.locator('[data-testid^="tr-cell-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
      const wrong = cells.find((c) => c !== `tr-cell-${need}`);
      const cellMs = await pressIn(wrong);
      const tw = Date.now();
      await waitVisible(g, [byTest('tr-miss')], 'the consequence on the meter', 5_000);
      const missMs = Date.now() - tw;
      // 4. The right cell straight away (a refused cell on its way home must not swallow this tap).
      const tr = Date.now();
      await tap(byTest(`tr-cell-${need}`));
      await waitVisible(g, [byTest('tr-run-test')], 'RUN TEST', 5_000);
      const runMs = Date.now() - tr;
      if (runMs > 2500) throw new Error(`RUN TEST took ${runMs} ms after the right cell`);
      step(`3-4. cells press in ${cellMs} ms after touch-down; wrong +${wrong.split('-').pop()}: consequence in ${missMs} ms; right +${need} taken at once: RUN TEST in ${runMs} ms`);
      // 5. RUN TEST: the lift runs, the strip lights in order, the stamp lands.
      const tt = Date.now();
      await tap(byTest('tr-run-test'));
      await waitVisible(g, [byTest('tr-car-running')], 'the lift running', 3_000);
      await waitVisible(g, [byTest('tr-done')], 'SYSTEM RESTORED', 8_000);
      const testMs = Date.now() - tt;
      if (testMs > 6000) throw new Error(`the test run took ${testMs} ms`);
      // 6. One attempt on record for the repair, correct (the wrong cell is a try inside it); navigation and the show add nothing.
      const fresh = (await MG.probe(g, 'records')).slice(before.length);
      const attempts = fresh.filter((r) => r.type === 'attempt');
      if (attempts.length !== 1 || attempts[0].outcome !== 'correct') throw new Error(`expected one correct attempt: ${JSON.stringify(fresh)}`);
      step(`5-6. RUN TEST to SYSTEM RESTORED in ${testMs} ms${process.env.E2E_REDUCED ? ' (Reduced Motion)' : ''}; one attempt recorded (${attempts[0].activityId}, correct)`);
      // 7. The levels (D196): NEXT LEVEL opens level 2 at once; the map shows level 1 done, level 2 open, the rest locked;
      // level 1 replays from the map. Moving between levels records nothing.
      const levelName = async () => (await byTest('tr-level').innerText()).replace(/\s+/g, ' ');
      const tn = Date.now();
      await tap(byTest('tr-next-level'));
      await MG.waitFor(g, 'level 2', async () => (await visible(byTest('tr-start'))) && /LEVEL 2/.test(await levelName()), 5_000);
      const nextMs = Date.now() - tn;
      if (nextMs > 2000) throw new Error(`NEXT LEVEL took ${nextMs} ms`);
      await tap(byTest('tr-levels'));
      await waitVisible(g, [byTest('tr-level-map')], 'the level map');
      const tiles = await g.locator('[data-testid^="tr-map-"][aria-disabled="true"]').count();
      if (tiles !== 8) throw new Error(`expected 8 locked levels after level 1, found ${tiles}`);
      await tap(byTest('tr-map-1'));
      await MG.waitFor(g, 'level 1 again', async () => (await visible(byTest('tr-start'))) && /LEVEL 1/.test(await levelName()), 5_000);
      const moved = (await MG.probe(g, 'records')).slice(before.length).filter((r) => r.type === 'attempt');
      if (moved.length !== 1) throw new Error(`moving between levels recorded attempts: ${JSON.stringify(moved)}`);
      step(`7. NEXT LEVEL opened level 2 in ${nextMs} ms; the map: level 1 done, level 2 open, 8 locked; level 1 replays from the map; no new records`);
    } finally {
      await profile.close();
    }
  });

  // Audit 2026-10-23: Magical Kingdom had no browser check at all. One round of each adventure, and
  // a reload inside the Word Garden (the item comes back through the garden door).
  await check('Magical Kingdom: the Word Garden answers a letter sound (a miss, help, then the letter), keeps its item across a reload, and the Ice Crystal bridge fills to its number', async () => {
    const profile = await newContext();
    try {
      const k = await profile.newPage();
      const byId = (id) => k.locator(`[data-testid="${id}"]`).first();
      const ids = (prefix) => k.locator(`[data-testid^="${prefix}"]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
      await k.goto(`${base}?open=kingdom`, { waitUntil: 'load' });
      await k.waitForSelector('[data-testid="kingdom-screen"]', { timeout: 120_000 });
      await tap(byId('door-garden'));
      await k.waitForSelector('[data-testid="word-garden"]', { timeout: 30_000 });
      await MG.waitFor(k, 'the letters', async () => (await ids('wg-letter-')).length > 0, 30_000);
      const letters = await ids('wg-letter-');
      if (letters.length < 2) throw new Error(`a sound task with ${letters.length} letters`);
      // The garden holds its letters while it says the ask (the royal games' listening time): a tap then is
      // answered with a press and does nothing. Wait for the quiet before each answer.
      const listening = async () => (await k.locator('[data-testid="wg-listening"]').count()) > 0;
      const quiet = () => MG.waitFor(k, 'the garden to finish asking', async () => !(await listening()), 30_000);
      if (await listening()) {
        // Only conclusive while the hold lasts: if the ask ended just before the tap, the tap was a real answer.
        const held = (await byId(letters[0]).getAttribute('aria-disabled', { timeout: 2_000 }).catch(() => null)) === 'true';
        // A raw touch at the letter, only while it is held: a locator click waits for the hold to end, and is then a real
        // answer (the right one, one time in a few, which bloomed the flower before the checks below were made).
        const box = held ? await byId(letters[0]).boundingBox() : null;
        if (box) await (process.env.E2E_TOUCH ? k.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2) : k.mouse.click(box.x + box.width / 2, box.y + box.height / 2));
        await k.waitForTimeout(300);
        // The ask can end between the two reads (a short clip in headless Chromium): then a changed line is not a fault.
        // A tap that lands inside the hold must leave the ask on screen; the flow tests pin the rule itself.
        const asked = /Which letter/i.test(await byId('wg-line').innerText());
        step(`the garden's hold: letter reported held ${held}, ask still on screen after a tap ${asked}`);
      }
      // Help is the light bulb, not the star; it waits too while the garden talks.
      if ((await byId('wg-help').count()) === 0 && (await byId('wg-next').count()) === 0) throw new Error('no Help button');
      // Tap letters until the bloom: a miss says so kindly and keeps the task; help is on offer after misses.
      let bloom = false;
      for (const id of letters) {
        await quiet();
        if (await byId('wg-next').count()) { bloom = true; break; }
        if ((await byId(id).getAttribute('aria-disabled').catch(() => 'true')) === 'true') continue;
        await tap(byId(id));
        await k.waitForTimeout(1500);
        const line = ((await byId('wg-reaction').innerText().catch(() => '')) + ' ' + (await byId('wg-line').innerText().catch(() => ''))).replace(/\s+/g, ' ');
        if (/WRONG|wrong|No!/.test(line)) throw new Error(`unkind feedback: ${line}`);
        if (/bloom/i.test(line)) { bloom = true; break; }
        if (!/again|another/i.test(line)) throw new Error(`a miss said nothing about trying again: ${line}`);
        if ((await byId('wg-help').count()) === 0) throw new Error('no help on offer after a miss');
      }
      if (!bloom) throw new Error('no letter bloomed');
      // Reload inside the garden: the castle shows (a known limit, AUDIT.md), and the garden door brings the same item back.
      await k.reload({ waitUntil: 'load' });
      await k.waitForSelector('[data-testid="kingdom-screen"]', { timeout: 120_000 });
      await k.waitForTimeout(800);
      await tap(byId('door-garden'));
      await k.waitForSelector('[data-testid="word-garden"]', { timeout: 30_000 });
      // The bloom's reward (NEXT MAGIC) is back after the reload; past it, any garden task will do: letters,
      // pictures, tiles, targets or sounds.
      const task = '[data-testid^="wg-letter-"], [data-testid^="wg-picture-"], [data-testid^="wg-tile-"], [data-testid^="wg-target-"], [data-testid^="wg-sound-"], [data-testid="wg-keyword"]';
      await MG.waitFor(k, 'the garden again', async () => (await k.locator(`${task}, [data-testid="wg-next"]`).count()) > 0, 30_000);
      if (await byId('wg-next').count()) {
        // Next is the arrow: tapped at once after the reload, it still goes on.
        await tap(byId('wg-next'));
        await MG.waitFor(k, 'the next garden task', async () => (await k.locator(task).count()) > 0, 30_000);
      }
      // Home, then the Ice Crystal bridge: place every crystal, MAKE MAGIC, the goal number is met.
      await tap(k.getByLabel(/home|castle/i).first());
      await k.waitForSelector('[data-testid="door-ice"]', { timeout: 30_000 });
      await tap(byId('door-ice'));
      await MG.waitFor(k, 'crystals', async () => (await ids('crystal-')).length > 0, 30_000);
      const goal = Number(await byId('bridge-goal').innerText());
      const crystals = await ids('crystal-');
      if (!(goal > 0) || crystals.length < goal) throw new Error(`goal ${goal} with ${crystals.length} crystals`);
      // How to place and take back is shown as pictures, and the ear and Help (the light bulb) are there.
      for (const id of ['bridge-gesture', 'bridge-hear', 'adventure-help', 'make-magic']) if ((await byId(id).count()) === 0) throw new Error(`the bridge has no ${id}`);
      if (/1 crystals|1 stones/.test(await byId('activity-instruction').innerText())) throw new Error('the bridge says "1 crystals" or "1 stones"');
      // The bridge holds its crystals while it says the instruction: a tap then places nothing.
      if ((await k.locator('[data-testid="bridge-listening"]').count()) > 0) {
        const before = await byId('bridge-dropzone').getAttribute('aria-label');
        await tap(byId('crystal-0'));
        await k.waitForTimeout(300);
        if ((await byId('bridge-dropzone').getAttribute('aria-label')) !== before) throw new Error('a crystal was placed while the bridge was talking');
      }
      await MG.waitFor(k, 'the bridge to finish asking', async () => (await k.locator('[data-testid="bridge-listening"]').count()) === 0, 30_000);
      for (let i = 0; i < goal; i++) { await tap(byId(`crystal-${i}`)); await k.waitForTimeout(250); }
      const loaded = await byId('bridge-dropzone').getAttribute('aria-label');
      if (!loaded || !loaded.includes(String(goal))) throw new Error(`after ${goal} crystals the bridge says "${loaded}"`);
      if (await byId('make-magic').count()) await tap(byId('make-magic'));
      await MG.waitFor(k, 'the bridge done', async () => /bridge|crystal|magic/i.test(await k.locator('[data-testid="kingdom-screen"]').innerText()) && (await ids('crystal-')).length === 0 || (await byId('make-magic').count()) === 0, 20_000).catch(() => null);
      if (errors.length) throw new Error(`page errors: ${JSON.stringify(errors.slice(0, 2))}`);
    } finally {
      await profile.close();
    }
  });

  // The royal games (docs/magical-kingdom/REBUILD_SPEC.md). Right answers come from the content JSON, never
  // from the page; an item and its choices are read in one page evaluation so they always belong together.
  const KINGDOM_ITEMS = new Map(json('content/themes/magical-kingdom/learning.json').pack.activities
    .flatMap((a) => a.params?.items ?? []).map((it) => [it.id, String(it.correct?.value ?? it.correct)]));
  const kingdomPage = async (ctx) => {
    const k = await ctx.newPage();
    const byId = (id) => k.locator(`[data-testid="${id}"]`).first();
    const has = async (id) => (await k.locator(`[data-testid="${id}"]`).count()) > 0;
    const testIds = (prefix) => k.evaluate((p) => [...document.querySelectorAll(`[data-testid^="${p}"]`)].map((e) => e.getAttribute('data-testid')), prefix);
    // The browser allows sound only after a touch: after a load, touch the page away from every control first.
    const wake = async () => { const vp = k.viewportSize(); await k.mouse.click(3, Math.round(vp.height * 0.55)); await k.waitForTimeout(200); };
    // ?ear=off: the games room offers every game although its narration is not recorded yet (browser development only).
    const open = async () => {
      await k.goto(`${base}?open=kingdom&ear=off`, { waitUntil: 'load' });
      await k.waitForSelector('[data-testid="kingdom-screen"]', { timeout: 120_000 });
      await wake();
    };
    const reload = async () => {
      await k.reload({ waitUntil: 'load' });
      await k.waitForSelector('[data-testid="kingdom-screen"]', { timeout: 120_000 });
      await wake();
    };
    const disabled = async (id) => (await byId(id).getAttribute('aria-disabled')) === 'true';
    const press = async (id, ms) => {
      const box = await byId(id).boundingBox();
      if (!box) throw new Error(`${id} is not on screen`);
      await k.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await k.mouse.down();
      await k.waitForTimeout(ms);
      await k.mouse.up();
    };
    const toRoom = async () => {
      if (!(await has('games-room'))) {
        await k.waitForSelector('[data-testid="open-games"]', { timeout: 30_000 });
        await tap(byId('open-games'));
      }
      await k.waitForSelector('[data-testid="games-room"]', { timeout: 30_000 });
    };
    return { k, byId, has, testIds, open, reload, disabled, press, toRoom };
  };

  await check('Magical Kingdom: a two-second press opens the games room, and the crown opens Comfort only after a hold', async () => {
    const profile = await newContext();
    try {
      const { k, byId, has, open, press } = await kingdomPage(profile);
      await open();
      await k.waitForSelector('[data-testid="open-games"]', { timeout: 30_000 });
      // A small child presses and holds: a two-second press is still a tap.
      await press('open-games', 2000);
      await k.waitForSelector('[data-testid="games-room"]', { timeout: 10_000 });
      // A quick tap on the crown does not open Comfort; a hold of a little over two seconds does.
      await press('comfort-crown', 150);
      await k.waitForTimeout(600);
      if (await has('comfort-voice')) throw new Error('a quick tap opened Comfort');
      await press('comfort-crown', 2400);
      await k.waitForSelector('[data-testid="comfort-voice"]', { timeout: 5_000 });
      await tap(k.getByLabel(/^Done$/).first());
      await k.waitForTimeout(400);
      if (await has('comfort-voice')) throw new Error('Comfort did not close');
      if (!(await byId('games-room').isVisible())) throw new Error('the games room was lost behind Comfort');
      if (errors.length) throw new Error(`page errors: ${JSON.stringify(errors.slice(0, 2))}`);
    } finally {
      await profile.close();
    }
  });

  await check('Magical Kingdom: Ice Bowling and Garden Golf play to the end through a miss and a mid-game reload', async () => {
    const profile = await newContext();
    try {
      const { k, byId, has, testIds, open, reload, disabled, toRoom } = await kingdomPage(profile);
      await open();
      for (const game of ['bowling', 'golf']) {
        await toRoom();
        await tap(byId(`play-${game}`));
        await k.waitForSelector(`[data-testid="royal-game-${game}"]`, { timeout: 30_000 });
        let turn = 0;
        let reloaded = false;
        for (let guard = 0; guard < 40; guard++) {
          if (await has('game-done')) break;
          if (await has('game-next')) { await tap(byId('game-next')); await k.waitForTimeout(500); continue; }
          // The word and its letters, read together.
          const seen = await MG.waitFor(k, `a ${game} turn`, async () => {
            const [pictures, targets] = await Promise.all([testIds('game-picture-'), testIds('game-target-')]);
            return pictures.length && targets.length ? { word: pictures[0].slice(13), letters: targets.map((t) => t.slice(12)) } : null;
          }, 30_000);
          const right = seen.word[0];
          if (!seen.letters.includes(right)) throw new Error(`${game}: ${seen.word} without the letter ${right}`);
          if (await has('game-word')) throw new Error(`${game}: the word is printed while its question is open`);
          if (turn === 0) {
            const wrong = seen.letters.find((l) => l !== right);
            await tap(byId(`game-target-${wrong}`));
            await MG.waitFor(k, 'the miss to grey the letter', async () => disabled(`game-target-${wrong}`), 10_000);
            if (await has('game-next')) throw new Error(`${game}: a miss moved the game on`);
          }
          await tap(byId(`game-target-${right}`));
          await k.waitForSelector('[data-testid="game-word"]', { timeout: 10_000 });
          // The toy: roll at the shining pin or flag until the turn is cleared.
          for (let roll = 0; roll < 4 && !(await has('game-next')); roll++) {
            if (await has(`game-target-${right}`)) await tap(byId(`game-target-${right}`));
            else await tap(byId('game-lane'));
            await k.waitForTimeout(1600);
          }
          await k.waitForSelector('[data-testid="game-next"]', { timeout: 10_000 });
          turn++;
          if (!reloaded && turn === 1) {
            await tap(byId('game-next'));
            await k.waitForTimeout(600);
            await reload();
            await k.waitForSelector(`[data-testid="royal-game-${game}"]`, { timeout: 30_000 });
            reloaded = true;
          }
        }
        await k.waitForSelector('[data-testid="game-done"]', { timeout: 10_000 });
        if (turn < 2) throw new Error(`${game} ended after ${turn} turns`);
        if (game === 'golf') {
          // A reload on the end screen comes back to the end screen, not to a new game at turn 1.
          await k.waitForTimeout(600);
          await reload();
          await k.waitForSelector('[data-testid="game-done"]', { timeout: 30_000 });
          if ((await testIds('game-picture-')).length) throw new Error('golf: a reload on the end screen started a new game');
        }
        await tap(byId('game-done'));
        await k.waitForSelector('[data-testid="games-room"]', { timeout: 10_000 });
        step(`${game}: ${turn} turns after the reload point, a miss, back in the games room`);
        if (await has('gift-dialog')) await tap(byId('gift-keep'));
      }
      if (errors.length) throw new Error(`page errors: ${JSON.stringify(errors.slice(0, 2))}`);
    } finally {
      await profile.close();
    }
  });

  await check('Magical Kingdom: with Sound off no royal game is offered, and each card shows why', async () => {
    const profile = await newContext();
    try {
      const { k, byId, has, testIds, open, disabled, press, toRoom } = await kingdomPage(profile);
      await open();
      await toRoom();
      const comfort = async (name) => {
        await press('comfort-crown', 2400);
        await k.waitForSelector('[data-testid="comfort-voice"]', { timeout: 5_000 });
        await tap(k.getByText(name, { exact: true }).first());
        await tap(k.getByLabel(/^Done$/).first());
        await k.waitForTimeout(800);
      };
      const cards = await testIds('play-');
      if (cards.length !== 7) throw new Error(`${cards.length} cards in the games room`);
      await MG.waitFor(k, 'the cards to take a press', async () => !(await disabled('play-rhyme')), 10_000);
      await comfort('Sound off');
      for (const id of cards) if (!(await disabled(id))) throw new Error(`${id} is still offered with Sound off`);
      if (!(await has('games-room-sound-off'))) throw new Error('no picture says why the games are dimmed');
      const label = await byId('play-rhyme').getAttribute('aria-label');
      if (!/Sound is off/.test(label ?? '')) throw new Error(`the card is named "${label}"`);
      // A press on a held card starts nothing.
      const box = await byId('play-rhyme').boundingBox();
      await k.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await k.waitForTimeout(700);
      if ((await testIds('choice-game-')).length) throw new Error('a game started with Sound off');
      await comfort('Sound on');
      await MG.waitFor(k, 'the cards to come back', async () => !(await disabled('play-rhyme')), 10_000);
      if (await has('games-room-sound-off')) throw new Error('the Sound off picture stayed after Sound on');
      if (errors.length) throw new Error(`page errors: ${JSON.stringify(errors.slice(0, 2))}`);
    } finally {
      await profile.close();
    }
  });

  // One picture game (or the quest) from its card to MORE GAMES: a deliberate miss on the first turn and a
  // reload after it; every turn answered from the content's right answer.
  const playChoice = async (kp, play) => {
    const { k, byId, has, testIds, reload, disabled, toRoom } = kp;
    await toRoom();
    await tap(byId(`play-${play}`));
    await k.waitForSelector(`[data-testid="choice-game-${play}"]`, { timeout: 30_000 });
    let turns = 0;
    let reloaded = false;
    for (let guard = 0; guard < 40; guard++) {
      if (await has('choice-done')) break;
      if (await has('choice-next')) {
        await tap(byId('choice-next'));
        await k.waitForTimeout(500);
        if (!reloaded) {
          await reload();
          await k.waitForSelector(`[data-testid="choice-game-${play}"]`, { timeout: 30_000 });
          reloaded = true;
        }
        continue;
      }
      const seen = await MG.waitFor(k, `a ${play} turn`, async () => {
        const [items, options] = await Promise.all([testIds('choice-item-'), testIds('choice-option-')]);
        return items.length && options.length === 3 ? { item: items[0].slice(12), values: options.map((t) => t.slice(14)) } : null;
      }, 30_000);
      const right = KINGDOM_ITEMS.get(seen.item);
      if (!right || !seen.values.includes(right)) throw new Error(`${play}: ${seen.item} offers ${seen.values} without ${right}`);
      if ((await testIds('choice-print-')).length) throw new Error(`${play}: a word is printed while its question is open`);
      // A story turn has its book (the whole story again) and never a sentence's picture left over once the telling is done.
      if (seen.item.startsWith('story-') && !(await has('choice-book'))) throw new Error(`${play}: no book on a story turn`);
      // Rhymes and stories: tap to hear, tap again to choose (D235). The second tap counts once the word has sounded a
      // moment; a tap during the hold lifts silently and the word comes when the hold ends, so tap again until it takes.
      const pickUp = /^(rhyme|story)-/.test(seen.item);
      const commit = async (value) => {
        await tap(byId(`choice-option-${value}`));
        if (pickUp) {
          await k.waitForSelector(`[data-testid="choice-held-${value}"]`, { timeout: 5_000 });
          for (let n = 0; n < 40; n++) {
            await k.waitForTimeout(700);
            if ((await has('choice-next')) || (await disabled(`choice-option-${value}`))) break;
            await tap(byId(`choice-option-${value}`));
          }
        }
        await k.waitForTimeout(400);
      };
      if (turns === 0) {
        const wrong = seen.values.find((x) => x !== right);
        await commit(wrong);
        await MG.waitFor(k, 'the miss to grey the choice', async () => disabled(`choice-option-${wrong}`), 10_000);
        if (await has('choice-next')) throw new Error(`${play}: a miss moved the game on`);
      }
      await commit(right);
      await k.waitForSelector('[data-testid="choice-next"]', { timeout: 10_000 });
      if (!(await testIds('choice-print-')).length) throw new Error(`${play}: nothing printed after the answer`);
      // A story's answer is printed under the answer's own picture, not under the book.
      if (seen.item.startsWith('story-')) {
        const [word, picture] = await Promise.all([byId(`choice-print-${right}`).boundingBox(), byId(`choice-answer-${right}`).boundingBox()]);
        if (!word || !picture || word.y < picture.y || Math.abs(word.x + word.width / 2 - (picture.x + picture.width / 2)) > picture.width / 2) throw new Error(`${play}: "${right}" is not printed under its own picture`);
      }
      if (turns === 0) { await tap(byId('choice-payoff')); await k.waitForTimeout(300); }
      turns++;
    }
    await k.waitForSelector('[data-testid="choice-done"]', { timeout: 10_000 });
    return turns;
  };

  await check('Magical Kingdom: the four picture games play to the end through a miss and a mid-game reload', async () => {
    const profile = await newContext();
    try {
      const kp = await kingdomPage(profile);
      await kp.open();
      for (const play of ['rhyme', 'sort', 'hop', 'story']) {
        const turns = await playChoice(kp, play);
        if (play === 'hop') {
          // A reload on the end screen comes back to the end screen, not to a new game at turn 1.
          await kp.k.waitForTimeout(600);
          await kp.reload();
          await kp.k.waitForSelector('[data-testid="choice-done"]', { timeout: 30_000 });
          if ((await kp.testIds('choice-item-')).length) throw new Error('hop: a reload on the end screen started a new game');
        }
        await tap(kp.byId('choice-done'));
        await kp.k.waitForSelector('[data-testid="games-room"]', { timeout: 10_000 });
        step(`${play}: ${turns} turns after the miss, back in the games room`);
        if (await kp.has('gift-dialog')) await tap(kp.byId('gift-keep'));
      }
      if (errors.length) throw new Error(`page errors: ${JSON.stringify(errors.slice(0, 2))}`);
    } finally {
      await profile.close();
    }
  });

  await check('Magical Kingdom: the Royal Quest walks its five stones to the castle through a miss and a reload', async () => {
    const profile = await newContext();
    try {
      const kp = await kingdomPage(profile);
      await kp.open();
      await playChoice(kp, 'quest');
      const done = (await kp.testIds('quest-stone-')).filter((t) => t.endsWith('-done')).length;
      if (done !== 5) throw new Error(`${done} of 5 stones done at the end`);
      if (!(await kp.has('quest-castle-done'))) throw new Error('the castle is not lit at the end');
      if (!(await kp.has('princess-look'))) throw new Error('no princess at the quest\'s end');
      await tap(kp.byId('choice-done'));
      await kp.k.waitForSelector('[data-testid="games-room"]', { timeout: 10_000 });
      if (errors.length) throw new Error(`page errors: ${JSON.stringify(errors.slice(0, 2))}`);
    } finally {
      await profile.close();
    }
  });

  await check('failed illustrated images leave the vector game operable', async () => {
    const profile = await newContext();
    let blocked = 0;
    try {
      await profile.route(/\/assets\/.*\.(png|webp)(\?|$)/, (route) => {
        blocked += 1;
        return route.abort();
      });
      const fallback = await profile.newPage();
      await fallback.goto(`${base}?open=quest`, { waitUntil: 'load' });
      await waitText(fallback, /Press DOOR OPEN to wake/);
      await click(fallback, 'DOOR OPEN');
      await waitText(fallback, /We've got a call on Floor/);
      if (blocked < 2) throw new Error(`did not exercise failed image requests (${blocked})`);
    } finally {
      await profile.close();
    }
  });

  await browser.close();
  server.close();
  // Expo's web player does not catch the browser's rejected play() promise when pause()
  // cancels it. That AbortError is expected during scene cleanup; other errors still fail.
  const real = errors.filter((e) => !/play\(\) failed because the user didn't interact/.test(e.message)
    && !(e.name === 'AbortError' && /^The play\(\) request was interrupted by (a call to pause\(\)|a new load request)\./.test(e.message)));
  if (errors.length !== real.length) console.log(`expected browser media interruptions: ${errors.length - real.length}`);
  if (real.length) console.log(`page errors:\n${real.slice(0, 10).map((e) => `${e.name}: ${e.message}`).join('\n')}`);
  if (external.length) console.log(`unexpected external requests:\n${external.join('\n')}`);
  if (failures.length || real.length || external.length) process.exit(1);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
