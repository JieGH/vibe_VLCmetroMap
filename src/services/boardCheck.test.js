import { describe, it, expect } from 'vitest';
import nord from './fixtures/adif/nord.json';
import { adifBoardRows } from './adifBoardService';
import { compareBoards } from './boardCheck';

const at = (iso) => Date.parse(iso);
const adif = adifBoardRows(nord, at('2026-12-22T10:00:00+01:00'));
// Adif at 65000: 01071 EUROMED (long-distance), 24031 10:35 platform 7, 24037 12:00 to Alcoi.
const ours = (over = {}) => [
  { numbers: ['24031'], line: 'C2', destination: "L'Alcúdia de Crespins", scheduledMs: at('2026-12-22T10:35:00+01:00'), delayMin: 0, platform: '7' },
  { numbers: ['14415', '24037'], line: 'C2', destination: 'Alcoi', scheduledMs: at('2026-12-22T12:00:00+01:00'), delayMin: 0, ...over },
];

describe('compareBoards', () => {
  it('finds nothing when the Cercanías rows agree and ignores long-distance rows', () => {
    const r = compareBoards({ ours: ours(), adif });
    expect(r.differences).toEqual([]);
  });

  it('reports a train on Adif but not on ours, and the reverse', () => {
    const r = compareBoards({ ours: [ours()[1], { numbers: ['99999'], line: 'C1', destination: 'Gandia', scheduledMs: at('2026-12-22T11:00:00+01:00'), delayMin: 0 }], adif });
    expect(r.differences.map((d) => [d.kind, d.number])).toEqual([['missing-ours', '24031'], ['extra-ours', '99999']]);
  });

  it('flags a delay of 2 min or more, not 1', () => {
    expect(compareBoards({ ours: ours({ delayMin: 1 }), adif }).differences).toEqual([]);
    const d = compareBoards({ ours: ours({ delayMin: 3 }), adif }).differences;
    expect(d).toMatchObject([{ kind: 'delay', number: '24037', ours: 3, adif: 0 }]);
  });

  it('flags a platform that differs, a missing one included', () => {
    const d = compareBoards({ ours: ours({ platform: '3' }), adif }).differences;
    expect(d).toMatchObject([{ kind: 'platform', number: '24037', ours: '3', adif: null }]);
  });

  it('flags a destination that differs but not accents or case, which become a note', () => {
    expect(compareBoards({ ours: ours({ destination: 'Alcoy' }), adif }).differences).toMatchObject([{ kind: 'destination', ours: 'Alcoy', adif: 'Alcoi' }]);
    const r = compareBoards({ ours: ours({ destination: 'ALCOÍ' }), adif });
    expect(r.differences).toEqual([]);
    expect(r.spelling).toEqual([['ALCOÍ', 'Alcoi']]);
  });

  it('compares only up to windowEndMs, where our capped board stops', () => {
    const r = compareBoards({ ours: [ours()[0]], adif, windowEndMs: at('2026-12-22T11:00:00+01:00') });
    expect(r.differences).toEqual([]);
  });
});

describe('compareBoards, road replacement', () => {
  it('matches a row by Adif technical number when its commercial number differs', () => {
    const a = [{ number: '84041', technicalNumber: '24041', line: 'C2', destination: 'Moixent', scheduledMs: 1e12, delayMin: 0, platform: null }];
    const o = [{ numbers: ['24041'], line: 'C2', destination: 'Moixent', scheduledMs: 1e12, delayMin: 0 }];
    expect(compareBoards({ ours: o, adif: a }).differences).toEqual([]);
  });
});

describe('compareBoards, number clash', () => {
  it('prefers a commercial number over another train\'s technical number', () => {
    const row = (number, technicalNumber) => ({ number, technicalNumber, line: 'C6', destination: 'X', scheduledMs: 1e12, delayMin: 0, platform: null });
    const a = [row('24342', '24332'), row('24332', '30445')];
    const o = [{ numbers: ['24332'], line: 'C6', destination: 'X', scheduledMs: 1e12, delayMin: 0 }];
    expect(compareBoards({ ours: o, adif: a }).differences.map((d) => d.kind)).toEqual(['missing-ours']);
  });
});
