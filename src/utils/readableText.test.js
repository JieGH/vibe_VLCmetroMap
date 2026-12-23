import { describe, it, expect } from 'vitest';
import { readableText, contrastRatio } from './readableText';
import lineColors from '../data/line_colors_from_image.json';
import { RENFE_COLORS } from './renfeMapLayers';

describe('readableText', () => {
  it('takes white on dark colours and black on light ones', () => {
    expect(readableText('#054F8C')).toBe('#ffffff');
    expect(readableText('#5EAFE4')).toBe('#000000'); // Renfe C1: white would be 2.4:1
  });
  it('reaches 4.5:1 on every Metro and Renfe line colour', () => {
    for (const bg of [...Object.values(lineColors), ...Object.values(RENFE_COLORS)]) {
      expect(contrastRatio(bg, readableText(bg))).toBeGreaterThanOrEqual(4.5);
    }
  });
});
