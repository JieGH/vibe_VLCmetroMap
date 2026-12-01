import { describe, it, expect } from 'vitest';
import { isRowLive, ROW_LIVE_MS } from './liveRow';

describe('isRowLive', () => {
  const now = 1_000_000;
  it('is live just under 90 s, not at 90 s', () => {
    expect(isRowLive({ isLive: true, seenAt: now - ROW_LIVE_MS + 1 }, now)).toBe(true);
    expect(isRowLive({ isLive: true, seenAt: now - ROW_LIVE_MS }, now)).toBe(false);
  });
  it('reads fetchedAt for Metro rows', () => {
    expect(isRowLive({ isLive: true, fetchedAt: now - 120_000 }, now)).toBe(false);
  });
  it('is never live when the row is not from the live feed', () => {
    expect(isRowLive({ isLive: false, seenAt: now }, now)).toBe(false);
  });
  it('falls back to isLive alone without a heard time', () => {
    expect(isRowLive({ isLive: true }, now)).toBe(true);
    expect(isRowLive({}, now)).toBe(false);
  });
});
