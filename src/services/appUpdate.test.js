import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@capacitor/app', () => ({ App: { getInfo: vi.fn() } }));

import { App as CapApp } from '@capacitor/app';
import {
  APK_NAME, KEYS, PROMPT_GAP_MS, RELEASES_API, autoCheck, canPrompt, checkForUpdate, compareVersions,
  getInstalledVersion, getKnownVersion, markPrompted, resetSession,
} from './appUpdate';

const DAY = 24 * 60 * 60 * 1000;
const memory = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const broken = () => ({ getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); }, removeItem() { throw new Error('no'); } });
const release = (over = {}) => ({
  tag_name: 'v1.15.0', draft: false, prerelease: false,
  assets: [{ name: APK_NAME, state: 'uploaded' }], ...over,
});
const answer = (body, ok = true) => vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body }));

beforeEach(() => resetSession());

describe('compareVersions', () => {
  it('compares each part as a number', () => {
    expect(compareVersions('1.10.0', '1.9.2')).toBe(1);
    expect(compareVersions('1.14.0', '1.14.0')).toBe(0);
    expect(compareVersions('v1.2.3', '1.2.4')).toBe(-1);
    expect(compareVersions('x', '1.0.0')).toBe(null);
  });
});

describe('getInstalledVersion', () => {
  it('reads versionName, and null when unreadable', async () => {
    CapApp.getInfo.mockResolvedValueOnce({ version: '1.14.0' });
    expect(await getInstalledVersion()).toBe('1.14.0');
    CapApp.getInfo.mockResolvedValueOnce({ version: 'abc' });
    expect(await getInstalledVersion()).toBe(null);
    CapApp.getInfo.mockRejectedValueOnce(new Error('x'));
    expect(await getInstalledVersion()).toBe(null);
  });
});

describe('checkForUpdate', () => {
  it('asks GitHub with the exact URL and Accept header, no key', async () => {
    const f = answer(release());
    await checkForUpdate('1.14.0', f);
    expect(f.mock.calls[0][0]).toBe(RELEASES_API);
    expect(f.mock.calls[0][1].headers).toEqual({ Accept: 'application/vnd.github+json' });
  });
  it('offers a newer release that has the APK', async () => {
    expect(await checkForUpdate('1.14.0', answer(release()))).toEqual({ status: 'update', version: '1.15.0' });
  });
  it('says current when equal or when installed is newer', async () => {
    expect(await checkForUpdate('1.15.0', answer(release()))).toEqual({ status: 'current' });
    expect(await checkForUpdate('1.16.0', answer(release()))).toEqual({ status: 'current' });
  });
  it('compares 1.10.0 above 1.9.2', async () => {
    expect(await checkForUpdate('1.9.2', answer(release({ tag_name: 'v1.10.0' })))).toEqual({ status: 'update', version: '1.10.0' });
  });
  it.each([
    ['no APK asset', release({ assets: [] })],
    ['APK not uploaded', release({ assets: [{ name: APK_NAME, state: 'open' }] })],
    ['another file name', release({ assets: [{ name: 'other.apk', state: 'uploaded' }] })],
    ['a prerelease', release({ prerelease: true })],
    ['a draft', release({ draft: true })],
  ])('no update for %s', async (_n, body) => {
    expect(await checkForUpdate('1.14.0', answer(body))).toEqual({ status: 'current' });
  });
  it.each([
    ['null', null], ['text', 'x'], ['no tag', {}], ['tag with text', release({ tag_name: 'v1.15.0-beta' })],
    ['tag as number', release({ tag_name: 115 })], ['two-part tag', release({ tag_name: '1.15' })],
  ])('error for a malformed answer: %s', async (_n, body) => {
    expect(await checkForUpdate('1.14.0', answer(body))).toEqual({ status: 'error' });
  });
  it('errors on HTTP failure, a throwing fetch and an unreadable installed version (no request)', async () => {
    expect(await checkForUpdate('1.14.0', answer(release(), false))).toEqual({ status: 'error' });
    expect(await checkForUpdate('1.14.0', vi.fn(async () => { throw new Error('offline'); }))).toEqual({ status: 'error' });
    const f = answer(release());
    expect(await checkForUpdate(null, f)).toEqual({ status: 'error' });
    expect(f).not.toHaveBeenCalled();
  });
  it('gives up after about 8 s', async () => {
    vi.useFakeTimers();
    const hang = vi.fn(() => new Promise(() => {}));
    const p = checkForUpdate('1.14.0', hang);
    await vi.advanceTimersByTimeAsync(8100);
    expect(await p).toEqual({ status: 'error' });
    vi.useRealTimers();
  });
});

describe('autoCheck: once per 24 h', () => {
  it('runs once, then waits 24 h, failures count too', async () => {
    const s = memory();
    const f = vi.fn(async () => { throw new Error('offline'); });
    expect(await autoCheck('1.14.0', { now: 1000, storage: s, fetchFn: f })).toEqual({ status: 'error' });
    expect(await autoCheck('1.14.0', { now: 1000 + DAY - 1, storage: s, fetchFn: f })).toBe(null);
    expect(f).toHaveBeenCalledTimes(1);
    await autoCheck('1.14.0', { now: 1000 + DAY, storage: s, fetchFn: f });
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('a clock moved back does not block checks', async () => {
    const s = memory();
    s.setItem(KEYS.attempt, String(Date.now() + 30 * DAY));
    const f = answer(release());
    expect((await autoCheck('1.14.0', { storage: s, fetchFn: f })).status).toBe('update');
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('failing storage still allows only one request per session', async () => {
    const f = answer(release());
    await autoCheck('1.14.0', { now: 5000, storage: broken(), fetchFn: f });
    expect(await autoCheck('1.14.0', { now: 6000, storage: broken(), fetchFn: f })).toBe(null);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('remembers the newest version, and clears it when the installed one catches up', async () => {
    const s = memory();
    await autoCheck('1.14.0', { now: 1, storage: s, fetchFn: answer(release()) });
    expect(getKnownVersion('1.14.0', s)).toBe('1.15.0');
    expect(getKnownVersion('1.15.0', s)).toBe(null);
    expect(s.getItem(KEYS.known)).toBe(null);
  });
  it('an error keeps the known version', async () => {
    const s = memory();
    s.setItem(KEYS.known, '1.15.0');
    await autoCheck('1.14.0', { now: 1, storage: s, fetchFn: answer(null) });
    expect(getKnownVersion('1.14.0', s)).toBe('1.15.0');
  });
});

describe('prompt policy', () => {
  it('prompts a version once ever', () => {
    const s = memory();
    expect(canPrompt('1.15.0', 10, s)).toBe(true);
    markPrompted('1.15.0', 10, s);
    expect(canPrompt('1.15.0', 10 + 100 * DAY, s)).toBe(false);
  });
  it('at most one prompt per 3 days across versions', () => {
    const s = memory();
    markPrompted('1.15.0', 1000, s);
    expect(canPrompt('1.16.0', 1000 + PROMPT_GAP_MS - 1, s)).toBe(false);
    expect(canPrompt('1.16.0', 1000 + PROMPT_GAP_MS, s)).toBe(true);
  });
  it('a clock moved back does not block prompts', () => {
    const s = memory();
    markPrompted('1.15.0', 1000 + 50 * DAY, s);
    expect(canPrompt('1.16.0', 1000, s)).toBe(true);
  });
  it('no automatic prompt when storage does not work', () => {
    expect(canPrompt('1.15.0', 10, broken())).toBe(false);
  });
});
