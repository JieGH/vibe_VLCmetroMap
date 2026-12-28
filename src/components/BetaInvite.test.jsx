// @vitest-environment jsdom
import React from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Capacitor } from '@capacitor/core';
import BetaInvite from './BetaInvite';

const KEY = 'metro_valencia_beta_invite_answered';
const wait = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const dialog = () => screen.queryByRole('dialog');
const show = async (props = {}) => {
  const view = render(<BetaInvite ready idle {...props} />);
  await wait(30000);
  return view;
};
const send = async () => {
  fireEvent.change(screen.getByLabelText('Your Google Play email'), { target: { value: 'a@gmail.com' } });
  await act(async () => { fireEvent.submit(document.querySelector('form')); });
};

beforeEach(() => { vi.useFakeTimers(); window.localStorage.clear(); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('BetaInvite', () => {
  it('opens 30 s after the map is ready and then stays open when something else opens', async () => {
    const view = render(<BetaInvite ready idle />);
    await wait(29999);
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
