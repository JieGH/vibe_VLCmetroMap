import { describe, it, expect } from 'vitest';
import { noticeWord, lineMarks } from './operatorNotices';

const notice = (es, over = {}) => ({ id: es, kind: 'change', lines: ['3'], texts: { es: { title: es, body: '' } }, ...over });
const word = (n) => noticeWord(n).replace('serviceStatus.kind.', '');

// Real texts of EMT and Met Go (2026-12-30) and their likes.
const DIVERSIONS = [
  'Desvíos por obras en Pobla de Farnals',
  'Desvío de las líneas 130B, 136C y 140N a su paso por Burjassot',
  'Modificación de recorridos por la San Silvestre 2026. Entre las 17:00 y las 23:00 h, aproximadamente.',
  'Modificació de recorreguts per la Sant Silvestre 2026.',
  'Modificación de recorrido de la línea 24 en El Palmar los sábados, domingos y festivos. La línea deja de entrar en El Palmar y finaliza su ruta en la rotonda de Vicent Baldoví.',
  'Nuevos recorridos por corte de la Pl. del Ayuntamiento en Nochevieja.',
  'Nous recorreguts pel tall de la Pl. de l’Ajuntament la Nit de Cap d’Any.',
  'Nuevo recorrido provisional de la línea C1. Desde el martes, 12 de noviembre, por reajuste temporal de la oferta en la zona centro.',
  'Los días de partido en Mestalla, la línea puede modificar su recorrido en dirección al centro.',
  'Desviament de la línia 5 per obres',
  'Line 5 is diverted because of works',
  'Modificación temporal del recorrido de la línea 5',
  'Modificación provisional de recorrido',
  'Modificació provisional del recorregut',
  'Cambio temporal de recorrido',
  'Se modifica temporalmente el recorrido',
  'Modificación en el recorrido de la línea 4',
  'Modificaciones en los recorridos por Fallas',
  'Alteración del recorrido por obras',
  'Les línies es desvien per obres',
  'The diversion ends on Monday 5 January',
  'El desvío finaliza el lunes',
  'El desviament finalitza dilluns',
  'Finaliza el desvío el lunes 5 de enero',
];
const OTHERS = [
  'Parada suprimida de las líneas 60 y C3. La parada 1683 está fuera de servicio por obras.',
  'La línea 35 modifica su denominación e itinerario en el entorno de Ayora. A partir del jueves 10 de diciembre.',
  'EMT estrena nuevas conexiones con las líneas 50, 51 y 58, para ofrecer recorridos más directos.',
  '#Línea C3. Entran en vigor nuevos horarios. Los Cercanías de la línea C3 modifican su cabecera de origen y destino.',
  'SERVICIO POR AUTOBÚS C-5: Plan alternativo de transporte por carretera.',
  'Actualización de la información de la línea 6 por obras en la av. Fernando Abril Martorell.',
  'Modificación definitiva del recorrido de la línea 9',
  'Nuevo recorrido de la línea 9',
  'Fin del desvío de la línea 5',
  'Finaliza el desvío de la línea 5',
  'El desvío de la línea 5 ha finalizado',
  'Sin desvíos durante las obras',
  'No se modifica el recorrido',
  'Sense desviaments durant les obres',
  'Finalización del desvío de la línea 5',
  'Finalització del desviament',
  'Se levanta el desvío',
  'Queda anulado el desvío',
  'El desvío queda anulado',
  'The diversion has ended',
  'The diversion is over',
  'Nuevo recorrido de la línea 9 tras las obras',
  'Nuevo recorrido de la línea 9 una vez finalizadas las obras',
  'Se desvinculan las tarjetas',
];

describe('noticeWord', () => {
  it.each(DIVERSIONS)('says Diversion: %s', (text) => expect(word(notice(text))).toBe('diversion'));
  it.each(OTHERS)('says Change: %s', (text) => expect(word(notice(text))).toBe('change'));
  it('takes the word of the language that says it is over', () => {
    const n = notice('El desvío ha finalizado', { texts: { es: { title: 'El desvío ha finalizado' }, ca: { title: 'Desviament per obres' } } });
    expect(word(n)).toBe('change');
  });
  it('leaves every other kind its own word', () => {
    expect(word(notice('Desvío por huelga', { kind: 'disruption' }))).toBe('disruption');
    expect(word(notice('Desvío', { kind: 'allNight' }))).toBe('allNight');
  });
});

describe('the word of a Line Mark', () => {
  const diversion = notice('Desvío por obras');
  const stop = notice('Parada suprimida');
  const strike = notice('Huelga', { kind: 'disruption' });
  it('is Diversion only when every change of the line is one', () => {
    expect(lineMarks([diversion])).toEqual({ 3: 'diversion' });
    expect(lineMarks([diversion, stop])).toEqual({ 3: 'change' });
    expect(lineMarks([stop, diversion])).toEqual({ 3: 'change' });
    expect(lineMarks([diversion, strike, stop])).toEqual({ 3: 'disruption' });
  });
});
