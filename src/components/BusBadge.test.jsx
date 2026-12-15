import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import BusBadge from './BusBadge';
import { MetrobusMark } from './ModeMarks';
import { METROBUS_COLOR } from '../utils/metrobusColor';
import { FONT_SIZE_CONFIG, applyFontSize } from '../utils/fontSize';

describe('BusBadge component', () => {
  it('sizes a 4-character MetroBus name from its text: min-width only, never a fixed width, never shrunk', () => {
    const html = renderToStaticMarkup(<BusBadge line="112A" network="metrobus" size="sm" />);
    expect(html).toMatch(/min-width:18px/);
    expect(html).not.toMatch(/[;"]width:/);
    expect(html).toContain('flex-shrink:0');
  });

  it('renders line number without EMT prefix badge by default', () => {
    const html = renderToStaticMarkup(<BusBadge line="19" />);
    expect(html).toContain('19');
    expect(html).not.toContain('EMT');
    expect(html).toContain('bus-badge-radial');
  });

  it('renders circular line as circular badge without EMT prefix', () => {
    const html = renderToStaticMarkup(<BusBadge line="C1" type="circular" />);
    expect(html).toContain('C1');
    expect(html).not.toContain('EMT');
    expect(html).toContain('bus-badge-circular');
  });

  it('renders clean numeric badge for night bus', () => {
    const html = renderToStaticMarkup(<BusBadge line="N1" type="night" />);
    expect(html).toContain('N1');
    expect(html).not.toContain('EMT');
  });

  it('is squarer (#121): min-width equals height with tight padding, per size', () => {
    const sm = renderToStaticMarkup(<BusBadge line="99" size="sm" />);
    expect(sm).toContain('height:18px');
    expect(sm).toContain('min-width:18px');
    expect(sm).toContain('padding:0 2px');
    const md = renderToStaticMarkup(<BusBadge line="9" />);
    expect(md).toContain('min-width:24px');
    expect(md).toContain('padding:0 3px');
    const lg = renderToStaticMarkup(<BusBadge line="9" size="lg" />);
    expect(lg).toContain('min-width:30px');
  });

  it('has a MetroBus variant: yellow with dark text (#196)', () => {
    const html = renderToStaticMarkup(<BusBadge line="150" network="metrobus" />);
    expect(html.toLowerCase()).toContain(`background:${METROBUS_COLOR.toLowerCase()}`);
    expect(html).toContain('color:#1a1a1a');
  });

  it('MetrobusMark is the EmtMark box in MetroBus yellow', () => {
    const html = renderToStaticMarkup(<MetrobusMark size={14} />);
    expect(html).toContain('width:28px');
    expect(html.toLowerCase()).toContain(`background:${METROBUS_COLOR.toLowerCase()}`);
  });
  it('sizes a 4-character name to its text at the largest Text Size (1.5, #202)', () => {
    expect(FONT_SIZE_CONFIG.xxlarge.scale).toBe(1.5);
    applyFontSize('xxlarge');
    for (const size of ['sm', 'md', 'lg']) {
      const long = renderToStaticMarkup(<BusBadge line="112A" network="metrobus" size={size} />);
      const short = renderToStaticMarkup(<BusBadge line="12" size={size} />);
      // No fixed width and no shrinking: the box grows with its text from the same min-width and padding as EMT.
      expect(long).not.toMatch(/[;"\s]width:/);
      expect(long).toContain('flex-shrink:0');
      expect(long.match(/min-width:\d+px/)[0]).toBe(short.match(/min-width:\d+px/)[0]);
      expect(long.match(/padding:[^;"]+/)[0]).toBe(short.match(/padding:[^;"]+/)[0]);
    }
    applyFontSize('default');
  });
});
