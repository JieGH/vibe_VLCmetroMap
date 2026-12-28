// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { journeySheetHeight, sheetPx, sheetGap, JOURNEY_SHEET_MIN } from './journeySheet';

describe('journeySheetHeight', () => {
  it('only minimized forces a height; medium and large keep the sheet\'s own', () => {
    expect(journeySheetHeight('min')).toBe(JOURNEY_SHEET_MIN);
    expect(journeySheetHeight('medium')).toBeNull();
    expect(journeySheetHeight('large')).toBeNull();
  });
});

describe('sheetPx', () => {
  afterEach(() => { document.documentElement.style.removeProperty('--sheet-gap'); vi.restoreAllMocks(); });

  it('gives the target height of each size, with the 12 px the sheet reaches down to the screen edge', () => {
    expect(sheetPx('min', 800)).toBe(120 + 12);
    expect(sheetPx('medium', 800)).toBe(400 + 60 + 12);
    expect(sheetPx('medium', 600)).toBe(300 + 60 + 12);
    expect(sheetPx('large', 800)).toBe(656 + 12);
    expect(sheetPx('large', 300)).toBe(194 + 12);
  });

  it('adds the bottom safe area of the gap, and takes it from a large sheet held down by the top bar', () => {
    document.documentElement.style.setProperty('--sheet-gap', '46px'); // 12 + 34
    expect(sheetPx('min', 800)).toBe(120 + 46);
    expect(sheetPx('medium', 800)).toBe(460 + 46);
    expect(sheetPx('large', 667)).toBeCloseTo(667 - 106 - 34 + 46); // 82 % is 546.9, the room under the bar is 527
  });

  it('asks a hidden element for the px where the browser cannot register --sheet-gap', () => {
    // Without @property the root gives the calc() text; only an element's padding comes back in px.
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({ getPropertyValue: () => 'calc(12px + 34px)', paddingBottom: '46px' });
    expect(sheetGap()).toBe(46);
  });
});
