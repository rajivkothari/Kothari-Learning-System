// Lifty, the maintenance robot, and the dialogue strip. Lifty is a compact service unit: boxy
// body, a small digital display for a face, one articulated arm with a pointer tip, a tool clip,
// and two status lamps. Poses come from liftyPose.ts. Joint motion settles after each reaction.
// Reduced motion holds the target pose. Text is native, large, and
// announced to screen readers.
import { Canvas, Circle, Group, Line, Path, Rect, RoundedRect, Skia, vec } from '@shopify/react-native-skia';
import { memo, useEffect, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Easing, cancelAnimation, useDerivedValue, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { celBands } from '../../../presentation/design/tokens';
import type { LiftyMood } from '../director/director';
import type { Box } from './layout';
import { LIFTY_A11Y, liftyPose, type DisplayGlyph } from './liftyPose';
import { READING, TOKENS as T, UI, eq } from './palette';

export interface LiftyProps {
  box: Box;
  mood: LiftyMood;
  line: string;
  reducedMotion?: boolean;
  children?: React.ReactNode;
  speech: { id: number; duration: number };
  onReplay?: () => void;
}

const metal = celBands(T.palette.metal, T);

export const Lifty = memo(function Lifty({ box, mood, line, reducedMotion = false, children, speech, onReplay }: LiftyProps) {
  // Narrow strips give the words the room: Lifty's figure shrinks first, never the text.
  const narrow = box.width < 560;
  const long = line.length > 100 || (box.width < 660 && line.length > 76);
  const size = Math.round(Math.min(102, box.height - 12, box.width * (narrow ? 0.16 : long ? 0.135 : 0.2)));
  return (
    <View style={[styles.box, { left: box.x, top: box.y, width: box.width, height: box.height }]}>
      <Pressable accessible accessibilityRole={onReplay ? 'button' : 'image'} accessibilityLabel={onReplay ? 'Hear Lifty' : LIFTY_A11Y[mood]} disabled={!onReplay} onPress={onReplay} style={{ width: Math.max(64, size), height: Math.max(64, size), alignItems: 'center', justifyContent: 'center' }}>
        <LiftyFigure size={size} mood={mood} reducedMotion={reducedMotion} speech={speech} />
        {onReplay && <View style={styles.listen}><Text allowFontScaling={false} style={styles.play}>▶</Text></View>}
      </Pressable>
      <View style={styles.bubble}>
        <Text style={styles.name} allowFontScaling={false}>
          LIFTY
        </Text>
        <Text style={[styles.line, (narrow || long) && styles.lineNarrow]} accessibilityLiveRegion="polite" numberOfLines={8} adjustsFontSizeToFit minimumFontScale={0.75}>
          {line}
        </Text>
      </View>
      {children}
    </View>
  );
});

export const LiftyFigure = memo(function LiftyFigure({ size, mood, reducedMotion, speech }: { size: number; mood: LiftyMood; reducedMotion: boolean; speech: LiftyProps['speech'] }) {
  const pose = liftyPose(mood, T, reducedMotion ? 'reduced' : 'normal');
  const s = size;
  // Body and head boxes in a unit layout scaled to `size`.
  const body = { x: s * 0.2, y: s * 0.46, w: s * 0.5, h: s * 0.44 };
  const head = { x: s * 0.16, y: s * 0.1, w: s * 0.58, h: s * 0.34 };
  const screen = { x: head.x + s * 0.05, y: head.y + s * 0.05, w: head.w - s * 0.1, h: head.h - s * 0.1 };
  const shoulder = { x: body.x + body.w - s * 0.035, y: body.y + s * 0.08 };

  const scan = useSharedValue(0);
  useEffect(() => {
    cancelAnimation(scan);
    // 0.5 Hz sweep, far below the 3 Hz limit, and only during a system check.
    if (pose.scanning) scan.set(withRepeat(withTiming(1, { duration: 1000, easing: Easing.inOut(Easing.sin) }), -1, true));
    else scan.set(0.5);
  }, [scan, pose.scanning]);
  const scanY = useDerivedValue(() => screen.y + 3 + scan.get() * (screen.h - 6));
  const scanP1 = useDerivedValue(() => vec(screen.x + 4, scanY.get()));
  const scanP2 = useDerivedValue(() => vec(screen.x + screen.w - 4, scanY.get()));

  // Animate joints independently. The forearm inherits the shoulder's motion.
  const shoulderAngle = useSharedValue(reducedMotion ? pose.shoulderDeg : 8);
  const elbowAngle = useSharedValue(pose.elbowDeg);
  const tilt = useSharedValue(pose.tiltDeg);
  const reaction = useSharedValue(1);
  const speechTime = useSharedValue(0);
  useEffect(() => {
    const ease = Easing.out(Easing.cubic);
    shoulderAngle.set(withTiming(pose.shoulderDeg, { duration: reducedMotion ? 0 : 390, easing: ease }));
    elbowAngle.set(withTiming(pose.elbowDeg, { duration: reducedMotion ? 0 : 510, easing: ease }));
    tilt.set(withTiming(pose.tiltDeg, { duration: reducedMotion ? 0 : 320 }));
    reaction.set(reducedMotion ? 1 : 0);
    if (!reducedMotion) reaction.set(withTiming(1, { duration: mood === 'satisfied' ? 1050 : 720, easing: Easing.linear }));
  }, [pose.shoulderDeg, pose.elbowDeg, pose.tiltDeg, mood, reducedMotion, shoulderAngle, elbowAngle, tilt, reaction, speech.id]);
  useEffect(() => {
    speechTime.set(0);
    if (!reducedMotion && speech.duration) speechTime.set(withTiming(speech.duration, { duration: speech.duration, easing: Easing.linear }));
  }, [speech, reducedMotion, speechTime]);

  const lift = useDerivedValue(() => Math.sin(Math.PI * reaction.get()));
  const armTurn = useDerivedValue(() => {
    const wave = mood === 'satisfied' ? 49 : mood === 'helping' ? 14 : 6;
    return [{ rotate: -(shoulderAngle.get() + lift.get() * wave) * Math.PI / 180 }];
  });
  const forearmTurn = useDerivedValue(() => {
    const flourish = mood === 'satisfied' ? 25 * Math.sin(reaction.get() * Math.PI * 4) : 12;
    return [{ rotate: -(elbowAngle.get() + lift.get() * flourish) * Math.PI / 180 }];
  });
  const headTurn = useDerivedValue(() => {
    const nod = lift.get() * Math.sin(2 * Math.PI * reaction.get()) * (mood === 'satisfied' ? 10 : 5);
    return [{ rotate: (tilt.get() + nod) * Math.PI / 180 }];
  });
  const lamp = useDerivedValue(() => {
    const t = speechTime.get();
    return t > 0 && t < speech.duration ? 0.65 + 0.3 * Math.sin(t * 0.016) : 0;
  });
  const joint = vec(shoulder.x, shoulder.y + s * 0.155);
  const tip = vec(joint.x, joint.y + s * 0.13);
  return (
    <Canvas style={{ width: s, height: s }}>
      {/* Body: three flat bands and a selective edge. */}
      <RoundedRect x={body.x} y={body.y} width={body.w} height={body.h} r={s * 0.06} color={eq.amber} />
      <Rect x={body.x + body.w * 0.62} y={body.y + 4} width={body.w * 0.38 - 4} height={body.h - 8} color={eq.amberDim} />
      <Rect x={body.x + 4} y={body.y + 4} width={body.w * 0.14} height={body.h * 0.5} color={metal.light} opacity={0.7} />
      <RoundedRect x={body.x} y={body.y} width={body.w} height={body.h} r={s * 0.06} color={metal.edge} style="stroke" strokeWidth={2} />
      {/* Status lamps and a tool clip. */}
      <Circle cx={body.x + body.w * 0.3} cy={body.y + body.h * 0.62} r={s * 0.028} color={pose.accent} />
      <Circle cx={body.x + body.w * 0.48} cy={body.y + body.h * 0.62} r={s * 0.028} color={eq.steelDark} />
      <Rect x={body.x - s * 0.06} y={body.y + body.h * 0.35} width={s * 0.06} height={s * 0.16} color={eq.steelLight} />
      <Rect x={body.x - s * 0.085} y={body.y + body.h * 0.3} width={s * 0.11} height={s * 0.04} color={eq.steelLight} />
      <RoundedRect x={s * 0.29} y={s * 0.53} width={s * 0.28} height={s * 0.12} r={s * 0.025} color={eq.night} />
      {[0, 1, 2, 3].map(i => (
        <Rect key={i} x={s * (0.31 + i * 0.063)} y={s * 0.555} width={s * 0.048} height={s * 0.065} color={pose.accent} opacity={i ? lamp : 1} />
      ))}
      {/* Treads. */}
      <RoundedRect x={body.x - s * 0.02} y={body.y + body.h - s * 0.02} width={body.w + s * 0.04} height={s * 0.08} r={s * 0.04} color={metal.edge} />

      {/* Arm: shoulder joint, upper arm, elbow, forearm, pointer tip. */}
      <Group transform={armTurn} origin={vec(shoulder.x, shoulder.y)}>
        <Line p1={vec(shoulder.x, shoulder.y)} p2={joint} color={metal.light} strokeWidth={s * 0.07} strokeCap="round" />
        <Group transform={forearmTurn} origin={joint}>
          <Line p1={joint} p2={tip} color={eq.amberSoft} strokeWidth={s * 0.055} strokeCap="round" />
          <Circle cx={tip.x} cy={tip.y} r={s * 0.045} color={pose.accent} />
        </Group>
        <Circle cx={joint.x} cy={joint.y} r={s * 0.043} color={metal.edge} />
        <Circle cx={joint.x} cy={joint.y} r={s * 0.022} color={metal.light} />
      </Group>
      <Circle cx={shoulder.x} cy={shoulder.y} r={s * 0.05} color={metal.edge} />
      <Circle cx={shoulder.x} cy={shoulder.y} r={s * 0.025} color={eq.amberSoft} />

      <Group transform={headTurn} origin={vec(head.x + head.w / 2, head.y + head.h)}>
        <Line p1={vec(s * 0.54, head.y)} p2={vec(s * 0.54, s * 0.045)} color={metal.light} strokeWidth={s * 0.035} />
        <Circle cx={s * 0.54} cy={s * 0.048} r={s * 0.04} color={pose.accent} />
        <Circle cx={s * 0.54} cy={s * 0.048} r={s * 0.065} color={pose.accent} opacity={lamp} />
        <RoundedRect x={head.x} y={head.y} width={head.w} height={head.h} r={s * 0.07} color={eq.amber} />
        <Rect x={head.x + 4} y={head.y + 3} width={head.w - 8} height={s * 0.03} color={eq.amberSoft} opacity={0.9} />
        <RoundedRect x={head.x} y={head.y} width={head.w} height={head.h} r={s * 0.07} color={metal.edge} style="stroke" strokeWidth={2} />
        <RoundedRect x={screen.x} y={screen.y} width={screen.w} height={screen.h} r={s * 0.04} color="#04070C" />
        {pose.glyph === 'idle' ? (
          <Group>
            {[0.36, 0.54].map(x => <RoundedRect key={x} x={s * (x - 0.028)} y={s * 0.195} width={s * 0.056} height={s * 0.094} r={s * 0.028} color={pose.accent} />)}
            <Line p1={vec(s * 0.42, s * 0.32)} p2={vec(s * 0.48, s * 0.32)} color={pose.accent} strokeWidth={s * 0.023} strokeCap="round" />
          </Group>
        ) : <Glyph glyph={pose.glyph} color={pose.accent} r={screen} s={s} />}
        {pose.glyph === 'scan' ? <Line p1={scanP1} p2={scanP2} color={pose.accent} strokeWidth={2} /> : null}
      </Group>
    </Canvas>
  );
});

function Glyph({ glyph, color, r, s }: { glyph: DisplayGlyph; color: string; r: { x: number; y: number; w: number; h: number }; s: number }) {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const u = s * 0.05;
  const path = useMemo(() => {
    const b = Skia.PathBuilder.Make();
    if (glyph === 'check') b.moveTo(cx - u * 1.6, cy).lineTo(cx - u * 0.4, cy + u * 1.1).lineTo(cx + u * 1.8, cy - u * 1.2);
    else if (glyph === 'arrow') b.moveTo(cx - u * 1.8, cy).lineTo(cx + u * 1.4, cy).moveTo(cx + u * 0.4, cy - u).lineTo(cx + u * 1.5, cy).lineTo(cx + u * 0.4, cy + u);
    else if (glyph === 'level') b.moveTo(cx - u * 1.8, cy + u * 0.3).lineTo(cx + u * 1.8, cy + u * 0.3).moveTo(cx, cy - u * 1.1).lineTo(cx, cy - u * 0.2);
    else if (glyph === 'idle') b.moveTo(cx - u * 1.6, cy).lineTo(cx - u * 0.5, cy).moveTo(cx + u * 0.5, cy).lineTo(cx + u * 1.6, cy);
    return b.build();
  }, [glyph, cx, cy, u]);
  if (glyph === 'dots') {
    return (
      <Group>
        {[-1, 0, 1].map((i) => (
          <Circle key={i} cx={cx + i * u * 1.2} cy={cy} r={u * 0.38} color={color} />
        ))}
      </Group>
    );
  }
  if (glyph === 'scan') return <Rect x={r.x + 4} y={cy - 0.5} width={r.w - 8} height={1} color={color} opacity={0.35} />;
  return <Path path={path} color={color} style="stroke" strokeWidth={Math.max(2, s * 0.035)} strokeCap="round" strokeJoin="round" />;
}

const styles = StyleSheet.create({
  box: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10, borderRadius: 16, backgroundColor: eq.deepBlue, borderWidth: 1.5, borderColor: eq.navyLight },
  listen: { position: 'absolute', bottom: 0, right: 0, width: 26, height: 26, borderRadius: 13, backgroundColor: eq.cyan, alignItems: 'center', justifyContent: 'center', borderColor: eq.night, borderWidth: 2 },
  play: { color: eq.night, fontSize: 12, marginLeft: 2 },
  bubble: { flex: 1, justifyContent: 'center' },
  name: { ...UI(0.75), color: eq.cyan },
  line: { ...READING(), color: eq.text },
  lineNarrow: { ...READING(0.8) },
});
