import { describe, it, expect } from 'vitest';
import { createBoardTracker, createFeedTracker, gapBefore, summarize, watchdogDue, refusalDue, GAP_MS } from './boardRecorderCore.mjs';

const T0 = Date.parse('2026-12-23T10:00:00Z');
const train = (n, depMin, extra = {}) => ({ commercial_id: [{ product: 'AVE', numbers: [n] }], technical_number_planif: n, departure_time: new Date(T0 + depMin * 60000).toISOString(), status: 'scheduled', delay_out: 0, platform: null, ...extra });
const kinds = (rows) => rows.map((r) => r.k);

describe('board tracker', () => {
  it('records a new train once and every change with its raw train', () => {
    const b = createBoardTracker();
    expect(kinds(b.onBoard('65000', { trains: [train('1', 60)] }, T0))).toEqual(['board', 'seen']);
    expect(kinds(b.onBoard('65000', { trains: [train('1', 60)] }, T0 + 30000))).toEqual(['board']);
    const rows = b.onBoard('65000', { trains: [train('1', 60, { status: 'running', delay_out: 5, extra_new_field: 'x' })] }, T0 + 60000);
    const c = rows.find((r) => r.k === 'change');
    expect(Object.keys(c.changed).sort()).toEqual(['delay_out', 'extra_new_field', 'status']);
    expect(c.raw.status).toBe('running');
  });

  it('ignores the countdown that ticks on every board', () => {
    const b = createBoardTracker();
    b.onBoard('65000', { trains: [train('1', 60, { countdown: 60 })] }, T0);
    expect(kinds(b.onBoard('65000', { trains: [train('1', 60, { countdown: 59 })] }, T0 + 1000))).toEqual(['board']);
  });

  it('calls a train vanished with its lead time, but departed when it left on time', () => {
    const b = createBoardTracker();
    b.onBoard('65000', { trains: [train('1', 60), train('2', 1)] }, T0);
    const rows = b.onBoard('65000', { trains: [train('3', 90)] }, T0 + 60000);
    const gone = Object.fromEntries(rows.filter((r) => r.k === 'gone').map((r) => [r.key.split('|')[0], r]));
    expect(gone['1']).toMatchObject({ reason: 'vanished', leadMin: 59, first: T0, last: T0 });
    expect(gone['2']).toMatchObject({ reason: 'departed' });
  });

  it('never calls a train gone when no list was received', () => {
    const b = createBoardTracker();
    b.onBoard('65000', { trains: [train('1', 60)] }, T0);
    expect(kinds(b.onBoard('65000', { trains: [] }, T0 + 60000))).toEqual(['empty']);
    expect(kinds(b.onBoard('65000', { trains: [train('1', 60)] }, T0 + 120000))).toEqual(['board']); // still known, not new
    expect(kinds(b.onBoard('03216', { trains: [] }, T0))).toEqual(['empty']);
  });

  it('measures an unanswered period', () => {
    expect(gapBefore(T0, T0 + 60000)).toBeNull();
    expect(gapBefore(T0, T0 + 600000)).toEqual({ from: T0, to: T0 + 600000, ms: 600000 });
  });
});

describe('feed tracker', () => {
  const ent = (id, rel) => ({ id, tripUpdate: { trip: { tripId: `${id}12026-12-21`, scheduleRelationship: rel } } });
  it('keeps first and last seen of a cancellation and ends it when it leaves a good answer', () => {
    const f = createFeedTracker();
    expect(kinds(f.onFeed('LD', { entity: [ent('05071', 'CANCELED'), ent('9', 'SCHEDULED')] }, T0, 10))).toEqual(['feed', 'cancel']);
    f.onFeed('LD', { entity: [ent('05071', 'CANCELED')] }, T0 + 60000, 10);
    expect(kinds(f.onFeed('LD', null, T0 + 120000, 0))).toEqual(['feed']); // failed poll ends nothing
    const end = f.onFeed('LD', { entity: [ent('9', 'SCHEDULED')] }, T0 + 180000, 10).find((r) => r.k === 'cancel_end');
    expect(end).toMatchObject({ id: '05071', first: T0, last: T0 + 60000 });
  });
  it('ends what is open at a clean stop', () => {
    const f = createFeedTracker();
    f.onFeed('LD', { entity: [ent('1', 'CANCELED')] }, T0, 1);
    expect(f.close(T0 + 1)).toMatchObject([{ k: 'cancel_end', id: '1', open: true }]);
  });
});

describe('summarize', () => {
  it('reports vanished trains, cancellations against the Adif list and bytes per minute', () => {
    const b = createBoardTracker();
    const f = createFeedTracker();
    const rows = [
      ...b.onBoard('65000', { trains: [train('05071', 60)] }, T0).map((r) => ({ ...r, conn: 1, connAt: T0, wire: 1000, text: 4000 })),
      ...f.onFeed('LD', { entity: [{ id: 'a', tripUpdate: { trip: { tripId: '0507112026-12-21', scheduleRelationship: 'CANCELED' } } }] }, T0, 5),
      ...b.onBoard('65000', { trains: [train('7', 90)] }, T0 + 60000).map((r) => ({ ...r, conn: 1, connAt: T0, wire: 3000, text: 9000 })),
    ];
    const s = summarize(rows);
    expect(s.vanished).toMatchObject([{ key: '05071|' + new Date(T0 + 3600000).toISOString(), leadMin: 59 }]);
    expect(s.cancelled).toMatchObject([{ id: 'a', onAdif: true }]);
    expect(s.bytes).toMatchObject({ wire: 3000, text: 9000, minutes: 1, wirePerMin: 3000 });
  });
});

describe('board tracker, review fixes', () => {
  it('calls a train that was last seen before a gap unknown, not vanished or departed', () => {
    const b = createBoardTracker();
    b.onBoard('65000', { trains: [train('1', 60)] }, T0);
    const gone = b.onBoard('65000', { trains: [train('3', 90)] }, T0 + GAP_MS + 1000).find((r) => r.k === 'gone');
    expect(gone.reason).toBe('unknown');
  });
  it('gives the second of two trains with one number and time its own stable key', () => {
    const b = createBoardTracker();
    const two = { trains: [train('1', 60), train('1', 60, { platform: '2' })] };
    const rows = b.onBoard('65000', two, T0);
    const keys = rows.filter((r) => r.k === 'seen').map((r) => r.key);
    expect(new Set(keys).size).toBe(2);
    expect(kinds(b.onBoard('65000', two, T0 + 30000))).toEqual(['board']);
  });
  it('marks trains of the first board of a run', () => {
    const b = createBoardTracker();
    expect(b.onBoard('65000', { trains: [train('1', 60)] }, T0)[1].atStart).toBe(true);
    expect(b.onBoard('65000', { trains: [train('1', 60), train('2', 70)] }, T0 + 1000)[1].atStart).toBeFalsy();
  });
});

describe('feed tracker, review fixes', () => {
  const ent = (tripId, rel, stu) => ({ id: tripId, tripUpdate: { trip: { tripId, scheduleRelationship: rel }, ...(stu && { stopTimeUpdate: stu }) } });
  it('keeps CANCELED and SKIPPED only, not NO_DATA', () => {
    const f = createFeedTracker();
    const rows = f.onFeed('CI', { entity: [ent('1', 'SCHEDULED', [{ stopId: 'a', scheduleRelationship: 'NO_DATA' }]), ent('2', 'SCHEDULED', [{ stopId: 'a', scheduleRelationship: 'SKIPPED' }])] }, T0, 1);
    expect(rows.filter((r) => r.k === 'cancel').map((r) => r.kind)).toEqual(['STOP_SKIPPED']);
  });
  it('writes a change row only when relationships change, not when a delay moves', () => {
    const f = createFeedTracker();
    const e = (delay, rel) => ent('0507112026-12-21', rel, [{ stopId: 'a', arrival: { delay }, scheduleRelationship: 'SKIPPED' }]);
    f.onFeed('LD', { entity: [e(0, 'CANCELED')] }, T0, 1);
    expect(kinds(f.onFeed('LD', { entity: [e(300, 'CANCELED')] }, T0 + 1, 1))).toEqual(['feed']);
    expect(kinds(f.onFeed('LD', { entity: [e(300, 'SCHEDULED')] }, T0 + 2, 1))).toContain('cancel_change');
  });
  it('stores the other parts of a cancelled train number and records when that set changes', () => {
    const f = createFeedTracker();
    const feed = (rel2) => ({ entity: [ent('0507112026-12-21', 'CANCELED'), ent('0507122026-12-21', rel2), ent('0900012026-12-21', 'SCHEDULED')] });
    const first = f.onFeed('LD', feed('SCHEDULED'), T0, 1).find((r) => r.k === 'cancel');
    expect(first.parts).toEqual([{ tripId: '0507122026-12-21', rel: 'SCHEDULED' }]);
    expect(kinds(f.onFeed('LD', feed('SCHEDULED'), T0 + 1, 1))).toEqual(['feed']);
    const rows = f.onFeed('LD', feed('CANCELED'), T0 + 2, 1);
    expect(rows.find((r) => r.k === 'cancel_parts').parts).toEqual([{ tripId: '0507122026-12-21', rel: 'CANCELED' }]);
  });
  it('marks a cancellation of the first poll of a run', () => {
    const f = createFeedTracker();
    expect(f.onFeed('LD', { entity: [ent('0507112026-12-21', 'CANCELED')] }, T0, 1).find((r) => r.k === 'cancel').atStart).toBe(true);
    expect(f.onFeed('LD', { entity: [ent('0507112026-12-21', 'CANCELED'), ent('0600012026-12-21', 'CANCELED')] }, T0 + 1, 1).find((r) => r.id === '0600012026-12-21').atStart).toBeFalsy();
  });
});

describe('watchdog and refusal timing', () => {
  it('fires after 5 minutes without a board, counted from the last board or reset', () => {
    expect(watchdogDue(T0, 0, T0 + 299000)).toBe(false);
    expect(watchdogDue(T0, 0, T0 + 300000)).toBe(true);
    expect(watchdogDue(T0, T0 + 200000, T0 + 300000)).toBe(false);
  });
  it('stops for no board only 5 minutes after the first error', () => {
    expect(refusalDue(null, T0)).toBe(false);
    expect(refusalDue(T0, T0 + 299000)).toBe(false);
    expect(refusalDue(T0, T0 + 300000)).toBe(true);
  });
});

describe('summarize, review fixes', () => {
  const start = (t) => ({ k: 'start', t });
  const cancel = (t, extra = {}) => ({ k: 'cancel', t, feed: 'LD', id: 'a', tripId: '0507112026-12-21', kind: 'CANCELED', ...extra });
  const seen = (t, extra = {}) => ({ k: 'seen', t, st: '65000', key: '05071|d1', numbers: ['05071'], tech: '05071', dep: 'd1', company: 'Renfe', status: 'scheduled', observation: '', ...extra });
  it('does not merge connections of two runs', () => {
    const b = (t, wire) => ({ k: 'board', t, st: '65000', conn: 1, connAt: T0, wire, text: wire });
    const s = summarize([start(T0), b(T0 + 60000, 100), start(T0 + 1e6), { ...b(T0 + 1e6 + 60000, 50), connAt: T0 + 1e6 }]);
    expect(s.bytes.wire).toBe(150);
  });
  it('keeps the first time of a cancellation and shows each episode, unknown end after a crash', () => {
    const s = summarize([start(T0), cancel(T0 + 1000), { k: 'cancel_end', t: T0 + 90000, feed: 'LD', id: 'a', first: T0 + 1000, last: T0 + 30000 }, cancel(T0 + 120000), start(T0 + 1e6), cancel(T0 + 1e6 + 1000, { atStart: true })]);
    const c = s.cancelled[0];
    expect(c.first).toBe(T0 + 1000);
    expect(c.episodes.map((e) => e.end)).toEqual(['cleared', 'unknown', 'unknown']);
    expect(c.episodes[0].last).toBe(T0 + 30000);
    expect(c.episodes[2].atStart).toBe(true);
  });
  it('lists the Adif departures of a cancelled number and when each left the list', () => {
    const s = summarize([start(T0), seen(T0), cancel(T0 + 1000), { k: 'gone', t: T0 + 5000, st: '65000', key: '05071|d1', reason: 'vanished', leadMin: 50, last: T0, status: 'scheduled' }]);
    expect(s.cancelled[0].adif).toMatchObject([{ st: '65000', dep: 'd1', left: { t: T0 + 5000, reason: 'vanished' } }]);
  });
  it('does not report a vanished train that comes back, and counts it', () => {
    const gone = { k: 'gone', t: T0 + 5000, st: '65000', key: '05071|d1', reason: 'vanished', leadMin: 50, last: T0, status: 'scheduled' };
    const s = summarize([start(T0), seen(T0), gone, seen(T0 + 9000)]);
    expect(s.vanished).toEqual([]);
    expect(s.cameBack).toBe(1);
  });
  it('tallies status and notes per company and counts entities present at the start', () => {
    const s = summarize([start(T0), seen(T0, { company: 'Iryo', status: 'running', observation: 'Por carretera', atStart: true }), seen(T0, { company: 'Renfe', key: 'k2' })]);
    expect(s.status).toEqual({ Iryo: { running: 1 }, Renfe: { scheduled: 1 } });
    expect(s.observation).toEqual({ Iryo: { 'Por carretera': 1 } });
    expect(s.atStart).toEqual({ '65000': 1 });
  });
});

it('stores the other parts of a cancelled Valencia train, by the app\'s own train number', () => {
  const ent = (id, tripId, scheduleRelationship) => ({ id, tripUpdate: { trip: { tripId, scheduleRelationship } } });
  const rows = createFeedTracker().onFeed('CI', { entity: [ent('a', '4054L24270C1', 'CANCELED'), ent('b', '4055L24270C1', 'SCHEDULED'), ent('c', '4054L24271C1', 'SCHEDULED')] }, 1, 1);
  expect(rows.find((r) => r.k === 'cancel').parts).toEqual([{ tripId: '4055L24270C1', rel: 'SCHEDULED' }]);
});
