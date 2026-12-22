import { describe, it, expect } from 'vitest';
import { createBoardTracker, createFeedTracker, gapBefore, summarize } from './boardRecorderCore.mjs';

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
    b.onBoard('65000', { trains: [train('1', 60), train('2', 5)] }, T0);
    const rows = b.onBoard('65000', { trains: [train('3', 90)] }, T0 + 4 * 60000);
    const gone = Object.fromEntries(rows.filter((r) => r.k === 'gone').map((r) => [r.key.split('|')[0], r]));
    expect(gone['1']).toMatchObject({ reason: 'vanished', leadMin: 56, first: T0, last: T0 });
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
      ...b.onBoard('65000', { trains: [train('7', 90)] }, T0 + 600000).map((r) => ({ ...r, conn: 1, connAt: T0, wire: 3000, text: 9000 })),
    ];
    const s = summarize(rows);
    expect(s.vanished).toMatchObject([{ key: '05071|' + new Date(T0 + 3600000).toISOString(), leadMin: 50 }]);
    expect(s.cancelled).toMatchObject([{ id: 'a', onAdif: true }]);
    expect(s.bytes).toMatchObject({ wire: 3000, text: 9000, minutes: 10, wirePerMin: 300 });
  });
});
