import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import handler, { resetFgvBlock } from '../functions/metro-proxy.js';

const body = { previsiones: [{ line: 1, trains: [] }] };
const ok = () => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const request = () => new Request('https://site.test/api/metro/horarios-prevision-3/17');
// A fetch that never answers but rejects when its signal aborts, like the real one.
const hang = (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));

beforeEach(() => {
  resetFgvBlock();
  vi.useFakeTimers();
  vi.stubEnv('METRO_SOURCE', 'fgv');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('FGV-only proxy deadline', () => {
  it('answers 502 within 3.5 s when both attempts hang, not 4.7 s', async () => {
    const fetch = vi.fn(hang);
    vi.stubGlobal('fetch', fetch);

    const pending = handler(request());
    await vi.advanceTimersByTimeAsync(3500);
    const res = await pending;

    expect(res.status).toBe(502);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('starts the second attempt at once when the first fails fast, and uses its answer', async () => {
    let calls = 0;
    const fetch = vi.fn(() => (++calls === 1 ? Promise.reject(new TypeError('fetch failed')) : Promise.resolve(ok())));
    vi.stubGlobal('fetch', fetch);

    const res = await handler(request());

    expect(res.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('never makes a third attempt when both fail fast', async () => {
    const fetch = vi.fn(() => Promise.reject(new TypeError('fetch failed')));
    vi.stubGlobal('fetch', fetch);

    expect((await handler(request())).status).toBe(502);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('aborts the losing attempt', async () => {
    const signals = [];
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn((_url, { signal }) => {
      signals.push(signal);
      return ++calls === 1 ? hang(_url, { signal }) : Promise.resolve(ok());
    }));

    const pending = handler(request());
    await vi.advanceTimersByTimeAsync(1300);
    await pending;

    expect(signals[0].aborted).toBe(true);
  });

  it('counts a stalled body against the same deadline', async () => {
    const stalled = (_url, { signal }) => Promise.resolve({
      status: 200,
      headers: new Headers(),
      text: () => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
    });
    vi.stubGlobal('fetch', vi.fn(stalled));

    const pending = handler(request());
    await vi.advanceTimersByTimeAsync(3500);

    expect((await pending).status).toBe(502);
  });

  it('passes an HTTP error status through untouched, as server/prevision.js does', async () => {
    const fetch = vi.fn(async () => new Response('nope', { status: 503, headers: { 'content-type': 'text/plain' } }));
    vi.stubGlobal('fetch', fetch);

    const res = await handler(request());

    expect(res.status).toBe(503);
    expect(await res.text()).toBe('nope');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
