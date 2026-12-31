import fs from 'node:fs';
import { describe, it, expect } from 'vitest';
import { countdownHeat, countdownLabel, countdownUnit, showsClock, clockAt, HEAT_BANDS, DUE_THRESHOLD_SECONDS } from './countdownHeat';
import { over } from '../testColours';

// WCAG 2.2 SC 1.4.3 (Contrast Minimum), the 4.5:1 text threshold.
const relativeLuminance = (hex) => {
  const c = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4]
    .map((i) => parseInt(c.substr(i, 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrastRatio = (a, b) => {
  const [l1, l2] = [relativeLuminance(a), relativeLuminance(b)];
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};

const css = fs.readFileSync(new URL('../index.css', import.meta.url), 'utf8');
const token = (theme, name) => {
  const from = css.indexOf(theme === 'light' ? "[data-theme='light'] {" : ':root {');
  const value = css.slice(from, css.indexOf('\n}', from)).match(new RegExp(`${name}:\\s*([^;]+);`))[1];
  return value.startsWith('var(') ? token(theme, value.slice(4, -1)) : value;
};
describe('countdown heat', () => {
  // The reason there are two ramps rather than one. A single palette cannot
  // clear 4.5:1 on both themes, so re-tuning either ramp by eye has to fail here.
  // Measured on the card colour of index.css itself and on the faint tint of a striped row.
  const colourAt = (band, theme) => countdownHeat(band.maxSeconds === Infinity ? 9999 : band.maxSeconds, theme);

  it.each(['dark', 'light'])('keeps every band readable on the card of the %s theme', (theme) => {
    const panel = token(theme, '--bg-panel-solid');
    for (const b of [panel, over(token(theme, '--bg-stripe'), panel)]) {
      for (const band of HEAT_BANDS) {
        expect(contrastRatio(colourAt(band, theme), b), `${theme} ${band.key} on ${b}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each(['dark', 'light'])('keeps every band readable on the inner surfaces of a %s card', (theme) => {
    const panel = token(theme, '--bg-panel-solid');
    const inset = token(theme, '--bg-inset');
    const selected = over(`rgba(${over(token(theme, '--accent-ui'), '#000000').slice(1).match(/../g).map((h) => parseInt(h, 16))}, 0.12)`, panel); // the chosen departure of a journey
    for (const [where, b] of [
      ['a departure in a Metro or bus stop card', over(inset, over(token(theme, '--bg-hover'), panel))],
      ['the countdown of a journey card', over(inset, panel)],
      ['the countdown of the chosen departure', over(inset, selected)],
    ]) {
      for (const band of HEAT_BANDS) {
        expect(contrastRatio(colourAt(band, theme), b), `${theme} ${band.key} on ${where} ${b}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('gives the journey countdown pill that surface', () => {
    const source = fs.readFileSync(new URL('../components/journey/journeyParts.jsx', import.meta.url), 'utf8');
    expect(source).toContain("background: 'var(--bg-inset)'");
  });

  it('runs hot when a train is due and cool when it is far off', () => {
    expect(countdownHeat(0, 'dark')).toBe(countdownHeat(-30, 'dark'));
    expect(countdownHeat(0, 'dark')).not.toBe(countdownHeat(9999, 'dark'));
  });

  it('places a countdown in the band its seconds fall in', () => {
    // Boundaries are inclusive at the top of each band.
    expect(countdownHeat(120, 'dark')).toBe(countdownHeat(60, 'dark'));
    expect(countdownHeat(121, 'dark')).not.toBe(countdownHeat(120, 'dark'));
    expect(countdownHeat(600, 'dark')).not.toBe(countdownHeat(601, 'dark'));
  });

  it('gives every band a distinct colour, so the ramp is readable as a ramp', () => {
    for (const theme of ['dark', 'light']) {
      const colours = HEAT_BANDS.map((b) =>
        countdownHeat(b.maxSeconds === Infinity ? 9999 : b.maxSeconds, theme)
      );
      expect(new Set(colours).size, theme).toBe(HEAT_BANDS.length);
    }
  });

  it('falls back to the dark ramp rather than returning nothing', () => {
    expect(countdownHeat(60, undefined)).toBe(countdownHeat(60, 'dark'));
    expect(countdownHeat(60, 'sepia')).toBe(countdownHeat(60, 'dark'));
  });
});

describe('countdown label and unit', () => {
  it('reads Due at and inside the due threshold', () => {
    expect(countdownLabel(DUE_THRESHOLD_SECONDS)).toBe('Arriving');
    expect(countdownLabel(0)).toBe('Arriving');
    expect(countdownLabel(-30)).toBe('Arriving');
    expect(countdownUnit(DUE_THRESHOLD_SECONDS)).toBeNull();
  });

  it('counts down in seconds between the due threshold and one minute', () => {
    expect(countdownLabel(DUE_THRESHOLD_SECONDS + 1)).toBe(String(DUE_THRESHOLD_SECONDS + 1));
    expect(countdownLabel(45)).toBe('45');
    expect(countdownUnit(45)).toBe('sec');
  });

  it('switches to whole minutes at one minute', () => {
    expect(countdownLabel(60)).toBe('1');
    expect(countdownLabel(150)).toBe('3');
    expect(countdownUnit(60)).toBe('min');
  });

  it('uses the supplied due label', () => {
    expect(countdownLabel(5, 'Llegando')).toBe('Llegando');
  });
});

describe('clock time past 60 minutes (#278)', () => {
  it('counts 60 minutes (3629 s) but shows the clock from 3630 s', () => {
    expect(showsClock(3600)).toBe(false);
    expect(showsClock(3629)).toBe(false);
    expect(showsClock(3630)).toBe(true);
    expect(countdownLabel(3600, 'Due', '22:10')).toBe('60');
    expect(countdownLabel(3629, 'Due', '22:10')).toBe('60');
    expect(countdownUnit(3629)).toBe('min');
    expect(countdownLabel(3630, 'Due', '22:10')).toBe('22:10');
    expect(countdownUnit(3630)).toBeNull();
    expect(countdownLabel(3540, 'Due')).toBe('59');
  });

  it('shows the placeholder, never a guessed time, when a caller forgets the clock', () => {
    expect(countdownLabel(3700, 'Due')).toBe('···');
  });

  it('formats a moment as 24-hour local HH:MM', () => {
    expect(clockAt(new Date(2026, 11, 22, 21, 58, 20).getTime())).toBe('21:58');
    expect(clockAt(new Date(2026, 11, 23, 0, 15).getTime())).toBe('00:15');
  });

  it('rounds to the nearest minute, so a time rounded to whole seconds does not flip the minute', () => {
    expect(clockAt(new Date(2026, 11, 22, 22, 30, 59, 700).getTime())).toBe('22:31');
    expect(clockAt(new Date(2026, 11, 22, 22, 30, 20).getTime())).toBe('22:30');
    expect(clockAt(new Date(2026, 11, 22, 23, 59, 45).getTime())).toBe('00:00');
  });
});
