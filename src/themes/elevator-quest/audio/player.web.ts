import { Asset } from 'expo-asset';

import type { Player } from './player';

// A short ride or a reset can stop a loop before the browser finishes
// starting playback. Keep the promise so cancellation stays local to this player.
export function createPlayer(source: number, report: (error: unknown) => void): Player {
  const media = new Audio(Asset.fromModule(source).uri);
  let generation = 0;
  return {
    get volume() { return media.volume; },
    set volume(value) { media.volume = value; },
    get loop() { return media.loop; },
    set loop(value) { media.loop = value; },
    play() {
      const pending = generation;
      void media.play().catch(error => {
        if (pending !== generation && error.name === 'AbortError') return;
        report(error);
      });
    },
    pause() {
      generation++;
      media.pause();
    },
    async seekTo(seconds) {
      media.currentTime = seconds;
    },
    remove() {
      generation++;
      media.pause();
      media.removeAttribute('src');
      media.load();
    },
  };
}
