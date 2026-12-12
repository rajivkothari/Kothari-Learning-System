// The lantern tower (DECISIONS.md D238): a castle tower of stone with 30 windows in 6 rows of 5 and a crown on top.
// One window lights for each royal-game turn finished right, whatever help it took; nothing shows a number and
// nothing unlocks. The tower is a painting (assets/themes/magical-kingdom/tower/, D239) with every window dark; each
// window's light is its own painted picture laid over the dark one, revealed from the sill up, so a window lights
// with a rising glow and no canvas is needed. Reduced Motion (`still`):
// windows light at once, the crown never pulses or sparkles, and a full tower's crown is simply lit.
//
// In a game (`useGameTower`): a slim tower in the action row; the next window rises in over RISE_MS alongside the
// success sound (no sound of its own). A full row pulses the crown once; at the top it stays lit and sparkles on each
// right answer. In the games room (`useArrivalTower`): the windows lit since the room last showed the tower light
// one by one (five at most, the rest together first) with a soft place sound each, then `kingdom.tower.seen` is updated.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';

import type { TowerSource } from '../tower';
import { magic as P } from './palette';
import { ARRIVAL_STEP_MS, CROWN_PULSE_MS, RISE_MS, arrivalPlan, crownEvent, crownLit, litWindows, towerGeometry, type Box } from './towerLayout';

const TOWER = require('../../../../assets/themes/magical-kingdom/tower/tower.png');
const WINDOW_DARK = require('../../../../assets/themes/magical-kingdom/tower/window-dark.png');
const WINDOW_LIT = require('../../../../assets/themes/magical-kingdom/tower/window-lit.png');

/** Before the first window lights in the games room: the room has settled under the child's finger. */
const ARRIVAL_LEAD_MS = 700;

interface Props {
  width: number;
  height: number;
  /** Windows lit now. */
  lit: number;
  /** Windows that were already lit when the tower appeared: they never animate. */
  from: number;
  /** When window `i` (at or above `from`) starts to light, after it appears. */
  delay?: (i: number) => number;
  still: boolean;
  /** Counters: each increase pulses the crown once (a row filled) or sparkles it (a right answer at the top). */
  pulse?: number;
  sparkle?: number;
  testID?: string;
}

export function LanternTower({ width, height, lit, from, delay, still, pulse = 0, sparkle = 0, testID = 'lantern-tower' }: Props) {
  const g = useMemo(() => towerGeometry(width, height), [width, height]);
  const shown = litWindows(lit);
  const full = crownLit(lit);
  return <View testID={testID} pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={{ width, height }}>
    <CrownGlow box={g.crown} full={full} pulse={pulse} still={still} />
    <View style={[s.reveal, { left: g.clip.x, top: g.clip.y, width: g.clip.w, height: g.clip.h }]}>
      <Image source={TOWER} style={[s.abs, { left: 0, top: 0, width: g.art.w, height: g.art.h }]} resizeMode="stretch" />
    </View>
    {g.windows.map((b, i) => <Image key={i} source={WINDOW_DARK} style={[s.abs, { left: b.x, top: b.y, width: b.w, height: b.h }]} resizeMode="stretch" />)}
    {g.windows.slice(0, shown).map((b, i) => <TowerWindow key={i} box={b} animate={i >= from && !still} delay={delay?.(i) ?? 0} />)}
    <CrownSpark box={g.crown} sparkle={sparkle} still={still} />
    {/* For the browser checks: how many windows are lit (never shown). */}
    <View testID={`${testID}-lit-${shown}`} style={s.marker} />
  </View>;
}

function TowerWindow({ box, animate, delay }: { box: Box; animate: boolean; delay: number }) {
  const p = useSharedValue(animate ? 0 : 1);
  useEffect(() => {
    if (animate) p.set(withDelay(delay, withTiming(1, { duration: RISE_MS, easing: Easing.out(Easing.quad) })));
    // Only on first appearance: a window lit once stays lit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The painted light is uncovered from the sill up; a soft glow grows around it.
  const fill = useAnimatedStyle(() => ({ top: box.y + box.h * (1 - p.get()), height: box.h * p.get() }));
  const halo = useAnimatedStyle(() => ({ opacity: 0.35 * p.get() }));
  const pad = Math.max(1.5, box.w * 0.3);
  return <>
    <Animated.View style={[s.halo, { left: box.x - pad, top: box.y - pad, width: box.w + 2 * pad, height: box.h + 2 * pad, borderRadius: box.w / 2 + pad }, halo]} />
    <Animated.View style={[s.reveal, { left: box.x, width: box.w }, fill]}>
      <Image source={WINDOW_LIT} style={[s.abs, { left: 0, bottom: 0, width: box.w, height: box.h }]} resizeMode="stretch" />
    </Animated.View>
  </>;
}

/** The crown's light, behind it: steady once the tower is full; one pulse for a filled row. Still: steady only. */
function CrownGlow({ box, full, pulse, still }: { box: Box; full: boolean; pulse: number; still: boolean }) {
  const glow = useSharedValue(full ? 0.45 : 0);
  const first = useRef(pulse);
  useEffect(() => {
    if (still || pulse === first.current) { glow.set(full ? 0.45 : 0); return; }
    // One pulse, well under 3 Hz.
    glow.set(withSequence(withTiming(1, { duration: CROWN_PULSE_MS * 0.35 }), withTiming(full ? 0.45 : 0, { duration: CROWN_PULSE_MS * 0.65 })));
  }, [pulse, full, still, glow]);
  const ring = useAnimatedStyle(() => ({ opacity: glow.get() }));
  const pad = box.h * 0.5;
  return <Animated.View style={[s.crownGlow, { left: box.x - pad, top: box.y - pad, width: box.w + 2 * pad, height: box.h + 2 * pad, borderRadius: box.h + pad }, ring]} />;
}

/** A right answer when the tower is already full: a small star flashes once over the crown. Still: nothing. */
function CrownSpark({ box, sparkle, still }: { box: Box; sparkle: number; still: boolean }) {
  const star = useSharedValue(0);
  const first = useRef(sparkle);
  useEffect(() => {
    if (still || sparkle === first.current) return;
    star.set(withSequence(withTiming(1, { duration: 260 }), withTiming(0, { duration: 520 })));
  }, [sparkle, still, star]);
  const spark = useAnimatedStyle(() => ({ opacity: star.get(), transform: [{ scale: 0.4 + star.get() * 0.8 }, { rotate: '45deg' }] }));
  const sz = Math.max(6, box.h * 0.7);
  return <Animated.View style={[s.spark, { left: box.x + box.w / 2 - sz / 2, top: box.y - sz * 0.35, width: sz, height: sz }, spark]} />;
}

type TowerState = { lit: number; from: number; pulse: number; sparkle: number };

/**
 * A game's tower: read on opening, and again each time `reward` changes (a turn finished right; the attempt is
 * already committed). A window above what was there on opening rises in; the crown answers per `crownEvent`.
 */
export function useGameTower(source: TowerSource | undefined, reward: string | null): TowerState | null {
  const [state, setState] = useState<TowerState | null>(null);
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (!source) return;
    let off = false;
    void source.lights().then((n) => {
      if (off) return;
      const before = last.current;
      if (before !== null && n <= before) return;
      last.current = n;
      if (before === null) { setState({ lit: n, from: n, pulse: 0, sparkle: 0 }); return; }
      const event = crownEvent(before, n);
      setState((s) => s && { lit: n, from: s.from, pulse: s.pulse + (event === 'row' ? 1 : 0), sparkle: s.sparkle + (event === 'sparkle' ? 1 : 0) });
    }).catch(() => undefined);
    return () => { off = true; };
  }, [source, reward]);
  return state;
}

/**
 * The games room's tower: the windows lit since the room last showed it light one by one (`arrivalPlan`), each with
 * `tick` (a soft place sound), then the room's `seen` is updated. Still: all at once, one tick, `seen` at once.
 */
export function useArrivalTower(source: TowerSource | undefined, still: boolean, tick: () => void): (TowerState & { delay: (i: number) => number }) | null {
  const [state, setState] = useState<(TowerState & { delay: (i: number) => number }) | null>(null);
  const ticked = useRef(tick);
  useEffect(() => { ticked.current = tick; }, [tick]);
  useEffect(() => {
    if (!source) return;
    let off = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    void Promise.all([source.lights(), source.seen()]).then(([n, seen]) => {
      if (off) return;
      const plan = arrivalPlan(seen, n);
      const lead = ARRIVAL_LEAD_MS + (plan.together.length ? ARRIVAL_STEP_MS : 0);
      const delay = (i: number) => (plan.together.includes(i) ? ARRIVAL_LEAD_MS : lead + Math.max(0, plan.oneByOne.indexOf(i)) * ARRIVAL_STEP_MS);
      setState({ lit: n, from: plan.already, pulse: 0, sparkle: 0, delay });
      const fresh = plan.together.length + plan.oneByOne.length;
      const done = () => { if (n !== seen) void source.markSeen(n).catch(() => undefined); };
      if (!fresh) { done(); return; }
      if (still) { timers.push(setTimeout(() => ticked.current(), ARRIVAL_LEAD_MS)); done(); return; }
      if (plan.together.length) timers.push(setTimeout(() => ticked.current(), ARRIVAL_LEAD_MS));
      plan.oneByOne.forEach((_, k) => timers.push(setTimeout(() => ticked.current(), lead + k * ARRIVAL_STEP_MS)));
      // `seen` is written once every window has lit; leaving sooner shows the same windows lighting next time.
      timers.push(setTimeout(done, lead + plan.oneByOne.length * ARRIVAL_STEP_MS + RISE_MS));
    }).catch(() => undefined);
    return () => { off = true; timers.forEach(clearTimeout); };
  }, [source, still]);
  return state;
}

const s = StyleSheet.create({
  abs: { position: 'absolute' },
  reveal: { position: 'absolute', overflow: 'hidden' },
  halo: { position: 'absolute', backgroundColor: P.gold },
  crownGlow: { position: 'absolute', backgroundColor: P.gold },
  spark: { position: 'absolute', backgroundColor: P.cream, borderWidth: 1, borderColor: P.gold },
  marker: { position: 'absolute', width: 0, height: 0 },
});
