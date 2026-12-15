import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

export type Player = Pick<AudioPlayer, 'play' | 'pause' | 'seekTo' | 'remove' | 'volume' | 'loop'>;

export function createPlayer(source: number, _report: (error: unknown) => void): Player {
  return createAudioPlayer(source);
}
