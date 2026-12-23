// The daily report of the Usage Log (ADR-0029): SQL counts yesterday's events, reportText turns the numbers into one
// Telegram message (also used by `npm run usage`, #324), and runDailyReport sends it and prunes the log.
import { escapeClip, escapeHtml } from '../../netlify/functions/feedback.js';
import { callTelegram } from '../../netlify/functions/telemetry.js';
import { madridDay } from '../../src/utils/operatorNotices.js';

const LIMIT = 4096;
const KEEP_DAYS = 90;
const AVERAGE_DAYS = 7;
// What the app sends by itself, without anyone using it: not a Session.
const USED = "type NOT IN ('incident','api_trouble')";
// Distinct Sessions; an event without a Session (an older installed app) counts as one, so it does not vanish. Not
// used for the features: their share is of the known Sessions.
const UNITS = 'COUNT(DISTINCT session) + COALESCE(SUM(session IS NULL), 0)';
const PLACE = "(type = 'station_access' OR (type = 'feature_open' AND json_extract(detail, '$.feature') IN ('bus_stop', 'renfe_station')))";
const FEATURE = `CASE type
  WHEN 'feature_open' THEN json_extract(detail, '$.feature')
  WHEN 'station_access' THEN 'metro_station'
  WHEN 'map_pin' THEN 'map_pin'
  WHEN 'route' THEN 'route_' || COALESCE(json_extract(detail, '$.stage'), 'opened')
  WHEN 'feedback' THEN 'feedback' END`;
const FEATURE_LABELS = {
  metro_station: 'Metro station', map_pin: 'Map pin', route_opened: 'Route opened', route_started: 'Route started',
  feedback: 'Feedback', bus_stop: 'Bus stop', bus_line: 'Bus line', renfe_station: 'Renfe station', renfe_train: 'Renfe train',
  flight_board: 'Flight Board', network_status: 'Network Status', search: 'Search', locate: 'Locate', timetable: 'Timetable', dashboard: 'Dashboard',
};

const NEED_LABELS = { no_journey: 'No journey found', no_results: 'Search without results' };
const REASON_LABELS = { regional_only: 'regional trains only', no_stop_near: 'no stop near' };
const needText = (x, e) => {
  const need = NEED_LABELS[x.name] ?? x.name ?? 'Unknown'; // an event without a name must not print "null"
  const reason = x.name === 'no_journey' ? REASON_LABELS[x.reason] : null; // no_journey says it all; an unknown reason is not printed
  return `${e(need, 30)}${reason ? ` (${reason})` : ''}`;
};

/** The date n calendar days after `day`; subtracting 24 h from a time is wrong on the days the clock changes. */
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** One Madrid day's numbers as plain objects, from one batch of SQL statements. */
export async function readDay(db, day) {
  const q = (sql, ...args) => db.prepare(sql).bind(...args);
  const list = (cols, extra, tail) => q(`SELECT ${cols}, ${UNITS} AS n FROM events WHERE day = ? ${extra} GROUP BY ${tail}`, day);
  const [totals, before, platforms, langs, features, places, routes, unmet, feedbackCount, feedback, incidents, troubles] = await db.batch([
    q(`SELECT COUNT(*) AS events, COUNT(DISTINCT CASE WHEN ${USED} THEN session END) AS sessions,
        COALESCE(SUM(session IS NULL), 0) AS noSession FROM events WHERE day = ?`, day),
    q(`SELECT COUNT(DISTINCT day || '/' || session) AS n, (SELECT MIN(day) FROM events) AS first FROM events WHERE day >= ? AND day < ? AND ${USED}`, addDays(day, -AVERAGE_DAYS), day),
    list("COALESCE(platform, 'unknown') AS name", `AND ${USED}`, '1 ORDER BY n DESC, name LIMIT 5'),
    list("COALESCE(lang, 'unknown') AS name", `AND ${USED}`, '1 ORDER BY n DESC, name LIMIT 5'),
    q(`SELECT f AS name, COUNT(DISTINCT session) AS n FROM (SELECT session, ${FEATURE} AS f FROM events WHERE day = ?) WHERE f IS NOT NULL GROUP BY f HAVING n > 0 ORDER BY n DESC, f`, day),
    list(`name, ${FEATURE} AS kind`, `AND name IS NOT NULL AND ${PLACE}`, 'name, kind ORDER BY n DESC, name, kind LIMIT 10'),
    list('name', "AND name IS NOT NULL AND type = 'route'", 'name ORDER BY n DESC, name LIMIT 5'),
    list("name, COALESCE(json_extract(detail, '$.reason'), '') AS reason", "AND type = 'unmet_need'", 'name, reason ORDER BY n DESC, name, reason LIMIT 5'),
    q("SELECT COUNT(*) AS n FROM events WHERE day = ? AND type = 'feedback' AND json_extract(detail, '$.text') IS NOT NULL", day),
    q("SELECT json_extract(detail, '$.text') AS text FROM events WHERE day = ? AND type = 'feedback' AND json_extract(detail, '$.text') IS NOT NULL ORDER BY id LIMIT 20", day),
    q("SELECT COALESCE(name, 'unknown') AS name, COUNT(*) AS n FROM events WHERE day = ? AND type = 'incident' GROUP BY 1 ORDER BY n DESC, name LIMIT 3", day),
    q("SELECT COALESCE(name, 'unknown') AS name, COALESCE(json_extract(detail, '$.kind'), 'unknown') AS kind, COUNT(*) AS n FROM events WHERE day = ? AND type = 'api_trouble' GROUP BY 1, 2 ORDER BY n DESC, name, kind LIMIT 3", day),
  ]);
  const { events, sessions, noSession } = totals.results[0];
  const { n: previous, first } = before.results[0];
  // Days in between without events count as 0, but days before the log began do not exist.
  const days = first && first < day ? Math.min(AVERAGE_DAYS, Math.round((Date.parse(day) - Date.parse(first)) / 86400000)) : 0;
  return {
    day, events, sessions, noSession,
    average: days ? previous / days : null, averageDays: days,
    platforms: platforms.results, langs: langs.results, features: features.results, places: places.results,
    routes: routes.results, unmet: unmet.results,
    feedbackTotal: feedbackCount.results[0].n, feedback: feedback.results.map((r) => r.text),
    incidents: incidents.results, troubles: troubles.results,
  };
}

const section = (title, lines) => (lines.length ? `<b>${title}</b>\n${lines.join('\n')}` : null);

/** The report as Telegram HTML (only <b> and escaped text), under 4,096 characters. */
export function reportText(r) {
  const head = `<b>Xarxa usage, ${r.day}</b>`;
  if (!r.events) return `${head}\n\nNo events were recorded. If this repeats, check that the app and the Worker still send and store events.`;
  // One line per name, whatever the client sent, and a mark where text was cut.
  const e = (s, max) => {
    const line = String(s).replace(/[\s\p{Cc}]+/gu, ' ').trim();
    return escapeHtml(line).length > max ? `${escapeClip(line, max - 1)}…` : escapeHtml(line);
  };
  const ranked = (rows, max, label = (x) => e(x.name, max)) => rows.map((x) => `• ${label(x)}: ${x.n}`);

  const sessions = [`<b>Sessions:</b> ${r.sessions}${r.average == null ? '' : ` (average of the ${r.averageDays === 1 ? 'day' : `${r.averageDays} days`} before: ${Math.round(r.average * 10) / 10})`}`];
  if (r.noSession) sessions.push(`${r.noSession} events came without a Session (older app versions). Each counts as one below, but not in Features.`);
  const share = (n) => (r.sessions ? ` (${Math.round((n * 100) / r.sessions)}%)` : '');

  const before = [
    head, sessions.join('\n'),
    section('Platforms (Sessions)', ranked(r.platforms, 40)),
    section('Languages (Sessions)', ranked(r.langs, 20)),
    section('Features (Sessions, share of all Sessions)', r.features.map((x) => `• ${e(FEATURE_LABELS[x.name] ?? x.name, 30)}: ${x.n}${share(x.n)}`)),
    section('Top stations and stops (Sessions)', ranked(r.places, 0, (x) => `${e(x.name, 50)} (${FEATURE_LABELS[x.kind]})`)),
    section('Top routes (Sessions)', ranked(r.routes, 70)),
    section('Unmet Needs (Sessions)', ranked(r.unmet, 0, (x) => needText(x, e))),
  ].filter(Boolean);
  const errors = section('Errors (times)', [
    ...ranked(r.incidents, 80, (x) => `Incident ${e(x.name, 80)}`),
    ...ranked(r.troubles, 0, (x) => `API trouble ${e(x.name, 20)}, ${e(x.kind, 20)}`),
  ]);

  // Feedback takes what is left, because its length is the users' and cannot be planned.
  const used = [...before, errors].filter(Boolean).join('\n\n').length;
  const more = (n) => `…and ${n} more`;
  const title = '<b>Feedback</b>';
  // 4 for the blank line before the section, 2 for the line breaks after its title and before the last line.
  let room = LIMIT - used - 4 - title.length - more(r.feedbackTotal).length - 2;
  const lines = [];
  for (const text of r.feedback) {
    const line = `• ${e(text, 200)}`;
    if (line.length + 1 > room) break;
    lines.push(line);
    room -= line.length + 1;
  }
  if (r.feedbackTotal > lines.length) lines.push(more(r.feedbackTotal - lines.length));
  return [...before, section('Feedback', r.feedbackTotal ? lines : []), errors].filter(Boolean).join('\n\n');
}

/** Reports on the Madrid day before `now`, then deletes events older than 90 days, whatever happened before. */
export async function runDailyReport(env, now, send = callTelegram) {
  const db = env?.USAGE_DB;
  if (!db) return;
  const today = madridDay(now);
  let failure;
  try {
    const text = reportText(await readDay(db, addDays(today, -1)));
    if ((await send(env, 'sendMessage', { text, parse_mode: 'HTML' })) === false) throw new Error('Telegram did not accept the daily report');
  } catch (err) {
    failure = err;
  }
  try {
    await db.prepare('DELETE FROM events WHERE day < ?').bind(addDays(today, -KEEP_DAYS)).run();
  } catch (err) {
    failure ??= err;
  }
  if (failure) throw failure; // the run shows as failed in Cloudflare
}
