import { describe, it, expect } from 'vitest';
import { flightMatches, searchActive } from './flightSearch';

const vy = { no: 'VY7869', also: ['IB5867'], iata: 'BCN', city: 'Barcelona', airline: 'Vueling' };
const zrh = { no: 'LX2140', also: [], iata: 'ZRH', city: 'Zürich', airline: 'Swiss International Airlines' };

describe('flightMatches', () => {
  it.each(['IB5867', 'ib 5867', 'ib5867', '5867', 'VY7869', 'vy 78'])('finds a flight by its number or a codeshare: %s', (q) => expect(flightMatches(vy, q)).toBe(true));

  it('finds a city in any language, and by Aena\'s name, with no regard to accents or case', () => {
    expect(flightMatches(zrh, 'zurich')).toBe(true); // en
    expect(flightMatches(zrh, 'Zúrich')).toBe(true); // es
    expect(flightMatches(zrh, 'ZÚRIC')).toBe(true); // ca
    expect(flightMatches({ ...zrh, iata: 'ZZZ', city: 'Ciudad Nueva' }, 'ciudad')).toBe(true);
    expect(flightMatches({ iata: 'LGW', city: 'Londres / Gatwick', no: 'U2 1', also: [] }, 'london')).toBe(true);
  });

  it('finds an airline by its name, and says no to what is not there', () => {
    expect(flightMatches(zrh, 'swiss')).toBe(true);
    expect(flightMatches(zrh, 'iberia')).toBe(false);
    expect(flightMatches(vy, '9999')).toBe(false);
  });

  it('matches everything for an empty search, and for one of only spaces or punctuation', () => {
    for (const q of ['', '  ', '-', ' . ', '·', "'/"]) { expect(flightMatches(vy, q)).toBe(true); expect(searchActive(q)).toBe(false); }
    expect(searchActive(' ib ')).toBe(true);
  });

  it('finds Santiago de Compostel·la and Brussel·les with or without the double l, and with the dot', () => {
    const scq = { no: 'X1', also: [], iata: 'SCQ', city: 'Santiago de Compostela' };
    for (const q of ['compostella', 'compostela', 'compostel·la', 'Compostel·la']) expect(flightMatches(scq, q), q).toBe(true);
    const bru = { no: 'X2', also: [], iata: 'BRU', city: 'Bruselas' };
    for (const q of ['brusseles', 'brusselles', 'brussel·les', 'brussels', 'bruselas']) expect(flightMatches(bru, q), q).toBe(true);
  });
});
