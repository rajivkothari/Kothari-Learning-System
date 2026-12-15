import { Circle, Group, Image, type SkImage, Line, Path, Rect, RoundedRect, vec } from '@shopify/react-native-skia';
import { memo, useEffect } from 'react';
import { Easing, useDerivedValue, useSharedValue, withTiming } from 'react-native-reanimated';

import { mix } from '../../../presentation/design/tokens';
import type { Rect as Box } from './cabinGeometry';
import { eq } from './palette';

// Original vector scenery. The horizon drops as the lift climbs. Keep the sign
// in cabin coordinates so the stencil never stretches on a narrow screen.
export const Landing = memo(function Landing({ repairFloor, reducedMotion, atlas, door, floor, cy, height, width }: {
  repairFloor: number; reducedMotion: boolean; atlas: SkImage | null; door: Box; floor: number; cy: number; height: number; width: number;
}) {
  const { x, y, w, h } = door;
  const cx = x + w / 2;
  // The turbine hall belongs to the repair floor. City stops retain
  // their altitude-dependent skyline. The outer clip lives on the doorway.
  const region = floor === repairFloor ? 3 : floor % 4 === 0 ? -1 : floor <= 5 ? 0 : floor <= 13 ? 1 : 2;
  // A single drift on arrival. Keep the artwork still and move only
  // foreground bubbles, pollen, starlight or turbine sparks.
  const drift = useSharedValue(1);
  useEffect(() => {
    drift.set(reducedMotion ? 1 : 0);
    if (!reducedMotion) drift.set(withTiming(1, { duration: 5800, easing: Easing.linear }));
  }, [drift, reducedMotion, floor]);
  const motes = useDerivedValue(() => [
    { translateY: -h * 0.36 * drift.get() },
    { translateX: w * 0.035 * Math.sin(drift.get() * 6) },
  ]);
  const opacity = useDerivedValue(() => Math.sin(drift.get() * Math.PI) * 0.86);
  const scale = Math.max(w / 552, h / 690);
  const iw = 1122 * scale;
  const ih = 1402 * scale;
  const sky = mix(eq.cyan, eq.deepBlueLight, 0.42 + floor * 0.023);
  const horizon = mix(eq.amber, eq.amberSoft, floor / 21);
  const sun = 203 - floor * 6;
  const signW = Math.max(width + height * 0.38, height * 0.82);
  const signH = height * 1.26;
  return (
    <Group>
      {atlas && region >= 0 ? (
        <Image image={atlas} fit="fill" width={iw} height={ih}
          x={cx - (region % 2 ? 0.75 : 0.25) * iw}
          y={y + h / 2 - (region >= 2 ? 0.75 : 0.25) * ih} />
      ) : (
      <Group transform={[{ translateX: x }, { translateY: y }, { scaleX: w / 400 }, { scaleY: h / 500 }]}>
        <Rect x={0} y={0} width={400} height={500} color={sky} />
        {[80, 148, 206, 252, 284, 308].map((top, i) => (
          <Rect key={top} x={0} y={top} width={400} height={390 - top} color={horizon} opacity={0.045 + i * 0.105} />
        ))}
        <Circle cx={322} cy={sun} r={65} color={eq.amberSoft} opacity={0.13} />
        <Circle cx={322} cy={sun} r={44} color={eq.amberSoft} />
        <Circle cx={322} cy={sun} r={39} color={eq.coolWhite} opacity={0.45} />
        <Path path="M0 92 L54 92 80 107 154 111 0 111Z M246 146 L340 137 357 125 400 125 400 146Z M0 206 L68 206 118 214 0 214Z" color={eq.coolWhite} opacity={0.34} />
        <Group transform={[{ translateY: floor * 3 }]}>
          <Path path="M0 213 L48 248 88 224 160 275 238 276 305 230 328 251 388 195 400 202 V390 H0Z" color={eq.navyLight} />
          <Path path="M0 265 L60 286 98 256 172 300 280 276 370 247 400 266 V400 H0Z" color={eq.deepBlueLight} />
          {Array.from({ length: 13 }, (_, i) => {
            const left = i * 32;
            const roof = 245 + ((i * 43 + floor * 7) % 94);
            return (
              <Group key={i}>
                <Rect x={left} y={roof} width={30} height={415 - roof} color={eq.recess} />
                <Rect x={left + 3} y={roof - 9} width={13} height={9} color={eq.recess} />
                <Rect x={left + 21} y={roof} width={9} height={415 - roof} color={eq.deepBlueLight} />
                <Path path="M4 7h12v3H4z M4 15h5v3H4z M4 30h12v3H4z M4 38h12v3H4z M11 54h5v3h-5z"
                  transform={[{ translateX: left }, { translateY: roof }]} color={i % 3 ? eq.amberSoft : eq.glass} opacity={0.8} />
              </Group>
            );
          })}
        </Group>
        {/* Tower crane and suspension cables. */}
        <Path path="M52 379V179H63V379Z M12 167H156L166 176H12Z M19 176H42V194H19Z M53 167L57 130 62 167Z" color={eq.charcoal} />
        <Path path="M15 168L57 134 149 168 M110 176V226" style="stroke" strokeWidth={2} color={eq.charcoal} />
        <Rect x={0} y={356} width={400} height={8} color={eq.steelEdge} />
        <Rect x={0} y={356} width={400} height={2} color={eq.steelLight} />
        <Rect x={0} y={391} width={400} height={109} color={eq.charcoalLight} />
        <Rect x={0} y={391} width={400} height={12} color={eq.night} />
        <Path path="M0 495L134 404H266L400 495Z" color={eq.surfaceHigh} />
        <Path path="M0 440H400 M0 474H400 M97 500L164 404 M303 500L236 404" color={eq.recess} style="stroke" strokeWidth={3} />
        <Rect x={0} y={0} width={400} height={26} color={eq.recess} />
        <Rect x={60} y={22} width={280} height={5} color={eq.glass} />
      </Group>
      )}
      {region >= 0 && !reducedMotion && (
        <Group transform={motes} opacity={opacity}>
          {Array.from({ length: 12 }, (_, i) => (
            <Circle key={i} cx={x + w * (0.09 + ((i * 31 + floor) % 82) / 100)} cy={y + h * (0.45 + (i * 13 % 43) / 100)}
              r={Math.min(w, h) * (region === 0 ? 0.007 + i % 3 * 0.005 : 0.005)}
              color={region === 1 ? eq.amberSoft : eq.coolWhite} style={region === 0 ? 'stroke' : 'fill'} strokeWidth={1.5} />
          ))}
        </Group>
      )}
      {[-1, 1].map(side => (
        <Line key={side} p1={vec(cx + side * signW * 0.34, y)} p2={vec(cx + side * signW * 0.34, cy)} strokeWidth={4} color={eq.steelEdge} />
      ))}
      <RoundedRect x={cx - signW / 2} y={cy - signH / 2} width={signW} height={signH} r={10} color={eq.night} />
      <RoundedRect x={cx - signW / 2} y={cy - signH / 2} width={signW} height={signH} r={10} color={eq.steelLight} style="stroke" strokeWidth={3} />
      <RoundedRect x={cx - signW / 4} y={cy - signH / 2 - 2} width={signW / 2} height={5} r={2} color={eq.amberSoft} />
    </Group>
  );
});
