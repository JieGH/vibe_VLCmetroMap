// @vitest-environment jsdom
import React from 'react';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import AboutModal from './AboutModal';
import { updatesFromGitHub } from '../utils/platform';
import { ABOUT_BACK } from '../utils/androidBack';
import { containsRepoUrls } from '../utils/legalInfo';

vi.mock('../utils/platform', () => ({ updatesFromGitHub: vi.fn(() => false) }));
afterEach(cleanup);

const open = (props = {}) => render(<AboutModal isOpen onClose={props.onClose || (() => {})} {...props} />);
const androidBack = () => { let stepped; act(() => { stepped = !window.dispatchEvent(new Event(ABOUT_BACK, { cancelable: true })); }); return stepped; }; // true: About stepped back itself

describe('AboutModal', () => {
  it('renders nothing when closed', () => {
    expect(render(<AboutModal isOpen={false} onClose={() => {}} />).container.innerHTML).toBe('');
  });

  it('says what Xarxa is, names no company, has no "unofficial", and shows the author', () => {
    open();
    const text = document.body.textContent;
    expect(text).toContain("Xarxa brings all of València's transport into one app");
    expect(text).toContain('© 2026 Jie. All rights reserved.');
    expect(text).toContain('Made in Valencia by');
    expect(text).not.toMatch(/FGV|EMT|Renfe|Aena|unofficial|not official/i);
    expect(containsRepoUrls(document.body.innerHTML)).toBe(false);
  });

  it("opens What's New from the version, when it can", () => {
    expect(document.body.textContent).not.toContain('Tap the version');
    const onOpenWhatsNew = vi.fn();
    open({ onOpenWhatsNew });
    expect(screen.getByText('Tap the version to see what is new')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^v\d/ }));
    expect(onOpenWhatsNew).toHaveBeenCalled();
  });

  it('lists every source with its link, and the credit the licence asks for', () => {
    open();
    fireEvent.click(screen.getByText('Sources and licences'));
    for (const name of ['OpenStreetMap', 'Protomaps', 'Metrovalencia (FGV)', 'EMT València', 'MetroBus', 'Renfe', 'Adif', 'Aena', 'CartoCiudad (IGN)']) expect(screen.getByText(name)).toBeTruthy();
    expect(screen.getByText('© OpenStreetMap contributors, ODbL')).toBeTruthy();
    expect(screen.getByText('Origen de los datos: Renfe Operadora')).toBeTruthy();
    expect(screen.getByText('The data belongs to each company and body. Xarxa does not belong to any of them.')).toBeTruthy();
    expect(screen.getByText('Renfe').closest('a').getAttribute('href')).toMatch(/^https:\/\//);
  });

  it('opens the packages and their licence texts only from the row, one back step at a time', async () => {
    const onClose = vi.fn();
    open({ onClose });
    expect(document.body.textContent).not.toContain('MapLibre');
    fireEvent.click(screen.getByText('Sources and licences'));
    fireEvent.click(screen.getByText('Open source packages and fonts'));
    await waitFor(() => expect(screen.getByText(/^maplibre-gl /)).toBeTruthy());
    expect(screen.getByText(/^react /)).toBeTruthy();
    expect(screen.getByText(/^Overpass \(font\)/)).toBeTruthy();
    expect(document.body.textContent).not.toContain('vitest'); // dev tools stay out
    expect(document.body.textContent).toContain('Permission is hereby granted'); // a licence text is there
    fireEvent.keyDown(window, { key: 'Escape' }); // packages -> sources
    expect(screen.getByText('The data belongs to each company and body. Xarxa does not belong to any of them.')).toBeTruthy();
    expect(androidBack()).toBe(true); // sources -> About
    expect(screen.getByText('Made in Valencia by')).toBeTruthy();
    expect(androidBack()).toBe(false); // About: App.jsx closes it
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the Privacy view with its reports switch, off until answered, and one step back closes', () => {
    const onClose = vi.fn();
    open({ section: 'privacy', onClose });
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
    expect(document.body.textContent).toContain('Feedback you write is still sent.');
    expect(document.body.textContent).toContain('Telegram');
    expect(document.body.textContent).not.toContain('asks GitHub');
    expect(androidBack()).toBe(false);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('mentions the GitHub update check only in the GitHub APK', () => {
    updatesFromGitHub.mockReturnValue(true);
    open({ section: 'privacy' });
    updatesFromGitHub.mockReturnValue(false);
    expect(document.body.textContent).toContain('asks GitHub for the newest version at most once a day');
  });
});
