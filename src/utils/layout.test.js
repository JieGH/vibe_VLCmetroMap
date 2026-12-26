// @vitest-environment jsdom
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { sidePanelStyle, isSidewaysPhone, hasSidePanel, menuCoversPanel, SIDEWAYS_MAX_HEIGHT_PX, MOBILE_BREAKPOINT_PX } from './layout';
import { useWindowLayout } from './useWindowLayout';

const css = readFileSync(resolve(__dirname, '../index.css'), 'utf-8');

// The text inside `@media <query> {` ... its closing brace (braces counted, so a rule outside the query never matches).
const mediaBlock = (src, query) => {
  const start = src.indexOf(`@media ${query} {`);
  if (start < 0) return '';
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(src.indexOf('{', start) + 1, i);
  }
  return '';
};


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
    expect(mediaBlock(css, media)).toContain('.station-panel .station-panel-expand { display: none; }');
  });
  it('the flight board and its detail rows follow the stacked row, and its note scrolls with the list (#385)', () => {
    const fb = readFileSync(resolve(__dirname, '../components/FlightBoard.css'), 'utf-8');
    const phone = `(max-width: 480px), (min-width: ${MOBILE_BREAKPOINT_PX + 1}px) and (max-height: ${SIDEWAYS_MAX_HEIGHT_PX}px)`;
    expect(mediaBlock(fb, phone)).toContain('.fb-detail > td { display: block; }');
    const sideways = mediaBlock(fb, `(min-width: ${MOBILE_BREAKPOINT_PX + 1}px) and (max-height: ${SIDEWAYS_MAX_HEIGHT_PX}px)`);
    expect(sideways).toMatch(/\.fb-root \{[^}]*overflow-y: auto/);
    expect(sideways).toMatch(/\.fb-scroll \{[^}]*min-height: 7rem/);
  });
  const sidewaysCss = () => mediaBlock(css, `(min-width: ${MOBILE_BREAKPOINT_PX + 1}px) and (max-height: ${SIDEWAYS_MAX_HEIGHT_PX}px)`);
  it('the bus line card follows the measured panel and leaves the locate button its column, with no copied width (#385)', () => {
    const rule = sidewaysCss().match(/\.bus-line-inspector \{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain('--line-card-left: var(--bar-left-collapsed)');
    expect(rule).toContain('--line-card-right: calc(var(--side-panel-right');
    expect(rule).not.toMatch(/\d{3}px/);
    expect(sidewaysCss()).not.toContain('!important');
    const card = readFileSync(resolve(__dirname, '../components/BusLineInspector.jsx'), 'utf-8');
    expect(card).toContain("left: 'var(--line-card-left, 12px)'");
    expect(card).toContain("right: 'var(--line-card-right, 12px)'");
  });
  it('the notices stand one under the other in the free part left of the panel (#385)', () => {
    const rule = sidewaysCss().match(/\.notice-stack \{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toMatch(/flex-direction: column/);
    expect(rule).toContain('var(--side-panel-right');
    expect(css).toMatch(/\.notice-stack \{ display: contents; \}/); // everywhere else the notices keep their own places
    expect(sidewaysCss()).toMatch(/\.notice-stack > \* \{[^}]*position: static/);
    expect(sidewaysCss()).not.toMatch(/\n  \.region-notice \{/);
  });
  it('the hooks follow a change of the height alone', () => {
    window.innerWidth = 1280; window.innerHeight = 700;
    const { result } = renderHook(() => { const l = useWindowLayout(); return [l.landscape, l.sideways]; });
    expect(result.current).toEqual([true, false]);
    act(() => { window.innerHeight = 400; window.dispatchEvent(new Event('resize')); });
    expect(result.current).toEqual([true, true]);
    act(() => { window.innerWidth = 780; window.innerHeight = 360; window.dispatchEvent(new Event('resize')); });
    expect(result.current).toEqual([true, true]);
    act(() => { window.innerHeight = 600; window.dispatchEvent(new Event('resize')); });
    expect(result.current).toEqual([false, false]);
  });
});
