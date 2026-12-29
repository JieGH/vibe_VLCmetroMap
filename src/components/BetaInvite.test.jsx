// @vitest-environment jsdom
import React, { useState } from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Capacitor } from '@capacitor/core';
import BetaInvite from './BetaInvite';
import Sidebar from './Sidebar';

const KEY = 'metro_valencia_beta_invite_answered';
const wait = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const dialog = () => screen.queryByRole('dialog');
const show = async (props = {}) => {
  const view = render(<BetaInvite ready idle {...props} />);
  await wait(3000);
  return view;
};
const send = async () => {
  fireEvent.change(screen.getByLabelText('Your Google Play email'), { target: { value: 'a@gmail.com' } });
  await act(async () => { fireEvent.submit(document.querySelector('form')); });
};

beforeEach(() => { vi.useFakeTimers(); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('BetaInvite', () => {
  it('opens 3 s after the map is ready and then stays open when something else opens', async () => {
    const view = render(<BetaInvite ready idle />);
    await wait(2999);
    expect(dialog()).toBeNull();
    await wait(1);
    expect(dialog()).not.toBeNull();
    view.rerender(<BetaInvite ready idle={false} />);
    expect(dialog()).not.toBeNull();
  });

  it('waits until nothing else is open', async () => {
    const view = await show({ idle: false });
    expect(dialog()).toBeNull();
    view.rerender(<BetaInvite ready idle />);
    expect(dialog()).not.toBeNull();
  });

  it('opens on an iPhone too', async () => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');
    await show();
    expect(dialog()).not.toBeNull();
  });

  it('does not open in the native app', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    await show();
    expect(dialog()).toBeNull();
  });

  it('does not come back after "Not now", Escape or the backdrop', async () => {
    for (const dismiss of [
      () => fireEvent.click(screen.getByText('Not now')),
      () => fireEvent.keyDown(window, { key: 'Escape' }),
      () => fireEvent.click(document.querySelector('.app-banner-backdrop')),
    ]) {
      window.localStorage.clear();
      await show();
      act(() => { dismiss(); });
      expect(dialog()).toBeNull();
      cleanup();
      await show();
      expect(dialog()).toBeNull();
      cleanup();
    }
  });

  it('keeps the email after an error, retries, and posts it without a session', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ success: true }) });
    vi.stubGlobal('fetch', fetchMock);
    await show();
    await send();
    expect(screen.getByRole('alert').textContent).toBe('It could not be sent. Please try again.');
    expect(screen.getByLabelText('Your Google Play email').value).toBe('a@gmail.com');
    expect(window.localStorage.getItem(KEY)).toBeNull();

    await send();
    expect(screen.getByText('Thank you so much! 💛')).toBeTruthy();
    expect(window.localStorage.getItem(KEY)).toBe('1');
    const [url, options] = fetchMock.mock.calls[1];
    expect(url).toBe('/api/feedback');
    const body = JSON.parse(options.body);
    expect(body).toMatchObject({ message: '[Beta tester] Wants to test the Android app', email: 'a@gmail.com' });
    expect(body.metadata.language).toBe('en');
    expect(body).not.toHaveProperty('session');
  });
});

// The menu row and the pop-up wired as App.jsx wires them.
const Menu = ({ ready = true, onClose = () => {} }) => {
  const [requested, setRequested] = useState(false);
  return (
    <>
      <Sidebar isOpen onClose={onClose} onOpenAbout={() => {}} onOpenAppDownload={() => setRequested(true)} />
      <BetaInvite ready={ready} idle={!requested} requested={requested} onClose={() => setRequested(false)} />
    </>
  );
};
const row = () => screen.getByRole('button', { name: 'Google Play app. Help me test it before it launches' });
const tapRow = () => act(() => { row().focus(); fireEvent.click(row()); });
const popup = () => screen.queryByRole('dialog', { name: 'Will you help me launch Xarxa?' });
const notNow = () => act(() => { fireEvent.click(screen.getByText('Not now')); });

describe('the Google Play row in the menu', () => {
  it('opens the pop-up at once, also when answered, before the map is ready and under webdriver', () => {
    window.localStorage.setItem(KEY, '1');
    vi.stubGlobal('navigator', { ...window.navigator, webdriver: true });
    render(<Menu ready={false} />);
    expect(popup()).toBeNull();
    tapRow();
    expect(popup()).not.toBeNull();
    expect(document.querySelector('a[href*=".apk"]')).toBeNull();
  });

  it('leads to no second pop-up when tapped before the 3 s are over, also without storage', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    render(<Menu />);
    await wait(1000);
    tapRow();
    notNow();
    await wait(5000);
    expect(popup()).toBeNull();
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
