// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import SearchBar from './SearchBar';
import { searchAddresses } from '../services/geocoder';

vi.mock('../services/geocoder', () => ({ searchAddresses: vi.fn(async () => []) }));
vi.mock('../data/landmarks.json', () => ({ default: { categories: ['market'], items: [['Mercat Central', -0.37893, 39.4735, 0, 1]] } }));

afterEach(cleanup);

const setup = (props = {}) => {
  const handlers = { onSelectStation: vi.fn(), onSelectLine: vi.fn(), onSelectBusLine: vi.fn(), onSelectBusStop: vi.fn() };
  render(<SearchBar autoFocus {...handlers} selectedStation={null} {...props} />);
  return { ...handlers, input: screen.getByRole('combobox'), type: (v) => fireEvent.change(screen.getByRole('combobox'), { target: { value: v } }) };
};

describe('SearchBar behaviour', () => {
  it('Clear empties the text, keeps focus, shows the suggestions again and selects nothing', () => {
    const h = setup({ activeLineFilter: ['5'] });
    h.type('colon');
    expect(screen.queryByRole('group')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(h.input.value).toBe('');
    expect(document.activeElement).toBe(h.input);
    expect(screen.getByRole('group')).toBeTruthy();
    expect(h.onSelectStation).not.toHaveBeenCalled();
    expect(h.onSelectLine).not.toHaveBeenCalled();
    expect(h.onSelectBusLine).not.toHaveBeenCalled();
  });

  it('emptying the text by hand does not clear the selected station either', () => {
    const h = setup({ selectedStation: { properties: { name: 'Colón' } } });
    h.type('colon');
    h.type('');
    expect(h.onSelectStation).not.toHaveBeenCalled();
  });

  it('asks the keyboard for a search key', () => {
    expect(setup().input.getAttribute('enterkeyhint')).toBe('search');
  });

  it('Enter with nothing highlighted picks the first shown row', async () => {
    const h = setup();
    h.type('colon');
    fireEvent.keyDown(h.input, { key: 'Enter' });
    expect(h.onSelectStation.mock.calls[0][0].properties.name).toBe('Colón');
  });

  it('says so once everything answered and nothing was found', async () => {
    const h = setup();
    h.type('zzzqx');
    expect((await screen.findByText('Nothing found')).getAttribute('role')).toBe('status');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('says the addresses are unavailable when the lookup failed', async () => {
    searchAddresses.mockRejectedValueOnce(new Error('offline'));
    const h = setup();
    h.type('zzzqx');
    expect((await screen.findByText('Addresses unavailable')).getAttribute('role')).toBe('status');
  });

  it('shows no such line while the addresses are still on their way', () => {
    const h = setup();
    h.type('zzzqx');
    expect(screen.queryByText('Nothing found')).toBeNull();
  });
});
