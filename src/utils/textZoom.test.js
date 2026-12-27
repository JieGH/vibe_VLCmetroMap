// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { applyTextZoom, watchTextZoom } from './fontSize';

// jsdom has no text zoom: stand in for the WebView by making the 16 px probe read back bigger.
const withSystemZoom = (zoom) => vi.spyOn(window, 'getComputedStyle').mockReturnValue({ fontSize: `${16 * zoom}px` });

describe('applyTextZoom', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-text-zoom');
    document.documentElement.style.removeProperty('--text-zoom');
  });

  it('changes nothing at normal text size', () => {
    expect(applyTextZoom('default')).toBe(1);
    expect(document.documentElement.style.getPropertyValue('--text-zoom')).toBe('1');
    expect(document.documentElement.hasAttribute('data-text-zoom')).toBe(false);
  });

  it('leaves 130% system text alone', () => {
    withSystemZoom(1.3);
    applyTextZoom('default');
    expect(document.documentElement.hasAttribute('data-text-zoom')).toBe(false);
  });

  it('marks 200% system text as big, and a big system text with the app size together', () => {
    withSystemZoom(2);
    expect(applyTextZoom('default')).toBe(2);
    expect(document.documentElement.getAttribute('data-text-zoom')).toBe('big');
    expect(document.documentElement.style.getPropertyValue('--text-zoom')).toBe('2');
    document.documentElement.removeAttribute('data-text-zoom');
    withSystemZoom(1.4);
    applyTextZoom('large');
    expect(document.documentElement.getAttribute('data-text-zoom')).toBe('big');
  });
});

describe('watchTextZoom', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('follows a system change while the app is open, until it is stopped (#426)', () => {
    let changed; const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class { constructor(fn) { changed = fn; } observe() {} disconnect() { disconnect(); } });
    const stop = watchTextZoom('default');
    expect(document.documentElement.hasAttribute('data-text-zoom')).toBe(false);
    const zoomed = withSystemZoom(2);
    changed();
    expect(document.documentElement.getAttribute('data-text-zoom')).toBe('big');
    zoomed.mockRestore();
    changed();
    expect(document.documentElement.hasAttribute('data-text-zoom')).toBe(false);
    const nodes = document.body.childElementCount;
    stop();
    expect(disconnect).toHaveBeenCalled();
    expect(document.body.childElementCount).toBe(nodes - 1);
  });
});
