import { describe, it, expect } from 'vitest';
import { mapViewChunk } from './mapPreload.mjs';

describe('mapViewChunk', () => {
  it('names the one MapView script of the bundle', () => {
    expect(mapViewChunk({ 'assets/index-A.js': {}, 'assets/MapView-B7u.js': {}, 'assets/MapView-q.css': {} })).toBe('assets/MapView-B7u.js');
  });
  it('fails the build when there is none or more than one', () => {
    expect(() => mapViewChunk({ 'assets/index-A.js': {} })).toThrow(/MapView/);
    expect(() => mapViewChunk({ 'assets/MapView-A.js': {}, 'assets/MapView-B.js': {} })).toThrow(/MapView/);
  });
});
