// A fixed JourneyPlan for tests and for building the UI before the router exists (#172).
// Sants Just i Pastor 103 -> Colón (the Station), Saturday 2026-11-28 at 18:00.
// Stop ids and names are real (gtfs_expanded.json, emt_stops.json, stop-timetables/L32.json); the
// departure times are illustrative, not read from the timetables. The router's real gate is #171.

const ORIGIN = { kind: 'user', name: 'Sants Just i Pastor 103', coordinates: [-0.3437, 39.4676] };
const AYORA = { kind: 'station', id: '122', name: 'Ayora', coordinates: [-0.3429694474, 39.4664268494] };
const COLON = { kind: 'station', id: '70', name: 'Colón', coordinates: [-0.3709277809, 39.4701461792] };
const BUS_AYORA = { kind: 'busStop', id: '1503', name: 'Sants Just i Pastor (imparell) - Metro Ayora', coordinates: [-0.342639, 39.468152] };
const CARRER_PAU = { kind: 'busStop', id: '2227', name: 'Carrer de la Pau', coordinates: [-0.372181, 39.473132] };

const AT = 18 * 60; // 1080

/** @type {import('./journeyShape').JourneyPlan} */
export const SAMPLE_JOURNEY_PLAN = {
  origin: ORIGIN,
  destination: COLON,
  serviceDate: '2026-11-28',
  plannedAtMin: AT,
  status: 'ok',
  journeys: [
    {
      id: 'w|metro:5,7:122>70',
      leaveMin: AT + 6,
      arriveMin: AT + 18,
      totalMin: 18,
      transfers: 0,
      walkMetres: 190,
      legs: [
        { type: 'walk', from: ORIGIN, to: AYORA, metres: 190, minutes: 5, platformMin: 2 },
        {
          type: 'ride',
          mode: 'metro',
          lines: ['5', '7'],
          headsign: 'Aeroport',
          from: AYORA,
          to: COLON,
          stopIds: ['122', '121', '120', '69', '70'],
          stopNames: ['Ayora', 'Amistat', 'Aragó', 'Alameda', 'Colón'],
          departMin: AT + 11,
          departLine: '7',
          departHeadsign: 'Torrent Avinguda',
          arriveMin: AT + 18,
          departures: [
            { atMin: AT + 1, live: true, line: '5', headsign: 'Aeroport' }, // missed: not catchable from here
            { atMin: AT + 11, live: true, line: '7', headsign: 'Torrent Avinguda' },
            { atMin: AT + 21, live: false, line: '5', headsign: 'Aeroport' },
            { atMin: AT + 31, live: false, line: '7', headsign: 'Torrent Avinguda' },
          ],
        },
      ],
    },
    {
      id: 'w|bus:32:1503>2227|w',
      leaveMin: AT + 5,
      arriveMin: AT + 30,
      totalMin: 30,
      transfers: 0,
      walkMetres: 140 + 455,
      legs: [
        { type: 'walk', from: ORIGIN, to: BUS_AYORA, metres: 140, minutes: 2, platformMin: 0 },
        {
          type: 'ride',
          mode: 'bus',
          lines: ['32'],
          headsign: "Plaça de l'Ajuntament",
          from: BUS_AYORA,
          to: CARRER_PAU,
          stopIds: ['1503', '135', '136', '137', '138', '227', '1039', '869', '870', '871', '872', '2404', '2227'],
          stopNames: [
            'Sants Just i Pastor (imparell) - Metro Ayora', 'Sants Just i Pastor - Humanista Furió', 'Sants Just i Pastor - Lleons',
            'Sants Just i Pastor (imparell) - Metro Amistat', 'Centre de Salut República Argentina', 'Ernest Ferrer - Polo y Peyrolón',
            'Ernest Ferrer - Aragó', 'Amadeu de Savoia - Suècia', 'Misser Mascó - Doctor Rodrígez Fornós', 'Misser Mascó - Doctor Moliner',
            'Misser Mascó - Monforte', 'Tetuan (interior)', 'Carrer de la Pau',
          ],
          departMin: AT + 7,
          departLine: '32',
          departHeadsign: "Plaça de l'Ajuntament",
          arriveMin: AT + 23,
          departures: [
            { atMin: AT + 7, live: true, line: '32', headsign: "Plaça de l'Ajuntament" },
            { atMin: AT + 20, live: true, line: '32', headsign: "Plaça de l'Ajuntament" },
            { atMin: AT + 33, live: false, line: '32', headsign: "Plaça de l'Ajuntament" },
          ],
        },
        { type: 'walk', from: CARRER_PAU, to: COLON, metres: 455, minutes: 7, platformMin: 0 },
      ],
    },
  ],
};
