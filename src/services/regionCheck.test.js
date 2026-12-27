import { describe, it, expect, vi, afterEach } from 'vitest';
import { isOutsideSpain, fetchCountry } from './regionCheck';
import { RESUME_AFTER_HIDDEN_MS } from './autoLocate';

describe('isOutsideSpain', () => {
  it.each(['US', 'de', 'FR', 'T1'])('is true for %s', (c) => expect(isOutsideSpain(c)).toBe(true));
  it.each(['ES', 'es', 'XX', '', null, undefined, 'Spain'])('is false for %s', (c) => expect(isOutsideSpain(c)).toBe(false));
});

describe('fetchCountry', () => {
  it('returns the country code from /api/region', async () => {
    const fetchFn = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ country: 'DE' }) });
    expect(await fetchCountry(fetchFn)).toBe('DE');
  });

  it('returns null on a bad status, a bad body or a network error', async () => {
    expect(await fetchCountry(vi.fn().mockResolvedValue({ ok: false }))).toBeNull();
    expect(await fetchCountry(vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }))).toBeNull();
    expect(await fetchCountry(vi.fn().mockRejectedValue(new Error('offline')))).toBeNull();
  });
});

// A page with listeners we can fire, and a /api/region that answers from a list.
async function openPage(answers) {
  vi.resetModules();
  vi.useFakeTimers();
  const on = {};
  const doc = { visibilityState: 'visible', addEventListener: (t, fn) => { on[t] = fn; } };
  vi.stubGlobal('window', { location: { search: '' }, addEventListener: (t, fn) => { on[t] = fn; } });
  vi.stubGlobal('document', doc);
  const fetchMock = vi.fn(async () => {
    const a = answers.length > 1 ? answers.shift() : answers[0];
    if (a === 'fail') throw new Error('offline');
    return { ok: true, json: async () => ({ country: a }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  const m = await import('./regionCheck');
  m.startRegionCheck();
  await vi.advanceTimersByTimeAsync(0);
  const setVisible = (v) => { doc.visibilityState = v; on.visibilitychange(); };
  return { m, on, fetchMock, setVisible };
}
const MIN = 60_000;
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('asking /api/region only when it can have changed', () => {
  it('asks once at start and not again while the app stays visible in Spain', async () => {
    const { m, fetchMock } = await openPage(['ES']);
    await vi.advanceTimersByTimeAsync(10 * MIN);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(m.getOutsideSpain()).toBe(false);
  });

  it('asks again on return after a pause, but not after a short glance', async () => {
    const { m, fetchMock, setVisible } = await openPage(['ES', 'DE']);
    setVisible('hidden');
    await vi.advanceTimersByTimeAsync(30_000);
    setVisible('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    setVisible('hidden');
    await vi.advanceTimersByTimeAsync(RESUME_AFTER_HIDDEN_MS);
    setVisible('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(m.getOutsideSpain()).toBe(true);
  });

  it('asks again when the network returns', async () => {
    const { m, on, fetchMock } = await openPage(['ES', 'DE']);
    on.online();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(m.getOutsideSpain()).toBe(true);
  });

  it('while the notice shows, re-asks slowly so a VPN switched off with no event clears it', async () => {
    const { m, fetchMock } = await openPage(['DE', 'ES']);
    expect(m.getOutsideSpain()).toBe(true);
    await vi.advanceTimersByTimeAsync(RESUME_AFTER_HIDDEN_MS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(m.getOutsideSpain()).toBe(false);
    await vi.advanceTimersByTimeAsync(10 * MIN);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps re-asking after a failed check while the notice shows', async () => {
    const { m, fetchMock } = await openPage(['DE', 'fail', 'ES']);
    await vi.advanceTimersByTimeAsync(RESUME_AFTER_HIDDEN_MS);
    expect(m.getOutsideSpain()).toBe(true);
    await vi.advanceTimersByTimeAsync(RESUME_AFTER_HIDDEN_MS);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(m.getOutsideSpain()).toBe(false);
  });

  it('asks again after a first check that failed', async () => {
    const { m, fetchMock } = await openPage(['fail', 'DE']);
    expect(m.getOutsideSpain()).toBe(false);
    await vi.advanceTimersByTimeAsync(RESUME_AFTER_HIDDEN_MS);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(m.getOutsideSpain()).toBe(true);
  });

  it('does not ask in the background', async () => {
    const { m, fetchMock, setVisible } = await openPage(['DE']);
    setVisible('hidden');
    await vi.advanceTimersByTimeAsync(2 * RESUME_AFTER_HIDDEN_MS);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the last answer when a lookup fails', async () => {
    const { m, on } = await openPage(['DE', 'fail']);
    on.online();
    await vi.advanceTimersByTimeAsync(0);
    expect(m.getOutsideSpain()).toBe(true);
  });
});
