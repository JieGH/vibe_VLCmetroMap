// @vitest-environment jsdom
// #337: a timetable answer whose body is cut must not replace the bundled MetroBus timetable with nothing.
import React from 'react';
import { render, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { clearMetrobusCache } from '../services/metrobusArrivalService';
import BusStopBoard from './BusStopBoard';

// Headers arrive, the body stalls until the abort, as a real fetch does.
const stalled = (signal) => ({ ok: true, status: 200, headers: new Headers(), text: () => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))) });
const NOW = new Date(2026, 11, 22, 12, 0, 0);
const stop = { stopCode: '760', stopName: 'S', coordinates: [-0.4, 39.5], lines: ['150'], network: 'metrobus' };
// An answer without buses puts the timetable rows in the main list (ADR-0039).
const rows = (c) => c.querySelectorAll('.station-timetable-row, .station-arrival-row').length;

beforeEach(() => { clearMetrobusCache(); vi.useFakeTimers({ now: NOW }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('BusStopBoard with a cut MetroBus timetable answer (#337)', () => {
  it('keeps the bundled timetable rows', async () => {
    vi.stubGlobal('fetch', async (url, o) => (String(url).includes('/times') ? stalled(o.signal) : { ok: true, status: 200, headers: new Headers(), text: async () => '[]' }));
    // First mount loads the bundled timetable chunk with real timers.
    render(<BusStopBoard stop={stop} theme="dark" onClose={() => {}} />);
    vi.useRealTimers(); await act(async () => { await new Promise((r) => setTimeout(r, 800)); }); vi.useFakeTimers({ now: NOW });
    cleanup(); clearMetrobusCache();
    const { container } = render(<BusStopBoard stop={stop} theme="dark" onClose={() => {}} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(rows(container)).toBeGreaterThan(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(20500); });
    expect(rows(container)).toBeGreaterThan(0);
  });
});
