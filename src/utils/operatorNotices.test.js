import { describe, it, expect } from 'vitest';
import { NETWORKS, noticeKind, networkStatus, usableEntry, safeLink, pickText, splitText, officialLink, madridDay, LABEL } from './operatorNotices';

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
