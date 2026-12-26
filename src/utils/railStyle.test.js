import { describe, it, expect } from 'vitest';
import { railStyle } from './layout';

describe('railStyle', () => {
  it('an expanded board is at most 35rem and 68vw', () => {
    expect(railStyle({ isExpanded: true }).width).toBe('min(35rem, 68vw)');
  });
  it('a minimised board keeps 380px', () => {
    expect(railStyle({ isExpanded: false }).width).toBe('min(380px, 34vw)');
  });
  it('Todo keeps both widths', () => {
    expect(railStyle({ isExpanded: true, wide: true }).width).toBe('min(820px, 68vw)');
    expect(railStyle({ isExpanded: false, wide: true }).width).toBe('min(680px, 55vw)');
  });
});
