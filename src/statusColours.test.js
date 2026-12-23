import fs from 'node:fs';
import { describe, it, expect } from 'vitest';
import { contrastRatio } from './utils/readableText';

// Reads the Status Colours from the CSS itself (ADR-0028), so a changed value is checked where it is written.
const index = fs.readFileSync(new URL('./index.css', import.meta.url), 'utf8');
const block = (css, selector) => { const i = css.indexOf(`${selector} {`); return css.slice(i, css.indexOf('\n}', i)); };
const vars = (css, selector) => Object.fromEntries([...block(css, selector).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));
const ROLES = ['place', 'go', 'change', 'hurry', 'off', 'past', 'number'];
const hex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const parts = (c) => (c.startsWith('#') ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(1) : c.match(/[\d.]+/g).map(Number).concat(1).slice(0, 4));
// The opened row: the hover shade (see-through) over the panel.
const over = (shade, panel) => { const [r, g, b, a] = parts(shade); const p = parts(panel); return hex([r, g, b].map((v, i) => v * a + p[i] * (1 - a))); };

const themes = { dark: vars(index, ':root'), light: vars(index, "[data-theme='light']") };

describe('the Status Colours', () => {
  it.each(Object.entries(themes))('give every label 4.5:1 on its fill in the %s theme', (_, v) => {
    ROLES.forEach((r) => { expect(v[`--status-${r}-text`], r).toBeTruthy(); expect(contrastRatio(v[`--status-${r}-text`], v[`--status-${r}-fill`]), r).toBeGreaterThanOrEqual(4.5); });
  });

  const plain = (name, v, roles) => {
    const bg = [v['--bg-panel-solid'], over(v['--bg-hover'], v['--bg-panel-solid'])];
    const texts = { normal: v['--text-primary'], quiet: v['--text-secondary'], ...Object.fromEntries(roles.map((r) => [r, v[`--status-${r}-text`]])) };
    it(`give plain text 4.5:1 on the panel and on an opened row, ${name}`, () => {
      Object.entries(texts).forEach(([what, c]) => bg.forEach((b) => expect(contrastRatio(c, b), `${what} on ${b}`).toBeGreaterThanOrEqual(4.5)));
    });
  };
  Object.entries(themes).forEach(([n, t]) => plain(n, t, ['change', 'off'])); // the Connecting Trains card has the background of an opened row

  it.each(Object.entries(themes))('give red digits 4.5:1 on the panel in the %s theme (trains only, rows that do not open)', (_, v) => {
    expect(contrastRatio(v['--status-hurry-fill'], v['--bg-panel-solid'])).toBeGreaterThanOrEqual(4.5);
  });
});
