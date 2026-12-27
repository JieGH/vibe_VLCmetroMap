import { describe, it, expect } from 'vitest';
import { webgl2Supported } from './webgl2';

const docWith = (getContext) => ({ createElement: () => ({ getContext }) });

describe('webgl2Supported', () => {
  it('is true when the canvas gives a webgl2 context', () => {
    expect(webgl2Supported(docWith((type) => (type === 'webgl2' ? {} : null)))).toBe(true);
  });
  it('is false when the canvas has no webgl2', () => {
    expect(webgl2Supported(docWith(() => null))).toBe(false);
  });
  it('is false when asking throws', () => {
    expect(webgl2Supported(docWith(() => { throw new Error('blocked'); }))).toBe(false);
  });
});
