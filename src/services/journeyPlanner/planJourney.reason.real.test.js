// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { planJourney } from './index';

// #248 on the real files: Sarrion is a regional-only Renfe station (ADR-0022).
const FRI = new Date(2026, 11, 18, 10, 0);
const cabanyal = { kind: 'user', name: 'Cabanyal', coordinates: [-0.3347, 39.4702] };

describe('no journey reason (#248)', () => {
  it('a pin at a regional-only station says only regional trains stop there', async () => {
    const plan = await planJourney({ kind: 'pin', name: 'Sarrion', coordinates: [-0.823631, 40.146339] }, cabanyal, FRI);
    expect(plan).toMatchObject({ status: 'noJourney', reason: { kind: 'regionalOnly' } });
  });

  it('a pin with no stop within 5 km names the nearest stop', async () => {
    const plan = await planJourney({ kind: 'pin', name: 'Inland', coordinates: [-0.84, 39.51] }, cabanyal, FRI);
    expect(plan.status).toBe('noJourney');
    expect(plan.reason.kind).toBe('noStopNear');
    expect(plan.reason.metres).toBeGreaterThan(5000);
  });
});
