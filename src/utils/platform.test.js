import { afterEach, describe, it, expect, vi } from 'vitest';

const bridge = vi.hoisted(() => ({ getPlatform: () => 'web' }));
vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => bridge.getPlatform() } }));

import { isAndroid, updatesFromGitHub, nativePlatformName } from './platform';

describe('isAndroid', () => {
  it('is true only on the native Android platform', () => {
    bridge.getPlatform = () => 'android';
    expect(isAndroid()).toBe(true);
    bridge.getPlatform = () => 'ios';
    expect(isAndroid()).toBe(false);
    bridge.getPlatform = () => 'web';
    expect(isAndroid()).toBe(false);
  });

  it('is false when the platform cannot be read', () => {
    bridge.getPlatform = () => { throw new Error('no bridge'); };
    expect(isAndroid()).toBe(false);
  });
});

describe('updatesFromGitHub', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is on in the GitHub APK, and off on the web and in the Google Play build', () => {
    bridge.getPlatform = () => 'android';
    expect(updatesFromGitHub()).toBe(true);
    vi.stubEnv('VITE_PLAY', '1');
    expect(updatesFromGitHub()).toBe(false);
    vi.unstubAllEnvs();
    bridge.getPlatform = () => 'web';
    expect(updatesFromGitHub()).toBe(false);
  });
});

describe('nativePlatformName', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('tells the Google Play build from the GitHub APK, and names iOS', () => {
    bridge.getPlatform = () => 'android';
    expect(nativePlatformName()).toBe('Android Native');
    vi.stubEnv('VITE_PLAY', '1');
    expect(nativePlatformName()).toBe('Android Play');
    bridge.getPlatform = () => 'ios';
    expect(nativePlatformName()).toBe('iOS Native');
  });
});
