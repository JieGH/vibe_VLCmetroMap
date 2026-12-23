import { describe, it, expect } from 'vitest';
import { airportName, airportNames, AIRPORT_CODES } from './airportNames';

// Every airport in the Aena 14-day feed on 2026-12-23 (VLC, arrivals and departures). `npm run check:airports` compares this with the live feed.
const FEED_2026_12_23 = ('ACE AGP ALG AMS BCN BEG BER BGY BHX BIO BLQ BOD BRI BRU BSL BUD BVA CAI CDG CGN CLJ CMN CRL CTA DUB DUS EIN EVN FCO FEZ FKB FLR FMM FRA GHV GRX GVA HEL IAS IBZ IST KAO KRK KUN LCG LGW LHR LIS LPA LTN LUX LXR LYS MAD MAH MAN MRS MUC MXP NAP NTE NUE OPO ORY OTP OVD PMI PMO POZ PSA PSR RAK RMO RTM SCQ SDR SOF STN STR SVQ TFN TLS TNG TRN TRS TSF TSR VCE VIE WAW WRO YUL ZRH').split(' ');
const LANGS = ['en', 'es', 'ca'];

describe('airport names (#307)', () => {
  it('covers the 14-day feed with three non-empty names', () => {
    expect(FEED_2026_12_23).toHaveLength(93);
    for (const code of FEED_2026_12_23) for (const l of LANGS) expect(airportName(code, l, null), `${code} ${l}`).toBeTruthy();
    expect(FEED_2026_12_23.filter((c) => !AIRPORT_CODES.includes(c))).toEqual([]);
  });

  it('gives no two airports the same name in one language', () => {
    for (const l of LANGS) {
      const seen = new Map();
      for (const c of AIRPORT_CODES) {
        const n = airportName(c, l);
        expect(seen.get(n), `${l}: ${n} is ${seen.get(n)} and ${c}`).toBeUndefined();
        seen.set(n, c);
      }
    }
  });

  it('names the same airport in each language', () => {
    expect(['en', 'es', 'ca'].map((l) => airportName('STN', l))).toEqual(['London Stansted', 'Londres Stansted', 'Londres Stansted']);
    expect(airportName('MAD', 'ca', 'Madrid-Barajas Adolfo Suárez')).toBe('Madrid');
    expect(airportName('BRU', 'ca')).toBe('Brussel·les');
    expect(airportName('SCQ', 'ca')).toBe('Santiago de Compostel·la');
  });

  it('falls back to Aena\'s name, then to the code, never empty', () => {
    expect(airportName('XXX', 'es', 'Villa Nueva')).toBe('Villa Nueva');
    expect(airportName('XXX', 'es', '')).toBe('XXX');
    expect(airportName('STN', 'fr')).toBe('London Stansted');
    expect(airportName(null, 'en', null)).toBe('');
  });

  it('lists every name for the search, in all three languages', () => {
    expect(airportNames('BRU')).toEqual(['Brussels', 'Bruselas', 'Brussel·les']);
    expect(airportNames('MAD', 'Madrid-Barajas')).toEqual(['Madrid', 'Madrid-Barajas']);
    expect(airportNames('XXX', 'Villa Nueva')).toEqual(['Villa Nueva']);
  });
});
