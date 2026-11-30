// @vitest-environment jsdom
// HTTP 429 means the limit is the server's: a second endpoint would only spend another request.
import React from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
import FeedbackModal from './FeedbackModal';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('FeedbackModal rate limit', () => {
  it('on 429 sends one request, shows the error and keeps the text', async () => {
    const fetchFn = vi.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }));
    vi.stubGlobal('fetch', fetchFn);
    const { container } = render(<FeedbackModal isOpen onClose={() => {}} />);
    const box = container.querySelector('#feedback-textarea');
    fireEvent.change(box, { target: { value: 'hello there' } });
    await act(async () => { fireEvent.submit(box.closest('form')); });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(container.querySelector('.feedback-success-card')).toBeNull();
    expect(container.querySelector('#feedback-textarea').value).toBe('hello there');
  });
});
