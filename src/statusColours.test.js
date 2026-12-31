import fs from 'node:fs';
import { describe, it, expect } from 'vitest';
import { contrastRatio } from './utils/readableText';
import { over, parts } from './testColours';

// Reads the Status Colours from the CSS itself (ADR-0028), so a changed value is checked where it is written.
const index = fs.readFileSync(new URL('./index.css', import.meta.url), 'utf8');
const block = (css, selector) => { const i = css.indexOf(`${selector} {`); return css.slice(i, css.indexOf('\n}', i)); };
const vars = (css, selector) => Object.fromEntries([...block(css, selector).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));
const ROLES = ['place', 'go', 'change', 'hurry', 'off', 'past'];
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

describe('the cards (ADR-0035)', () => {
  const { dark, light } = themes;
  const tint = (v) => over(v['--bg-stripe'], v['--bg-panel-solid']);

  it('are #323947 in the dark theme and white in the light one', () => {
    expect([dark['--bg-panel-solid'], light['--bg-panel-solid']]).toEqual(['#323947', '#ffffff']);
  });

  it.each(Object.entries(themes))('give the muted text and the last departure 4.5:1 on the card and the striped row in the %s theme', (_, v) => {
    [v['--bg-panel-solid'], tint(v)].forEach((b) => ['--text-muted', '--last-departure'].forEach((n) => expect(contrastRatio(v[n], b), `${n} on ${b}`).toBeGreaterThanOrEqual(4.5)));
  });

  // Coloured text on a tinted box inside a card. The tints are the components' own values.
  it.each(Object.entries(themes))('give coloured text 4.5:1 on its tinted box in the %s theme', (theme, v) => {
    const panel = v['--bg-panel-solid'];
    const row = over(v['--bg-hover'], panel);
    const exercise = `rgba(${parts(v['--status-off-text']).slice(0, 3)}, 0.14)`;
    const amber = 'rgba(255, 170, 0, 0.149)'; // METROBUS_COLOR + '26'
    [
      ['live failure banner', v['--status-change-text'], over('rgba(255, 152, 0, 0.14)', panel)],
      ['network refusal notice', v['--status-change-text'], row],
      ['connecting stop code', v['--status-off-text'], over('rgba(214, 40, 40, 0.18)', row)],
      ['exercise chip', v['--status-off-text'], over(exercise, panel)],
      ['MetroBus stop code', theme === 'light' ? '#7a5200' : '#FFAA00', over(amber, panel)],
    ].forEach(([what, ink, b]) => expect(contrastRatio(ink, b), `${what} on ${b}`).toBeGreaterThanOrEqual(4.5));
  });

  it.each(Object.entries(themes))('give the green and blue words 4.5:1 where they stand in the %s theme', (_, v) => {
    const panel = v['--bg-panel-solid'];
    const footer = over(v['--bg-hover'], panel);
    [
      ['buses on the line', v['--status-go-text'], panel],
      ["What's New contact button", v['--accent-ui'], over('rgba(0, 122, 255, 0.08)', footer)],
      ['feedback header icon', v['--accent-ui'], footer],
      ['feedback privacy link and menu icon', v['--accent-ui'], panel],
    ].forEach(([what, ink, b]) => expect(contrastRatio(ink, b), `${what} on ${b}`).toBeGreaterThanOrEqual(4.5));
    const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    expect(read('components/BusLineInspector.jsx')).not.toMatch(/#4caf50/i);
    ['components/FeedbackModal.jsx', 'components/Sidebar.jsx'].forEach((f) => expect(read(f), f).not.toContain('--accent-blue'));
    expect(read('components/WhatsNewModal.jsx')).not.toMatch(/color: 'var\(--accent-blue/);
    expect(block(index, '.feedback-privacy-link')).toContain('color: var(--accent-ui)');
  });

  it('leaves no red or orange written directly in those components', () => {
    ['components/StationPanel.jsx', 'components/ConnectingBusSection.jsx', 'components/journey/JourneyUI.jsx'].forEach((f) => {
      expect(fs.readFileSync(new URL(f, import.meta.url), 'utf8'), f).not.toMatch(/#(ffb74d|ff6369|ef4444)/i);
    });
    expect(block(index, '.refusal-notice')).toContain('color: var(--status-change-text)');
  });
});
