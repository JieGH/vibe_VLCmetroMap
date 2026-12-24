// @vitest-environment jsdom
// The whole list on the real data files (stations, EMT, MetroBus, landmarks, Renfe): what a person sees first.
import React from 'react';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import SearchBar from './SearchBar';
import { searchAddresses } from '../services/geocoder';

vi.mock('../services/geocoder', () => ({ searchAddresses: vi.fn(async () => []) }));

afterEach(cleanup);

const mount = (props = {}) => {
  render(<SearchBar onSelectStation={() => {}} onSelectLine={() => {}} onSelectBusLine={() => {}} onSelectBusStop={() => {}} selectedStation={null} {...props} />);
  return async (value) => {
    fireEvent.change(screen.getByRole('combobox'), { target: { value } });
    if (value.trim().length < 3) await screen.findAllByRole('option'); // no address lookup below 3 characters
    else {
      await waitFor(() => expect(searchAddresses).toHaveBeenCalledWith(value.trim(), expect.anything()));
      await waitFor(() => expect(screen.queryByRole('status', { name: 'Searching addresses…' })).toBeNull());
    }
    return screen.queryAllByRole('option').map((o) => o.textContent);
  };
};
const headings = () => screen.getByRole('listbox').querySelectorAll('div[style*="0.68rem"]');

describe('SearchBar on the real data', () => {
  it('"colon": the station is first, and no bus line without "colon" in its name', async () => {
    const rows = await mount()('colon');
    expect(rows[0]).toMatch(/^mColón/);
    const busRows = screen.getAllByRole('option').filter((o) => /EMT València|MetroBus/.test(o.textContent) && !/^m/.test(o.textContent));
    for (const r of busRows) expect(r.textContent.toLowerCase().replace(/ó/g, 'o')).toContain('colon');
  });

  it('"torrent": a station is first', async () => {
    expect((await mount()('torrent'))[0]).toMatch(/^mTorrent/);
  });

  it('"l5" finds Metro line 5 first, "95" finds bus line 95 first', async () => {
    const type = mount();
    expect((await type('l5'))[0]).toMatch(/^5/);
    expect((await type('95'))[0]).toMatch(/^95/);
  });

  it('"plaza españa" and "aeropuerto" find the Metro stations', async () => {
    const type = mount();
    expect((await type('plaza españa'))[0]).toMatch(/^mPl\. Espanya/);
    expect((await type('aeropuerto'))[0]).toMatch(/^mAeroport/);
  });

  it('"benmaclet" finds Benimaclet', async () => {
    expect((await mount()('benmaclet'))[0]).toMatch(/^mBenimaclet/);
  });

  it('a Renfe station is found and picked with its own handler, and needs that handler to show', async () => {
    const onSelectRenfeStation = vi.fn();
    const rows = await mount({ onSelectRenfeStation })('gandia');
    const row = screen.getAllByRole('option').find((o) => /Gandia|Gandía/.test(o.textContent) && /Lines: C/.test(o.textContent));
    expect(row, rows.join(' | ')).toBeTruthy();
    fireEvent.click(row);
    expect(onSelectRenfeStation).toHaveBeenCalledTimes(1);
    expect(onSelectRenfeStation.mock.calls[0][0].id).toMatch(/^renfe:/);
    cleanup();
    const without = await mount()('gandia');
    expect(without.some((r) => /Lines: C/.test(r) && !/^m/.test(r))).toBe(false);
  });

  it('headings are plain grey: no red, no EMT badge', async () => {
    await mount()('colon');
    for (const h of headings()) expect(h.style.color).toBe('var(--text-secondary)');
  });
});
