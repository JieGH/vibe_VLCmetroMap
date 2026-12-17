import { describe, it, expect } from 'vitest';
import { feedersForNetwork } from './feedersForNetwork';

const emt = { stopCode: '1', lines: ['9'] };
const shared = { stopCode: '2', lines: ['9'], metrobusLines: ['M1'] };
const mbOnly = { stopCode: '3', network: 'metrobus', lines: ['M2'] };
const all = [emt, shared, mbOnly];

describe('feedersForNetwork', () => {
  it('returns the list unchanged without a network (All view)', () => {
    expect(feedersForNetwork(all, undefined)).toBe(all);
  });
  it('emt drops MetroBus-only stops and strips Shared Stops of metrobusLines', () => {
    const out = feedersForNetwork(all, 'emt');
    expect(out.map((s) => s.stopCode)).toEqual(['1', '2']);
    expect(out[1]).toEqual({ stopCode: '2', lines: ['9'] });
    expect(out[0]).toBe(emt);
  });
  it('metrobus keeps MetroBus-only stops and turns Shared Stops into MetroBus stops', () => {
    const out = feedersForNetwork(all, 'metrobus');
    expect(out.map((s) => s.stopCode)).toEqual(['2', '3']);
    expect(out[0]).toEqual({ stopCode: '2', network: 'metrobus', lines: ['M1'] });
    expect(out[1]).toBe(mbOnly);
  });
});
