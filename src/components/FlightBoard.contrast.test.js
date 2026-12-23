// #309: every text on the Flight Board reaches 4.5:1 and every icon and focus ring 3:1, computed from the colours in FlightBoard.css.
// Line-through (cancelled flights) draws in the text colour and changes nothing here; the opened row and the cancelled word are checked on their own background.
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { countdownHeat } from '../utils/countdownHeat';

const css = readFileSync(new URL('./FlightBoard.css', import.meta.url), 'utf8');
const v = (name) => css.match(new RegExp(`--fb-${name}: (#[0-9a-f]{6})`, 'i'))[1];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const over = (fg, alpha, bg) => fg.map((c, i) => c * alpha + bg[i] * (1 - alpha));
const lum = (c) => c.map((x) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((a, s, i) => a + s * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

const [bg, panel, text, dim, amber, green] = ['bg', 'panel', 'text', 'dim', 'amber', 'green'].map((n) => rgb(v(n)));
const WHITE = [255, 255, 255];
const opened = over(WHITE, 0.06, panel); // .fb-row[data-open], .fb-detail
const closeButton = over(WHITE, 0.12, bg); // .fb-close
const cancelled = rgb(countdownHeat(0, 'dark'));

describe('Flight Board contrast', () => {
  it('reads the colours it checks from the stylesheet', () => {
    expect(css).toContain('rgba(255, 255, 255, .06)');
    expect(css).toContain('rgba(255, 255, 255, .12)');
  });
  it.each([
    ['text on the board', text, panel], ['text on the opened row', text, opened], ['text on the page', text, bg],
    ['dim text (headings, flight number, labels) on the board', dim, panel], ['dim text on the opened row', dim, opened], ['dim text on the page (title, credit)', dim, bg],
    ['placeholder, dim on the search field', dim, panel],
    ['amber text (expected time, delay, notes, headings)', amber, panel], ['amber on the opened row', amber, opened], ['amber on the page', amber, bg],
    ['green status on the board', green, panel], ['green status on the opened row', green, opened],
    ['cancelled status word on the board', cancelled, panel], ['cancelled status word on the opened row', cancelled, opened],
    ['close button icon', text, closeButton], ['the active switch (#111 on amber)', rgb('#111111'), amber],
  ])('%s is at least 4.5:1', (_name, fg, back) => { expect(ratio(fg, back)).toBeGreaterThanOrEqual(4.5); });
  it.each([
    ['focus ring on the page', amber, bg], ['focus ring on the board', amber, panel], ['focus ring on the opened row', amber, opened], ['focus ring on the close button', amber, closeButton],
    ['search icon', dim, panel], ['clear icon', text, panel],
  ])('%s is at least 3:1', (_name, fg, back) => { expect(ratio(fg, back)).toBeGreaterThanOrEqual(3); });
});
