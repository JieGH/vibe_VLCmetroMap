// Notices that name a stop or station (#499, ADR-0033 decision 11). The texts are the operators' own of 30 December 2026 unless marked.
import { describe, it, expect } from 'vitest';
import { stopNoticesAt } from './stopNotices';
import { noticesAt, withStopNotices } from './operatorNotices';
import renfe from '../data/renfe/stations.json';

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

  it('singular "parada" takes one number; a number word or sign may stand before it', () => {
    const line = notice('Queda suprimida la parada 383, 62 y 63 pasan por otra.');
    expect(at('emt', '383', [line])).toHaveLength(1);
    for (const s of ['62', '63']) expect(at('emt', s, [line])).toEqual([]);
    const three = notice('Las paradas 680, 681 y 1683 están fuera de servicio.');
    for (const s of ['680', '681', '1683']) expect(at('emt', s, [three])).toHaveLength(1);
    for (const text of ['La parada número 1683 está cerrada.', 'La parada núm. 1683 está cerrada.', 'La parada n.º 1683 está cerrada.', 'La parada número 1683 està tancada.']) {
      expect(at('emt', '1683', [notice(text)]), text).toHaveLength(1);
    }
    for (const s of ['680', '1683']) expect(at('emt', s, [notice('Las paradas nº 680 y 1683 están cerradas.')])).toHaveLength(1);
  });

  it('does not show a closed stop at the one to use instead', () => {
    for (const text of [
      'La parada 1683 está fuera de servicio; utilicen la parada 383.',
      'La parada 1683 está fuera de servicio. Pueden utilizar como alternativa la parada 383.',
      'La parada 1683 está fora de servei; utilitzeu la parada 383.',
      'La parada 1683 está cerrada. Parada alternativa: parada 383.',
      'La parada 1683 está cerrada, diríjanse a la parada 383.',
    ]) {
      expect(at('emt', '1683', [notice(text)]), text).toHaveLength(1);
      expect(at('emt', '383', [notice(text)]), text).toEqual([]);
    }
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

  it('a station that stays open is not shown as closed', () => {
    for (const text of ['La estación de Colón no estará cerrada.', 'La estación de Colón no se cerrará.', "L'estació de Colón no estarà tancada.", "L'estació de Colón no es tancarà.", 'Colón station will not be closed.']) {
      expect(at('metrovalencia', 'Colón', [notice(text, ['3'])]), text).toEqual([]);
    }
  });

  it('reads "Ascensor de X", "X and Y stations" and "X metro station"', () => {
    expect(at('metrovalencia', 'Benimaclet', [notice('Ascensor de Benimaclet fuera de servicio.', ['3'])])).toHaveLength(1);
    const two = notice('Colón and Xàtiva stations are closed.', ['3']);
    for (const s of ['Colón', 'Xàtiva']) expect(at('metrovalencia', s, [two]), s).toHaveLength(1);
    expect(at('metrovalencia', 'Alameda', [notice('Alameda metro station closed.', ['3'])])).toHaveLength(1);
    const between = notice('Line closed between Colón and Xàtiva stations.', ['3']);
    expect(at('metrovalencia', 'Colón', [between])).toEqual([]);
    expect(at('metrovalencia', 'Colón', [notice('Ascensor de Colón a la calle Xàtiva fuera de servicio.', ['3'])])).toEqual([]);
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

  it('knows the Valencia terminus names without a station code', () => {
    const code = (name) => renfe.find((x) => x.name === name).id.replace('renfe:', '');
    for (const [text, name] of [
      ['Estación de València Nord cerrada.', 'València-Estació del Nord'],
      ['Estación de Valencia Norte cerrada.', 'València-Estació del Nord'],
      ['Estación del Norte cerrada.', 'València-Estació del Nord'],
      ["Estació del Nord tancada.", 'València-Estació del Nord'],
      ['Estación Joaquín Sorolla cerrada.', 'València-Joaquín Sorolla'],
    ]) expect(at('renfe', code(name), [notice(text, ['C1'])]), text).toHaveLength(1);
  });
});

describe('the dates of a stop notice are read as those of a line notice', () => {
  const evening = Date.parse('2026-12-30T17:00:00Z'); // 18:00 in Madrid
  const inSheet = (n, day) => withStopNotices(noticesAt([n], ['4'], evening, { day }), stopNoticesAt([n], 'emt', '680', evening, { day }));

  it('one that starts later is "soon", so the card says "From", not "Since"', () => {
    const later = notice('La parada 680 queda suprimida', ['4'], { start: '2027-01-04T00:00:00+01:00' });
    expect(inSheet(later, '20270104')).toMatchObject([{ here: true, group: 'soon' }]);
  });

  it('one whose hours are over today is not in today’s Timetable', () => {
    const closed = notice('La parada 680 está cerrada entre las 08:00 y las 10:00 h', ['4'], { start: '2026-12-30T00:00:00+01:00', end: '2026-12-30T23:59:00+01:00' });
    expect(noticesAt([closed], ['4'], evening, { day: '20261230' })).toEqual([]);
    expect(inSheet(closed, '20261230')).toEqual([]);
  });
});
