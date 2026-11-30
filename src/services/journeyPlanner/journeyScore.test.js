import { describe, it, expect } from 'vitest';
import { journeyScore } from './journeyScore';

// 75 m is one minute at the planning pace (1.25 m/s).
const walk = (metres, minutes, extra) => ({ type: 'walk', metres, plannedMetres: metres, minutes, platformMin: 0, ...extra });
const ride = (mode, departMin, arriveMin) => ({ type: 'ride', mode, departMin, arriveMin });
const journey = (legs, arriveMin = legs.at(-1).arriveMin) => ({ legs, arriveMin });
/** Two rides with `slack` minutes left at the Transfer; 5 for the Transfer itself. */
const withSlack = (slack, mode = 'bus') => journeyScore(journey([ride(mode, 0, 10), ride(mode, 10 + slack, 40)]));

describe('journeyScore', () => {
  it('a direct ride costs its arrival plus a quarter of its walking minutes', () => {
    expect(journeyScore(journey([walk(300, 4), ride('bus', 10, 30), walk(150, 2)], 32))).toBe(32 + 0.25 * 6);
  });

  it('a walk-only Journey costs its arrival plus a quarter of the walk', () => {
    expect(journeyScore(journey([walk(3000, 40)], 40))).toBe(50);
  });

  it('platform time is not walking', () => {
    expect(journeyScore(journey([walk(150, 4, { platformMin: 2 }), ride('metro', 10, 30)]))).toBe(30.5);
  });

  it('a Transfer costs 5', () => {
    expect(withSlack(2)).toBe(45);
  });

  it('slack above 2 min costs half a minute each', () => {
    expect(withSlack(8)).toBe(48);
  });

  it('a tight Transfer costs up to 2, in full at 1 min or less', () => {
    expect(withSlack(1)).toBe(47);
    expect(withSlack(0)).toBe(47);
    expect(withSlack(-30)).toBe(47);
  });

  it('is continuous on fractional live times', () => {
    expect(withSlack(1.5)).toBe(46);
    expect(withSlack(2.5)).toBe(45.25);
  });

  it('a same-station Metro change spends 2 min on the platform, a same-stop bus change none', () => {
    expect(withSlack(4, 'metro')).toBe(45);
    expect(withSlack(4, 'bus')).toBe(46);
  });

  it('a walked Transfer spends its walk, platform time included', () => {
    const toMetro = journey([ride('bus', 0, 10), walk(150, 4, { platformMin: 2 }), ride('metro', 16, 40)]);
    expect(journeyScore(toMetro)).toBe(40 + 5 + 0.5); // slack 2
  });

  it('charges every Transfer', () => {
    expect(journeyScore(journey([ride('bus', 0, 10), ride('bus', 11, 20), ride('bus', 26, 40)]))).toBe(40 + (5 + 2) + (5 + 2));
  });

  it('a first walk re-timed from a GPS fix keeps its planned cost', () => {
    const at = (metres, minutes) => journeyScore(journey([walk(300, minutes, { metres }), ride('bus', 10, 30)]));
    expect(at(40, 1)).toBe(at(300, 4));
  });
});
