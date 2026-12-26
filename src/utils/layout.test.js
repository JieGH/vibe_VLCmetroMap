// @vitest-environment jsdom
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { sidePanelStyle, isSidewaysPhone, hasSidePanel, menuCoversPanel, SIDEWAYS_MAX_HEIGHT_PX, MOBILE_BREAKPOINT_PX } from './layout';
import { useIsLandscape, useIsSidewaysPhone } from './useIsLandscape';

const css = readFileSync(resolve(__dirname, '../index.css'), 'utf-8');


describe('sidePanelStyle', () => {
  it('an expanded board is at most 35rem and 68vw', () => {
    expect(sidePanelStyle({ isExpanded: true }).width).toBe('min(35rem, 68vw)');
  });
  it('a minimised board keeps 380px', () => {
    expect(sidePanelStyle({ isExpanded: false }).width).toBe('min(380px, 34vw)');
  });
  it('Todo keeps both widths', () => {
    expect(sidePanelStyle({ isExpanded: true, wide: true }).width).toBe('min(820px, 68vw)');
    expect(sidePanelStyle({ isExpanded: false, wide: true }).width).toBe('min(680px, 55vw)');
  });
});

describe('a sideways phone (#385)', () => {
  it('is from 769 px wide and at most 500 px high', () => {
    expect(isSidewaysPhone(769, 500)).toBe(true);
    expect(isSidewaysPhone(844, 390)).toBe(true);
    expect(isSidewaysPhone(768, 380)).toBe(false);
    expect(isSidewaysPhone(1024, 501)).toBe(false);
  });
  it('uses the side panel from 820 px, or when sideways', () => {
    expect(hasSidePanel(800, 360)).toBe(true);
    expect(hasSidePanel(800, 700)).toBe(false);
    expect(hasSidePanel(820, 1180)).toBe(true);
    expect(hasSidePanel(700, 380)).toBe(false);
  });
  it('closes the menu below 820 px and on a sideways phone, not on a laptop', () => {
    expect(menuCoversPanel(844, 390)).toBe(true);
    expect(menuCoversPanel(800, 700)).toBe(true);
    expect(menuCoversPanel(1440, 900)).toBe(false);
  });
  it('the panel fills the height beside the bar, the same expanded or not', () => {
    const a = sidePanelStyle({ isExpanded: false, sideways: true });
    const b = sidePanelStyle({ isExpanded: true, sideways: true, wide: true });
    expect(a).toEqual(b);
    expect(a.top).toContain('12px + env(safe-area-inset-top');
    expect(a.bottom).toContain('12px + env(safe-area-inset-bottom');
    expect(a.width).toMatch(/^min\(400px, .*var\(--top-bar-width/);
    expect(a.height).toBeUndefined();
  });
  it('the JavaScript limits are the CSS media query', () => {
    expect(css).toContain(`@media (min-width: ${MOBILE_BREAKPOINT_PX + 1}px) and (max-height: ${SIDEWAYS_MAX_HEIGHT_PX}px)`);
  });
  it('the stacked board row and the hidden expand button use the same limits', () => {
    const media = `(min-width: ${MOBILE_BREAKPOINT_PX + 1}px) and (max-height: ${SIDEWAYS_MAX_HEIGHT_PX}px)`;
    expect(readFileSync(resolve(__dirname, '../components/BoardRow.css'), 'utf-8')).toContain(media);
    expect(css).toMatch(/@media \(min-width: 769px\) and \(max-height: 500px\) \{[\s\S]*\.station-panel \.station-panel-expand \{ display: none; \}/);
  });
  it('the hooks follow a change of the height alone', () => {
    window.innerWidth = 1280; window.innerHeight = 700;
    const { result } = renderHook(() => [useIsLandscape(), useIsSidewaysPhone()]);
    expect(result.current).toEqual([true, false]);
    act(() => { window.innerHeight = 400; window.dispatchEvent(new Event('resize')); });
    expect(result.current).toEqual([true, true]);
    act(() => { window.innerWidth = 780; window.innerHeight = 360; window.dispatchEvent(new Event('resize')); });
    expect(result.current).toEqual([true, true]);
    act(() => { window.innerHeight = 600; window.dispatchEvent(new Event('resize')); });
    expect(result.current).toEqual([false, false]);
  });
});
