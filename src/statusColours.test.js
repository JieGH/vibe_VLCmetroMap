import fs from 'node:fs';
import { describe, it, expect } from 'vitest';
import { contrastRatio } from './utils/readableText';

// Reads the Status Colours from the CSS itself (ADR-0028), so a changed value is checked where it is written.
const index = fs.readFileSync(new URL('./index.css', import.meta.url), 'utf8');
const block = (css, selector) => { const i = css.indexOf(`${selector} {`); return css.slice(i, css.indexOf('\n}', i)); };
const vars = (css, selector) => Object.fromEntries([...block(css, selector).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));
const ROLES = ['place', 'go', 'change', 'hurry', 'off', 'past'];
const hex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const parts = (c) => (c.startsWith('#') ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(1) : c.match(/[\d.]+/g).map(Number).concat(1).slice(0, 4));
// The opened row: the hover shade (see-through) over the panel.
const over = (shade, panel) => { const [r, g, b, a] = parts(shade); const p = parts(panel); return hex([r, g, b].map((v, i) => v * a + p[i] * (1 - a))); };

const themes = { dark: vars(index, ':root'), light: vars(index, "[data-theme='light']") };

describe('the Status Colours', () => {
  it.each(Object.entries(themes))('give every label 4.5:1 on its fill in the %s theme', (_, v) => {
    ROLES.forEach((r) => { expect(v[`--status-${r}-text`], r).toBeTruthy(); expect(contrastRatio(v[`--status-${r}-text`], v[`--status-${r}-fill`]), r).toBeGreaterThanOrEqual(4.5); });
  });

  // Plain text on the three backgrounds of a row: the panel, the faint tint of every second row (ADR-0030) and an opened flight row (the hover shade over the panel).
  // On a row that opens, every status word can stand: go, change, off and past are coloured text now.
  const ink = (v) => ({ normal: v['--text-primary'], quiet: v['--text-secondary'], ...Object.fromEntries(['go', 'change', 'off', 'past'].map((r) => [r, v[`--status-${r}-text`]])) });
  const backgrounds = (v) => ({ panel: v['--bg-panel-solid'], tint: over(v['--bg-stripe'], v['--bg-panel-solid']), 'opened row': over(v['--bg-hover'], v['--bg-panel-solid']) });
  it.each(Object.entries(themes))('give plain text 4.5:1 on the panel, the tint and an opened row in the %s theme', (_, v) => {
    Object.entries(backgrounds(v)).forEach(([where, b]) => Object.entries(ink(v)).forEach(([what, c]) => expect(contrastRatio(c, b), `${what} on ${where} ${b}`).toBeGreaterThanOrEqual(4.5)));
  });

  it.each(Object.entries(themes))('give red digits 4.5:1 on the panel and on the tint in the %s theme (trains only, rows that do not open)', (_, v) => {
    const { panel, tint } = backgrounds(v);
    [panel, tint].forEach((b) => expect(contrastRatio(v['--status-hurry-fill'], b), b).toBeGreaterThanOrEqual(4.5));
  });
});
