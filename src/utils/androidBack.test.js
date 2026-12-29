import { describe, it, expect } from 'vitest';
import { resolveBackAction } from './androidBack';

describe('resolveBackAction', () => {
  it('exits when nothing is open', () => {
    expect(resolveBackAction({})).toBe('exit');
    expect(resolveBackAction()).toBe('exit');
  });
  it('closes each layer on its own', () => {
    expect(resolveBackAction({ rationaleOpen: true })).toBe('decline-rationale');
    expect(resolveBackAction({ inviteOpen: true, aboutOpen: true })).toBe('close-invite');
    expect(resolveBackAction({ movedNoticeOpen: true, aboutOpen: true })).toBe('close-moved-notice');
    expect(resolveBackAction({ feedbackOpen: true })).toBe('close-feedback');
    expect(resolveBackAction({ whatsNewOpen: true })).toBe('close-whats-new');
    expect(resolveBackAction({ updateOpen: true, sidebarOpen: true })).toBe('close-update');
    expect(resolveBackAction({ dashboardMode: true })).toBe('exit-dashboard');
    expect(resolveBackAction({ aboutOpen: true })).toBe('close-about');
    expect(resolveBackAction({ welcomeVisible: true })).toBe('dismiss-welcome');
    expect(resolveBackAction({ searchOpen: true })).toBe('close-search');
    expect(resolveBackAction({ sidebarOpen: true })).toBe('close-sidebar');
    expect(resolveBackAction({ stationOpen: true })).toBe('close-station');
    expect(resolveBackAction({ busStopOpen: true, stationOpen: true })).toBe('close-bus-stop');
    expect(resolveBackAction({ renfeOpen: true })).toBe('close-renfe');
    expect(resolveBackAction({ renfeOpen: true, stationOpen: true })).toBe('close-renfe');
    expect(resolveBackAction({ lineFilterActive: true })).toBe('clear-filter');
    expect(resolveBackAction({ busLineOpen: true })).toBe('close-bus-line');
  });
  it('the Flight Board is a sheet: the menu, search, status panel and dialogs are above it, the stop board and the other sheets under it', () => {
    for (const above of ['rationaleOpen', 'sidebarOpen', 'aboutOpen', 'whatsNewOpen', 'feedbackOpen', 'updateOpen', 'statusPanelOpen', 'searchOpen']) {
      expect(resolveBackAction({ flightBoardOpen: true, [above]: true }), above).not.toBe('close-flight-board');
    }
    expect(resolveBackAction({ flightBoardOpen: true, busStopOpen: true, renfeOpen: true, busLineOpen: true, stationOpen: true, lineFilterActive: true })).toBe('close-flight-board');
  });
  it('of the stop board and the line card the one opened last closes first (#486); the card closes before the station sheet (#189 N8)', () => {
    expect(resolveBackAction({ busLineOpen: true, busLineOnTop: true, busStopOpen: true })).toBe('close-bus-line');
    expect(resolveBackAction({ busLineOpen: true, busStopOpen: true })).toBe('close-bus-stop');
    expect(resolveBackAction({ busLineOpen: true, stationOpen: true })).toBe('close-bus-line');
    expect(resolveBackAction({ busLineOpen: true, lineFilterActive: true })).toBe('close-bus-line');
  });
  it('picks the top-most layer when several are open', () => {
    const all = {
      rationaleOpen: true, feedbackOpen: true, whatsNewOpen: true, dashboardMode: true, aboutOpen: true, welcomeVisible: true, searchOpen: true,
      sidebarOpen: true, flightBoardOpen: true, busStopOpen: true, stationOpen: true, lineFilterActive: true,
    };
    const order = [];
    const state = { ...all };
    const flags = ['rationaleOpen', 'feedbackOpen', 'whatsNewOpen', 'aboutOpen', 'welcomeVisible', 'dashboardMode', 'searchOpen', 'sidebarOpen', 'flightBoardOpen', 'busStopOpen', 'stationOpen', 'lineFilterActive'];
    for (const f of flags) {
      order.push(resolveBackAction(state));
      state[f] = false;
    }
    expect(order).toEqual([
      'decline-rationale', 'close-feedback', 'close-whats-new', 'close-about', 'dismiss-welcome', 'exit-dashboard', 'close-search', 'close-sidebar', 'close-flight-board', 'close-bus-stop', 'close-station', 'clear-filter',
    ]);
    expect(resolveBackAction(state)).toBe('exit');
  });
  it('closes the status panel after the search and the dialogs, before the menu and the sheets', () => {
    expect(resolveBackAction({ statusPanelOpen: true })).toBe('close-status-panel');
    expect(resolveBackAction({ statusPanelOpen: true, sidebarOpen: true, stationOpen: true, busStopOpen: true })).toBe('close-status-panel');
    expect(resolveBackAction({ statusPanelOpen: true, searchOpen: true })).toBe('close-search');
    expect(resolveBackAction({ statusPanelOpen: true, aboutOpen: true })).toBe('close-about');
  });
  it('closes the sidebar before the station sheet', () => {
    expect(resolveBackAction({ sidebarOpen: true, stationOpen: true })).toBe('close-sidebar');
  });
});
