// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import RenfeConnectingTrains from './RenfeConnectingTrains';

const board = vi.hoisted(() => ({ override: null }));
vi.mock('../utils/useRenfeBoard', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useRenfeBoard: (...a) => board.override ?? actual.useRenfeBoard(...a) };
});
vi.mock('../services/renfeLiveService', () => ({
  fetchRenfeTrains: vi.fn(() => Promise.resolve([])),
  fetchRenfeSalidas: vi.fn(() => Promise.resolve([])),
  cancelledTrainNumbers: () => new Set(),
  RENFE_CACHE_TTL_MS: 20000,
}));

afterEach(() => { cleanup(); board.override = null; });

describe('Connecting Trains cards (#231)', () => {
  it('open the Renfe Station board, with the station the map passes', () => {
    const onSelectRenfeStation = vi.fn();
    render(<RenfeConnectingTrains coords={[-0.377375, 39.467186]} onSelectRenfeStation={onSelectRenfeStation} />);
    fireEvent.click(screen.getAllByTestId('renfe-card')[0]);
    const arg = onSelectRenfeStation.mock.calls[0][0];
    expect(arg).toMatchObject({ name: expect.any(String), lines: expect.any(Array), coordinates: [expect.any(Number), expect.any(Number)] });
    expect(arg.id).toBeTruthy();
    expect(arg).toMatchObject({ id: 'renfe:65000', allTrains: true }); // Nord keeps its All-trains flag (#269)
  });

  it('cards are keyboard reachable buttons only when they open something', () => {
    const onSelectRenfeStation = vi.fn();
    const { unmount } = render(<RenfeConnectingTrains coords={[-0.377375, 39.467186]} onSelectRenfeStation={onSelectRenfeStation} />);
    const card = screen.getAllByTestId('renfe-card')[0];
    expect(card.getAttribute('role')).toBe('button');
    expect(card.getAttribute('tabindex')).toBe('0');
    expect(card.getAttribute('aria-label')).toMatch(/^Open /);
    fireEvent.keyDown(card, { key: 'Enter' });
    fireEvent.keyDown(card, { key: ' ' });
    expect(onSelectRenfeStation).toHaveBeenCalledTimes(2);
    unmount();
    render(<RenfeConnectingTrains coords={[-0.377375, 39.467186]} />);
    expect(screen.getAllByTestId('renfe-card')[0].getAttribute('role')).toBeNull();
  });
});

describe('Connecting Trains countdown (#278)', () => {
  const show = (compact) => {
    board.override = {
      nowSec: 0,
      rows: [59, 60, 61, 1455].map((min) => ({ key: `m${min}`, line: 'C1', destination: `D${min}`, min })),
    };
    return render(<RenfeConnectingTrains coords={[-0.377375, 39.467186]} compact={compact} />).container;
  };

  it('counts to 60 minutes, then shows the clock, wrapping after midnight', () => {
    const c = show(false);
    expect(within(c).getAllByText('59').length).toBeGreaterThan(0);
    expect(within(c).getAllByText('60').length).toBeGreaterThan(0);
    expect(within(c).getAllByText('01:01').length).toBeGreaterThan(0);
    expect(within(c).getAllByText('00:15').length).toBeGreaterThan(0);
  });

  it('the narrow view prints the clock without a tick', () => {
    const c = show(true);
    expect(within(c).getAllByText('01:01').length).toBeGreaterThan(0);
    expect(within(c).getAllByText('′').length).toBe(within(c).getAllByText('59').length + within(c).getAllByText('60').length);
  });
});

it.each([[false, true], [true, false]])('two-column view %s: calendar signs while the feed is down %s, and always the red line (#578)', (compact, shown) => {
  board.override = { nowSec: 0, down: true, rows: [{ key: 'a', line: 'C1', destination: 'Gandia', min: 5 }] };
  render(<RenfeConnectingTrains coords={[-0.377375, 39.467186]} compact={compact} />);
  expect(screen.queryAllByTestId('timetable-sign').length > 0).toBe(shown);
  expect(screen.getAllByTestId('feed-down').length).toBeGreaterThan(0);
});

describe('Connecting Trains Cancelled Train (#287)', () => {
  const rows = [
    { key: 'a', line: 'C1', destination: 'Gandia', min: 5, live: false, delayMin: 0 },
    { key: 'b', line: 'C1', destination: 'Xativa', min: 9, scheduledMin: 9, live: false, delayMin: 0, cancelled: true },
  ];
  it.each([false, true])('shows the word and a struck destination, also in the narrow view (compact %s)', (compact) => {
    board.override = { nowSec: 0, rows };
    const { container } = render(<RenfeConnectingTrains coords={[-0.377375, 39.467186]} compact={compact} />);
    const word = within(container).getAllByText('Cancelled')[0];
    expect(word).toBeTruthy();
    const line = word.parentElement;
    expect(within(line).getByText('Xativa').style.textDecoration).toBe('line-through');
    expect(line.textContent).toBe('C1XativaCancelled'); // no countdown, unit or clock
    expect(within(container).getAllByText('Gandia')[0].style.textDecoration).not.toBe('line-through');
  });
});

describe('Connecting Trains colours (#316)', () => {
  const rows = [
    { key: 'hurry', line: 'C1', destination: 'Hurry', min: 1, live: true, delayMin: 0 },
    { key: 'hurry-late', line: 'C1', destination: 'HurryLate', min: 2, live: true, delayMin: 8 },
    { key: 'late', line: 'C1', destination: 'Late', min: 20, live: true, delayMin: 6 },
    { key: 'small', line: 'C1', destination: 'Small', min: 30, live: true, delayMin: 2 },
    { key: 'clock', line: 'C1', destination: 'Clock', min: 300, live: false, delayMin: 0 },
    { key: 'off', line: 'C1', destination: 'Off', min: 40, scheduledMin: 40, live: false, delayMin: 0, cancelled: true },
  ];
  const time = (destination) => within(screen.getAllByText(destination)[0].parentElement).getByTestId('renfe-card-time');
  // a card shows 4 rows at most
  const show = (from, to) => { board.override = { nowSec: 0, rows: rows.slice(from, to) }; render(<RenfeConnectingTrains coords={[-0.377375, 39.467186]} />); };

  it('red label within 2 minutes, also when late; orange from 5 minutes late; else normal text', () => {
    show(0, 4);
    expect(time('Hurry').style.background).toBe('var(--status-hurry-fill)');
    expect(time('Hurry').style.color).toBe('var(--status-hurry-text)');
    expect(time('HurryLate').style.background).toBe('var(--status-hurry-fill)');
    expect(time('Late').style.color).toBe('var(--status-change-text)');
    expect(time('Late').style.background).toBe('');
    expect(time('Small').style.color).toBe('var(--text-primary)');
    expect(time('Small').style.background).toBe('');
  });

  it('a clock stays normal text', () => {
    show(4, 5);
    expect(time('Clock').style.color).toBe('var(--text-primary)');
  });

  it('the word Cancelled keeps the place of the time, in the off colour', () => {
    show(5);
    expect(time('Off').textContent).toBe('Cancelled');
    expect(time('Off').style.color).toBe('var(--status-off-text)');
  });
});
