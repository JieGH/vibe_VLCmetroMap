// @vitest-environment jsdom
import React, { useState } from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Capacitor } from '@capacitor/core';
import BetaInvite from './BetaInvite';
import Sidebar from './Sidebar';

const wait = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const send = async () => {
  fireEvent.change(screen.getByLabelText('Your Google Play email'), { target: { value: 'a@gmail.com' } });
  await act(async () => { fireEvent.submit(document.querySelector('form')); });
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// The menu row and the pop-up wired as App.jsx wires them.
const Menu = ({ onClose = () => {} }) => {
  const [requested, setRequested] = useState(false);
  return (
    <>
      <Sidebar isOpen onClose={onClose} onOpenAbout={() => {}} onOpenAppDownload={() => setRequested(true)} />
      {requested && <BetaInvite onClose={() => setRequested(false)} />}
    </>
  );
};
const row = () => screen.getByRole('button', { name: 'Google Play app. Help me test it before it launches' });
const tapRow = () => act(() => { row().focus(); fireEvent.click(row()); });
const popup = () => screen.queryByRole('dialog', { name: 'Will you help me launch Xarxa?' });
const notNow = () => act(() => { fireEvent.click(screen.getByText('Not now')); });

describe('the Google Play row in the menu', () => {
  it('is the only way in: nothing opens by itself, however long the website stays open', async () => {
    render(<Menu />);
    await wait(60000);
    expect(popup()).toBeNull();
  });

  it('opens the pop-up at once', () => {
    render(<Menu />);
    expect(popup()).toBeNull();
    tapRow();
    expect(popup()).not.toBeNull();
    expect(document.querySelector('a[href*=".apk"]')).toBeNull();
  });

  it('closes on "Not now" and on the backdrop', () => {
    render(<Menu />);
    tapRow();
    notNow();
    expect(popup()).toBeNull();
    tapRow();
    act(() => { fireEvent.click(document.querySelector('.app-banner-backdrop')); });
    expect(popup()).toBeNull();
  });

  it('keeps the email after an error, retries, and posts it without a session', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', fetchMock);
    render(<Menu />);
    tapRow();
    await send();
    expect(screen.getByRole('alert').textContent).toBe('It could not be sent. Please try again.');
    expect(screen.getByLabelText('Your Google Play email').value).toBe('a@gmail.com');

    await send();
    expect(screen.getByText('Thank you so much! 💛')).toBeTruthy();
    const [url, options] = fetchMock.mock.calls[1];
    expect(url).toBe('/api/feedback');
    const body = JSON.parse(options.body);
    expect(body).toMatchObject({ message: '[Beta tester] Wants to test the Android app', email: 'a@gmail.com' });
    expect(body.metadata.language).toBe('en');
    expect(body).not.toHaveProperty('session');
  });

  it('shows the empty form again after a sent email', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true }) }));
    render(<Menu />);
    tapRow();
    await send();
    act(() => { fireEvent.click(screen.getByText('Done')); });
    tapRow();
    expect(popup()).not.toBeNull();
    expect(screen.getByLabelText('Your Google Play email').value).toBe('');
  });

  it('closes on Escape with the menu still open, and gives the focus back to the row', () => {
    const closeMenu = vi.fn();
    render(<Menu onClose={closeMenu} />);
    tapRow();
    act(() => { fireEvent.keyDown(window, { key: 'Escape' }); });
    expect(popup()).toBeNull();
    expect(closeMenu).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(row());
  });

  it('is not in the native app', () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    render(<Menu />);
    expect(screen.queryByText('Google Play app')).toBeNull();
  });
});
