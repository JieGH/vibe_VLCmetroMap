import { describe, it, expect } from 'vitest';
import en from './translations/en';
import es from './translations/es';
import ca from './translations/ca';
import enNew from './translations/whatsNew/en';
import esNew from './translations/whatsNew/es';
import caNew from './translations/whatsNew/ca';

const flatten = (obj, prefix = '') =>
  Object.entries(obj).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === 'object' ? flatten(v, path) : [[path, v]];
  });

const placeholders = (s) => (String(s).match(/\{\{\w+\}\}/g) || []).sort();

const load = (dict, whatsNew) => Object.fromEntries(flatten({ ...dict, whatsNew }));
const dicts = { en: load(en, enNew), es: load(es, esNew), ca: load(ca, caNew) };

describe('dictionaries', () => {
  it('have exactly the same keys in English, Spanish and Valencian', () => {
    const enKeys = Object.keys(dicts.en).sort();
    expect(Object.keys(dicts.es).sort()).toEqual(enKeys);
    expect(Object.keys(dicts.ca).sort()).toEqual(enKeys);
  });

  it.each(['en', 'es', 'ca'])('%s has no empty or non-string values', (lang) => {
    Object.entries(dicts[lang]).forEach(([key, value]) => {
      expect(typeof value, `${lang}:${key}`).toBe('string');
      expect(value.trim(), `${lang}:${key}`).not.toBe('');
    });
  });

  it('use the same {{placeholders}} in every language', () => {
    Object.keys(dicts.en).forEach((key) => {
      expect(placeholders(dicts.es[key]), `es:${key}`).toEqual(placeholders(dicts.en[key]));
      expect(placeholders(dicts.ca[key]), `ca:${key}`).toEqual(placeholders(dicts.en[key]));
    });
  });

  it('keep the chip words that the widths in StationTimetable.css are made for (#469)', () => {
    const chips = ({ stationPanel: { ttFirst, tabNow, ttLast } }) => [ttFirst, tabNow, ttLast];
    expect([en, es, ca].map(chips)).toEqual([
      ['First trains', 'Now', 'Last trains'],
      ['Primeros trenes', 'Ahora', 'Últimos trenes'],
      ['Primers trens', 'Ara', 'Últims trens'],
    ]);
  });
});
