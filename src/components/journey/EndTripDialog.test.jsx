// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup, waitFor, within, act } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import EndTripDialog from './EndTripDialog';
import StationPanel from '../StationPanel';
import { END_TRIP_BACK, JOURNEY_BACK } from '../../utils/androidBack';
import { SAMPLE_JOURNEY_PLAN } from '../../services/journeyPlanner/sampleJourneyPlan';

vi.mock('../../services/journeyPlanner', () => ({ planJourney: vi.fn(async () => SAMPLE_JOURNEY_PLAN) }));
vi.mock('../../services/journeyPlanner/liveArrivals', () => ({ fetchLegArrivals: vi.fn(async () => []) }));

afterEach(cleanup);

describe('EndTripDialog', () => {
  it('is a labelled alertdialog with Keep going focused; Escape keeps, End trip ends', () => {
    const onKeep = vi.fn();
    const onEnd = vi.fn();
    render(<EndTripDialog onKeep={onKeep} onEnd={onEnd} />);
    const dialog = screen.getByRole('alertdialog', { name: 'End your trip?' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(screen.getByText('Keep going'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onKeep).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('End trip'));
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});

describe('StationPanel close', () => {
  const station = { geometry: { coordinates: [-0.37, 39.47] }, properties: { name: 'Colón', stop_id: '70', lines: ['3', '5'] } };
  const fix = { status: 'located', coordinates: [-0.34, 39.46] };
  const close = () => fireEvent.click(screen.getByLabelText('Close station panel'));

  it('closes with no dialog when no trip is active', async () => {
    const onClose = vi.fn();
    render(<StationPanel station={station} theme="dark" onClose={onClose} userLocation={fix} />);
    close();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('asks first on a trip: Keep going leaves it open, End trip closes the sheet', async () => {
    const onClose = vi.fn();
    render(<StationPanel station={station} theme="dark" onClose={onClose} userLocation={fix} />);
    fireEvent.click(screen.getByTestId('get-me-here'));
    fireEvent.click((await screen.findAllByTestId('journey-row'))[0]);
    fireEvent.click(screen.getByTestId('get-me-here'));
    close();
    fireEvent.click(screen.getByText('Keep going'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    close();
    fireEvent.click(within(screen.getByRole('alertdialog')).getByText('End trip'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});

describe('Android Back with End your trip? open', () => {
  const station = { geometry: { coordinates: [-0.37, 39.47] }, properties: { name: 'Colón', stop_id: '70', lines: ['3', '5'] } };
  const fix = { status: 'located', coordinates: [-0.34, 39.46] };
  // What the App's Back handler does: the dialog first, then the planner.
  const back = () => { if (window.dispatchEvent(new Event(END_TRIP_BACK, { cancelable: true }))) window.dispatchEvent(new Event(JOURNEY_BACK, { cancelable: true })); };
  const onTrip = async () => {
    render(<StationPanel station={station} theme="dark" onClose={vi.fn()} userLocation={fix} />);
    fireEvent.click(screen.getByTestId('get-me-here'));
    fireEvent.click((await screen.findAllByTestId('journey-row'))[0]);
    fireEvent.click(screen.getByTestId('get-me-here'));
  };

  it('opened by the sheet (swipe or close): Back keeps the trip, one dialog before and none after', async () => {
    await onTrip();
    fireEvent.click(screen.getByLabelText('Close station panel'));
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    act(back);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('opened by On trip itself (its Back): Back keeps the trip, and no second dialog opens', async () => {
    await onTrip();
    act(back);
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    act(back);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
