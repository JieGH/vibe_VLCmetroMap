import { describe, it, expect } from 'vitest';
import { noticesAt, noticeKind, lineMarks } from './operatorNotices';
import { allNight, fira } from './__fixtures__/metroNotices.json'; // the live answer of 2026-12-30

const NOW = Date.parse('2026-12-30T11:00:00Z'); // 12:00 in Madrid
const notice = (text, over = {}) => ({ id: text, kind: null, lines: ['3'], start: null, end: null, texts: { es: { title: text, body: '' } }, ...over });
const works = (over) => notice('Desvío por obras', over);
const day = (d) => ({ day: `202612${d}` });
const kinds = (list, at = {}, now = NOW, lines = ['3']) => noticesAt(list, lines, now, at).map((n) => n.kind);
const dec = (d) => `2026-12-${String(d).padStart(2, '0')}`;
const from = (d) => `${dec(d)}T00:00:00+01:00`;
const till = (d) => `${dec(d)}T23:59:00+01:00`;

describe('noticesAt: changes', () => {
  it('matches the lines of the board only, and no notice without lines', () => {
    expect(kinds([works({ lines: ['4'] }), works({ lines: [] })])).toEqual([]);
    expect(noticesAt(undefined, ['3'], NOW)).toEqual([]);
  });

  it('counts for 7 days from its start', () => {
    expect(kinds([works({ start: from(23) })])).toEqual(['change']);
    expect(kinds([works({ start: from(22) })])).toEqual([]);
    expect(kinds([works({ start: from(28), end: '2027-02-01T23:59:00+01:00' })], { day: '20270104' })).toEqual(['change']);
    expect(kinds([works({ start: from(28), end: '2027-02-01T23:59:00+01:00' })], { day: '20270105' })).toEqual([]);
  });

  it('starts tomorrow: not now, not today, on its day', () => {
    const list = [works({ start: from(31) })];
    expect(kinds(list)).toEqual([]);
    expect(kinds(list, day(30))).toEqual([]);
    expect(kinds(list, day(31))).toEqual(['change']);
  });

  it('ends today: today and not tomorrow', () => {
    const list = [works({ start: from(29), end: till(30) })];
    expect(kinds(list)).toEqual(['change']);
    expect(kinds(list, day(30))).toEqual(['change']);
    expect(kinds(list, day(31))).toEqual([]);
  });

  it('counts "now" within its hours only, and on its day whatever the hour', () => {
    const list = [notice('Desvío entre las 17:00 y las 23:00 h', { start: from(30), end: till(30) })];
    expect(kinds(list)).toEqual([]);
    expect(kinds(list, day(30))).toEqual(['change']);
    expect(kinds(list, {}, Date.parse('2026-12-30T17:00:00Z'))).toEqual(['change']);
  });

  it('gives an end after midnight to the evening', () => {
    const list = [notice('Desvío entre las 22:00 y las 02:30 h', { start: from(31), end: till(31) })];
    expect(kinds(list, day(31))).toEqual(['change']);
    expect(kinds(list, { day: '20270101' })).toEqual([]);
  });

  it('without dates counts today, and on no other day', () => {
    expect(kinds([works()])).toEqual(['change']);
    expect(kinds([works()], day(30))).toEqual(['change']);
    expect(kinds([works()], day(31))).toEqual([]);
  });
});

describe('noticesAt: disruptions, order and the rest', () => {
  const strike = (over) => notice('Huelga: servicio interrumpido', over);

  it('counts a disruption however old while in force, and on the days it covers', () => {
    expect(kinds([strike({ start: from(1) })])).toEqual(['disruption']);
    expect(kinds([strike({ start: from(1) })], day(31))).toEqual([]);
    expect(kinds([strike({ start: from(1), end: till(31) })], day(31))).toEqual(['disruption']);
    expect(kinds([strike({ start: from(31) })], day(31))).toEqual(['disruption']);
    expect(kinds([strike()], day(31))).toEqual([]);
  });

  it('orders disruption, All-night Service, change, special timetable; leaves out lifts and fares', () => {
    const list = [works(), notice('Avería en ascensor'), notice('Nuevas tarifas del 30 al 31 de diciembre'), fira, allNight, strike()]
      .map((n) => ({ ...n, lines: ['3'] }));
    expect(kinds(list, day(31))).toEqual(['allNight', 'special']);
    expect(kinds([...list, strike({ start: from(30), end: till(31) })], day(31))).toEqual(['disruption', 'allNight', 'special']);
    expect(kinds(list, day(30))).toEqual(['disruption', 'change', 'special']);
  });

  it('counts an All-night Service now from 18:00 until the first train', () => {
    const at = (iso, firstTrain) => kinds([allNight], { firstTrain }, Date.parse(iso));
    expect(at('2026-12-31T16:00:00Z')).toEqual([]);
    expect(at('2026-12-31T18:00:00Z')).toEqual(['allNight']);
    expect(at('2027-01-01T03:30:00Z', 300)).toEqual(['allNight']);
    expect(at('2027-01-01T03:30:00Z')).toEqual([]);
  });
});

describe('noticesAt: special timetable', () => {
  const daysOf = (n, list) => list.filter((d) => noticesAt([n], [n.lines[0]], NOW, { day: d }).some((x) => x.kind === 'special'));

  it.each([
    ['Servicio nocturno hasta las 3:00 el sábado 19 de julio', ['20260718', '20260719', '20260720'], ['20260719']],
    ['Horarios especiales del 15 al 20 de marzo', ['20270314', '20270315', '20270320', '20270321'], ['20270315', '20270320']],
    ['El 24 y el 31 de diciembre, se reforzará el servicio de las líneas con servicio ampliado.', ['20261230', '20261231'], ['20261231']],
    ['Cercanías València adaptan sus horarios para los días 24, 25 y 31 de diciembre de 2026, y por el 1 de enero de 2027.', ['20261230', '20261231', '20270101'], ['20261231', '20270101']],
    ['Metrovalencia ampliará su horario el 31 de diciembre', ['20261231'], ['20261231']],
  ])('%s', (text, asked, shown) => {
    const n = notice(text);
    expect(noticeKind(n)).toBe('info'); // folded in the Status sheet
    expect(daysOf(n, asked)).toEqual(shown);
  });

  it.each([
    'Servicio nocturno hasta las 3:00 el sábado 19 de julio',
    'Horario especial del 19 de julio: trenes hasta las 3:00',
    'Metrovalencia amplía su horario el 19 de julio',
    'Servicio nocturno el 19 de julio',
    'Servici nocturn el 19 de juliol',
    'Metrovalencia amplia el seu horari el 19 de juliol',
    'Horari especial el 19 de juliol: trens fins a les 3:00',
    'Night service on 19 July',
    'Metrovalencia extends its hours on 19 July',
    'Special timetable on 19 July, trains until 3 am',
    'Metro abierto hasta las 2:00 el 19 de julio',
    'Metrovalencia abrirá hasta las 3:00 la noche del 19 de julio',
    'Metro obert fins a les 2:00 el 19 de juliol',
    'Metrovalencia obrirà fins a les 3:00 la nit del 19 de juliol',
    'Metro open until 2:00 on 19 July',
    'Metrovalencia will open until 3:00 on the night of 19 July',
  ])('longer or night hours: %s', (text) => {
    expect(noticesAt([notice(text)], ['3'], NOW, { day: '20260719' })).toMatchObject([{ kind: 'special', longer: true }]);
  });

  it.each([
    'Horarios especiales del 19 al 20 de julio',
    'Horario especial el 19 de julio: trenes hasta las 23:00',
    'Horario especial del 19 de julio hasta el 4 de agosto',
    'Horario especial el 19 de julio. No habrá horario nocturno.',
    'Horario especial el 19 de julio. La oficina amplía su horario.',
  ])('no longer hours: %s', (text) => {
    expect(noticesAt([notice(text)], ['3'], NOW, { day: '20260719' })).toMatchObject([{ kind: 'special', longer: false }]);
  });

  it('reads the real Fira notice, the 4th of January included', () => {
    expect(daysOf(fira, ['20261225', '20261226', '20261231', '20270104', '20270105'])).toEqual(['20261226', '20261231', '20270104']);
    expect(noticesAt([fira], ['4'], NOW)).toMatchObject([{ kind: 'special', longer: false }]);
  });

  it('takes the dates of the fields when the text has none', () => {
    expect(daysOf(notice('Horario especial', { start: from(31), end: till(31) }), ['20261230', '20261231'])).toEqual(['20261231']);
  });

  it.each([
    'Horario especial de las oficinas del 24 al 31 de diciembre',
    'Ampliará su servicio de atención a la ciudadanía el 31 de diciembre',
    'Las máquinas amplían su horario el 31 de diciembre',
    'Servicio especial de atención telefónica el 31 de diciembre',
    'Tarifa especial del 24 al 31 de diciembre',
    'No habrá servicio especial el 31 de diciembre',
    'Se reforzará el servicio el 31 de diciembre',
    'Horarios especiales', // no dates
    'Oficina abierta hasta las 20:00 el 31 de diciembre',
    'La oficina de Metrovalencia abrirá hasta las 20:00 el 31 de diciembre',
    'Servicio especial desde el 1 de diciembre',
  ])('not: %s', (text) => {
    expect(daysOf(notice(text), ['20261201', '20261224', '20261231'])).toEqual([]);
  });

  it('is not a permanent change of hours with a start date only', () => {
    expect(daysOf(notice('La línea 62 adapta sus horarios al horario lectivo', { start: from(1) }), ['20261230'])).toEqual([]);
  });
});

describe('Line Mark', () => {
  const strike = notice('Huelga: servicio interrumpido', { lines: ['3'] });
  const marks = (list, lines) => lineMarks(noticesAt(list, lines, NOW));

  it('gives each line its most serious kind, and only for a change or a disruption', () => {
    expect(marks([works({ lines: ['3', '5'] }), strike], ['3', '5', '9'])).toEqual({ 3: 'disruption', 5: 'diversion' });
    expect(marks([allNight, fira], ['4'])).toEqual({});
    expect(marks(undefined, ['3'])).toEqual({});
  });

  it('keeps a change of any age for the Line Card, only while in force', () => {
    const old = works({ start: from(1) });
    expect(noticesAt([old], ['3'], NOW)).toEqual([]);
    expect(noticesAt([old], ['3'], NOW, { anyAge: true })).toMatchObject([{ kind: 'change', group: 'older' }]);
    expect(noticesAt([works({ start: from(1), end: till(29) })], ['3'], NOW, { anyAge: true })).toEqual([]);
  });
});
