import { describe, it, expect } from 'vitest';
import { isIosDevice, APK_URL } from './appDownload';

describe('isIosDevice', () => {
  it('recognises iPhones and iPads, including iPadOS posing as a Mac', () => {
    expect(isIosDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe(true);
    expect(isIosDevice('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)')).toBe(true);
    expect(isIosDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true);
  });

  it('does not take Android phones or desktops for iOS', () => {
    expect(isIosDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe(false);
    expect(isIosDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false);
  });
});

describe('download link', () => {
  it('points at the newest release\'s APK by its stable name', () => {
    expect(APK_URL).toBe('https://github.com/JieGH/vibe_VLCmetroMap/releases/latest/download/Xarxa-capacitor.apk');
  });
});
