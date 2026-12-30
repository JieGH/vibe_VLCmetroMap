import { describe, it, expect } from 'vitest';
import { allNightService, allNightsAt, networkStatus } from './operatorNotices';
import { allNight, fira } from './__fixtures__/metroNotices.json'; // the live answer of 2026-12-30

const NOW = Date.parse('2026-12-30T12:00:00Z');
const LINES = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
const only = (lang) => ({ ...allNight, texts: { [lang]: allNight.texts[lang] } });
const say = (body, lines = ['3']) => ({ id: 'x', kind: null, lines, start: null, end: null, texts: { es: { title: body, body } } });

describe('allNightService', () => {
  it.each(['es', 'ca', 'en'])('reads the real notice in %s: the night of 31 December, all ten lines', (lang) => {
    expect(allNightService(only(lang), NOW)).toEqual({ days: ['20261231'], lines: LINES });
  });

  it('takes the occurrence nearest to now across the year change', () => {
    expect(allNightService(allNight, Date.parse('2027-01-01T03:00:00Z')).days).toEqual(['20261231']);
    expect(allNightService(allNight, Date.parse('2027-12-20T12:00:00Z')).days).toEqual(['20271231']);
  });

  it('covers every night up to the morning named', () => {
    expect(allNightService(say('Servicio ininterrumpido desde la noche del 17 de marzo hasta la mañana del 20 de marzo.'), NOW).days)
      .toEqual(['20270317', '20270318', '20270319']);
  });

  // Wordings the press uses for Metrovalencia; FGV's own notice text for these festivals is not known.
  it.each([
    ['Servicio ininterrumpido las 24 horas del 15 al 20 de marzo', ['20270315', '20270316', '20270317', '20270318', '20270319']],
    ['Los trenes circularán las 24 horas del día entre el 15 y el 20 de marzo', ['20270315', '20270316', '20270317', '20270318', '20270319']],
    ['Metrovalencia ofrece servicio ininterrumpido desde el viernes 13 de marzo hasta la madrugada del 20', ['13', '14', '15', '16', '17', '18', '19'].map((d) => `202703${d}`)],
    ['Metrovalencia circulará toda la noche del 23 de junio', ['20270623']],
    ['durante toda la noche del 23 al 24 de junio', ['20270623']],
    ['Metrovalencia circularà tota la nit del 23 de juny', ['20270623']],
    ['Metro runs all night on the night of 23 June', ['20270623']],
  ])('press wording, FGV text not known: %s', (text, days) => {
    expect(allNightService(say(text), NOW)?.days).toEqual(days);
  });

  it.each([
    'Metrovalencia amplía el servicio nocturno hasta las 3:00 el sábado 19 de julio',
    'Información las 24 horas en el teléfono 900 46 10 46 del 15 al 20 de marzo',
    'Metrovalencia circulará toda la noche de San Juan',
    'Estación de Colón cerrada toda la noche del 23 de junio por obras',
  ])('is null for %s', (text) => {
    expect(allNightService(say(text), NOW)).toBeNull();
  });

  it('is null without both dates, and for another text', () => {
    expect(allNightService(say('Servicio ininterrumpido en Nochevieja. Consulta los horarios.'), NOW)).toBeNull();
    expect(allNightService(say('Servicio ininterrumpido desde la noche del 31 de diciembre.'), NOW)).toBeNull();
    expect(allNightService(fira, NOW)).toBeNull();
  });

  it.each([
    'No habrá servicio ininterrumpido desde la noche del 31 de diciembre hasta la mañana del 1 de enero.',
    'El servicio ininterrumpido desde la noche del 31 de diciembre hasta la mañana del 1 de enero queda suspendido',
    'No hi haurà servici ininterromput des de la nit del 31 de desembre fins la matinada de l´1 de gener.',
    'There will be no non-stop service from the evening of 31 December until the morning of 1 January.',
  ])('is null for a denial: %s', (text) => {
    expect(allNightService(say(text), NOW)).toBeNull();
    expect(allNightService({ ...allNight, texts: { ...allNight.texts, x: { title: text, body: text } } }, NOW)).toBeNull();
  });

  it('a notice the source calls a disruption stays one', () => {
    expect(allNightService({ ...allNight, kind: 'disruption' }, NOW)).toBeNull();
  });
});

const march = say('Servicio ininterrumpido desde la noche del 17 de marzo hasta la mañana del 18 de marzo.');

describe('allNightsAt', () => {
  it('finds the notices that name one of the lines, ready for the card', () => {
    expect(allNightsAt([fira, allNight], ['3', '9'], NOW)).toMatchObject([{ days: ['20261231'], notice: { id: allNight.id, kind: 'allNight' } }]);
    expect(allNightsAt([{ ...allNight, lines: ['4'] }], ['3', '9'], NOW)).toEqual([]);
    expect(allNightsAt([{ ...allNight, end: '2026-12-01T00:00:00Z' }], ['3'], NOW)).toEqual([]);
    expect(allNightsAt(undefined, ['3'], NOW)).toEqual([]);
  });

  // An old notice still listed must not hide another one.
  it.each(['2026-12-31T21:00:00Z', '2027-01-02T12:00:00Z', '2027-03-17T21:00:00Z'])('gives the nights of both notices, in either order, on %s', (at) => {
    for (const list of [[allNight, march], [march, allNight]]) {
      expect(allNightsAt(list, ['3'], Date.parse(at)).flatMap((n) => n.days).map((d) => d.slice(4)).sort()).toEqual(['0317', '1231']);
    }
  });
});

describe('words that are not about the trains', () => {
  it.each([
    'Atención al cliente: servicio 24 horas en el 900 46 10 46 del 15 al 20 de marzo',
    'Atención telefónica: servicio ininterrumpido del 15 al 20 de marzo',
    'Venta de billetes: servicio 24 horas en máquinas del 15 al 20 de marzo',
    'Servicio 24 horas de atención telefónica del 15 al 20 de marzo.',
    'Servicio 24 horas en máquinas de venta, del 15 al 20 de marzo.',
    'Servei 24 hores en el telèfon 900 46 10 46 del 15 al 20 de març.',
    '24-hour service at ticket machines from 15 to 20 March.',
  ])('is null for %s', (text) => {
    expect(allNightService(say(text), NOW)).toBeNull();
  });

  it('a phone or an app in another sentence changes nothing', () => {
    expect(allNightService(say('Servicio ininterrumpido del 15 al 20 de marzo. Más información en el 900 46 10 46 o en la app'), NOW)?.days).toHaveLength(5);
    expect(allNightService(say('Servicio ininterrumpido en metro y tranvía del 15 al 20 de marzo, consulta la app'), NOW)?.days).toHaveLength(5);
  });
});

describe('dates in the next sentence', () => {
  const fifteen = ['15', '16', '17', '18', '19'].map((d) => `202703${d}`);
  const titled = (title, body) => ({ ...say(''), texts: { es: { title, body } } });

  it('are read when that sentence starts with them', () => {
    expect(allNightService(say('Servicio ininterrumpido en Fallas. Del 15 al 20 de marzo.'), NOW)?.days).toEqual(fifteen);
    expect(allNightService(titled('Servicio ininterrumpido en Fallas.', 'Del 15 al 20 de marzo.'), NOW)?.days).toEqual(fifteen);
    expect(allNightService(titled('Servicio ininterrumpido en Fallas', 'Del 15 al 20 de marzo.'), NOW)?.days).toEqual(fifteen);
  });

  it('are not read further on, or later in that sentence', () => {
    expect(allNightService(say('Servicio ininterrumpido en Fallas. Consulta los horarios. Del 15 al 20 de marzo.'), NOW)).toBeNull();
    expect(allNightService(say('Servicio ininterrumpido en Fallas. Obras del 15 al 20 de marzo.'), NOW)).toBeNull();
    const { title } = fira.texts.es;
    expect(allNightService(say(`Obras en Colón. ${title}`), NOW)).toBeNull();
    expect(allNightService(say(`Servicio ininterrumpido en Fallas. ${title}`), NOW)).toBeNull();
  });
});

describe('a denial', () => {
  const dates = 'desde la noche del 31 de diciembre hasta la mañana del 1 de enero';

  it.each([
    `Servicio ininterrumpido ${dates} sin transbordos`,
    `Servicio ininterrumpido ${dates}, no te preocupes`,
  ])('is not: %s', (text) => {
    expect(allNightService(say(text), NOW)?.days).toEqual(['20261231']);
  });

  it('nor is an hour before the first date', () => {
    expect(allNightService(say('Servicio ininterrumpido desde las 5:00 del 15 de marzo hasta la madrugada del 20'), NOW)?.days).toHaveLength(5);
  });

  it.each([
    `No habrá servicio ininterrumpido ${dates}`,
    `Sin servicio ininterrumpido ${dates}`,
    `No se prestará servicio nocturno ininterrumpido ${dates}`,
    `Se cancela el servicio ininterrumpido ${dates}`,
    `El servicio ininterrumpido ${dates} queda suspendido`,
    `El servicio ininterrumpido ${dates} no se prestará`,
    `El servicio ininterrumpido ${dates} queda sin efecto`,
    'Sense servici ininterromput des de la nit del 31 de desembre fins la matinada de l´1 de gener',
    "Es cancel·la el servici ininterromput des de la nit del 31 de desembre fins la matinada de l'1 de gener",
    "El servici ininterromput des de la nit del 31 de desembre fins la matinada de l'1 de gener no s'oferirà",
    "El servici ininterromput des de la nit del 31 de desembre fins la matinada de l'1 de gener queda anul·lat",
    'There is no non-stop service from the evening of 31 December until the morning of 1 January',
    'The non-stop service from the evening of 31 December until the morning of 1 January will not run',
    'The non-stop service from the evening of 31 December until the morning of 1 January has been cancelled',
  ])('is: %s', (text) => {
    expect(allNightService(say(text), NOW)).toBeNull();
  });
});

describe('a long text', () => {
  it.each(['all night ', 'servicio 24 horas ', '.', 'del 1 ', 'no ', 'toda la noche del 1 de marzo. ', 'app ', ' '])('is read fast: %j', (part) => {
    const notice = say(`Servicio ininterrumpido ${part.repeat(Math.ceil(32_000 / part.length))}x`);
    const t0 = performance.now();
    allNightService(notice, NOW);
    expect(performance.now() - t0).toBeLessThan(100);
  });
});

describe('networkStatus with an All-night Service', () => {
  it('lists it unfolded with its own kind, and does not count it or raise the level', () => {
    const st = networkStatus([allNight], NOW);
    expect(st).toMatchObject({ level: 'normal', count: 0, folded: [] });
    expect(st.notices).toMatchObject([{ kind: 'allNight', group: 'allnight' }]);
  });
});
