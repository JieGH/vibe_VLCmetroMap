import { describe, it, expect } from 'vitest';
import { resolveBackAction } from './androidBack';

describe('resolveBackAction', () => {
  it('exits when nothing is open', () => {
    expect(resolveBackAction({})).toBe('exit');
    expect(resolveBackAction()).toBe('exit');
  });
  it('back keeps the trip when the End your trip? dialog is open', () => {
    expect(resolveBackAction({ endTripOpen: true, stationOpen: true })).toBe('keep-trip');
  });
  it('closes each layer on its own', () => {
    expect(resolveBackAction({ rationaleOpen: true })).toBe('decline-rationale');
    expect(resolveBackAction({ feedbackOpen: true })).toBe('close-feedback');
    expect(resolveBackAction({ whatsNewOpen: true })).toBe('close-whats-new');
    expect(resolveBackAction({ downloadOpen: true })).toBe('close-download');
    expect(resolveBackAction({ updateOpen: true, sidebarOpen: true })).toBe('close-update');
    expect(resolveBackAction({ dashboardMode: true })).toBe('exit-dashboard');
    expect(resolveBackAction({ aboutOpen: true })).toBe('close-about');
    expect(resolveBackAction({ welcomeVisible: true })).toBe('dismiss-welcome');
    expect(resolveBackAction({ searchFocused: true })).toBe('close-search');
    expect(resolveBackAction({ sidebarOpen: true })).toBe('close-sidebar');
    expect(resolveBackAction({ stationOpen: true })).toBe('close-station');
    expect(resolveBackAction({ busStopOpen: true, stationOpen: true })).toBe('close-bus-stop');
    expect(resolveBackAction({ renfeOpen: true })).toBe('close-renfe');
    expect(resolveBackAction({ renfeOpen: true, stationOpen: true })).toBe('close-renfe');
    expect(resolveBackAction({ lineFilterActive: true })).toBe('clear-filter');
    expect(resolveBackAction({ busLineOpen: true })).toBe('close-bus-line');
  });
  it('the Flight Board closes in drawing order: before the menu, the sheets and the dialogs under it, after the rationale over it', () => {
    expect(resolveBackAction({ flightBoardOpen: true, sidebarOpen: true, stationOpen: true, searchFocused: true })).toBe('close-flight-board');
    for (const under of ['aboutOpen', 'whatsNewOpen', 'endTripOpen', 'feedbackOpen', 'updateOpen', 'downloadOpen']) {
      expect(resolveBackAction({ flightBoardOpen: true, [under]: true })).toBe('close-flight-board');
    }
    expect(resolveBackAction({ flightBoardOpen: true, rationaleOpen: true })).toBe('decline-rationale');
  });
  it('the line inspector closes under the stop board and over the station sheet (#189 N8)', () => {
    expect(resolveBackAction({ busLineOpen: true, busStopOpen: true })).toBe('close-bus-stop');
    expect(resolveBackAction({ busLineOpen: true, stationOpen: true })).toBe('close-bus-line');
    expect(resolveBackAction({ busLineOpen: true, lineFilterActive: true })).toBe('close-bus-line');
  });
  it('picks the top-most layer when several are open', () => {
    const all = {
      rationaleOpen: true, feedbackOpen: true, whatsNewOpen: true, downloadOpen: true, dashboardMode: true, aboutOpen: true, welcomeVisible: true, searchFocused: true,
      sidebarOpen: true, busStopOpen: true, stationOpen: true, lineFilterActive: true,
    };
    const order = [];
    const state = { ...all };
    const flags = ['rationaleOpen', 'feedbackOpen', 'whatsNewOpen', 'downloadOpen', 'aboutOpen', 'welcomeVisible', 'dashboardMode', 'searchFocused', 'sidebarOpen', 'busStopOpen', 'stationOpen', 'lineFilterActive'];
    for (const f of flags) {
      order.push(resolveBackAction(state));
      state[f] = false;
    }
    expect(order).toEqual([
      'decline-rationale', 'close-feedback', 'close-whats-new', 'close-download', 'close-about', 'dismiss-welcome', 'exit-dashboard', 'close-search', 'close-sidebar', 'close-bus-stop', 'close-station', 'clear-filter',
    ]);
    expect(resolveBackAction(state)).toBe('exit');
  });
  it('closes the status panel after the search and the dialogs, before the menu and the sheets', () => {
    expect(resolveBackAction({ statusPanelOpen: true })).toBe('close-status-panel');
    expect(resolveBackAction({ statusPanelOpen: true, sidebarOpen: true, stationOpen: true, busStopOpen: true })).toBe('close-status-panel');
    expect(resolveBackAction({ statusPanelOpen: true, searchFocused: true })).toBe('close-search');
    expect(resolveBackAction({ statusPanelOpen: true, aboutOpen: true })).toBe('close-about');
  });
  it('closes the sidebar before the station sheet', () => {
    expect(resolveBackAction({ sidebarOpen: true, stationOpen: true })).toBe('close-sidebar');
  });
});
