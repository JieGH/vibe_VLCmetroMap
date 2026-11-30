import { describe, it, expect } from 'vitest';
import { journeySheetHeight, sheetPx, JOURNEY_SHEET_MIN } from './journeySheet';

describe('journeySheetHeight', () => {
  it('only minimized forces a height; medium and large keep the sheet\'s own', () => {
    expect(journeySheetHeight('min')).toBe(JOURNEY_SHEET_MIN);
    expect(journeySheetHeight('medium')).toBeNull();
    expect(journeySheetHeight('large')).toBeNull();
  });
});

describe('sheetPx', () => {
  it('gives the target height of each size', () => {
    expect(sheetPx('min', 800)).toBe(120);
    expect(sheetPx('medium', 800)).toBe(400 + 60);
    expect(sheetPx('medium', 600)).toBe(300 + 60);
    expect(sheetPx('large', 800)).toBe(656);
    expect(sheetPx('large', 300)).toBe(194);
  });
});
