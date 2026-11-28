import { describe, it, expect } from 'vitest';
import { journeySheetHeight, JOURNEY_SHEET_HALF, JOURNEY_SHEET_PEEK } from './journeySheet';

describe('journeySheetHeight', () => {
  it('keeps the sheet\'s own (expanded) height on the Journey Option list', () => {
    expect(journeySheetHeight({ view: null, peek: false })).toBeNull();
  });
  it('is half height on detail and on trip, peek only on trip', () => {
    expect(journeySheetHeight({ view: 'detail', peek: false })).toBe(JOURNEY_SHEET_HALF);
    expect(journeySheetHeight({ view: 'detail', peek: true })).toBe(JOURNEY_SHEET_HALF);
    expect(journeySheetHeight({ view: 'trip', peek: false })).toBe(JOURNEY_SHEET_HALF);
    expect(journeySheetHeight({ view: 'trip', peek: true })).toBe(JOURNEY_SHEET_PEEK);
  });
});
