// Notices that name a stop or station (#499, ADR-0033 decision 11). The texts are the operators' own of 30 December 2026 unless marked.
import { describe, it, expect } from 'vitest';
import { stopNoticesAt } from './stopNotices';

const now = Date.parse('2026-12-30T11:00:00Z');
const notice = (es, lines = [], over = {}, more = {}) => ({ id: es, kind: null, lines, start: null, end: null, texts: { es: { title: es, body: '' }, ...more }, ...over });
const ids = (list) => list.map((n) => n.id);
const at = (network, place, notices, opts) => ids(stopNoticesAt(notices, network, place, now, opts));

describe('EMT stop numbers', () => {
  const closed = notice('La parada 1683 – Doctor Peset Aleixandre – Moncada está fuera de servicio por obras.', ['60', 'C3'], { start: '2026-07-28T22:00:00Z' });

  it('shows a closed stop on its own board whatever its age, as a change that says it is about this stop', () => {
    const [n] = stopNoticesAt([closed], 'emt', '1683', now);
    expect(n).toMatchObject({ kind: 'change', here: true });
    expect(at('emt', '168', [closed])).toEqual([]);
    expect(at('emt', '60', [closed])).toEqual([]); // a line number
  });

  it('reads two stops of one notice, in Spanish and Valencian', () => {
    // Made from the real wording: no notice of today names two.
    const two = notice('Las paradas 680 y 1683 están fuera de servicio por obras.');
    const va = notice('Les parades 1574, 680 i 20 estan fora de servei per obres.');
    for (const stop of ['680', '1683']) expect(at('emt', stop, [two])).toEqual([two.id]);
    for (const stop of ['1574', '680', '20']) expect(at('emt', stop, [va])).toEqual([va.id]);
  });

  it('a stop the app does not have matches no other', () => {
    const gone = notice('La parada 9999 – Calle 20, 35 está fuera de servicio por obras.');
    expect(at('emt', '20', [gone])).toEqual([]);
    expect(at('emt', '35', [gone])).toEqual([]);
  });

  it('does not read line numbers, years, street numbers or dates as stops', () => {
    for (const text of [
      'Parada suprimida de las líneas 60, 62 y 64.',
      'Modificación de paradas los días 24 y 31 de diciembre.',
      'Obras en las paradas 24 y 31 de diciembre.',
      'Desvío con parada provisional en la avenida del Cid, 20.',
      'Las líneas 9 y 27 cambian de paradas en 2027.',
    ]) for (const stop of ['9', '20', '24', '27', '31', '60', '62', '64', '2027']) expect(at('emt', stop, [notice(text)]), text).toEqual([]);
  });

  it('counts only while in force: not before its start, after its end or once the stop is back', () => {
    const later = { ...closed, start: '2027-01-02T23:00:00Z' };
    expect(at('emt', '1683', [later])).toEqual([]);
    expect(at('emt', '1683', [later], { day: '20270105' })).toEqual([closed.id]);
    const over = { ...closed, end: '2026-12-29T22:59:00Z' };
    expect(at('emt', '1683', [over])).toEqual([]);
    expect(at('emt', '1683', [{ ...closed, end: '2027-01-02T22:59:00Z' }], { day: '20270103' })).toEqual([]);
    expect(at('emt', '1683', [closed], { day: '20261231' })).toEqual([closed.id]);
    expect(at('emt', '1683', [notice('Normalización de la parada 1683. Las líneas retoman su servicio habitual.')])).toEqual([]);
  });
});

describe('Metro Station names', () => {
  const lift = (station, access, lines = ['1', '2']) => notice(`${station}: Avería en ascensor`, lines, { id: `${station} ${access}`, kind: 'access' }, { // the server reads these from FGV's notices page, with this kind
    es: { title: `${station}: Avería en ascensor`, body: `${station}: Avería en ascensor. ${access}` },
    ca: { title: `${station}: Avaria en ascensor`, body: '' }, en: { title: `${station}: Elevator failure`, body: '' },
  });
  const beniferri = [lift('Beniferri', 'Acceso Av de las Cortes Valencianas, 35'), lift('Beniferri', 'Acceso Av de las Cortes Valencianas, 16')];
  const patraix = lift('Patraix', 'Andén destino Torrent Avinguda / Castelló');

  it('shows every broken lift at its own Station only', () => {
    expect(at('metrovalencia', 'Beniferri', [...beniferri, patraix])).toEqual(ids(beniferri));
    expect(stopNoticesAt(beniferri, 'metrovalencia', 'Beniferri', now)[0]).toMatchObject({ kind: 'access', here: true });
    expect(at('metrovalencia', 'Patraix', [...beniferri, patraix])).toEqual([patraix.id]);
    for (const other of ['Torrent', 'Torrent Avinguda', 'Castelló']) expect(at('metrovalencia', other, [patraix])).toEqual([]);
  });

  // The wordings below are made: FGV had no closed station that day.
  it('shows a closed station, by its Spanish or Valencian spelling, accents and case ignored', () => {
    for (const [text, station] of [
      ['La estación de Xàtiva permanecerá cerrada el 31 de diciembre.', 'Xàtiva'],
      ['La ESTACION DE JATIVA estará cerrada por obras.', 'Xàtiva'],
      ['Cierre de la estación de Plaza España.', 'Pl. Espanya'],
      ["L'estació d'Àngel Guimerà romandrà tancada.", 'Àngel Guimerà'],
      ['Aeropuerto: estación cerrada.', 'Aeroport'],
      ['Alameda station will be closed.', 'Alameda'],
      ['Las estaciones de Colón y Alameda estarán cerradas.', 'Alameda'],
    ]) expect(at('metrovalencia', station, [notice(text, ['3'])]), text).toHaveLength(1);
  });

  it('a name inside a longer one or in a street is no match', () => {
    const torrent = notice('La estación de Torrent Avinguda permanecerá cerrada.', ['2']);
    expect(at('metrovalencia', 'Torrent Avinguda', [torrent])).toHaveLength(1);
    expect(at('metrovalencia', 'Torrent', [torrent])).toEqual([]);
    const street = notice('Cerrado el acceso de la calle Alameda, junto a la Av. del Cid.', ['3']);
    for (const s of ['Alameda', 'Av. del Cid']) expect(at('metrovalencia', s, [street])).toEqual([]);
  });

  it('a station named for something else is no match', () => {
    const platform = notice('Por trabajos de reparación en el andén, los trenes con destino Marítim circulan por la vía 2 en la estación de Alameda.', ['5'], { kind: 'disruption' });
    for (const s of ['Alameda', 'Marítim']) expect(at('metrovalencia', s, [platform])).toEqual([]);
    expect(at('metrovalencia', 'Xàtiva', [notice('Obras en la calle junto a la estación de Xàtiva.', ['3'])])).toEqual([]);
  });
});

describe('Renfe stations', () => {
  const lift = notice('Ascensor de la estación de Almenara, sentido Castelló de vía 2, se encuentra fuera de servicio. Disculpen las molestias.', [], { stops: ['65202'] });
  const cullera = notice('En estos momentos Renfe no garantiza accesibilidad a la estación de Cullera para usuarios con movilidad reducida. Disculpen las molestias.', ['C1']);

  it('matches by the code the server gives, or by the exact name in the text', () => {
    expect(at('renfe', '65202', [lift, cullera])).toEqual([lift.id]);
    expect(at('renfe', '69104', [lift, cullera])).toEqual([cullera.id]);
    expect(at('renfe', '65300', [lift, cullera])).toEqual([]); // Castelló is where the train goes, not where the lift is
  });
});
