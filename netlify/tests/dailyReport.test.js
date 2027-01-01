import { describe, it, expect, vi, afterEach } from 'vitest';
import { memoryD1 } from '../../server/usage/memoryD1.js';
import { readDay, reportText, runDailyReport } from '../../server/usage/dailyReport.js';
import { callTelegram } from '../functions/telemetry.js';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const DAY = '2026-12-22';
const insert = (db, e) => db.prepare('INSERT INTO events (at, day, session, type, name, platform, lang, detail) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  .bind(`${e.day ?? DAY}T10:00:00Z`, e.day ?? DAY, e.session === undefined ? 'sess0001' : e.session, e.type, e.name ?? null, e.platform ?? 'Web Desktop', e.lang ?? 'es-ES', e.detail ? JSON.stringify(e.detail) : null).run();
const feature = (feature, session, name = null) => ({ type: 'feature_open', name, session, detail: { feature } });

async function sampleDb() {
  const db = memoryD1();
  const rows = [
    { type: 'user_visit', session: 's1', platform: 'iOS', lang: 'en-GB' },
    { type: 'user_visit', session: 's2' },
    { type: 'user_visit', session: 's3' },
    { type: 'station_access', session: 's1', name: 'Xàtiva' },
    { type: 'station_access', session: 's1', name: 'Xàtiva' }, // the same Session twice counts once
    { type: 'station_access', session: 's2', name: 'Xàtiva' },
    { type: 'station_access', session: null, name: 'Àngel Guimerà' }, // an old app
    feature('bus_stop', 's2', 'Colón'), feature('renfe_station', 's3', 'Joaquín Sorolla'), feature('flight_board', 's3'),
    { type: 'map_pin', session: 's1', detail: { lat: 39.469, lng: -0.376 } },
    { type: 'route', session: 's1', name: 'Xàtiva → Benimaclet', detail: { stage: 'opened' } },
    { type: 'route', session: 's1', name: 'Xàtiva → Benimaclet', detail: { stage: 'started' } },
    { type: 'route', session: 's2', name: 'Xàtiva → Benimaclet', detail: { stage: 'opened' } },
    { type: 'unmet_need', session: 's2', name: 'no_journey', detail: { reason: 'too far' } },
    { type: 'unmet_need', session: 's3', name: 'no_results' },
    { type: 'feedback', session: 's1', detail: { text: 'Great <app> & more' } },
    { type: 'incident', session: 'robot', name: 'TypeError: x is undefined' },
    { type: 'incident', session: null, name: 'TypeError: x is undefined' },
    { type: 'api_trouble', session: 'robot', name: 'bus', detail: { kind: 'blocked' } },
    // the 7 days before: first event 3 days earlier, so the average divides by 3
    { type: 'user_visit', day: '2026-12-19', session: 'a' }, { type: 'user_visit', day: '2026-12-19', session: 'b' },
    { type: 'user_visit', day: '2026-12-21', session: 'a' },
  ];
  for (const r of rows) await insert(db, r);
  return db;
}

describe('readDay', () => {
  it('counts Sessions, not events, and leaves out what the app sends by itself', async () => {
    const n = await readDay(await sampleDb(), DAY);
    expect(n).toMatchObject({ sessions: 3, noSession: 2, events: 20 });
    expect(n.average).toBe(1); // 3 Sessions in 3 days
    expect(n.platforms).toEqual([{ name: 'Web Desktop', n: 4 }, { name: 'iOS', n: 1 }].map((x) => expect.objectContaining(x)));
  });
  it('lists Android Play and Android Native as platforms of their own', async () => {
    const db = memoryD1();
    await insert(db, { type: 'user_visit', session: 'p1', platform: 'Android Play' });
    await insert(db, { type: 'user_visit', session: 'p2', platform: 'Android Play' });
    await insert(db, { type: 'user_visit', session: 'a1', platform: 'Android Native' });
    const n = await readDay(db, DAY);
    expect(n.platforms).toEqual([{ name: 'Android Play', n: 2 }, { name: 'Android Native', n: 1 }].map((x) => expect.objectContaining(x)));
  });
  it('counts places, routes, features and Unmet Needs per Session, keeping events without a Session', async () => {
    const n = await readDay(await sampleDb(), DAY);
    expect(n.places.map((p) => [p.name, p.n])).toEqual([['Xàtiva', 2], ['Colón', 1], ['Joaquín Sorolla', 1], ['Àngel Guimerà', 1]]);
    expect(n.routes.map((p) => [p.name, p.n])).toEqual([['Xàtiva → Benimaclet', 2]]);
    expect(Object.fromEntries(n.features.map((f) => [f.name, f.n]))).toMatchObject({ metro_station: 2, map_pin: 1, route_opened: 2, route_started: 1, bus_stop: 1, flight_board: 1, feedback: 1 });
    expect(n.unmet.map((u) => [u.name, u.reason, u.n])).toEqual([['no_journey', 'too far', 1], ['no_results', '', 1]]);
    expect(n.incidents).toEqual([{ name: 'TypeError: x is undefined', n: 2 }]);
    expect(n.troubles).toEqual([{ name: 'bus', kind: 'blocked', n: 1 }]);
    expect(n.feedback).toBeUndefined(); // the texts are not read at all
  });
  it('has no average without an earlier day, and divides by at most 7 days', async () => {
    const db = memoryD1();
    await insert(db, { type: 'user_visit' });
    expect((await readDay(db, DAY)).average).toBeNull();
    await insert(db, { type: 'user_visit', day: '2026-11-01' });
    await insert(db, { type: 'user_visit', day: '2026-12-20', session: 'z' });
    expect((await readDay(db, DAY)).average).toBeCloseTo(1 / 7);
  });
});

describe('reportText', () => {
  it('tells a metro and a Renfe station with one name apart, and lists no feature with 0 Sessions', async () => {
    const db = memoryD1();
    await insert(db, { type: 'station_access', session: null, name: 'Xàtiva' });
    await insert(db, feature('renfe_station', 's1', 'Xàtiva'));
    const text = reportText(await readDay(db, DAY));
    expect(text).toContain('• Xàtiva (Metro station): 1');
    expect(text).toContain('• Xàtiva (Renfe station): 1');
    expect(text).not.toMatch(/: 0/);
  });
  it('keeps a name on one line and marks a cut text', async () => {
    const db = memoryD1();
    await insert(db, { type: 'station_access', name: 'A\n• Fake: 9' });
    const text = reportText(await readDay(db, DAY));
    expect(text).toContain('• A • Fake: 9 (Metro station): 1');
  });
  it('writes the sections in order and leaves out the empty ones', async () => {
    const text = reportText(await readDay(await sampleDb(), DAY));
    const at = ['Sessions:', '<b>Platforms', '<b>Languages', '<b>Features', '<b>Top stations', '<b>Top routes', '<b>Unmet Needs', '<b>Feedback', '<b>Errors'].map((s) => text.indexOf(s));
    expect(at.every((x, i) => x >= 0 && (i === 0 || x > at[i - 1]))).toBe(true);
    expect(text).toContain('<b>Sessions:</b> 3 (average of the 3 days before: 1)');
    expect(text).toContain('<b>Feedback:</b> 1 message\n');
    expect(text).not.toContain('Great');
    expect(text).toContain('2 events came without a Session');
    const small = reportText({ ...(await readDay(memoryD1(), DAY)), events: 1, sessions: 1 });
    expect(small).not.toMatch(/Platforms|Features|Feedback|Errors|Unmet/);
  });
  it('still reports a day without events', async () => {
    expect(reportText(await readDay(memoryD1(), DAY))).toContain('No events were recorded');
  });
  it('names Unmet Needs and their reasons in words, and never prints null', () => {
    const base = { day: DAY, events: 5, sessions: 3, noSession: 0, average: null, platforms: [], langs: [], features: [], places: [], routes: [], incidents: [], troubles: [], feedbackTotal: 0 };
    const text = reportText({ ...base, unmet: [
      { name: 'no_journey', reason: 'no_stop_near', n: 2 }, { name: 'no_journey', reason: 'regional_only', n: 1 },
      { name: 'no_journey', reason: 'no_journey', n: 1 }, { name: 'no_results', reason: '', n: 4 }, { name: null, reason: '', n: 1 },
    ] });
    expect(text).toContain('• No journey found (no stop near): 2');
    expect(text).toContain('• No journey found (regional trains only): 1');
    expect(text).toContain('• No journey found: 1');
    expect(text).toContain('• Search without results: 4');
    expect(text).not.toMatch(/null/);
  });

  it('stays under 4,096 characters with hostile and very long input in every section', () => {
    const hostile = '<b>&amp;"\'</b>&'.repeat(400);
    const row = (extra = {}) => ({ name: hostile, n: 99999, ...extra });
    const rows = (n, extra) => Array.from({ length: n }, () => row(extra));
    const report = reportText({
      day: DAY, events: 1e6, sessions: 12345, noSession: 77, average: 1234.56,
      platforms: rows(5), langs: rows(5), features: rows(14), places: rows(10), routes: rows(5),
      unmet: rows(5, { reason: hostile }), feedbackTotal: 500,
      incidents: rows(3), troubles: rows(3, { kind: hostile }),
    });
    expect(report.length).toBeLessThanOrEqual(4096);
    expect(report).toContain('<b>Feedback:</b> 500 messages');
    const plain = report.replace(/<\/?b>/g, '');
    expect(plain).not.toMatch(/[<>]/); // no user tag survives
    expect(plain).not.toMatch(/&(?!amp;|lt;|gt;)/); // no entity is cut or bare
    expect((report.match(/<b>/g) ?? []).length).toBe((report.match(/<\/b>/g) ?? []).length);
  });
});

describe('runDailyReport', () => {
  const NOW = Date.parse('2026-12-23T06:00:00Z'); // Madrid 07:00, so the report is about 2026-12-22
  const withOld = async () => {
    const db = memoryD1();
    await insert(db, { type: 'user_visit' });
    await insert(db, { type: 'user_visit', day: '2026-09-23' }); // 91 days before today: deleted
    await insert(db, { type: 'user_visit', day: '2026-09-24', session: 'keep' }); // 90 days: kept
    return db;
  };
  it('sends the report about yesterday and deletes events older than 90 days', async () => {
    const db = await withOld();
    const send = vi.fn(async () => true);
    await runDailyReport({ USAGE_DB: db }, NOW, send);
    expect(send.mock.calls[0][2].text).toContain('<b>Xarxa usage, 2026-12-22</b>');
    expect(send.mock.calls[0][2].parse_mode).toBe('HTML');
    expect(db.rows().map((r) => r.day)).toEqual([DAY, '2026-09-24']);
  });
  // Madrid clocks change on 2026-10-25 and 2027-03-28 (last Sundays, 01:00 UTC); the report is always about the Madrid day before the run.
  it.each([
    ['2027-03-28T06:00Z', '2027-03-27'], ['2027-03-29T06:00Z', '2027-03-28'], ['2026-10-25T06:00Z', '2026-10-24'], ['2026-10-26T06:00Z', '2026-10-25'],
    ['2027-03-27T23:30Z', '2027-03-27'], ['2027-03-28T22:30Z', '2027-03-28'], ['2026-10-24T23:30Z', '2026-10-24'], ['2026-10-25T23:30Z', '2026-10-25'],
    ['2027-01-01T06:00Z', '2026-12-31'], ['2026-12-31T23:30Z', '2026-12-31'],
  ])('run at %s reports Madrid day %s', async (now, day) => {
    const send = vi.fn(async () => true);
    await runDailyReport({ USAGE_DB: memoryD1() }, Date.parse(now), send);
    expect(send.mock.calls[0][2].text).toContain(`<b>Xarxa usage, ${day}</b>`);
  });
  it('fails after deleting when Telegram refuses or throws', async () => {
    for (const send of [async () => false, async () => { throw new Error('offline'); }]) {
      const db = await withOld();
      await expect(runDailyReport({ USAGE_DB: db }, NOW, send)).rejects.toThrow();
      expect(db.rows()).toHaveLength(2);
    }
  });
  it('fails after deleting when reading fails', async () => {
    const db = await withOld();
    const broken = { prepare: db.prepare, batch: async () => { throw new Error('d1 down'); } };
    const send = vi.fn();
    await expect(runDailyReport({ USAGE_DB: broken }, NOW, send)).rejects.toThrow('d1 down');
    expect(send).not.toHaveBeenCalled();
    expect(db.rows()).toHaveLength(2);
  });
  it('does nothing without USAGE_DB', async () => {
    const send = vi.fn();
    await runDailyReport({}, NOW, send);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('callTelegram result', () => {
  const live = () => { vi.stubEnv('VITEST', ''); vi.stubEnv('NODE_ENV', 'production'); };
  const env = { TELEGRAM_BOT_TOKEN: 'dummy', OWNER_CHAT_ID: '1' };
  it('is true when Telegram accepts, false when it refuses, fails or has no token', async () => {
    live();
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })));
    expect(await callTelegram(env, 'sendMessage', {})).toBe(true);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 400 })));
    expect(await callTelegram(env, 'sendMessage', {})).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await callTelegram(env, 'sendMessage', {})).toBe(false);
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '');
    expect(await callTelegram({}, 'sendMessage', {})).toBe(false);
  });
  it('sends nothing without a chat id', async () => {
    live();
    vi.stubEnv('OWNER_CHAT_ID', '');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await callTelegram({ TELEGRAM_BOT_TOKEN: 'dummy' }, 'sendMessage', {})).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});
