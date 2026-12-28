// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import nord from './fixtures/adif/nord.json';
import sorolla from './fixtures/adif/sorolla.json';
import { adifBoardRows, madridDay, subscribeAdifBoard, setAdifSocketFactory, resetAdifBoardService } from './adifBoardService';

const at = (iso) => Date.parse(iso);

describe('adifBoardRows', () => {
  const nowMs = at('2026-12-22T10:00:00+01:00');
  const nordRows = adifBoardRows(nord, nowMs);
  const sorollaRows = adifBoardRows(sorolla, nowMs);

  it('drops arrivals and sorts departures by time', () => {
    expect(nordRows.map((r) => r.number)).toEqual(['01071', '24031', '24037']);
    expect(sorollaRows.map((r) => r.number)).toEqual(['06503', '05101', '06103']);
  });

  it('keeps the order of the scheduled time when a train is late, so the big times on the board run in order (#374)', () => {
    const [a, b] = nord.trains.filter((x) => x.class_stop !== 'destination');
    const late = { ...a, departure_time: '2026-12-22T10:05:00+01:00', delay_out: 30 };
    const early = { ...b, departure_time: '2026-12-22T10:10:00+01:00', delay_out: 0 };
    expect(adifBoardRows({ ...nord, trains: [early, late] }, nowMs).map((r) => r.scheduledMs)).toEqual([at('2026-12-22T10:05:00+01:00'), at('2026-12-22T10:10:00+01:00')]);
  });

  it('turns a Cercanías product into the line and keeps its train number', () => {
    expect(nordRows[2]).toMatchObject({
      number: '24037', product: 'C2', line: 'C2', company: 'Renfe',
      scheduledMs: at('2026-12-22T12:00:00+01:00'), delayMin: 0, platform: null, status: 'running',
    });
  });

  it('keeps every joined number of a train, for the search (#473)', () => {
    const t = nord.trains.find((x) => x.class_stop !== 'destination');
    const commercial_id = [{ ...t.commercial_id[0], numbers: ['05951', '34951'] }];
    expect(adifBoardRows({ ...nord, trains: [{ ...t, commercial_id, delay_out: 0, departure_time: '2026-12-22T11:00:00+01:00' }] }, nowMs)[0].numbers).toEqual(['05951', '34951']);
  });

  it('names the destination from the stations table', () => {
    expect(nordRows[2].destination).toBe('Alcoi');
    expect(nordRows[2].shortName).toBe('Alcoi');
    // Adif lists its spellings from the longest to the shortest; the last one is the short name (#372).
    expect(sorollaRows.map((r) => [r.destination, r.shortName])).toContainEqual(['Madrid Chamartín Clara Campoamor', 'Madrid Chamartín Cl.C.']);
  });

  it('reads delay and platform, and leaves line null for long-distance', () => {
    expect(nordRows[0]).toMatchObject({ product: 'EUROMED', line: null, delayMin: 15, platform: '2' });
  });

  it('carries the Service Note with extra spaces removed, and none for an empty or blank one (#285)', () => {
    const note = (observation) => adifBoardRows({ ...nord, trains: [{ ...nord.trains[0], delay_out: 0, departure_time: '2026-12-22T11:00:00+01:00', observation }] }, nowMs)[0].note;
    expect(note('Por carretera desde Xátiva')).toBe('Por carretera desde Xátiva');
    expect(note('Por obras, el recorrido se hace por carretera.    Per carretera · Por carretera')).toBe('Por obras, el recorrido se hace por carretera. Per carretera · Por carretera');
    expect(note('   ')).toBeNull();
    expect(note('')).toBeNull();
    expect(note(undefined)).toBeNull();
  });

  it('carries the sector of the platform, and drops a note that only repeats it', () => {
    const read = (extra) => { const { sector, note } = adifBoardRows({ ...nord, trains: [{ ...nord.trains[0], delay_out: 0, departure_time: '2026-12-22T11:00:00+01:00', ...extra }] }, nowMs)[0]; return [sector, note]; };
    expect(read({ sectors: ['D'], observation: 'SECTOR D' })).toEqual(['D', null]);
    expect(read({ sectors: ['C'], observation: "Por carretera desde L'Alcudia" })).toEqual(['C', "Por carretera desde L'Alcudia"]);
    expect(read({ sectors: ['A', 'B'] })[0]).toBe('AB');
    expect(read({ sectors: null, observation: 'SECTOR D' })).toEqual([null, 'SECTOR D']);
    expect(read({ sectors: [] })[0]).toBeNull();
  });

  it('keeps Iryo and Ouigo with their company', () => {
    expect(sorollaRows.find((r) => r.company === 'Iryo')).toMatchObject({ product: 'IRYO', number: '06103', platform: null });
    expect(sorollaRows.find((r) => r.company === 'Ouigo')).toMatchObject({ product: 'OUIGO', platform: '2' });
  });

  it('uses the first product of a two-product long-distance row', () => {
    expect(sorollaRows[1]).toMatchObject({ product: 'AVE', number: '05101', platform: '3' });
  });

  it('drops a train that has already left, counting its delay', () => {
    // EUROMED is scheduled 10:20 with 15 min delay: it leaves 10:35, so it is still shown at 10:30.
    expect(adifBoardRows(nord, at('2026-12-22T10:30:00+01:00')).map((r) => r.number)).toEqual(['01071', '24031', '24037']);
    expect(adifBoardRows(nord, at('2026-12-22T10:36:00+01:00')).map((r) => r.number)).toEqual(['24037']);
  });

  it('marks isLive: an origin train only with a delay or announced, an intermediate one when running', () => {
    const base = nord.trains.find((x) => x.class_stop !== 'destination');
    const live = (o) => adifBoardRows({ ...nord, trains: [{ ...base, delay_out: 0, announced: false, ...o }] }, nowMs)[0].isLive;
    expect(live({ class_stop: 'origin', status: 'running' })).toBe(false);
    expect(live({ class_stop: 'origin', status: 'running', announced: true })).toBe(true);
    expect(live({ class_stop: 'origin', status: 'running', delay_out: 5 })).toBe(true);
    expect(live({ class_stop: 'intermediate', status: 'running' })).toBe(true);
    expect(live({ class_stop: 'intermediate', status: 'scheduled' })).toBe(false);
  });

  it('returns no rows for a board without trains', () => {
    expect(adifBoardRows({ trains: [] }, nowMs)).toEqual([]);
    expect(adifBoardRows(null, nowMs)).toEqual([]);
  });
});

class FakeSocket {
  static all = [];
  constructor(url) {
    this.url = url;
    this.sent = [];
    this.closed = false;
    FakeSocket.all.push(this);
  }
  send(s) { this.sent.push(s); }
  close() { this.closed = true; }
  open() { this.onopen?.(); }
  receive(obj) { this.onmessage?.({ data: `${JSON.stringify(obj)}\x1e` }); }
  drop() { this.onclose?.(); }
  frames() { return this.sent.flatMap((s) => s.split('\x1e').filter(Boolean).map((f) => JSON.parse(f))); }
  invocations() { return this.frames().filter((f) => f.type === 1).map((f) => `${f.target}:${f.arguments[0]}`); }
  complete(target, code) {
    const f = this.frames().find((x) => x.type === 1 && x.target === target && x.arguments[0] === code);
    this.receive({ type: 3, invocationId: f.invocationId, result: null });
  }
  // Runs the whole join for a station: handshake, join, completion, get.
  handshake() { this.receive({}); }
  board(code, extra = {}) {
    this.receive({ type: 1, target: 'ReceiveMessage', arguments: [JSON.stringify({ station_settings: { code }, trains: [], ...extra })] });
  }
}

const connect = (...codes) => {
  const s = FakeSocket.all.at(-1);
  s.open();
  s.handshake();
  codes.forEach((c) => s.complete('JoinInfo', c));
  return s;
};

describe('subscribeAdifBoard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeSocket.all = [];
    resetAdifBoardService();
    setAdifSocketFactory((url) => new FakeSocket(url));
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });
  afterEach(() => {
    resetAdifBoardService();
    vi.useRealTimers();
  });

  it('opens the hub, sends the protocol handshake, then joins and waits before asking', () => {
    subscribeAdifBoard('65000', vi.fn(), vi.fn());
    const s = FakeSocket.all[0];
    expect(s.url).toBe('wss://info.adif.es/InfoStation');
    s.open();
    expect(s.sent[0]).toBe('{"protocol":"json","version":1}\x1e');
    s.handshake();
    expect(s.invocations()).toEqual(['JoinInfo:PRO-ECM-65000']);
    s.complete('JoinInfo', 'PRO-ECM-65000');
    expect(s.invocations()).toEqual(['JoinInfo:PRO-ECM-65000', 'GetLastMessage:PRO-ECM-65000']);
  });

  it('routes a board to the subscriber of its normalised code and reports live', () => {
    const onBoard = vi.fn();
    const onStatus = vi.fn();
    subscribeAdifBoard('03216', onBoard, onStatus);
    expect(onStatus).toHaveBeenLastCalledWith('connecting');
    const other = vi.fn();
    subscribeAdifBoard('65000', other, vi.fn());
    const s = connect('PRO-ECM-03216', 'PRO-ECM-65000');
    s.board('03216');
    expect(onBoard).toHaveBeenCalledTimes(1);
    expect(onBoard.mock.calls[0][0].station_settings.code).toBe('03216');
    expect(other).not.toHaveBeenCalled();
    expect(onStatus).toHaveBeenLastCalledWith('live');
  });

  it('shares one socket between two stations', () => {
    subscribeAdifBoard('65000', vi.fn(), vi.fn());
    const s = FakeSocket.all[0];
    s.open();
    s.handshake();
    subscribeAdifBoard('3216', vi.fn(), vi.fn());
    expect(FakeSocket.all).toHaveLength(1);
    expect(s.invocations()).toEqual(['JoinInfo:PRO-ECM-65000', 'JoinInfo:PRO-ECM-03216']);
  });

  it('asks again every 30 s while visible and pings every 15 s', () => {
    subscribeAdifBoard('3216', vi.fn(), vi.fn());
    const s = connect('PRO-ECM-03216');
    vi.advanceTimersByTime(30_000);
    expect(s.invocations().filter((i) => i.startsWith('GetLastMessage'))).toHaveLength(2);
    expect(s.frames().filter((f) => f.type === 6).length).toBeGreaterThanOrEqual(2);
  });

  it('closes when the last subscriber leaves, not before', () => {
    const a = subscribeAdifBoard('65000', vi.fn(), vi.fn());
    const b = subscribeAdifBoard('3216', vi.fn(), vi.fn());
    const s = connect('PRO-ECM-65000', 'PRO-ECM-03216');
    a();
    expect(s.closed).toBe(false);
    b();
    expect(s.closed).toBe(true);
    vi.advanceTimersByTime(120_000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it('closes when the page is hidden and reopens when visible', () => {
    const onStatus = vi.fn();
    subscribeAdifBoard('65000', vi.fn(), onStatus);
    const s = connect('PRO-ECM-65000');
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(s.closed).toBe(true);
    vi.advanceTimersByTime(120_000);
    expect(FakeSocket.all).toHaveLength(1);
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(FakeSocket.all).toHaveLength(2);
    expect(onStatus).toHaveBeenLastCalledWith('connecting');
  });

  it('reconnects twice with backoff, reports error, then retries every 30 s', () => {
    const onStatus = vi.fn();
    subscribeAdifBoard('65000', vi.fn(), onStatus);
    FakeSocket.all[0].open();
    FakeSocket.all[0].drop();
    expect(FakeSocket.all).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.all).toHaveLength(2);
    FakeSocket.all[1].drop();
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(3);
    FakeSocket.all[2].drop();
    expect(onStatus).toHaveBeenLastCalledWith('error');
    vi.advanceTimersByTime(29_000);
    expect(FakeSocket.all).toHaveLength(3);
    vi.advanceTimersByTime(1_000);
    expect(FakeSocket.all).toHaveLength(4);
  });

  it('ignores frames from a socket it already closed', () => {
    subscribeAdifBoard('65000', vi.fn(), vi.fn());
    const old = connect('PRO-ECM-65000');
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
    const fresh = FakeSocket.all[1];
    old.handshake();
    expect(fresh.invocations()).toEqual([]);
  });

  it('counts a hub that drops right after the handshake against the reconnect limit', () => {
    const onStatus = vi.fn();
    subscribeAdifBoard('65000', vi.fn(), onStatus);
    for (let i = 0; i < 3; i++) {
      connect();
      FakeSocket.all.at(-1).drop();
      vi.advanceTimersByTime(3_500);
    }
    expect(FakeSocket.all).toHaveLength(3);
    expect(onStatus).toHaveBeenLastCalledWith('error');
  });

  it('does not join a station twice for a second subscriber', () => {
    subscribeAdifBoard('65000', vi.fn(), vi.fn());
    const s = connect('PRO-ECM-65000');
    subscribeAdifBoard('65000', vi.fn(), vi.fn());
    expect(s.invocations().filter((i) => i.startsWith('JoinInfo'))).toHaveLength(1);
  });

  it('ignores malformed frames', () => {
    const onBoard = vi.fn();
    subscribeAdifBoard('65000', onBoard, vi.fn());
    const s = connect('PRO-ECM-65000');
    s.onmessage({ data: 'not json\x1e' });
    s.receive({ type: 1, target: 'ReceiveMessage', arguments: ['{broken'] });
    expect(onBoard).not.toHaveBeenCalled();
  });
});

describe('Adif rows over many trains and midnight (#284)', () => {
  const base = nord.trains.find((x) => x.class_stop !== 'destination');
  const train = (iso, extra = {}) => ({ ...base, departure_time: iso, delay_out: 0, ...extra });
  const rowsOf = (trains, nowIso) => adifBoardRows({ ...nord, trains }, at(nowIso));

  it('keeps every departure, however many', () => {
    const trains = Array.from({ length: 90 }, (_, i) => train(new Date(at('2026-12-22T11:00:00+01:00') + i * 600_000).toISOString()));
    expect(rowsOf(trains, '2026-12-22T10:00:00+01:00')).toHaveLength(90);
  });

  it('gives two rows of one train number and time different keys, the same on the next call', () => {
    const trains = [train('2026-12-22T11:00:00+01:00'), train('2026-12-22T11:00:00+01:00')];
    const keys = rowsOf(trains, '2026-12-22T10:00:00+01:00').map((r) => r.key);
    expect(new Set(keys).size).toBe(2);
    expect(rowsOf(trains, '2026-12-22T10:05:00+01:00').map((r) => r.key)).toEqual(keys);
  });

  it('numbers the day in Madrid, so 23:30 UTC in summer is already the next day', () => {
    expect(madridDay(at('2026-07-01T21:30:00Z'))).toBe(madridDay(at('2026-07-01T12:00:00Z')));
    expect(madridDay(at('2026-07-01T22:30:00Z'))).toBe(madridDay(at('2026-07-01T12:00:00Z')) + 1);
  });

  it('keeps a delayed train on the day of its scheduled time', () => {
    const [late, next] = rowsOf([train('2026-12-22T23:50:00+01:00', { delay_out: 30 }), train('2026-12-23T00:05:00+01:00')], '2026-12-22T23:00:00+01:00');
    expect(next.day).toBe(late.day + 1);
    expect(late.scheduledMs).toBeLessThan(next.scheduledMs);
  });
});
