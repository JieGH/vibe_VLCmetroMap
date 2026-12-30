import { describe, it, expect } from 'vitest';
import { NETWORKS, noticeHours, noticePeriod, noticeActive, noticesAt, noticeKind, networkStatus, usableEntry, safeLink, pickText, splitText, officialLink, madridDay, LABEL } from './operatorNotices';

const NOW = Date.parse('2026-12-23T12:00:00Z');
const at = (iso) => ({ es: { title: iso, body: iso } });
const notice = (over = {}) => ({ id: 'a', kind: null, lines: [], start: null, end: null, texts: { es: { title: 'x', body: 'x' } }, link: null, ...over });
const say = (text, kind = null) => noticeKind({ kind, texts: { es: { title: text, body: text } } });

// One table: the text of a notice and the kind it must get. A plain string is title and body; r() is a Renfe/EMT title with its body.
const r = (title, body = title) => ({ es: { title, body } });
const CASES = [
  // Disruption, and the one-word wordings
  ['Servicio suspendido entre Colón y Alameda', 'disruption'],
  ['Circulación interrumpida por avería', 'disruption'],
  ['Huelga general: servicios mínimos', 'disruption'],
  ['Vaga de maquinistes', 'disruption'],
  ['Service suspended on line C1', 'disruption'],
  ['Strike on Friday', 'disruption'],
  ['Tren 12345 suprimido. Servicio suspendido en toda la línea C1.', 'disruption'],
  ['Tren con salida prevista a las 09:20 con 16 minutos de retraso. Línea C2 interrumpida.', 'disruption'],
  ['Línea C3. Tren con retraso por huelga de Adif en toda la línea', 'disruption'],
  ['No se ha restablecido el servicio', 'disruption'],
  ['Aún no se ha reanudado el servicio', 'disruption'],
  ['Todavía no se ha reanudado el servicio', 'disruption'],
  ['Servicio sin restablecer', 'disruption'],
  ['Service not yet restored', 'disruption'],
  ['Servicio reanudado entre A y B. No hay servicio entre B y C.', 'disruption'],
  ['Servicio normalizado entre A y B. Entre B y C no circulan trenes.', 'disruption'],
  ['Horarios. No habrá trenes en la línea 6 el domingo.', 'disruption'],
  ['Sense servei entre Alboraia i Marítim', 'disruption'],
  ['Servei suspès a la línia 2', 'disruption'],
  ['Servei suspés a la línia 2', 'disruption'],
  ['SERVICIO SUSPENDIDO', 'disruption'],
  ['Els trens no presten servei entre A i B', 'disruption'],
  ['Los trenes no circularán el domingo en el tramo Xàtiva-Alcoi', 'disruption'],
  ['Se cancela el servicio de la línea 6', 'disruption'],
  ['Paros parciales de 24h', 'disruption'],
  ['Aturada del servei de metro dissabte', 'disruption'],
  ['Service disrupted on line C6', 'disruption'],
  ['No trains between A and B', 'disruption'],
  ['Ascensor sin servicio. Línea 5 sin servicio entre Marítim y Neptú.', 'disruption'],
  ['Tras el accidente, servicio suspendido', 'disruption'],
  ['Después de la suspensión de ayer, el servicio sigue interrumpido', 'disruption'],
  ['Tarifas. Se cancela el servicio nocturno.', 'disruption'],
  ['Servicio restablecido entre Xàtiva y Silla; continúa suspendido entre Silla y Valencia', 'disruption'],
  ['Servei restablit entre A i B; continua interromput entre B i C', 'disruption'],
  ['Ascensor averiado. Servicio suspendido en la línea 3', 'disruption'],
  ['La línea 3 está fuera de servicio', 'disruption'],
  ['Renfe no presta servicio entre Silla y Cullera', 'disruption'],
  ['Los trenes no circulan por suspensión del servicio', 'disruption'],
  ['Servicio suspendido; se restablecerá el lunes', 'disruption'],
  ['Línea 9 suspendida', 'disruption'],
  // Change
  ['Desvío de la línea 5 por obras', 'change'],
  ['Parada cerrada por obras', 'change'],
  ['Something nobody wrote a word for', 'change'],
  ['Línea C1. Tren 1234 suprimido. Línea cortada por obras entre A y B', 'disruption'],
  ['Servicio restablecido en la línea 1. Línea 2 cerrada por obras.', 'change'],
  ['Se recupera la normalidad en L1; L2 permanece cerrada entre A y B.', 'change'],
  ['Horario especial. La línea 4 permanecerá cerrada el día 25.', 'change'],
  ['Horari de nadal. Línia 3 tancada per obres.', 'change'],
  ['Ascensor fuera de servicio y estación cerrada', 'change'],
  ['Obras sin interrupciones del servicio', 'change'],
  ['Works without interruption of the service', 'change'],
  ['No se suspende el servicio', 'change'],
  ['El servicio no se ha suspendido', 'change'],
  ['Servei sense interrupcions', 'change'],
  ['Sin interrupciones en el servicio', 'change'],
  ['El servicio no se verá afectado por la huelga', 'change'],
  ['Servicio ininterrumpido durante la feria', 'change'],
  ['Cartagena: vagones nuevos', 'change'],
  ['Bullifts and strikers', 'change'],
  ['Obras entre Silla y Valencia. Servicio normal en el resto de la línea', 'change'],
  ['Desvío por obras en la av. Fernando Abril Martorell. Más información en la web', 'change'],
  // Accessibility
  ['Ascensor averiado en Beniferri', 'access'],
  ['Lift out of order at Beniferri', 'access'],
  ['Ascensor fuera de servicio', 'access'],
  ["L'ascensor de l'estació està fora de servei", 'access'],
  ['Escalera mecánica sin servicio', 'access'],
  ['Ascensor sin servicio en Beniferri', 'access'],
  ['Ascensor fora de servici a Beniferri', 'access'],
  ['Escalator out of service at Colón', 'access'],
  ['Renfe no garantiza accesibilidad a la estación de Cullera', 'access'],
  // Resolved
  ['Huelga desconvocada', 'resolved'],
  ['Fin de la huelga. Servicio normal', 'resolved'],
  ['Servei restablit', 'resolved'],
  ['Servei restablert', 'resolved'],
  ['Servicio restablecido tras la huelga', 'resolved'],
  ['Servicio restablecido tras la suspensión', 'resolved'],
  ['El servicio vuelve a la normalidad tras la huelga', 'resolved'],
  ['Service back to normal after the strike', 'resolved'],
  ['Servici normalitzat després de la vaga', 'resolved'],
  ['Servicio normal en toda la línea', 'resolved'],
  // Information
  ['Web y app fuera de servicio por mantenimiento', 'info'],
  ['Máquinas expendedoras fuera de servicio', 'info'],
  // Renfe alerts and EMT notices of 2026-12-23, judged against ADR-0026 decisions 3 to 5
  [r('Tren con salida prevista a las 09:20h de la estación de València Nord con destino Castelló, circula por València…', 'Línea C6. Tren con salida prevista a las 09:20h de la estación de València Nord con destino Castelló, circula por València Font de Sant Lluís con 16 minutos de retraso. Incidencia operativa.'), 'info'],
  [{ ca: { title: 'Tren amb eixida prevista a les 09:20h', body: "Línia C6. Tren amb eixida prevista a les 09:20h de l'estació de València Nord amb destinació Castelló, circula amb 16 minuts de retard." } }, 'info'],
  [{ es: { title: 'Aviso', body: 'Aviso' }, ca: { title: 'Servici interromput', body: 'Servici interromput' } }, 'disruption'],
  ['Tren 12345 suprimido por avería.', 'info'],
  ['Tren 12345 no circula por huelga', 'disruption'],
  ['Línea 5 sin servicio, consulta la app', 'disruption'],
  ['Atención, servicio suspendido en L1', 'disruption'],
  ['Servicio suspendido entre A y B, más información en atención al cliente', 'disruption'],
  ['Tren 12345 suprimido, circulación interrumpida entre A y B', 'disruption'],
  ['El tren 12345 no circula, servicio suspendido entre A y B', 'disruption'],
  ['Huelga desconvocada y servicio suspendido en la línea 3 por avería', 'disruption'],
  ['Servicios mínimos en EMT', 'disruption'],
  ['No se prestará servicio el domingo', 'disruption'],
  ['Cortes de servicio en la línea 3', 'disruption'],
  ['Ha finalizado la interrupción del servicio', 'resolved'],
  ['Oficina de atención suspendida el 24 de diciembre', 'info'],
  ['Servicio de atención al cliente suspendido por festivo', 'info'],
  ['Venta de billetes interrumpida en la web', 'info'],
  ['Aseos fuera de servicio', 'info'],
  ['Servicio habitual excepto en el tramo A-B, cortado por obras.', 'change'],
  ['Servicio habitual salvo tramo A-B, sin circulación.', 'disruption'],
  ['Servei habitual en la línia 3, excepte tall entre Xàtiva i Silla.', 'change'],
  ['Normalización de recorrido de la línea 9, salvo en Calle X por obras.', 'change'],
  ['Línea C1 sin circulación entre Sagunto y Valencia. Consulta horarios.', 'disruption'],
  ['Tren 12345 con destino Valencia circula con retraso. Línea C1 sin circulación.', 'disruption'],
  ['Línea 5: servicio no disponible. Consulta horarios y tarifas.', 'disruption'],
  ['La línea C1 está cortada', 'disruption'],
  ['La línia C1 està tallada', 'disruption'],
  ['Trenes de la línea C2 suprimidos hasta nuevo aviso', 'disruption'],
  ['Corte de circulación entre Silla y Cullera', 'disruption'],
  ['Parada normalizada de la línea 28.\nLa parada 310 retoma su servicio habitual.', 'resolved'],
  ['Paradas normalizadas de la línea 13, excepto la 680, que sigue cerrada', 'change'],
  // Real wordings of EMT's archive and Renfe's feed for all Spain, 2026-12-23
  ['Tren 35539 La Garriga 09:16 - Ripoll 10:40 hoy no circula a causa de una incidencia en la infraestructura.', 'info'],
  ['Tren 12345 suspendido en toda la línea C1', 'disruption'],
  ['Parada suprimida de la línea 28.\nLa parada 310 - Louis Braille (parell) - Parc de Benicalap está fuera de servicio por obras.', 'change'],
  ['Las paradas 364, 1265, 1266 y 1685 están fuera de servicio. Consulta las opciones.', 'change'],
  ['ASC 4 con acceso a vía 2 sentido P. Pío-Villalba se encuentra fuera de servicio', 'access'],
  ['Ascensor de la estación Zarzaquemada, con acceso a vía 1. Se encuentra fuera de servicio.', 'access'],
  ['ASC 2 con acceso a via 2 sentido Mostoles se encuentra fuera de servicio.', 'access'],
  ['Train 12345 cancelled due to a fault.', 'info'],
  ['Los trenes de la línea C3 no circulan entre Xàtiva y Alcoi por avería.', 'disruption'],
  ['Retrasos en la línea C1 por avería de infraestructura.', 'change'],
  ['En estos momentos Renfe no garantiza accesibilidad a la estación de Cullera para usuarios con movilidad reducida.', 'access'],
  [r('Con motivo de las festividades, los servicios de Cercanías València adaptan sus horarios…', 'Con motivo de las festividades, los servicios de Cercanías València adaptan sus horarios tanto a sus trenes como en los servicios que se están realizando por transporte alterativo por carretera para los días 24, 25 y 31 de diciembre de 2026.'), 'info'],
  // A change, not information: its second sentence says the C3 terminals change (either kind was acceptable, ADR-0026 decision 5)
  [r('Entran en vigor nuevos horarios a partir del 30 de noviembre.', 'Entran en vigor nuevos horarios a partir del 30 de noviembre. Los Cercanías de la línea C3 modifican su cabecera de origen y destino, debido a la finalización de las obras de mejora de la infraestructura.'), 'change'],
  ['SERVICIO POR AUTOBÚS C-5: Plan alternativo de transporte por carretera.', 'change'],
  ['Dispositivo especial los días 24 y 31 de diciembre.', 'info'],
  ['Horarios de atención a la ciudadanía en Navidad.', 'info'],
  // MetroBus (Met Go) titles: a list of stops is information, a stop that moves or closes is a change
  ['Paradas en el entorno de la calle Bailén', 'info'],
  ['Paradas de subida en el entorno de la plaza España y GV Fernando el Católico', 'info'],
  ['Paradas en la calle Colón cerradas por obras', 'change'],
  ['Paradas de la línea 4 trasladadas', 'change'],
  ['Servicio de las líneas 62, 63, 73 y 98 en Navidad.', 'info'],
  ['Plan de movilidad en Navidad: facilitamos tu acceso al centro.', 'info'],
  ['Recarga del Bono Oro y EMT AmbTu 2027.', 'info'],
  ['Normalización de paradas en las avenidas Pérez Galdós y Giorgeta.', 'resolved'],
  ['EMT València ampliará su servicio de atención a la ciudadanía los 365 días del año.', 'info'],
  ['Modificación de recorrido de la línea 16 por asfaltado en Tavernes Blanques.', 'change'],
  ['La línea 35 modifica su denominación e itinerario en el entorno de Ayora.', 'change'],
  ['EMT estrena nuevas conexiones con las líneas 50, 51 y 58.', 'change'],
  ['Actualización de la información de la línea 6 por obras en la av. Fernando Abril Martorell.', 'change'],
  ['Modificación de recorridos de las líneas 7, 9, 51, 59, 60, 62 y 73 por obras en la Pl. San Agustín.', 'change'],
  ['La línea 62 incorpora nuevos viajes con entrada al CEIP Camí de l’Horta de Benimàmet en días lectivos.', 'change'],
  ['Parada suprimida de las líneas 60 y C3.', 'change'],
  ['EMT mejora de manera permanente los horarios de las líneas 24 y 25.', 'info'],
  ['Reducción temporal en el precio de abonos y bonos multiviaje.', 'info'],
  ['Nuevo recorrido provisional de la línea C1.', 'change'],
  ['Modificación de recorridos por mercados ambulantes.', 'change'],
  ['Modificación de recorrido de la línea 32 por partido de fútbol.', 'change'],
  // Further wordings written before the code ('Taquillas cerradas por obras' is left out: it reads as a change, see the report)
  ['Servei interromput a la línia 3 per una avaria', 'disruption'],
  ['Línea 1 sin servicio por huelga', 'disruption'],
  ['Reanudado el servicio en la línea 5', 'resolved'],
  ['Se ha restablecido el servicio normal', 'resolved'],
  ['Obras en la estación de Colón. El servicio no se verá afectado.', 'change'],
  ['La huelga de mañana no afectará al servicio de metro', 'change'],
  ['Ascensor de Alameda averiado. Estación abierta con normalidad.', 'access'],
  ['Escalator out of order at Xàtiva. Use the lift.', 'access'],
  ['Cierre de la estación de Benimaclet por obras', 'change'],
  ['Nuevas tarifas a partir del 1 de enero', 'info'],
  ['Pla de mobilitat per Falles', 'change'],
  ['Tren 5678 con destino Gandia circula con 10 minutos de retraso', 'info'],
  ['Trains between A and B are suspended', 'disruption'],
  ['Los trenes circulan con normalidad tras la huelga de ayer', 'resolved'],
  ['Se restablecerá el servicio a las 18:00', 'change'],
  ['Line 3 closed between Xàtiva and Alcoi; replacement buses run', 'change'],
  ['Huelga de Renfe el lunes: servicios mínimos del 70%.', 'disruption'],
  ['Cancelada la parada de Colón en la línea 9', 'change'],
  ["Servei suspés per la vaga. S'ha desconvocat la vaga.",'disruption'],
  ['Atención: no habrá servicio de metro el 25 de diciembre', 'disruption'],
  ['La app de Metrovalencia no funciona', 'info'],
  ['No hay incidencias en el servicio', 'change'],
  ['Retrasos de hasta 20 minutos en la línea C2', 'change'],
  ['Servei normal a totes les línies', 'resolved'],
  ['Interrupción del servicio entre Alboraya y Marítim', 'disruption'],
  ['L1 y L2: servicio reducido por paro parcial', 'disruption'],
  ['Estación de Torrent cerrada. Ascensor fuera de servicio.', 'change'],
  ['Parada de bus 1234 trasladada; la línea no se interrumpe', 'change'],
  ['Out of service: line 4', 'disruption'],
  // Over at a stop, a Station or a lift (#499): resolved. A future or denied form stays current.
  ...['La parada 1683 vuelve a estar en servicio', 'Se recupera la parada 1683', 'Parada 1683 restablecida', 'Las paradas 680 y 1683 ya están operativas',
    'La parada 1683 torna a estar en servei', 'Es recupera la parada 1683', 'Parada 1683 restablida', 'Stop 1683 is back in service',
    'El ascensor de la estación de Benimaclet ya está reparado', "L'ascensor de l'estació de Benimaclet ja està reparat",
    'The lift at Benimaclet station has been repaired', 'El ascensor de Benimaclet vuelve a funcionar'].map((t) => [t, 'resolved']),
  ...['La parada 1683 volverá a estar en servicio el 15 de enero', 'La parada 1683 vuelve a estar en servicio a partir del 15 de enero',
    'La parada 1683 tornarà a estar en servei dilluns', 'Stop 1683 will be back in service', 'La parada 1683 no vuelve a estar en servicio hasta enero',
    'Se recuperará la parada 1683',
    'Ya está operativa la parada provisional de la línea 62', 'La parada 1683 ya está operativa en su nueva ubicación'].map((t) => [t, 'change']),
  ...['El ascensor de la estación de Benimaclet aún no está reparado', "L'ascensor de Benimaclet encara no està reparat",
    'The lift at Benimaclet has not been repaired', 'Un ascensor ya está reparado, el otro sigue fuera de servicio'].map((t) => [t, 'access']),
];
const asTexts = (x) => (typeof x === 'string' ? { es: { title: x, body: x } } : x);

describe('noticeKind: the text of a notice gives its kind', () => {
  it.each(CASES)('%j is %s', (input, kind) => expect(noticeKind({ kind: null, texts: asTexts(input) })).toBe(kind));

  it('judges a title and a body that repeat each other once, and a title the server cut', () => {
    expect(noticeKind({ kind: null, texts: r('Servicio suspendido', 'Servicio suspendido. Obras en la línea 2.') })).toBe('disruption');
    expect(noticeKind({ kind: null, texts: r('Línea 1 sin servic…', 'Línea 1 sin servicio. Obras.') })).toBe('disruption');
  });

  it('EMT incident for works is a change; only the words make it a disruption', () => {
    expect(say('Desvío por obras en la calle Colón', 'incident')).toBe('change');
    expect(say('Línea 9 suspendida', 'incident')).toBe('disruption');
  });

  it('a source can say disruption whatever the text (FGV incident feed)', () => {
    expect(say('Incidencia en la línea 1', 'disruption')).toBe('disruption');
    expect(say('Servicio restablecido', 'disruption')).toBe('disruption');
  });

  it('information, access and resolved from the source stay as they are', () => {
    expect(say('Servicio suspendido', 'info')).toBe('info');
    expect(say('Servicio suspendido', 'resolved')).toBe('resolved');
    expect(say('Servicio suspendido', 'access')).toBe('access');
  });
});

describe('networkStatus: the five levels', () => {
  const fresh = (over) => notice({ start: '2026-12-22T08:00:00Z', ...over });
  it('No data when the source gave no list, never Normal', () => {
    expect(networkStatus(null, NOW)).toEqual({ level: 'nodata', count: 0, notices: [], folded: [] });
  });
  it('Normal for an empty list', () => expect(networkStatus([], NOW).level).toBe('normal'));
  it('a partial answer is never Normal, but keeps Disrupted, New changes and Active notices', () => {
    expect(networkStatus([], NOW, true).level).toBe('nodata');
    expect(networkStatus([fresh({ texts: at('Servicio suspendido') })], NOW, true).level).toBe('disrupted');
    expect(networkStatus([fresh()], NOW, true).level).toBe('new');
    expect(networkStatus([notice()], NOW, true).level).toBe('active');
  });
  it('Disrupted beats everything', () => {
    const s = networkStatus([fresh(), fresh({ id: 'b', texts: at('Servicio suspendido') })], NOW);
    expect(s.level).toBe('disrupted');
    expect(s.count).toBe(2);
  });
  it('New changes for a change that started in the last 7 days', () => expect(networkStatus([fresh()], NOW).level).toBe('new'));
  it('Active notices for older changes, undated changes and lifts', () => {
    expect(networkStatus([notice({ start: '2026-10-01T00:00:00Z' })], NOW).level).toBe('active');
    expect(networkStatus([notice()], NOW).level).toBe('active');
    expect(networkStatus([fresh({ texts: at('Ascensor averiado') })], NOW).level).toBe('active');
  });
  it('information, back to normal and notices not started never change the level', () => {
    const s = networkStatus([
      fresh({ kind: 'info' }), fresh({ id: 'r', texts: at('Servicio restablecido') }),
      notice({ id: 'f', start: '2026-12-24T08:00:00Z', texts: at('Servicio suspendido') }),
    ], NOW);
    expect(s.level).toBe('normal');
    expect(s.count).toBe(0);
    expect(s.notices.map((n) => n.group)).toEqual(['soon']);
    expect(s.folded.map((n) => n.kind)).toEqual(['info', 'resolved']);
  });
  it('drops ended notices', () => {
    expect(networkStatus([fresh({ end: '2026-12-23T11:59:00Z' })], NOW).notices).toEqual([]);
    expect(networkStatus([fresh({ end: '2026-12-23T12:01:00Z' })], NOW).notices).toHaveLength(1);
  });

  describe('the 7-day limit, on Madrid days', () => {
    // 23:30 UTC on 23 Dec is 00:30 on 24 Dec in Madrid (winter, UTC+1).
    const late = Date.parse('2026-12-23T23:30:00Z');
    const level = (start, now) => networkStatus([notice({ start })], now).level;
    it('a change that started 7 Madrid days ago is still new', () => {
      expect(level('2026-12-16T23:30:00Z', late)).toBe('new'); // 17 Dec 00:30 Madrid
      expect(level('2026-12-17T08:00:00Z', NOW)).toBe('new'); // 6 days
    });
    it('and 8 Madrid days ago is not', () => {
      expect(level('2026-12-16T22:30:00Z', late)).toBe('active'); // 16 Dec 23:30 Madrid
      expect(level('2026-12-15T08:00:00Z', NOW)).toBe('active'); // 8 days
    });
    it('counts the day in Madrid, not in UTC', () => {
      expect(madridDay(late)).toBe('2026-12-24');
      expect(madridDay(Date.parse('2026-07-01T22:30:00Z'))).toBe('2026-07-02'); // summer UTC+2
    });
  });

  it('orders disrupted, new, starting soon, older; information folded', () => {
    const s = networkStatus([
      notice({ id: 'older', start: '2026-09-01T00:00:00Z' }),
      notice({ id: 'soon2', start: '2026-12-30T00:00:00Z' }),
      notice({ id: 'soon1', start: '2026-12-25T00:00:00Z' }),
      fresh({ id: 'new' }),
      fresh({ id: 'cut', texts: at('Servicio interrumpido') }),
    ], NOW);
    expect(s.notices.map((n) => n.id)).toEqual(['cut', 'new', 'soon1', 'soon2', 'older']);
  });
});

describe('usableEntry: the 60-minute rule of the network’s own check', () => {
  const entry = (checkedAt) => ({ checkedAt, notices: [] });
  it('keeps an answer checked up to an hour ago', () => {
    expect(usableEntry(entry(new Date(NOW - 60 * 60 * 1000).toISOString()), NOW)).not.toBeNull();
  });
  it('drops an older one, one without time or list, and one from the future', () => {
    expect(usableEntry(entry(new Date(NOW - 60 * 60 * 1000 - 1).toISOString()), NOW)).toBeNull();
    expect(usableEntry({ checkedAt: null, notices: null }, NOW)).toBeNull();
    expect(usableEntry({ checkedAt: new Date(NOW).toISOString(), notices: null }, NOW)).toBeNull();
    expect(usableEntry(entry('2027-01-01T00:00:00Z'), NOW)).toBeNull();
    expect(usableEntry(undefined, NOW)).toBeNull();
  });
});

describe('links', () => {
  it('shows only https on the operators’ own hosts', () => {
    expect(safeLink('https://www.renfe.com/es/es/cercanias')).toBe('https://www.renfe.com/es/es/cercanias');
    expect(safeLink('https://renfe.com/x')).toBe('https://renfe.com/x');
    expect(safeLink('https://metgovalencia.com/avisos-de-lineas/')).not.toBeNull();
    expect(safeLink('https://www.fgv.es/')).not.toBeNull();
  });
  it('refuses http, other hosts, lookalikes, credentials and non-links', () => {
    for (const bad of ['http://www.renfe.com/', 'https://evil.com/renfe.com', 'https://renfe.com.evil.com/', 'https://notrenfe.com/',
      'https://user:pw@renfe.com/', 'javascript:alert(1)', 'renfe.com', '', null, undefined]) expect(safeLink(bad)).toBeNull();
  });
  it('every official page is itself a safe link, per language', () => {
    for (const n of NETWORKS) for (const l of ['es', 'ca', 'en']) expect(safeLink(officialLink(n, l))).not.toBeNull();
    expect(officialLink('renfe', 'ca')).toBe('https://grupo.renfe.com/es/es/sala-de-prensa/avisos'); // the en and va pages are 404
    expect(officialLink('metrovalencia', 'ca')).toBe('https://www.metrovalencia.es/ca/'); // the home page shows the incidents
    expect(officialLink('airport', 'ca')).toBe('https://www.aena.es/va/valencia.html');
    expect(safeLink('https://www.aena.es/es/infovuelos.html')).not.toBeNull();
    expect(officialLink('metrobus', 'en')).toBe(officialLink('metrobus', 'es'));
  });
});

describe('the five networks', () => {
  it('end with the airport', () => {
    expect(NETWORKS).toEqual(['metrovalencia', 'emt', 'metrobus', 'renfe', 'airport']);
  });
  it('noticeKind takes a fallback for a text no list knows, and the source kind still wins', () => {
    const t = { es: { title: 'Aviso nuevo', body: '' } };
    expect(noticeKind({ texts: t })).toBe('change');
    expect(noticeKind({ texts: t }, 'info')).toBe('info');
    expect(noticeKind({ kind: 'disruption', texts: t }, 'info')).toBe('disruption');
    expect(noticeKind({ texts: { es: { title: 'Línea 3 suspendida', body: '' } } }, 'info')).toBe('disruption');
  });
});

describe('texts', () => {
  const texts = { es: { title: 'Obras', body: 'Obras largas' }, ca: { title: 'Obres', body: 'Obres llargues' } };
  it('picks the user’s language, else Spanish, else what exists, and says which', () => {
    expect(pickText(texts, 'ca')).toMatchObject({ lang: 'ca', title: 'Obres' });
    expect(pickText(texts, 'en')).toMatchObject({ lang: 'es' });
    expect(pickText({ en: { title: 'Works', body: '' } }, 'ca')).toMatchObject({ lang: 'en' });
    expect(pickText({}, 'es')).toBeNull();
  });
  it('does not repeat a title that is the start of the body', () => {
    expect(splitText({ title: 'Desvío por obras.', body: 'Desvío por obras. La línea 5 sale por Colón.' })).toEqual({ head: 'Desvío por obras.', rest: 'La línea 5 sale por Colón.' });
    expect(splitText({ title: 'Una frase muy larga que se corta…', body: 'Una frase muy larga que se corta en la palabra noventa y sigue.' }).rest).toBe('en la palabra noventa y sigue.');
    expect(splitText({ title: 'Igual', body: 'Igual' }).rest).toBe('');
    expect(splitText({ title: 'Titulo', body: 'Otro texto distinto' }).rest).toBe('Otro texto distinto');
    expect(splitText({ title: '', body: 'Solo cuerpo' })).toEqual({ head: 'Solo cuerpo', rest: '' });
  });
  it('reads the title (cut after the line label) and the body as one text', () => {
    const body = 'Línea C6. Tren con salida a las 09:20h con destino Castelló, circula con retraso. Incidencia operativa.';
    expect(splitText({ title: 'Tren con salida a las 09:20h con destino Castelló, circula con retraso.', body }))
      .toEqual({ head: 'Tren con salida a las 09:20h con destino Castelló, circula con retraso.', rest: 'Incidencia operativa.' });
    expect(splitText({ title: 'Tren con salida a las 09:20h con destino Castelló…', body }).rest).toBe('circula con retraso. Incidencia operativa.');
    expect(splitText({ title: 'Entran en vigor nuevos horarios.', body: '#Línia C3. Entran en vigor nuevos horarios. Más.' }).rest).toBe('Más.');
  });
});

it('reads a long run of letters after a line label at once', () => {
  const start = performance.now();
  expect(`Línea ${'ie'.repeat(40)}`.replace(LABEL, '')).toBe(`Línea ${'ie'.repeat(40)}`);
  expect('Líneas C1, C2 y C6. Tren'.replace(LABEL, '')).toBe('Tren');
  expect(performance.now() - start).toBeLessThan(200);
});

// The five incidents the recorder caught on FGV's feed (#297), es / ca / en as sent. The English copy of the last one is Valencian.
const INCIDENTS = [
  ['Los tranvías circulan con retraso. Disculpen las molestias.', 'Els tramvies circulen amb retard. Disculpen les molèsties.', 'Trams are running late. Sorry for the inconvenience.'],
  ['Por reorganización del servicio los tranvías de L4 pueden circular con retraso.', 'Per reorganització del servici els tramvies de L4 poden circular amb retard.', 'Due to service reorganization, L4 trams may run late.'],
  ['Los tranvías pueden circular con retraso. Disculpen las molestias.', 'Els tramvies poden circular amb retard. Disculpeu les molèsties.', 'Trams may be running late. Sorry for the inconvenience.'],
  ['Los tranvías circulan con retraso por vía interceptada por un vehículo. Disculpen las molestias.', 'Els tramvies circulen amb retard per via interceptada per un vehicle. Disculpeu les molèsties.', 'Tram services are running late because a vehicle was blocking the track. We apologize for the inconvenience.'],
];
const PLATFORM = [
  'Por trabajos de reparación en el andén, los trenes con destino Marítim circulan por la vía 2 en la estación de Alameda.',
  'Per treballs de reparació en l\'andana, els trens amb destinació Marítim circulen per la via 2 en l\'estació d\'Alameda.',
];
// As the route sends a feed entry: a long text is cut for the title and the body holds all of it.
const feed = (text) => ({ title: text.length > 90 ? `${text.slice(0, text.lastIndexOf(' ', 90))}…` : text, body: text.length > 90 ? text : '' });
const fgv = (es, ca = es, en = es) => ({ kind: 'disruption', texts: { es: feed(es), ca: feed(ca), en: feed(en) } });

describe('an FGV incident that only names another platform (ADR-0033 decision 9)', () => {
  it('is a change, although the source calls it a disruption', () => {
    expect(noticeKind(fgv(PLATFORM[0], PLATFORM[1], PLATFORM[1]))).toBe('change');
    expect(noticeKind(fgv('Circulan por la vía 2.'))).toBe('change');
    expect(noticeKind(fgv(`${PLATFORM[0]} Disculpen las molestias.`, PLATFORM[1], 'Trains to Marítim run on platform 2 at Alameda station. Sorry for the inconvenience.'))).toBe('change');
    expect(noticeKind({ ...fgv(PLATFORM[0]), kind: null })).toBe('change');
  });

  it.each(INCIDENTS)('a recorded delay stays a disruption: %s', (es, ca, en) => {
    expect(noticeKind(fgv(es, ca, en))).toBe('disruption');
  });

  it.each([
    'Los trenes circulan con retraso por la vía 2 en la estación de Alameda.',
    'Los trenes con destino Marítim con retraso circulan por la vía 2.',
    'Los trenes con destino Marítim circulan por la vía 2 en la estación de Alameda con retrasos.',
    'Los trenes circulan por la vía 2 en Alameda y no paran en Colón.',
    'Los trenes circulan por la vía 2. Servicio suspendido entre Alameda y Marítim.',
    'Los trenes circulan por la vía 2. Algo que nadie ha escrito antes.',
    'Los trenes circulan por vía única en Alameda.',
    'Disculpen las molestias.',
  ])('anything else beside the platform stays a disruption: %s', (text) => {
    expect(noticeKind(fgv(text))).toBe('disruption');
  });

  it('a delay in one language is enough', () => {
    expect(noticeKind(fgv(PLATFORM[0], INCIDENTS[0][1], PLATFORM[1]))).toBe('disruption');
  });

  it('reads 32,000 characters at once', () => {
    const t0 = performance.now();
    noticeKind(fgv(`los trenes con destino ${'a '.repeat(16_000)}`));
    noticeKind(fgv('Circulan por la vía 2 en Alameda. '.repeat(1000)));
    expect(performance.now() - t0).toBeLessThan(100);
  });
});

// The real EMT texts of 30 December 2026, with the dates as the route sends them (Madrid midnight to the last millisecond of the end day).
const emtSays = (title, body, start, end, lines = ['4']) => ({ id: title, kind: 'incident', lines, start, end, texts: { es: { title, body } }, link: null });
const KINGS = emtSays('Modificación de recorridos por la Cabalgata de Reyes hasta la Pl. del Ayuntamiento.', 'Entre las 17:30 y las 22:00 h, aproximadamente. Consulta los detalles.',
  '2027-01-04T23:00:00.000Z', '2026-12-05T22:59:59.999Z'); // the end is before the start, as EMT wrote it
const EVE = emtSays('Nuevos recorridos por corte de la Pl. del Ayuntamiento en Nochevieja.', 'Entre las 10:00 y las 02:30 h, aproximadamente. Consulta las opciones.',
  '2026-12-30T23:00:00.000Z', '2026-12-31T22:59:59.999Z');
const CASTLE = emtSays('Modificación de recorridos por castillo en el puente de Monteolivete.', 'A partir de las 20:30 h, aproximadamente. Consulta las opciones.',
  '2026-12-30T23:00:00.000Z', '2026-12-31T22:59:59.999Z');
const t = (iso) => Date.parse(iso);
const text = (body, ca) => ({ texts: { es: { title: body, body }, ...(ca && { ca: { title: ca, body: ca } }) } });

describe('the hours a notice names (ADR-0033 decision 6)', () => {
  it.each([
    [EVE.texts.es.body, 600, 1590],
    [KINGS.texts.es.body, 1050, 1320],
    ['Entre les 10:00 i les 02:30 h, aproximadament.', 600, 1590],
    [CASTLE.texts.es.body, 1230, null],
    ['A partir de les 20:30 h, aproximadament.', 1230, null],
    ['Entre las 10 y las 14 h.', 600, 840],
  ])('reads %s', (body, from, to) => {
    expect(noticeHours(text(body))).toEqual({ from, to });
  });

  it('takes the same hours said in two languages once', () => {
    expect(noticeHours(text(EVE.texts.es.body, 'Entre les 10:00 i les 02:30 h.'))).toEqual({ from: 600, to: 1590 });
  });

  it.each([
    'Consulta los horarios.',
    'Desde el 1 de enero hasta el 31 de diciembre de 2026.',
    'Entre las 2 y las 3 paradas.',
    'A partir del 10 de diciembre.',
    'Entre las 27:00 y las 28:00 h.',
    'Entre las 10:00 y las 12:00 h y entre las 16:00 y las 18:00 h.',
    'Entre las 10:00 y las 12:00 h. A partir de las 20:00 h.',
  ])('takes the whole day when the hours cannot be read or differ: %s', (body) => {
    expect(noticeHours(text(body))).toBeNull();
  });

  it('reads 32,000 characters at once', () => {
    const t0 = performance.now();
    noticeHours(text(`entre las ${'1'.repeat(32_000)}`));
    noticeHours(text('entre las 10:00 y las '.repeat(1500)));
    noticeHours(text(`a partir de las${' '.repeat(32_000)}`));
    expect(performance.now() - t0).toBeLessThan(100);
  });
});

describe('when a notice is in force', () => {
  it('keeps an end that is not before the start', () => {
    expect(noticePeriod(EVE)).toEqual({ start: t(EVE.start), end: t(EVE.end), hours: { from: 600, to: 1590 } });
    expect(noticePeriod(KINGS).end).toBe(t('2027-01-05T22:59:59.999Z')); // ignored, so its start day only
  });

  it('runs an end after midnight into the next day', () => {
    expect(noticeActive(EVE, t('2026-12-31T08:59:00Z'))).toBe(false); // 09:59 in Madrid
    expect(noticeActive(EVE, t('2026-12-31T09:00:00Z'))).toBe(true);
    expect(noticeActive(EVE, t('2027-01-01T01:30:00Z'))).toBe(true); // 02:30 on 1 January
    expect(noticeActive(EVE, t('2027-01-01T01:31:00Z'))).toBe(false);
    expect(noticeActive(EVE, t('2026-12-31T00:30:00Z'))).toBe(false); // 01:30 on the first day: that night is not one of its nights
  });

  it('means the hours on each day of several, not one long period', () => {
    const days = { ...KINGS, end: '2027-01-06T22:59:59.999Z' };
    expect(noticeActive(days, t('2027-01-05T17:00:00Z'))).toBe(true);
    expect(noticeActive(days, t('2027-01-06T09:00:00Z'))).toBe(false);
    expect(noticeActive(days, t('2027-01-06T17:00:00Z'))).toBe(true);
    expect(noticeActive(days, t('2027-01-07T17:00:00Z'))).toBe(false);
  });

  it('starts "from 20:30" on the first day and then goes on', () => {
    const long = { ...CASTLE, end: '2027-01-02T22:59:59.999Z' };
    expect(noticeActive(long, t('2026-12-31T19:29:00Z'))).toBe(false);
    expect(noticeActive(long, t('2026-12-31T19:30:00Z'))).toBe(true);
    expect(noticeActive(long, t('2027-01-01T08:00:00Z'))).toBe(true);
    expect(noticeActive(long, t('2027-01-03T08:00:00Z'))).toBe(false);
  });

  it('takes the whole of its days without readable hours', () => {
    const plain = emtSays('Obras', 'Obras.', '2027-01-04T23:00:00.000Z', '2027-01-05T22:59:59.999Z');
    expect(noticeActive(plain, t('2027-01-04T23:00:00Z'))).toBe(true);
    expect(noticeActive(plain, t('2027-01-05T23:00:00Z'))).toBe(false);
  });

  // The clocks go forward on 28 March 2027 and back on 31 October 2027; no test depends on the zone of the device.
  it.each([
    ['2027-03-28', '2027-03-27T23:00:00.000Z', '2027-03-28T21:59:59.999Z', '2027-03-28T08:00:00Z'],
    ['2027-10-31', '2027-10-30T22:00:00.000Z', '2027-10-31T22:59:59.999Z', '2027-10-31T09:00:00Z'],
  ])('keeps Madrid hours on %s', (_, start, end, ten) => {
    const n = emtSays('Obras', 'Entre las 10:00 y las 14:00 h.', start, end);
    expect(noticeActive(n, t(ten) - 1)).toBe(false);
    expect(noticeActive(n, t(ten))).toBe(true);
    expect(noticeActive(n, t(ten) + 4 * 36e5)).toBe(true);
    expect(noticeActive(n, t(ten) + 4 * 36e5 + 1)).toBe(false);
  });
});

describe('the Status sheet and the hours', () => {
  const at = (notices, iso) => networkStatus(notices, t(iso));

  it('shows the Three Kings parade, which the end before the start hid', () => {
    const st = at([KINGS], '2026-12-30T12:00:00Z');
    expect(st.notices).toMatchObject([{ group: 'soon', end: '2027-01-05T22:59:59.999Z', start: KINGS.start }]);
    expect(at([KINGS], '2027-01-05T17:00:00Z').level).toBe('new');
  });

  it('lists a change outside its hours on its day, and does not count it', () => {
    expect(at([EVE], '2026-12-31T07:00:00Z')).toMatchObject({ level: 'normal', count: 0, notices: [{ group: 'soon' }] });
    expect(at([EVE], '2026-12-31T12:00:00Z')).toMatchObject({ level: 'new', count: 1 });
    const past = { ...KINGS, start: '2027-01-04T23:00:00.000Z', end: '2027-01-05T22:59:59.999Z' };
    expect(at([past], '2027-01-05T22:00:00Z').notices).toEqual([]); // 23:00 in Madrid: the hours of its last day are over
  });

  it('keeps the New Year\'s Eve detour past midnight until 02:30', () => {
    expect(at([EVE], '2027-01-01T00:30:00Z')).toMatchObject({ level: 'new', count: 1 });
    expect(at([EVE], '2027-01-01T01:31:00Z').notices).toEqual([]);
  });

  it('ignores a bad end for an All-night Service too', () => {
    const night = { id: 'n', kind: null, lines: ['3'], start: '2027-01-04T23:00:00Z', end: '2026-12-05T00:00:00Z', ...text('Servicio ininterrumpido la noche del 5 de enero.') };
    expect(noticesAt([night], ['3'], t('2027-01-05T17:00:00Z'), { day: '20270105' })).toMatchObject([{ kind: 'allNight', end: null }]);
  });
});

// Review of #495: a wrong hour hides a disruption, so in doubt the whole day counts.
describe('hours that belong to something else (decision 6)', () => {
  const two = (title, body) => ({ texts: { es: { title, body } } });
  it.each([
    two('Circulación interrumpida entre Empalme y Seminari.', 'Se prevé restablecer el servicio a partir de las 18:00 horas.'),
    two('Desvío línea 5 todo el día.', 'Oficina de atención abierta entre las 09:00 y las 14:00 h.'),
    two('Desvío de la línea 5.', 'La parada 1234 se suprime entre las 08:00 y las 10:00 h.'),
    two('Desvío de la línea 5 por un concierto que empieza a partir de las 12:00 h.', ''),
    two('Desvío de la línea 5.', 'Consulta horarios a partir de las 20:00 h.'),
    two('Desvío de la línea 5.', 'Entre las 10:00 y las 12:00 h. Parada Colón suprimida todo el día.'),
    two('Desvío de la línea 5 entre las 8:00 y las 10:00 h y de 18:00 a 22:00 h.', ''),
    two('Entre las 8:00 y las 10:00 h se corta la calle Colón y la línea 4 se desvía el resto de la jornada.', ''),
    two('Desvío entre las 8:00 y las 10:00 h. Los sábados, todo el día.', ''),
    two('Línea 4 desviada con motivo del mercado, abierto entre las 8:00 y las 10:00 h.', ''),
    text('Desvío entre las 8:00 y las 10:00 h.', 'Desviament durant tot el dia.'),
  ])('takes the whole day: %o', (n) => expect(noticeHours(n)).toBeNull());

  it('reads hours said in the sentence of the change itself', () => {
    expect(noticeHours(two('Línea 5 desviada entre las 10:00 y las 14:00 h.', ''))).toEqual({ from: 600, to: 840 });
    expect(noticeHours(two('Desvío por San Silvestre.', 'Entre las 17:00 y las 23:00 h. Consulta la información.'))).toEqual({ from: 1020, to: 1380 });
  });

  it('keeps the disruption Disrupted at 13:00', () => {
    const n = { kind: null, lines: ['1'], start: '2026-12-29T23:00:00.000Z', end: null, ...two('Circulación interrumpida entre Empalme y Seminari.', 'Se prevé restablecer el servicio a partir de las 18:00 horas.') };
    expect(networkStatus([n], t('2026-12-30T12:00:00Z')).level).toBe('disrupted');
  });
});

describe('a disruption is never timed by hours (decision 6)', () => {
  it.each([
    'Circulación interrumpida, se reanudará a partir de las 18:00 h.',
    'Servicio suspendido por avería, normalidad prevista a partir de las 18:00 h.',
    'Servicio suspendido entre las 8:00 y las 10:00 h y desde las 14:00 h.',
    'Servicio interrumpido entre las 22:00 y las 02:00 h.',
  ])('is Disrupted at 15:00: %s', (body) => {
    const n = { kind: null, lines: ['1'], start: '2026-12-30T23:00:00.000Z', end: '2026-12-31T22:59:59.999Z', ...text(body) };
    expect(networkStatus([n], t('2026-12-31T14:00:00Z')).level).toBe('disrupted');
  });
});

it('keeps a disruption from 22:00 to 02:00 until 02:00 of the next day', () => {
  const n = { kind: null, lines: ['1'], start: '2026-12-30T23:00:00.000Z', end: '2026-12-31T22:59:59.999Z', ...text('Servicio interrumpido entre las 22:00 y las 02:00 h.') };
  expect(networkStatus([n], t('2027-01-01T00:59:00Z')).level).toBe('disrupted');
  expect(networkStatus([n], t('2027-01-01T01:01:00Z')).notices).toEqual([]);
});

describe('dates and hours at the edges (decisions 6 and 7)', () => {
  const SILVESTRE = emtSays('Modificación de recorridos por la San Silvestre 2026.', 'Entre las 17:00 y las 23:00 h, aproximadamente.', '2026-12-28T23:00:00.000Z', '2026-12-30T22:59:59.999Z');

  it('"from" an hour without a start date means the whole day', () => {
    const n = { kind: null, lines: ['1'], start: null, end: null, ...text('Servicios mínimos a partir de las 22:00 h.') };
    expect(networkStatus([n], t('2026-12-29T23:30:00Z')).level).toBe('disrupted');
  });

  it('is over when the hours of its last day are', () => {
    expect(networkStatus([SILVESTRE], t('2026-12-29T22:01:00Z')).notices).toMatchObject([{ group: 'soon' }]); // between two of its days
    expect(networkStatus([SILVESTRE], t('2026-12-30T22:01:00Z')).notices).toEqual([]);
  });

  it('lets a real end time, earlier than the hours, win', () => {
    const early = { ...SILVESTRE, end: '2026-12-30T19:00:00.000Z' };
    expect(noticeActive(early, t('2026-12-30T19:00:00Z'))).toBe(true);
    expect(noticeActive(early, t('2026-12-30T19:01:00Z'))).toBe(false);
    expect(networkStatus([early], t('2026-12-30T19:01:00Z')).notices).toEqual([]);
  });

  it('keeps an ignored end with hours to the start day, with its run past midnight', () => {
    expect(networkStatus([KINGS], t('2027-01-06T17:00:00Z')).notices).toEqual([]);
    const night = { ...EVE, end: '2026-12-01T22:59:59.999Z' };
    expect(noticeActive(night, t('2027-01-01T01:30:00Z'))).toBe(true);
    expect(noticeActive(night, t('2027-01-01T12:00:00Z'))).toBe(false);
    const plain = { ...KINGS, ...text('Obras.') };
    expect(noticePeriod(plain).end).toBeNull();
    expect(noticeActive(plain, t('2027-02-01T00:00:00Z'))).toBe(true);
  });

  it('treats an unparsable start or end as missing', () => {
    const bad = { ...EVE, start: 'soon', end: '?', ...text('Desvío.') };
    expect(noticeActive(bad, t('2026-12-30T12:00:00Z'))).toBe(true);
    expect(networkStatus([bad], t('2026-12-30T12:00:00Z')).notices).toMatchObject([{ start: null, end: null }]);
    expect(noticesAt([{ ...bad, ...text('Servicio ininterrumpido la noche del 31 de diciembre.') }], ['4'], t('2026-12-30T12:00:00Z'), { day: '20261231' })).toHaveLength(1);
  });
});

describe('a cause after the station keeps the disruption (decision 9)', () => {
  const es = 'Los trenes circulan por la vía 2 en la estación de Alameda';
  it.each(['por incendio', 'por avería', 'por accidente', 'por arrollamiento', 'debido a un incendio', 'a causa de un incendio', 'lentamente', 'averiada']
    .map((c) => `${es} ${c}.`).concat([
      'Los trenes con destino Marítim demorados circulan por la vía 2.',
      'Els trens circulen per la via 2 en l\'estació d\'Alameda per incendi.',
      'Els trens circulen per la via 2 en l\'estació d\'Alameda a causa d\'una avaria.',
    ]))('%s', (s) => expect(noticeKind(fgv(s))).toBe('disruption'));
});
