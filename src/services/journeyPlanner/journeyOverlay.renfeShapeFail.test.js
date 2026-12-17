import { describe, it, expect, vi } from 'vitest';

vi.mock('../../data/renfe/shapes.json', () => { throw new Error('chunk failed'); });

import { resolveLegShape } from './journeyOverlay';

describe('Renfe shape chunk failure (#236)', () => {
  it('falls back to stop-to-stop (null)', async () => {
    const at = (coordinates) => ({ kind: 'station', network: 'renfe', coordinates });
    const leg = { type: 'ride', mode: 'renfe', network: 'renfe', lines: ['C1'], departures: [], stopIds: ['65000', '69110'], from: at([-0.3774, 39.4667]), to: at([-0.16, 38.97]) };
    expect(await resolveLegShape(leg)).toBeNull();
  });
});
