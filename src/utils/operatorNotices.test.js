import { describe, it, expect } from 'vitest';
import { noticeKind, networkStatus, usableEntry, safeLink, pickText, splitText, officialLink, madridDay } from './operatorNotices';

const NOW = Date.parse('2026-12-23T12:00:00Z');
const at = (iso) => ({ es: { title: iso, body: iso } });
const notice = (over = {}) => ({ id: 'a', kind: null, lines: [], start: null, end: null, texts: { es: { title: 'x', body: 'x' } }, link: null, ...over });
const say = (text, kind = null) => noticeKind({ kind, texts: { es: { title: text, body: text } } });

describe('noticeKind: the source kind, else the words', () => {
  it.each([
    ['Servicio suspendido entre Colón y Alameda', 'disruption'],
    ['Circulación interrumpida por avería', 'disruption'],
    ['Huelga general: servicios mínimos', 'disruption'],
    ['Vaga de maquinistes', 'disruption'],
    ['Service suspended on line C1', 'disruption'],
    ['Strike on Friday', 'disruption'],
    ['Desvío de la línea 5 por obras', 'change'],
    ['Parada cerrada por obras', 'change'],
    ['Something nobody wrote a word for', 'change'],
    ['Ascensor averiado en Beniferri', 'access'],
    ['Renfe no garantiza accesibilidad a la estación de Cullera', 'access'],
    ['Lift out of order at Beniferri', 'access'],
  ])('%s is %s', (text, kind) => expect(say(text)).toBe(kind));

  it('reads the Valencian text too', () => {
    expect(noticeKind({ kind: null, texts: { es: { title: 'Aviso', body: 'Aviso' }, ca: { title: 'Servici interromput', body: 'Servici interromput' } } })).toBe('disruption');
  });

  it('does not take a wording that ends or denies a disruption for one', () => {
    expect(say('Servicio restablecido tras la suspensión')).toBe('resolved');
    expect(say('El servicio vuelve a la normalidad tras la huelga')).toBe('resolved');
    expect(say('Service back to normal after the strike')).toBe('resolved');
    expect(say('Servici normalitzat després de la vaga')).toBe('resolved');
    expect(say('Obras sin interrupciones del servicio')).toBe('change');
    expect(say('Works without interruption of the service')).toBe('change');
    expect(say('No se suspende el servicio')).toBe('change');
    expect(say('Servei sense interrupcions')).toBe('change');
  });

  it('still reads a disruption that is only announced to end', () => {
    expect(say('Servicio suspendido; se restablecerá el lunes')).toBe('disruption');
    expect(say('Los trenes no circulan por suspensión del servicio')).toBe('disruption');
  });

  it('matches whole words, not pieces of them', () => {
    expect(say('Servicio ininterrumpido durante la feria')).toBe('change');
    expect(say('Cartagena: vagones nuevos')).toBe('change');
    expect(say('Bullifts and strikers')).toBe('change');
  });

  it('EMT incident for works is a change; only the words make it a disruption', () => {
    expect(say('Desvío por obras en la calle Colón', 'incident')).toBe('change');
    expect(say('Línea 9 suspendida', 'incident')).toBe('disruption');
    expect(say('Obras: línea 9', 'works')).toBe('change');
  });

  it('a source can say disruption whatever the text (FGV incident feed)', () => {
    expect(say('Incidencia en la línea 1', 'disruption')).toBe('disruption');
    expect(say('Servicio restablecido', 'disruption')).toBe('disruption');
  });

  it('information and resolved from the source stay as they are', () => {
    expect(say('Servicio suspendido', 'info')).toBe('info');
    expect(say('Servicio suspendido', 'resolved')).toBe('resolved');
  });
});

describe('networkStatus: the five levels', () => {
  const fresh = (over) => notice({ start: '2026-12-22T08:00:00Z', ...over });
  it('No data when the source gave no list, never Normal', () => {
    expect(networkStatus(null, NOW)).toEqual({ level: 'nodata', count: 0, notices: [], folded: [] });
  });
  it('Normal for an empty list', () => expect(networkStatus([], NOW).level).toBe('normal'));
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
    for (const n of ['metrovalencia', 'emt', 'metrobus', 'renfe']) for (const l of ['es', 'ca', 'en']) expect(safeLink(officialLink(n, l))).not.toBeNull();
    expect(officialLink('renfe', 'ca')).toContain('/es/va/');
    expect(officialLink('metrobus', 'en')).toBe(officialLink('metrobus', 'es'));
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
});
