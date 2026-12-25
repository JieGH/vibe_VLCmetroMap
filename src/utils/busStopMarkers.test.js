import { describe, it, expect, vi } from 'vitest';
import { syncStopMarkers, stopKey } from './busStopMarkers';

const stop = (code, extra = {}) => ({ stopCode: code, stopName: `S${code}`, coordinates: [-0.37, 39.47], lines: ['1'], ...extra });
const want = (stops, selectedCode = null) => stops.map((s) => ({ stop: s, selected: String(s.stopCode) === selectedCode }));
const setup = () => {
  const kept = new Map();
  const made = [];
  const create = vi.fn((s, selected) => { const m = { stop: s, selected, remove: vi.fn() }; made.push(m); return m; });
  const run = (stops, o = {}) => syncStopMarkers(kept, want(stops, o.selected), { lang: o.lang || 'en', create, place: o.place });
  const of = (code) => made.find((m) => m.stop.stopCode === code);
  return { kept, made, create, run, of };
};

describe('syncStopMarkers (#360)', () => {
  it('creates a marker for each wanted stop on the first run', () => {
    const { run, create, kept } = setup();
    run([stop('1'), stop('2')]);
    expect(create).toHaveBeenCalledTimes(2);
    expect(kept.size).toBe(2);
  });

  it('creates no element when a move brings no new stop', () => {
    const { run, create } = setup();
    run([stop('1'), stop('2')]);
    create.mockClear();
    run([stop('1'), stop('2')]);
    expect(create).not.toHaveBeenCalled();
  });

  it('adds only the new stop and removes only the stop that left', () => {
    const { run, create, of } = setup();
    run([stop('1'), stop('2')]);
    create.mockClear();
    run([stop('2'), stop('3')]);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].stopCode).toBe('3');
    expect(of('1').remove).toHaveBeenCalledTimes(1);
    expect(of('2').remove).not.toHaveBeenCalled();
  });

  it('keeps the same stop code on two networks apart', () => {
    const { run, kept } = setup();
    run([stop('1'), stop('1', { network: 'metrobus' })]);
    expect(kept.size).toBe(2);
    expect(stopKey(stop('1'))).not.toBe(stopKey(stop('1', { network: 'metrobus' })));
  });

  it('rebuilds one marker when its lines, name or coordinates change (MetroBus data arrives late)', () => {
    const { run, create, of } = setup();
    run([stop('1'), stop('2')]);
    create.mockClear();
    run([stop('1', { lines: ['1', '2'] }), stop('2')]);
    expect(create).toHaveBeenCalledTimes(1);
    expect(of('1').remove).toHaveBeenCalledTimes(1);
    run([stop('1', { lines: ['1', '2'], coordinates: [-0.38, 39.47] }), stop('2')]);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('rebuilds only the stop whose selection changed', () => {
    const { run, create } = setup();
    run([stop('1'), stop('2')], { selected: '1' });
    create.mockClear();
    run([stop('1'), stop('2')], { selected: '2' });
    expect(create.mock.calls.map((c) => [c[0].stopCode, c[1]]).sort()).toEqual([['1', false], ['2', true]]);
  });

  it('rebuilds every marker when the language changes', () => {
    const { run, create } = setup();
    run([stop('1'), stop('2')]);
    create.mockClear();
    run([stop('1'), stop('2')], { lang: 'es' });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('hands the current stop to a kept marker, not the one it was made with', () => {
    const { run, kept } = setup();
    run([stop('1')]);
    const fresh = stop('1');
    run([fresh]);
    expect(kept.get(stopKey(fresh)).stop).toBe(fresh);
  });

  it('asks to place each marker before the next wanted one, so the stacking order follows the list', () => {
    const { run, of } = setup();
    const place = vi.fn();
    run([stop('2'), stop('3')]);
    run([stop('1'), stop('2'), stop('3')], { place });
    expect(place.mock.calls).toEqual([[of('2'), of('3')], [of('1'), of('2')]]);
  });

  it('removes everything when nothing is wanted (below the marker zoom)', () => {
    const { run, kept, made } = setup();
    run([stop('1'), stop('2')]);
    run([]);
    expect(kept.size).toBe(0);
    expect(made.every((m) => m.remove.mock.calls.length === 1)).toBe(true);
  });
});
