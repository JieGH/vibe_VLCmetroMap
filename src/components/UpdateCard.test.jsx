// @vitest-environment jsdom
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import UpdateCard from './UpdateCard';
import Sidebar from './Sidebar';
import { APK_URL, RELEASE_URL } from '../utils/appDownload';

afterEach(cleanup);

describe('UpdateCard', () => {
  it('shows the texts and the exact links, with no target and nothing from the network answer', () => {
    render(<UpdateCard version="1.15.0" installed="1.14.0" onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'Update available' })).toBeTruthy();
    expect(screen.getByText('Version 1.15.0 is ready. You have 1.14.0.')).toBeTruthy();
    const download = screen.getByText('Download update');
    expect(download.getAttribute('href')).toBe(APK_URL);
    expect(download.hasAttribute('target')).toBe(false);
    expect(screen.getByText('See what changed on GitHub').getAttribute('href')).toBe(RELEASE_URL);
    expect(screen.getByText('After the download, open the file to install. Your data stays.')).toBeTruthy();
    expect(document.activeElement).toBe(download);
  });
  it('closes with Later, the X, the backdrop and Escape', () => {
    const onClose = vi.fn();
    const { container } = render(<UpdateCard version="1.15.0" installed="1.14.0" onClose={onClose} />);
    fireEvent.click(screen.getByText('Later'));
    fireEvent.click(screen.getByLabelText('Close'));
    fireEvent.click(container.querySelector('.app-banner-backdrop'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(4);
  });
  it('a click inside the card does not close it', () => {
    const onClose = vi.fn();
    render(<UpdateCard version="1.15.0" installed="1.14.0" onClose={onClose} />);
    fireEvent.click(screen.getByText('Download update'));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('Sidebar update row', () => {
  const row = (update) => render(<Sidebar isOpen onClose={() => {}} update={update} />);
  const fns = () => ({ checkNow: vi.fn(), openCard: vi.fn() });

  it('is absent without the update prop (website, iOS)', () => {
    row(undefined);
    expect(screen.queryByText('Check for updates')).toBeNull();
    expect(document.querySelector('.update-dot')).toBeNull();
  });
  it.each([
    [{ status: 'idle' }, 'Check for updates'],
    [{ status: 'checking' }, 'Checking…'],
    [{ status: 'current', installed: '1.14.0' }, 'You have the latest version (1.14.0)'],
    [{ status: 'error' }, 'Could not check. Try again later.'],
    [{ status: 'update', version: '1.15.0' }, 'Update to 1.15.0'],
  ])('shows %j as "%s"', (state, text) => {
    row({ ...fns(), ...state });
    const label = screen.getByText(text);
    expect(label.getAttribute('aria-live')).toBe('polite');
    expect(Boolean(document.querySelector('.sidebar-update-btn .update-dot'))).toBe(state.status === 'update');
  });
  it('a tap checks when there is no update and opens the card when there is', () => {
    const a = fns();
    row({ ...a, status: 'idle' });
    fireEvent.click(screen.getByText('Check for updates'));
    expect(a.checkNow).toHaveBeenCalledTimes(1);
    cleanup();
    const b = fns();
    row({ ...b, status: 'update', version: '1.15.0' });
    fireEvent.click(screen.getByText('Update to 1.15.0'));
    expect(b.openCard).toHaveBeenCalledTimes(1);
    expect(b.checkNow).not.toHaveBeenCalled();
  });
});
