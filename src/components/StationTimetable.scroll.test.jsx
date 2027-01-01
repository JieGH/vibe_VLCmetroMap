// @vitest-environment jsdom
// #197: a MetroBus-only stop's rows arrive late through `extra`; the list must still scroll to now once they do.
import React from 'react';
import { render, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';

vi.mock('../services/stationTimetableData', () => ({
  loadStationTimetable: () => new Promise(() => {}),
  loadStopTimetable: () => new Promise(() => {}),
}));
const notices = vi.hoisted(() => ({ metrobus: [] }));
vi.mock('../services/useServiceStatus', () => ({ useNotices: (network) => notices[network] ?? [], useCurrentNotices: () => [], useServiceStatus: () => ({ networks: null, now: 0 }) }));
import StationTimetable from './StationTimetable';

afterEach(cleanup);

describe('StationTimetable scroll to now', () => {
  it('scrolls once the late MetroBus rows first appear', () => {
    const now = new Date(2026, 5, 15, 12, 0).getTime();
    const ui = (departures) => (
      <div data-host style={{ overflowY: 'auto' }}>
        <StationTimetable kind="bus" stopId="9001" lineIds={[]} now={now} pill={null} extra={{ lines: ['170'], departures }} />
      </div>
    );
    const { container, rerender } = render(ui([]));
    const host = container.querySelector('[data-host]');
    Object.defineProperty(host, 'scrollHeight', { value: 999, configurable: true });
    expect(host.scrollTop).toBe(0);
    rerender(ui([{ line: '170', headsign: 'Lliria', min: 11 * 60, start: 11 * 60, lineLast: 1700, network: 'metrobus' }]));
    expect(host.scrollTop).toBe(999);
  });

  // The block can wrap under the switch then, so the bar is taller and the picked row must be placed again.
  it('places the list again when a MetroBus notice arrives', () => {
    const now = new Date(2026, 5, 15, 12, 0).getTime();
    const departures = [{ line: '170', headsign: 'Lliria', min: 11 * 60, start: 11 * 60, lineLast: 1700, network: 'metrobus' }];
    const ui = () => (
      <div data-host style={{ overflowY: 'auto' }}>
        <StationTimetable kind="bus" stopId="9001" lineIds={[]} now={now} pill={null} extra={{ lines: ['170'], departures }} />
      </div>
    );
    const { container, rerender } = render(ui());
    const host = container.querySelector('[data-host]');
    Object.defineProperty(host, 'scrollHeight', { value: 999, configurable: true });
    host.scrollTop = 0;
    notices.metrobus = [{ id: 'mb', kind: null, lines: ['170'], start: null, end: null, texts: { es: { title: 'Desvío por obras', body: 'x' }, en: { title: 'Desvío por obras', body: 'x' } } }];
    rerender(ui());
    expect(host.scrollTop).toBe(999);
    notices.metrobus = [];
  });
});

// jsdom has no layout: every part of the bar is 50 px, every row 40 px, and `room` is the height of the sheet.
describe('StationTimetable when the bar changes with the height (#466 review)', () => {
  let room;
  let resized;
  let search;
  const rows = [8, 9, 10, 11, 12, 13].map((h) => ({ min: h * 60, line: 'C1' }));
  const mount = () => {
    vi.useFakeTimers();
    room = 600;
    resized = [];
    vi.stubGlobal('ResizeObserver', class { constructor(cb) { resized.push(cb); } observe() {} disconnect() {} });
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function h() { return this.hasAttribute('data-tt-row') ? 40 : 50; });
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(() => room);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
      const host = this.closest('[data-host]');
      if (this === host) return { top: 0 };
      if (!this.hasAttribute('data-tt-row')) return { bottom: 200 };
      return { top: 300 + Number(this.dataset.ttRow) * 40 - host.scrollTop };
    });
    const plan = { days: [{ key: 'd', date: new Date(2026, 5, 15) }], message: null, rows: () => rows, filters: [], listKey: false, nowMin: 10 * 60, heading: <span data-heading />,
      list: (_, shown) => shown.map((r, i) => <div key={r.min} data-tt-row={i} />) };
    const ui = (more) => <div data-host style={{ overflowY: 'auto' }}><StationTimetable plan={{ ...plan, ...more }} now={Date.now()} pill={null} /></div>;
    const { container, rerender } = render(ui());
    search = (listKey, found) => rerender(ui({ listKey, rows: found }));
    const host = container.querySelector('[data-host]');
    Object.defineProperty(host, 'scrollTop', { value: host.scrollTop, writable: true });
    return host;
  };
  const resize = (height) => { room = height; act(() => { resized.forEach((cb) => cb()); vi.advanceTimersByTime(100); }); };
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('leaves a user who scrolled where they are', () => {
    const host = mount();
    host.scrollTop = 600;
    resize(150); // the row of buttons stays, the rest scrolls away
    expect(host.scrollTop).toBe(600);
    resize(600);
    expect(host.scrollTop).toBe(600);
  });

  it('does not count the space behind the home indicator as room for a row (#476)', () => {
    const host = mount();
    host.style.scrollPaddingBottom = '440px';
    resize(600); // 160 px are left to see: the whole bar leaves no row, the tabs and the buttons stay
    expect(host.scrollTop).toBe(280);
  });

  it('goes to Now again when the rows come back after an empty list', () => {
    const host = mount();
    resize(600);
    const none = [];
    search('zz', () => none);
    host.scrollTop = 0; // a browser clamps an empty list to the top
    search(false, () => rows);
    expect(host.scrollTop).toBe(180);
  });

  it('keeps the same gap under the heading whether or not the bar sticks as one', () => {
    const host = mount();
    const gap = () => host.querySelector('[data-heading]').parentElement.style.marginBottom;
    resize(600);
    expect(gap()).toBe('6px');
    resize(150);
    expect(gap()).toBe('6px');
  });

  it('keeps the picked row under what stays for a user who did not scroll', () => {
    const host = mount();
    resize(600);
    expect(host.scrollTop).toBe(180); // row 2 (10:00) under the whole bar: 300 + 80 - 200
    resize(150);
    expect(host.scrollTop).toBe(280); // under the tabs and the buttons: 380 - 100
  });
});
