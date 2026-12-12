// The lantern tower's data (DECISIONS.md D238): how many windows are lit, and how many the games room has already
// shown lit. The count is derived from committed attempts (wardrobe.ts readTowerLights); `kingdom.tower.seen` is a
// mutable setting on the base learner, like `kingdom.gifts`, that only decides which windows animate. Neither is
// evidence, value or currency, and nothing here writes a learning record. Pure: no React.
import type { SqlExecutor } from '../../persistence/driver';
import type { GameRuntime } from '../../runtime/gameRuntime';
import { TOWER_SEEN_KEY, parseSeen } from './ui/towerLayout';
import { readTowerLights } from './wardrobe';

export interface TowerSource {
  /** Turns finished right in the royal games, so far. */
  lights(): Promise<number>;
  /** How many windows the games room last showed lit. */
  seen(): Promise<number>;
  /** The games room has shown `count` windows lit. */
  markSeen(count: number): Promise<void>;
}

export function createTowerSource(db: SqlExecutor, runtime: Pick<GameRuntime, 'settings' | 'putSetting'>, base: string): TowerSource {
  return {
    lights: () => readTowerLights(db, base),
    seen: async () => parseSeen((await runtime.settings(base))[TOWER_SEEN_KEY]),
    markSeen: (count) => runtime.putSetting(base, TOWER_SEEN_KEY, String(Math.max(0, Math.floor(count)))),
  };
}
