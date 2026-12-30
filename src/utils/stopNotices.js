// Notices that name a stop or Station (#499, ADR-0033 decision 11). The match is exact: an EMT stop by its number, a Metro or Renfe Station
// by its whole name (accents and case ignored, Spanish or Valencian), a Renfe one by the code the server gives. No match, no board.
import { clauses, fullText, noticeKind, noticePeriod, noticeActive, shownAs, madridDay, over, soonGroup } from './operatorNotices';
import { cleanSearchText, spellings } from './fuzzySearch';
import gtfs from '../data/gtfs_expanded.json';
import renfe from '../data/renfe/stations.json';

const plain = (s) => cleanSearchText(s).replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
// Longest first, so "Torrent Avinguda" is never read as "Torrent".
const names = (list) => list.flatMap((name) => spellings(name).map((s) => [plain(s), name])).sort((a, b) => b[0].length - a[0].length);
const METRO = names(gtfs.features.filter((f) => f.geometry.type === 'Point').map((f) => f.properties.name));
// The Valencia termini as texts call them, beside their own names.
const TERMINI = [['valencia nord', 'València-Estació del Nord'], ['valencia norte', 'València-Estació del Nord'], ['joaquin sorolla', 'València-Joaquín Sorolla']];
const RENFE = [...names(renfe.map((s) => s.name)), ...TERMINI].sort((a, b) => b[0].length - a[0].length);
const RENFE_NAME = new Map(renfe.map((s) => [s.id.replace('renfe:', ''), s.name]));

const AFTER_WORD = /(?<![a-z])(?:(?:estacion(?:es)?|estacio(?:ns)?|stations? (?:of|at))(?: (?:de|del|d))?|(ascensor(?:es)?) (?:de|del|d)) /g;
// "Ascensor de X" only when the name ends there or its state follows: "ascensor de Colón a la calle…" names no Station.
const LIFT_STATE = /^(?:$| (?:fuera|fora|averiad|averiat|sin |sense |no |esta|out ))/;
const BEFORE_WORD = /(?=(?: metro)? stations?(?![a-z]))/g;
const SHUT = /(?<![a-z])(?:cerrad|cerrar|cierre|tancad|tancar|tancament|clos(?:ed|ure|es)|fuera de servicio|fora de serve?i|out of service)/g;
// "No estará cerrada", "no se cerrará": the Station stays open.
const STAYS = /(?<![a-z])(?:no|not|ni|won't) (?:(?:se|es|va|a|estara|estaran|sera|seran|permanecera|permaneceran|quedara|quedaran|romandra|romandran|esta|estan|estar|ser|be|will) ){0,3}$/;
const ends = (text, at) => !/[a-z0-9]/.test(text[at] ?? '');

/** The Station names one clause speaks of: "Beniferri: …", "la estación de X (y Y)", "ascensor de X", "X (and Y) station(s)". */
function named(clause, table) {
  const found = [];
  const head = clause.includes(':') && plain(clause.slice(0, clause.indexOf(':')));
  if (head) found.push(...table.filter(([s]) => s === head).map(([, name]) => name));
  const text = plain(clause).replace(/(estaci(?:on|o)) del (?:norte|nord)(?![a-z])/g, '$1 valencia nord');
  for (const word of text.matchAll(AFTER_WORD)) {
    let at = word.index + word[0].length;
    for (;;) {
      const hit = table.find(([s]) => text.startsWith(s, at) && ends(text, at + s.length));
      if (!hit || (word[1] && !LIFT_STATE.test(text.slice(at + hit[0].length)))) break;
      found.push(hit[1]);
      const more = /^(?:,| y| i| and)(?: de| d)? /.exec(text.slice(at + hit[0].length));
      if (!more) break;
      at += hit[0].length + more[0].length;
    }
  }
  for (const word of text.matchAll(BEFORE_WORD)) {
    let before = text.slice(0, word.index);
    const list = [];
    for (;;) {
      const hit = table.find(([s]) => before.endsWith(s) && ends(before, before.length - s.length - 1));
      if (!hit) break;
      list.push(hit[1]);
      before = before.slice(0, -hit[0].length);
      const more = /(?:,? (?:and|y|i)|,) $/.exec(before.slice(-8));
      if (!more) break;
      before = before.slice(0, -more[0].length);
    }
    // "between X and Y stations" is a stretch of line, not two Stations.
    if (!/(?<![a-z])(?:between|entre) $/.test(before.slice(-9))) found.push(...list);
  }
  return found;
}

const textsOf = (n) => Object.values(n.texts ?? {}).flatMap((t) => clauses(fullText(t)));
// A lift is at the Station it names; anything else must say there that it is closed, not only name it.
const saysStation = (n, kind, table, name) => textsOf(n).some((c) => (kind === 'access' || [...c.matchAll(SHUT)].some((m) => !STAYS.test(c.slice(Math.max(0, m.index - 60), m.index)))) && named(c, table).includes(name));

// "La parada 1683", "Las paradas nº 680 y 1683"; only the plural takes a list. A number followed by a month, a unit or more digits is something else.
const NUMBER = '(?:(?:numero|num|n[º°]|nro) ?)?\\d{1,4}(?!\\d)';
const STOPS = new RegExp(`(?<![a-z])(?:(?:paradas|parades) ${NUMBER}(?:(?:, ?| (?:y|i) (?:la )?)${NUMBER})*|parada ${NUMBER})`, 'g');
// "Utilicen la parada 383": the stop to use instead is not the one the notice is about. "No utilicen la parada 1683" is.
const INSTEAD = /(?<![a-z])(?:(?<!(?:no|sin) (?:\w+ ){0,2})(?:utilicen|utilice|utilizar|utilizad|utilitzeu|utilitzen|utilitzar|usen|usar|useu|use|dirijanse|dirigirse|acudan|acudir|adreceu-vos)(?![a-z])[^,.]{0,40}|alternativ[ao]s?(?: es| son)?:? (?:la |las )?)$/;
const NOT_A_STOP = /^(?:[/:.,]\d| ?(?:de |d')?(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|gener|febrer|marc|maig|juny|juliol|agost|setembre|desembre)| ?(?:h(?![a-z])|horas|hores|metros|metres|min))/;
const saysStop = (n, code) => textsOf(n).some((c) => [...c.matchAll(STOPS)]
  .some((m) => !NOT_A_STOP.test(c.slice(m.index + m[0].length)) && !INSTEAD.test(c.slice(Math.max(0, m.index - 80), m.index)) && m[0].match(/\d+/g).includes(code)));

const PLACE = {
  emt: (n, _kind, code) => saysStop(n, code),
  metrovalencia: (n, kind, name) => saysStation(n, kind, METRO, name),
  renfe: (n, kind, code) => (n.stops ? n.stops.includes(code) : saysStation(n, kind, RENFE, RENFE_NAME.get(code))),
};

/** The notices of `network` about the stop `place` (EMT stop number, Metro Station name or Renfe code), in force at `now`
 *  or on the Service Day `day` (YYYYMMDD), whatever their age. `here`: the words are about this stop, not about a line. */
export function stopNoticesAt(notices, network, place, now, { day } = {}) {
  const says = PLACE[network];
  if (!says || !place) return [];
  const shown = day && `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`;
  return (notices ?? []).flatMap((raw) => {
    const period = noticePeriod(raw);
    const { start, end } = period;
    const inForce = shown
      ? (start === null || madridDay(start) <= shown) && (end === null || madridDay(end) >= shown)
      : noticeActive(raw, now);
    if (!inForce || over(period, now)) return [];
    const n = shownAs(raw, period);
    const kind = noticeKind(n);
    if (!['disruption', 'change', 'access'].includes(kind) || !says(n, kind, String(place))) return [];
    return [{ ...n, kind, here: true, group: soonGroup(start, now) ?? (kind === 'disruption' ? 'disruption' : 'older') }];
  });
}
