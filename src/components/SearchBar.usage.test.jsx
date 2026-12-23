// @vitest-environment jsdom
// Usage events of the search (#323, ADR-0029): opening it by typing, and a search without results; the text is never sent.
import React from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import SearchBar from './SearchBar';
import { searchAddresses } from '../services/geocoder';
import { reportUsage } from '../utils/telemetry';

vi.mock('../utils/telemetry', () => ({ reportUsage: vi.fn() }));
vi.mock('../data/useMetrobus', () => ({ useMetrobus: () => ({ split: null, lines: [] }) }));
vi.mock('../services/geocoder', () => ({ searchAddresses: vi.fn(async () => []) }));
vi.mock('../data/landmarks.json', () => ({ default: { categories: ['market'], items: [['Mercat Central', -0.37893, 39.4735, 0, 1]] } }));

beforeEach(() => { vi.useFakeTimers(); vi.mocked(reportUsage).mockClear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const NOTHING = 'qqqxzzzv'; // matches no station, line, stop or place
const type = (value) => fireEvent.change(screen.getByRole('combobox'), { target: { value } });
const settle = async (ms = 4000) => { for (let t = 0; t < ms; t += 250) await act(async () => { await vi.advanceTimersByTimeAsync(250); }); };
const renderBar = () => render(<SearchBar autoFocus onSelectStation={() => {}} onSelectLine={() => {}} activeLineFilter={[]} selectedStation={null} />);
const sent = () => vi.mocked(reportUsage).mock.calls;

describe('feature_open search', () => {
  it('goes out with the first character and with nothing else typed afterwards', async () => {
    renderBar();
    await settle();
    expect(sent()).toEqual([]); // opening and focusing is not using it
    type('c'); type('co'); type('col');
    expect(sent()).toEqual([['feature_open', { feature: 'search' }]]);
    type(''); type('x');
    expect(sent().filter(([t]) => t === 'feature_open')).toHaveLength(2); // the first character of a second search; the Session rule is telemetry's
  });
});

describe('feature_open search from the suggestions', () => {
  it('goes out when a popular station or a popular place is picked, and not for focus alone', async () => {
    renderBar();
    await settle();
    expect(sent()).toEqual([]);
    fireEvent.click(document.querySelector('.search-suggest-station'));
    expect(sent()).toEqual([['feature_open', { feature: 'search' }]]);
    cleanup();
    vi.mocked(reportUsage).mockClear();
    renderBar();
    const place = document.querySelectorAll('.search-suggest-place');
    fireEvent.click(place[place.length - 1]);
    expect(sent()).toEqual([['feature_open', { feature: 'search' }]]);
  });
});

describe('unmet_need no_results', () => {
  it('goes out once the query has stood still with nothing found, not on each key press', async () => {
    renderBar();
    type(NOTHING.slice(0, 5)); await settle(500);
    type(NOTHING.slice(0, 6)); await settle(500);
    type(NOTHING); await settle(500);
    expect(sent().filter(([t]) => t === 'unmet_need')).toEqual([]);
    await settle(1500);
    expect(sent().filter(([t]) => t === 'unmet_need')).toEqual([['unmet_need', { need: 'no_results' }]]);
  });

  it('counts typing on after an empty result as the same search, and a cleared field as a new one', async () => {
    renderBar();
    type(NOTHING); await settle();
    type(`${NOTHING}y`); await settle();
    type(`${NOTHING}yz`); await settle();
    expect(sent().filter(([t]) => t === 'unmet_need')).toHaveLength(1);
    type(''); await settle();
    type('zqqqxxxk'); await settle();
    expect(sent().filter(([t]) => t === 'unmet_need')).toHaveLength(2);
  });

  it('is a new search once a result has shown in between', async () => {
    renderBar();
    type(NOTHING); await settle();
    type('colon'); await settle(); // stations match
    type('colonqqqxzz'); await settle();
    expect(sent().filter(([t]) => t === 'unmet_need')).toHaveLength(2);
  });

  it('waits for the addresses, and stays quiet when they find something', async () => {
    vi.mocked(searchAddresses).mockImplementationOnce(async () => [{ kind: 'pin', name: 'Carrer Inventat, 1', coordinates: [-0.37, 39.47] }]);
    renderBar();
    type(`${NOTHING} street`); await settle();
    expect(sent().filter(([t]) => t === 'unmet_need')).toEqual([]);
  });

  it('does not count a search whose address lookup failed', async () => {
    vi.mocked(searchAddresses).mockRejectedValueOnce(new Error('offline'));
    renderBar();
    type(`${NOTHING} street`); await settle();
    expect(sent().filter(([t]) => t === 'unmet_need')).toEqual([]);
  });

  it('does not count a query too short for the addresses to be asked', async () => {
    renderBar();
    type('qq'); await settle();
    expect(searchAddresses).not.toHaveBeenCalled();
    expect(sent().filter(([t]) => t === 'unmet_need')).toEqual([]);
  });

  it('never sends what was typed, also for a street address with no result', async () => {
    renderBar();
    type('Calle Inventada 12, Valencia'); await settle();
    type(NOTHING); await settle();
    expect(sent().filter(([t]) => t === 'unmet_need')).toHaveLength(1);
    const all = JSON.stringify(sent());
    expect(all).not.toMatch(/Inventada|Valencia|qqqx|zzz/i);
  });
});
