import fs from 'node:fs';
import { describe, it, expect } from 'vitest';
import { contrastRatio } from './utils/readableText';
import { over } from './testColours';

// Reads the Floating Control colours from the CSS itself (ADR-0035), so a changed value is checked where it is written.
const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
const index = read('./index.css');
const status = read('./components/ServiceStatusBar.css');
const vars = (css, selector) => {
  const i = css.indexOf(`${selector} {`);
  return Object.fromEntries([...css.slice(i, css.indexOf('\n}', i)).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));
};
// var(--x) in a theme block means that theme's own value.
const resolved = (v) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.replace(/^var\((--[\w-]+)\)$/, (_, n) => v[n])]));
const dark = vars(index, ':root');
const themes = {
  dark: { ...resolved(dark), ...vars(status, ':root') },
  light: { ...resolved({ ...dark, ...vars(index, "[data-theme='light']") }), ...vars(status, "[data-theme='light']") },
};

describe('the Floating Controls (ADR-0035)', () => {
  it('have the surface and outline of #535', () => {
    expect([themes.dark['--float-bg'], themes.dark['--float-outline']]).toEqual(['#414b5c', '#8c99ae']);
    expect([themes.light['--float-bg'], themes.light['--float-outline']]).toEqual(['#ffffff', '#76839a']);
    // 1px of border and half a pixel inside it: 1.5px, and nothing moves.
    expect(index).toContain('border: 1px solid var(--float-outline);');
    expect(index).toContain('box-shadow: inset 0 0 0 .5px var(--float-outline), var(--shadow-panel);');
  });

  it.each(Object.entries(themes))('have an outline with 3:1 against the Map Ground in the %s theme', (_, v) => {
    expect(contrastRatio(v['--float-outline'], v['--bg-canvas'])).toBeGreaterThanOrEqual(3);
  });

  const surfaces = (v) => ({ surface: v['--float-bg'], hover: over(v['--float-hover'], v['--float-bg']) });

  it.each(Object.entries(themes))('give every text 4.5:1 on the surface and on its hover in the %s theme', (_, v) => {
    const ink = { primary: v['--text-primary'], secondary: v['--float-text-secondary'], muted: v['--float-text-muted'], accent: v['--accent-ui'] };
    Object.entries(surfaces(v)).forEach(([where, b]) => Object.entries(ink).forEach(([what, c]) => expect(contrastRatio(c, b), `${what} on ${where} ${b}`).toBeGreaterThanOrEqual(4.5)));
  });

  it.each(Object.entries(themes))('keep the Status signs at 3:1 there in the %s theme', (_, v) => {
    Object.entries(surfaces(v)).forEach(([where, b]) => ['normal', 'new', 'active', 'disrupted', 'nodata'].forEach((l) => expect(contrastRatio(v[`--ss-${l}`], b), `${l} on ${where} ${b}`).toBeGreaterThanOrEqual(3)));
  });

  it('use no colour that is defined nowhere', () => {
    expect(index + read('./components/WhatsNewModal.jsx')).not.toContain('--accent-blue');
  });
});
