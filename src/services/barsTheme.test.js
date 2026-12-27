import { describe, it, expect, vi } from 'vitest';

const setTheme = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => 'android', isNativePlatform: () => true },
  registerPlugin: () => ({ setTheme }),
  SystemBars: {},
  SystemBarsStyle: {},
}));

import { setBarsTheme } from './openSettings';

describe('setBarsTheme on Android (#421)', () => {
  it('says whether the theme was chosen or follows the phone, so Auto is not kept for the next start', async () => {
    await setBarsTheme(true, true);
    await setBarsTheme(false, false);
    expect(setTheme.mock.calls).toEqual([[{ dark: true, auto: true }], [{ dark: false, auto: false }]]);
  });
});
