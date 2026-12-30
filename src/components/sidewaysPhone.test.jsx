// @vitest-environment jsdom
// #385 review: on a sideways phone the panel has one size, so a swipe up does nothing and the header mark is not an expand button.
import React from 'react';
import { render, fireEvent, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../services/emtArrivalService', async (orig) => ({ ...(await orig()), fetchStopArrivals: vi.fn(async () => []), getEmtCachedArrivals: () => null }));
import StationPanel from './StationPanel';
import BusStopBoard from './BusStopBoard';
import { keepTap } from './SheetHandle';

const station = { properties: { name: 'Xàtiva', lines: ['3', '5', '9'], apiId: 10 }, geometry: { type: 'Point', coordinates: [-0.377, 39.465] } };
const stop = { stopCode: '760', stopName: 'S', coordinates: [-0.4, 39.5], lines: ['150'], network: 'emt' };
const at = (w, h) => { window.innerWidth = w; window.innerHeight = h; };
afterEach(cleanup);

const clickHandler = (el) => el[Object.keys(el).find((k) => k.startsWith('__reactProps'))].onClick;
const swipeUp = async (c) => {
  const head = c.querySelector('.station-panel-header');
  fireEvent.pointerDown(head, { clientY: 300, pointerId: 1, isPrimary: true, button: 0 });
  fireEvent.pointerMove(head, { clientY: 150, pointerId: 1, isPrimary: true });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  const during = c.querySelector('.station-panel').style.height;
  fireEvent.pointerUp(head, { clientY: 150, pointerId: 1, isPrimary: true });
  return during;
};

describe.each([
  ['Station', (p) => <StationPanel station={station} theme="dark" onClose={() => {}} {...p} />],
  ['Bus Stop', (p) => <BusStopBoard stop={stop} theme="dark" onClose={() => {}} {...p} />],
])('%s panel on a sideways phone', (_n, ui) => {
  it('a swipe up on the header does not change the height', async () => {
    at(844, 390);
    const { container } = render(ui());
    await act(async () => {});
    expect(await swipeUp(container)).toBe('');
  });
  it('on an upright phone the same swipe still resizes it', async () => {
    at(390, 844);
    const { container } = render(ui());
    await act(async () => {});
    expect(await swipeUp(container)).toMatch(/px$/);
  });
  it('a tap on the name in the header does not resize the sheet, and the header takes the tap itself', async () => {
    at(390, 844);
    const { container, getByTestId } = render(ui());
    await act(async () => {});
    const head = container.querySelector('.station-panel-header');
    expect(clickHandler(head)).toBe(keepTap); // all jsdom can show of it: Chrome's touch targeting is not there
    const before = getByTestId('station-drag-handle').getAttribute('aria-expanded');
    fireEvent.click(head.querySelector('h2'));
    expect(getByTestId('station-drag-handle').getAttribute('aria-expanded')).toBe(before);
  });
  it('the header mark is not a button that says it expands the view', async () => {
    at(844, 390);
    const { container } = render(ui());
    await act(async () => {});
    expect(container.querySelector('[data-testid="station-header-icon"]').getAttribute('aria-label')).toBeNull();
    cleanup(); at(1440, 900);
    const wide = render(ui());
    await act(async () => {});
    expect(wide.container.querySelector('[data-testid="station-header-icon"]').getAttribute('aria-label')).toBeTruthy();
  });
});

it('a Bus Stop leaves the room to its name: the marks of two networks, and the stop code with one, stand one above the other', async () => {
  const both = { ...stop, network: 'emt', metrobusLines: ['150'] };
  const mark = (c) => c.querySelector('[data-testid="station-header-icon"]').parentElement.style.flexDirection;
  at(844, 390);
  const a = render(<BusStopBoard stop={both} theme="dark" onClose={() => {}} />);
  await act(async () => {});
  expect(mark(a.container)).toBe('column');
  cleanup(); at(390, 844);
  const b = render(<BusStopBoard stop={both} theme="dark" onClose={() => {}} />);
  await act(async () => {});
  expect(mark(b.container)).toBe('column'); // an upright phone and a wide panel too
  cleanup();
  const one = render(<BusStopBoard stop={{ ...stop, network: 'emt' }} theme="dark" onClose={() => {}} />);
  await act(async () => {});
  expect(mark(one.container)).toBe('column');
  const code = one.container.querySelector('[data-testid="stop-code"]');
  expect(code.parentElement.contains(one.container.querySelector('[data-testid="station-header-icon"]'))).toBe(true); // the code stands under the mark, not beside the name
});
