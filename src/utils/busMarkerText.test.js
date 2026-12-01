import { describe, it, expect } from 'vitest';
import { translate } from '../i18n/translate';
import { busMarkerLabel, busMarkerAria } from './busMarkerText';

const tr = (lang) => (key, vars) => translate(lang, key, vars);
const est = (over) => ({ kind: 'disc', minutes: 3, stopsAway: 2, rowAgeMs: 0, ...over });

describe('the label beside the bus', () => {
  it('says the minutes in English, and names the source when the time may be wrong', () => {
    const t = tr('en');
    expect(busMarkerLabel(est(), t)).toBe('Bus coming in\n3 minutes');
    expect(busMarkerLabel(est({ kind: 'dashed', minutes: 2.4 }), t)).toBe('Bus coming in\n2 minutes');
    expect(busMarkerLabel(est({ kind: 'hollow', minutes: 7 }), t)).toBe('Timetable\n7 min');
    expect(busMarkerLabel(est({ kind: 'stretch', minutes: 9, stopsAway: 3 }), t)).toBe('Bus coming in\n9 minutes');
    expect(busMarkerLabel(est({ kind: 'last', rowAgeMs: 180000 }), t)).toBe('Last known 3 min ago\n3 min');
  });

  it('says "now" for under half a minute', () => {
    expect(busMarkerLabel(est({ minutes: 0.2 }), tr('en'))).toBe('Arriving');
  });

  it('one minute is singular', () => {
    expect(['en', 'es', 'ca'].map((l) => busMarkerLabel(est({ minutes: 1.4 }), tr(l)))).toEqual(['Bus coming in\n1 minute', 'El bus llega en\n1 minuto', 'El bus arriba en\n1 minut']);
  });

  it('Last known under 1 min', () => {
    expect(busMarkerLabel(est({ kind: 'last', rowAgeMs: 40000 }), tr('en'))).toBe('Last known under 1 min ago\n3 min');
  });

  it('reads in Spanish and Valencian', () => {
    expect(busMarkerLabel(est(), tr('es'))).toBe('El bus llega en\n3 minutos');
    expect(busMarkerLabel(est(), tr('ca'))).toBe('El bus arriba en\n3 minuts');
    expect(busMarkerLabel(est({ kind: 'stretch', minutes: 13 }), tr('ca'))).toBe('El bus arriba en\n13 minuts');
    expect(busMarkerLabel(est({ kind: 'stretch', minutes: 13 }), tr('es'))).toBe('El bus llega en\n13 minutos');
    expect(busMarkerLabel(est({ kind: 'last', rowAgeMs: 120000 }), tr('ca'))).toBe('Vist fa 2 min\n3 min');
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
