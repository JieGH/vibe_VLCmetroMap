// @vitest-environment jsdom
// The journey "To" field is a second search (#323, ADR-0029): a real empty result is an Unmet Need, typing is not feature_open.
import React from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import ToField from './ToField';
import { searchAddresses } from '../../services/geocoder';
import { reportUsage } from '../../utils/telemetry';

vi.mock('../../utils/telemetry', () => ({ reportUsage: vi.fn() }));
vi.mock('../../services/geocoder', () => ({ searchAddresses: vi.fn(async () => []) }));
vi.mock('../../data/landmarks.json', () => ({ default: { categories: ['market'], items: [['Mercat Central', -0.37893, 39.4735, 0, 1]] } }));

// The places file is a real lazy import: load it before the clock is faked, or a busy machine delivers it too late.
beforeEach(async () => { await import('../../data/landmarks.json'); vi.useFakeTimers(); vi.mocked(reportUsage).mockClear(); vi.mocked(searchAddresses).mockClear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const type = (v) => { const el = screen.getByTestId('to-field'); fireEvent.focus(el); fireEvent.change(el, { target: { value: v } }); };
const settle = async () => { for (let t = 0; t < 4000; t += 250) await act(async () => { await vi.advanceTimersByTimeAsync(250); }); };
const sent = () => vi.mocked(reportUsage).mock.calls;
const dest = { kind: 'station', id: '70', name: 'Colón', coordinates: [-0.37, 39.47] };

describe('To field usage', () => {
  it('reports no_results once when the addresses answered empty, and never feature_open', async () => {
    render(<ToField destination={dest} onPick={() => {}} />);
    type('qqqxzzzv'); await settle();
    expect(sent()).toEqual([['unmet_need', { need: 'no_results' }]]);
  });

  it('reports nothing when the address lookup failed', async () => {
    vi.mocked(searchAddresses).mockRejectedValueOnce(new Error('offline'));
    render(<ToField destination={dest} onPick={() => {}} />);
    type('qqqxzzzv'); await settle();
    expect(sent()).toEqual([]);
  });
});
