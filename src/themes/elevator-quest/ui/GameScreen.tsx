// The Floor 15 gameplay screen. Thin: it draws the director's view and forwards touches.
// It computes no correctness, mastery, eligibility, or misconception meaning.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio, Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import lines from '../../../../content/themes/elevator-quest/voice.json';
import { PLAYTEST_ENABLED } from '../../../config/flags';
import { environmentDescription } from '../../../platform/environment';
import { useViewport } from '../../../presentation/viewport';
import type { AudioOutput } from '../audio/mix';
import { FLOOR15, LINES } from '../content/floor15';
import type { Motion } from '../director/director';
import { buildReport } from '../director/playtestLog';
import { useDirectorView, useSessionSettings, type Floor15Session } from '../useFloor15';
import { ButtonPanel } from './ButtonPanel';
import { CabinScene } from './CabinScene';
import { CargoBay } from './CargoBay';
import { CompletionCard, HelpButton, IconButton, MissionStatus } from './Hud';
import { cargoBoxFor } from './cargoLayout';
import { computeLayout, panelPad, PANEL_HEADER } from './layout';
import { Lifty } from './Lifty';
import { DISPLAY, eq } from './palette';
import { ShaftMap } from './ShaftMap';
import { RescueBoard } from './RescueBoard';
import { PlaytestSheet, SettingsSheet } from './Sheets';

declare const HermesInternal: unknown;

/** `reportRequest`: developer tools bump it to open the playtest report (PLAYTEST builds only). */
export function GameScreen({ session, reportRequest = 0 }: { session: Floor15Session; reportRequest?: number }) {
  const { director, audio, log, runtime } = session;
  const view = useDirectorView(director);
  const window = useViewport();
  const insets = useSafeAreaInsets();
  const layout = useMemo(() => computeLayout({ width: window.width, height: window.height }, insets), [window.width, window.height, insets]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [report, setReport] = useState<string | null>(null);
  const { output, effects } = useSessionSettings(session).audio;

  const [speech, setSpeech] = useState({ id: 0, duration: 0 });
  const { voice, seq } = view.lifty;
  const narrate = useCallback(() => {
    const started = audio.speak?.(voice);
    setSpeech(prev => ({ id: prev.id + 1, duration: started && voice ? lines[voice].ms : 0 }));
  }, [audio, voice]);
  useEffect(() => {
    // Only speak the settled line when the director transitions through several states.
    const timer = setTimeout(narrate, 80);
    return () => {
      clearTimeout(timer);
      audio.speak?.(undefined);
    };
  }, [narrate, seq, audio]);

  /** Measure handler -> sound request for the playtest report (JS-side; not speaker latency). */
  const timed = useCallback(
    (fn: () => void) => {
      const t0 = performance.now();
      fn();
      const at = audio.status().lastRequestAt;
      if (at !== null && at >= t0) log.timing('handlerToSoundRequest', at - t0);
    },
    [audio, log],
  );

  const onFloor = useCallback((floor: number) => timed(() => director.pressFloor(floor, 'panel')), [director, timed]);
  const onShaft = useCallback((floor: number) => timed(() => director.pressFloor(floor, 'shaft')), [director, timed]);
  const onDoorOpen = useCallback(() => timed(() => director.pressDoorOpen()), [director, timed]);
  const onDoorClose = useCallback(() => timed(() => director.pressDoorClose()), [director, timed]);

  const setMotion = (m: Motion) => session.setMotion(m);
  const applyAudio = (o: AudioOutput, e: number) => session.setAudio(o, e);

  const openReport = async () => {
    setSettingsOpen(false);
    const evals = log.entries().filter((e) => e.kind === 'answer' && typeof e.data.evalMs === 'number');
    for (const e of evals) log.timing('evaluation', e.data.evalMs as number);
    const text = buildReport(log, {
      device: {
        os: environmentDescription(),
        window: `${Math.round(window.width)}x${Math.round(window.height)} @${PixelRatio.get()}x${window.label ? ` (${window.label})` : ''}`,
        orientation: layout.orientation,
        buttonSize: layout.button,
        build: __DEV__ ? 'debug (timings not representative)' : 'release',
        hermes: typeof HermesInternal !== 'undefined',
        fabric: Boolean((globalThis as { nativeFabricUIManager?: unknown }).nativeFabricUIManager),
        renderer: 'React Native views + Skia canvas (cabin)',
        rendererAcceptance: 'provisional: no physical Fire run recorded yet',
        motion: view.motion,
        audio: `${output}, effects ${Math.round(effects * 100)}%, ${audio.status().ready ? 'ready' : `error: ${audio.status().error}`}${audio.status().waitingForGesture ? ', waiting for a first tap (browser autoplay rule)' : ''}, ${audio.status().played} sounds played`,
      },
      skillsBefore: session.skillsBefore,
      skillsNow: await runtime.learnerState(session.learnerId),
      progression: await runtime.progressionEvents(session.learnerId),
      unlocks: (await runtime.unlocks(session.learnerId)).map((u) => u.unlockId),
    });
    setReport(text);
  };

  const lastReportRequest = useRef(reportRequest);
  useEffect(() => {
    if (!PLAYTEST_ENABLED || reportRequest === lastReportRequest.current) return;
    lastReportRequest.current = reportRequest;
    void openReport();
    // openReport reads the latest state when it runs; re-running on its identity is not wanted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportRequest]);

  const mapWidth = view.shaftMode === 'status' ? 64 : 96;
  const cabin = layout.cabin;
  const shortMap = cabin.height < 195;
  const shaftBox = {
    x: shortMap ? cabin.x : cabin.x + cabin.width - mapWidth - 10,
    y: shortMap ? cabin.y : cabin.y + 64,
    width: mapWidth,
    height: shortMap ? cabin.height : cabin.height - 74,
  };
  const cargoStage = view.stage === 'cargo' && view.task?.cargo;
  const rescue = view.stage === 'rescue' ? view.rescue : null;
  // The test run takes the stage over the dimmed cabin; the panel stays visible but locked.
  // Portrait: whichever of cabin and panel area is bigger (Lifty stays visible between them).
  const panel = layout.panel;
  // A shallow split view has less than one row of room for crates.
  // Replace the number keys during loading, keeping the door controls in place.
  const dockHeight = cargoStage && cabin.height < 260 && layout.orientation === 'portrait'
    ? panel.height - panelPad(layout.button) * 2 - PANEL_HEADER - layout.button - layout.gap
    : 0;
  const cargoBox = dockHeight
    ? { x: cabin.x, y: panel.y + panelPad(layout.button) + PANEL_HEADER, width: cabin.width, height: dockHeight, hideStatus: false }
    : cargoBoxFor(cabin);
  const rescueBox =
    layout.orientation === 'landscape' || cabin.width * cabin.height >= panel.width * panel.height ? cabin : { x: cabin.x, y: panel.y, width: cabin.width, height: panel.height };
  const elevator = view.elevator;
  const helpDisabled = view.saving || (view.stage !== 'task' && view.stage !== 'cargo');

  return (
    <View style={styles.screen}>
      <CabinScene repaired={view.stage === 'complete' || view.stage === 'freeRide'} box={cabin} elevator={elevator} timing={view.timing} power={view.power} repairFloor={FLOOR15.repairFloor} reducedMotion={view.motion === 'reduced'} calm={Boolean(rescue)} />
      {cargoStage || rescue || (shortMap && view.shaftMode === 'status') ? null : (
        <ShaftMap
          box={shaftBox}
          elevator={elevator}
          timing={view.timing}
          minFloor={FLOOR15.floors.min}
          maxFloor={FLOOR15.floors.max}
          mode={view.shaftMode}
          beacon={view.beacon}
          countAlong={view.countAlong}
          interactive={view.stage === 'task' && view.task?.kind === 'shaft'}
          onSelect={onShaft}
        />
      )}
      <View style={[styles.cabinHud, { left: cabin.x, top: cabin.y, width: cabin.width }]} pointerEvents="box-none">
        {shortMap || cabin.width < 400 || (cargoStage && cargoBox.hideStatus) ? null : (
          <MissionStatus
            objective={view.objective}
            progress={view.progress}
            compact={cabin.height < 300 || cabin.width < 520 || Boolean(cargoStage)}
            onLongPress={PLAYTEST_ENABLED ? () => void openReport() : undefined}
          />
        )}
        <View style={styles.cabinIcons}>
          <IconButton label="Settings" glyph="⚙" onPress={() => setSettingsOpen(true)} />
        </View>
      </View>
      {!view.overlay && <ButtonPanel
        box={layout.panel}
        button={layout.button}
        gap={layout.gap}
        columns={layout.columns}
        lit={elevator.lit}
        currentFloor={elevator.phase === 'idleOpen' || elevator.phase === 'idleClosed' ? elevator.floor : null}
        highlights={view.highlights}
        disabledFloors={elevator.disabledFloors}
        cargo={Boolean(cargoStage)}
        dockHeight={dockHeight}
        wake={view.power === 'off'}
        locked={view.power === 'off' || Boolean(rescue)}
        reducedMotion={view.motion === 'reduced'}
        onFloor={onFloor}
        onDoorOpen={onDoorOpen}
        onDoorClose={onDoorClose}
      />}
      {view.stage === 'cargo' && view.task?.cargo ? (
        <CargoBay box={cargoBox} cargo={view.task.cargo} showMeter={view.shaftMode === 'numberLine'} onLoad={director.loadCrate} onUnload={director.unloadCrate} />
      ) : null}
      {rescue ? <RescueBoard box={rescueBox} rescue={rescue} disabled={view.saving} onTap={director.rescueTap} /> : null}
      <Lifty box={layout.lifty} speech={speech} onReplay={voice && output !== 'muted' ? narrate : undefined} mood={view.lifty.mood} line={view.lifty.line} reducedMotion={view.motion === 'reduced'}>
        {view.help ? <HelpButton label={view.help.label} offered={view.help.offered} disabled={helpDisabled} still={view.motion === 'reduced'} onPress={director.requestHelp} /> : null}
      </Lifty>
      {view.stage === 'complete' && view.power === 'on' && !shortMap ? (
        <View
          pointerEvents="none"
          style={[
            styles.online,
            {
              left: cabin.x,
              top: cabin.y + cabin.height * 0.81,
              width: cabin.width,
            },
          ]}
        >
          <Text allowFontScaling={false} style={styles.onlineText}>
            {LINES.powerOnline}
          </Text>
        </View>
      ) : null}
      {view.overlay ? <CompletionCard box={layout.panel} title={view.overlay.title} lines={view.overlay.lines} onFreeRide={director.freeRide} onPlayAgain={() => void director.playAgain()} /> : null}
      {view.maintenanceUnlocked && view.stage === 'freeRide' ? <MaintenanceReadout elevatorPhase={elevator.phase} direction={elevator.direction} floor={elevator.indicator} box={cabin} /> : null}
      <SettingsSheet
        visible={settingsOpen}
        motion={view.motion}
        output={output}
        effects={effects}
        playtest={PLAYTEST_ENABLED}
        onMotion={setMotion}
        onOutput={(o) => applyAudio(o, effects)}
        onEffects={(e) => applyAudio(output, e)}
        onPlaytest={() => void openReport()}
        onClose={() => setSettingsOpen(false)}
      />
      {PLAYTEST_ENABLED ? <PlaytestSheet visible={report !== null} report={report ?? ''} onClear={() => (log.clear(), setReport(null))} onClose={() => setReport(null)} /> : null}

    </View>
  );
}

/** The unlocked maintenance panel: live machine readouts during free rides. */
function MaintenanceReadout({
  elevatorPhase,
  direction,
  floor,
  box,
}: {
  elevatorPhase: string;
  direction: string | null;
  floor: number;
  box: { x: number; y: number; width: number; height: number };
}) {
  const rows: [string, string][] = [
    ['STATE', elevatorPhase.replace(/([A-Z])/g, ' $1').toUpperCase()],
    ['DIRECTION', direction ? direction.toUpperCase() : 'IDLE'],
    ['POSITION', `FLOOR ${floor}`],
  ];
  return (
    <View style={[styles.maint, { left: box.x + 12, top: box.y + box.height - 104 }]} accessibilityLabel="Maintenance panel">
      <Text allowFontScaling={false} style={styles.maintTitle}>
        MAINTENANCE PANEL
      </Text>
      {rows.map(([k, v]) => (
        <Text key={k} allowFontScaling={false} style={styles.maintRow}>
          {k.padEnd(10, ' ')} {v}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: eq.night },
  cabinHud: {
    position: 'absolute',
    height: 56,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  cabinIcons: {
    position: 'absolute',
    right: 8,
    top: 8,
    flexDirection: 'row',
    gap: 8,
  },
  online: { position: 'absolute', alignItems: 'center' },
  onlineText: {
    ...DISPLAY(0.7),
    color: eq.ok,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(3,12,8,0.8)',
  },
  maint: {
    position: 'absolute',
    padding: 8,
    borderRadius: 8,
    backgroundColor: 'rgba(3,12,8,0.85)',
    borderWidth: 1,
    borderColor: eq.ok,
  },
  maintTitle: {
    color: eq.ok,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 2,
    marginBottom: 2,
  },
  maintRow: {
    color: eq.ok,
    fontSize: 12,
    fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }),
  },
});
