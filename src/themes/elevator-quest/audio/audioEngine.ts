// Native playback for semantic audio cues, on expo-audio (local bundled files only).
// The engine knows nothing about elevators: it receives cues (slot + action), asks the
// profile for an asset and the mix for a gain, and plays. Swapping the profile swaps the
// elevator's whole character.
//
// Player adapters keep native playback and browser cancellation separate.
import { setAudioModeAsync } from 'expo-audio';

import { AUDIO_ASSETS } from './assets';
import { createAudioGate } from './audioGate';
import type { AudioCue } from './cues';
import { gainFor, type AudioSettings } from './mix';
import { createPlayer, type Player } from './player';
import { SLOT_SPECS, SOUND_SLOTS, type ElevatorSoundProfile, type SoundSlot } from './profile';
import { voiceFiles } from './voiceFiles';

export interface AudioEngine {
  speak?(line: keyof typeof voiceFiles | undefined): boolean;
  handle(cues: readonly AudioCue[]): void;
  setSettings(settings: AudioSettings): void;
  /** App backgrounded: stop loops. Foregrounded: restart the ones that should be running. */
  suspend(): void;
  resume(): void;
  release(): void;
  /** waitingForGesture: a browser has not allowed sound yet (no tap or key press so far). */
  status(): { ready: boolean; error: string | null; lastRequestAt: number | null; played: number; waitingForGesture: boolean };
}

const POOL = 3;

export async function createAudioEngine(profile: ElevatorSoundProfile, initial: AudioSettings, now: () => number = () => performance.now()): Promise<AudioEngine> {
  let settings = initial;
  let error: string | null = null;
  const report = (e: unknown) => {
    error = e instanceof Error ? e.message : String(e);
  };
  let lastRequestAt: number | null = null;
  let played = 0;
  let narration: Player | undefined;
  let suspended = false;
  const stopVoice = () => {
    narration?.remove();
    narration = undefined;
  };
  const voiceLevel = () => settings.output === 'quiet' ? 0.38 : 0.74;
  const pools = new Map<string, { players: Player[]; next: number }>();
  const loops = new Map<SoundSlot, Player>();
  const running = new Set<SoundSlot>();
  const fades = new Map<SoundSlot, ReturnType<typeof setInterval>>();
  // Browsers block sound until the first gesture (native: always open). Loops that should be
  // running start when the gate opens; one-shots before then are dropped, not queued.
  const gate = createAudioGate();
  const unsubscribeGate = gate.onOpen(() => {
    for (const slot of running) {
      const p = loops.get(slot);
      if (!p) continue;
      try {
        p.volume = gainFor(profile, slot, settings);
        p.play();
      } catch (e) {
        report(e);
      }
    }
  });

  try {
    // Mix with other audio, never keep playing in the background. Silent-switch behaviour:
    // plays in silent mode so a parent is not puzzled by a silent prototype; quiet/mute are in-game.
    await setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false, interruptionMode: 'mixWithOthers' });
    for (const slot of SOUND_SLOTS) {
      const spec = profile.slots[slot];
      if (!spec) continue;
      const source = AUDIO_ASSETS[spec.asset];
      if (source === undefined) throw new Error(`Missing audio asset "${spec.asset}" for ${slot}`);
      if (SLOT_SPECS[slot].loop) {
        const p = createPlayer(source, report);
        p.loop = true;
        loops.set(slot, p);
      } else if (!pools.has(spec.asset)) {
        pools.set(spec.asset, { players: Array.from({ length: POOL }, () => createPlayer(source, report)), next: 0 });
      }
    }
  } catch (e) {
    report(e);
  }

  const stopFade = (slot: SoundSlot) => {
    const f = fades.get(slot);
    if (f !== undefined) clearInterval(f);
    fades.delete(slot);
  };

  function play(slot: SoundSlot) {
    const spec = profile.slots[slot];
    const pool = spec ? pools.get(spec.asset) : undefined;
    const gain = gainFor(profile, slot, settings);
    if (!pool || gain <= 0 || !gate.isOpen()) return;
    const player = pool.players[pool.next % pool.players.length]!;
    pool.next += 1;
    lastRequestAt = now();
    try {
      player.volume = gain;
      void player.seekTo(0);
      player.play();
      played += 1;
    } catch (e) {
      report(e);
    }
  }

  function startLoop(slot: SoundSlot) {
    const p = loops.get(slot);
    if (!p) return;
    stopFade(slot);
    running.add(slot);
    if (!gate.isOpen()) return;
    try {
      p.volume = gainFor(profile, slot, settings);
      void p.seekTo(0);
      p.play();
    } catch (e) {
      report(e);
    }
  }

  function stopLoop(slot: SoundSlot, fadeMs: number) {
    const p = loops.get(slot);
    running.delete(slot);
    if (!p) return;
    stopFade(slot);
    if (fadeMs <= 0) {
      p.pause();
      return;
    }
    const start = p.volume;
    const steps = Math.max(1, Math.round(fadeMs / 40));
    let i = 0;
    fades.set(
      slot,
      setInterval(() => {
        i += 1;
        p.volume = Math.max(0, start * (1 - i / steps));
        if (i >= steps) {
          stopFade(slot);
          p.pause();
        }
      }, 40),
    );
  }

  return {
    speak(line) {
      // One narrator at a time. Never queue a stale instruction behind a gesture.
      stopVoice();
      if (!line || suspended || settings.output === 'muted' || !gate.isOpen()) return false;
      try {
        narration = createPlayer(voiceFiles[line], report);
        narration.volume = voiceLevel();
        narration.play();
        played++;
        return true;
      } catch (e) {
        report(e);
        return false;
      }
    },
    handle(cues) {
      for (const c of cues) {
        if (c.action === 'play') play(c.slot);
        else if (c.action === 'loopStart') startLoop(c.slot);
        else stopLoop(c.slot, c.fadeMs);
      }
    },
    setSettings(next) {
      settings = next;
      if (next.output === 'muted') stopVoice();
      else if (narration) narration.volume = voiceLevel();
      // Mute tails immediately, including the travel fade after braking.
      if (next.output === 'muted') {
        for (const pool of pools.values()) for (const player of pool.players) player.pause();
        for (const slot of [...fades.keys()]) stopLoop(slot, 0);
      }
      for (const slot of running) {
        const p = loops.get(slot);
        if (p && !fades.has(slot)) p.volume = gainFor(profile, slot, settings);
      }
    },
    suspend() {
      suspended = true;
      stopVoice();
      for (const slot of running) loops.get(slot)?.pause();
    },
    resume() {
      suspended = false;
      if (gate.isOpen()) for (const slot of running) loops.get(slot)?.play();
    },
    release() {
      suspended = true;
      stopVoice();
      unsubscribeGate();
      for (const slot of [...fades.keys()]) stopFade(slot);
      for (const p of loops.values()) p.remove();
      for (const pool of pools.values()) pool.players.forEach((p) => p.remove());
      loops.clear();
      pools.clear();
      running.clear();
    },
    status: () => ({ ready: error === null, error, lastRequestAt, played, waitingForGesture: !gate.isOpen() }),
  };
}
