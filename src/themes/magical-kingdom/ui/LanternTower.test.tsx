/**
 * @jest-environment node
 */
// The lantern tower (D238) renders: the lit count it is given (never past the top), no number anywhere, nothing
// a finger can press, and the same windows lit with pictures still.
import { render, screen } from '@testing-library/react-native';

import { LanternTower } from './LanternTower';

describe('LanternTower', () => {
  it.each([[0, 0], [7, 7], [12, 9], [30, 30], [44, 44]])('lit %i (from %i): that many windows, never past thirty, and no number', async (lit, from) => {
    for (const still of [false, true]) {
      await render(<LanternTower width={72} height={96} lit={lit} from={from} still={still} />);
      expect(screen.getByTestId(`lantern-tower-lit-${Math.min(lit, 30)}`, { includeHiddenElements: true })).toBeTruthy();
      expect(screen.queryByText(/\d/, { includeHiddenElements: true })).toBeNull();
      expect(screen.getByTestId('lantern-tower', { includeHiddenElements: true }).props.pointerEvents).toBe('none');
    }
  });
});
