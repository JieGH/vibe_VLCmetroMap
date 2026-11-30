import { describe, it, expect } from 'vitest';
import { translate } from '../i18n/translate';
import { busMarkerLabel, busMarkerAria } from './busMarkerText';

const tr = (lang) => (key, vars) => translate(lang, key, vars);
const est = (over) => ({ kind: 'disc', minutes: 3, stopsAway: 2, rowAgeMs: 0, ...over });

describe('the label beside the bus', () => {
  it('names the source in English, with the minutes', () => {
    const t = tr('en');
    expect(busMarkerLabel(est(), t)).toBe('Live position · 3 min');
    expect(busMarkerLabel(est({ kind: 'dashed', minutes: 2.4 }), t)).toBe('Estimated position · 2 min');
    expect(busMarkerLabel(est({ kind: 'hollow', minutes: 7 }), t)).toBe('Timetable · 7 min');
    expect(busMarkerLabel(est({ kind: 'stretch', minutes: 9, stopsAway: 3 }), t)).toBe('About 3 stops away · 9 min');
    expect(busMarkerLabel(est({ kind: 'last', rowAgeMs: 180000 }), t)).toBe('Last known 3 min ago · 3 min');
  });

  it('says "now" for under half a minute', () => {
    expect(busMarkerLabel(est({ minutes: 0.2 }), tr('en'))).toBe('Live position · Arriving');
  });

  it('about 1 stop away has its own text, and 0 stops is not "About 0 stops"', () => {
    expect(busMarkerLabel(est({ kind: 'stretch', stopsAway: 1 }), tr('en'))).toBe('About 1 stop away · 3 min');
    expect(busMarkerLabel(est({ kind: 'stretch', stopsAway: 0 }), tr('en'))).toBe('Estimated position · 3 min');
  });

  it('Last known under 1 min', () => {
    expect(busMarkerLabel(est({ kind: 'last', rowAgeMs: 40000 }), tr('en'))).toBe('Last known under 1 min ago · 3 min');
  });

  it('reads in Spanish and Valencian', () => {
    expect(busMarkerLabel(est(), tr('es'))).toBe('Posición en directo · 3 min');
    expect(busMarkerLabel(est(), tr('ca'))).toBe('Posició en directe · 3 min');
    expect(busMarkerLabel(est({ kind: 'stretch', stopsAway: 1 }), tr('ca'))).toBe('A una parada · 3 min');
    expect(busMarkerLabel(est({ kind: 'stretch', stopsAway: 4 }), tr('es'))).toBe('A unas 4 paradas · 3 min');
    expect(busMarkerLabel(est({ kind: 'last', rowAgeMs: 120000 }), tr('ca'))).toBe('Vist fa 2 min · 3 min');
  });

  it('is empty when there is no dot', () => {
    expect(busMarkerLabel(est({ kind: 'none' }), tr('en'))).toBe('');
  });
});

describe('the text alternative', () => {
  it('names the line and the destination with the label', () => {
    expect(busMarkerAria(tr('en'), { line: '16', headsign: 'Vinalesa' }, est())).toBe('Bus 16 to Vinalesa: Live position · 3 min');
    expect(busMarkerAria(tr('es'), { line: '16', headsign: 'Vinalesa' }, est())).toBe('Autobús 16 hacia Vinalesa: Posición en directo · 3 min');
    expect(busMarkerAria(tr('ca'), { line: '16', headsign: 'Vinalesa' }, est())).toBe('Autobús 16 cap a Vinalesa: Posició en directe · 3 min');
  });

  it('is empty when there is no dot', () => {
    expect(busMarkerAria(tr('en'), { line: '16', headsign: 'x' }, est({ kind: 'none' }))).toBe('');
  });
});
