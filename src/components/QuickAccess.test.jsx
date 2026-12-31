// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { I18nProvider, LANGUAGE_STORAGE_KEY } from '../i18n';
import { resetAllTrainsSwitch } from '../utils/allTrainsSwitch';
import QuickAccess from './QuickAccess';

const mount = (props) => render(<I18nProvider><QuickAccess onSelectRenfe={() => {}} {...props} /></I18nProvider>);

beforeEach(() => { localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en'); window.history.replaceState({}, '', '/'); resetAllTrainsSwitch(); });
afterEach(() => { cleanup(); localStorage.clear(); });

describe('QuickAccess', () => {
  it('has the airport, Nord and Sorolla buttons, named in full for a screen reader', () => {
    mount({ onOpenFlights: () => {} });
    expect(screen.getAllByRole('button')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Airport flights' }).textContent).toBe('Airport');
    expect(screen.getByRole('button', { name: 'València-Estació del Nord' }).textContent).toBe('Nord');
    expect(screen.getByRole('button', { name: 'València-Joaquín Sorolla' }).textContent).toBe('Sorolla');
  });

  it('draws each station in the text colour, silent for a screen reader: only Status has colour (#528)', () => {
    mount({ onOpenFlights: () => {} });
    const marks = screen.getAllByRole('button').map((b) => b.querySelector('svg'));
    for (const m of marks) expect([m.getAttribute('stroke'), m.getAttribute('fill'), m.getAttribute('aria-hidden')]).toEqual(['currentColor', 'none', 'true']);
    expect(new Set(marks.map((m) => m.innerHTML)).size).toBe(3);
  });

  it('has no airport button without onOpenFlights (the board is off)', () => {
    mount({});
    expect(screen.queryByRole('button', { name: 'Airport flights' })).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });

  it('the airport button hands over the click event', () => {
    const onOpenFlights = vi.fn();
    mount({ onOpenFlights });
    fireEvent.click(screen.getByRole('button', { name: 'Airport flights' }));
    expect(onOpenFlights.mock.calls[0][0].currentTarget).toBeDefined();
  });

  it('a press on Nord gives the board the same station a map tap gives', () => {
    const onSelectRenfe = vi.fn();
    mount({ onSelectRenfe });
    fireEvent.click(screen.getByRole('button', { name: 'València-Estació del Nord' }));
    expect(onSelectRenfe).toHaveBeenCalledWith({
      id: 'renfe:65000', name: 'València-Estació del Nord', lines: ['C1', 'C2', 'C3', 'C5', 'C6'], allTrains: true, coordinates: [-0.3772239, 39.4669305],
    });
  });

  it('shows its children last, after Airport, Nord and Sorolla, and renders for them alone', () => {
    mount({ onOpenFlights: () => {}, children: <button type="button">Status</button> });
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Airport', 'Nord', 'Sorolla', 'Status']);
    cleanup();
    window.history.replaceState({}, '', '/?allTrains=0');
    resetAllTrainsSwitch();
    mount({ children: <button type="button">Status</button> });
    expect(screen.getByRole('button', { name: 'Status' })).toBeTruthy();
  });

  it('leaves Sorolla out with ?allTrains=0, as the map does', () => {
    window.history.replaceState({}, '', '/?allTrains=0');
    resetAllTrainsSwitch();
    mount({});
    expect(screen.queryByRole('button', { name: 'València-Joaquín Sorolla' })).toBeNull();
    expect(screen.getByRole('button', { name: 'València-Estació del Nord' })).toBeTruthy();
  });
});
