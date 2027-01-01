// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { syncSidePanelEdge, watchSidePanelEdge } from './sidePanelEdge';

const panel = (cls, { left, landscape = 'true', hidden = false, host = document.body }) => {
  const el = document.createElement('aside');
  el.className = `station-panel ${cls}`;
  el.dataset.landscape = landscape;
  if (hidden) el.style.visibility = 'hidden';
  el.style.right = '16px';
  el.getBoundingClientRect = () => ({ width: 1440 - 16 - left });
  Object.defineProperty(el, 'offsetParent', { value: { getBoundingClientRect: () => ({ right: 1440 }) } });
  host.append(el);
  return el;
};

describe('syncSidePanelEdge', () => {
  let stack;
  beforeEach(() => {
    document.body.innerHTML = '';
    stack = document.createElement('div');
    document.body.append(stack); // the value is set on the stack's parent, so the line card beside the stack can read it too
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 1440, configurable: true });
  });

  it('stands 12px left of a panel that is not a Station panel', () => {
    panel('glass-panel flight-board', { left: 880 });
    syncSidePanelEdge(stack);
    expect(document.body.style.getPropertyValue('--side-panel-right')).toBe('572px'); // 1440 - 880 + 12
  });

  it('follows the panel on top when another is hidden under it', () => {
    panel('journey', { left: 700, hidden: true });
    panel('status-sheet', { left: 1000 });
    syncSidePanelEdge(stack);
    expect(document.body.style.getPropertyValue('--side-panel-right')).toBe('452px');
  });

  it('clears when the panel closes or is a bottom sheet', () => {
    const el = panel('a', { left: 880 });
    syncSidePanelEdge(stack);
    el.dataset.landscape = 'false';
    syncSidePanelEdge(stack);
    expect(document.body.style.getPropertyValue('--side-panel-right')).toBe('');
  });
});

describe('watchSidePanelEdge', () => {
  const frame = () => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  const setUp = () => {
    document.body.innerHTML = '<div class="app-container"><div class="map"></div></div>';
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 1440, configurable: true });
    const host = document.querySelector('.app-container');
    const stack = document.createElement('div');
    host.append(stack);
    const stop = watchSidePanelEdge({ current: stack });
    return { host, right: () => host.style.getPropertyValue('--side-panel-right'), stack, stop };
  };

  it('follows a panel that opens later, turns into a bottom sheet on a resize, and closes', async () => {
    const { host, right, stop } = setUp();
    const el = panel('bus-stop-board', { left: 880, host });
    await frame();
    expect(right()).toBe('572px');
    window.dispatchEvent(new Event('resize'));
    await frame();
    el.dataset.landscape = 'false'; // React sets it after the resize
    await frame();
    expect(right()).toBe('');
    window.dispatchEvent(new Event('resize'));
    await frame();
    el.dataset.landscape = 'true'; // React sets it after the resize
    await frame();
    expect(right()).toBe('572px');
    el.remove();
    await frame();
    expect(right()).toBe('');
    stop();
  });

  it('does no work when only the map changes, and none after the cleanup', async () => {
    const { host, right, stop } = setUp();
    panel('flight-board', { left: 880, host });
    await frame();
    const write = vi.spyOn(host.style, 'setProperty');
    host.querySelector('.map').textContent = '6 trains';
    await frame();
    expect(write).not.toHaveBeenCalled();
    stop();
    host.replaceChildren();
    window.dispatchEvent(new Event('resize'));
    await frame();
    expect(right()).toBe('572px');
  });
});

describe('watchSidePanelEdge as a sheet lift (#411)', () => {
  const frame = () => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  it('lifts the nodes over the sheet on top, and drops when it goes', async () => {
    document.body.innerHTML = '<div class="app-container"></div>';
    const host = document.querySelector('.app-container');
    const stack = document.createElement('div');
    const credit = document.createElement('a');
    host.append(stack, credit);
    const stop = watchSidePanelEdge({ current: stack }, document, { lift: [{ current: stack }, { current: credit }] });
    const el = panel('bus-stop-board', { left: 0, landscape: 'false', host });
    el.getBoundingClientRect = () => ({ width: 366, height: 300 });
    el.style.bottom = '0px'; // a bottom sheet: its height reaches the screen edge (#476)
    await frame();
    expect(stack.style.getPropertyValue('--sheet-lift')).toBe('300.0px');
    expect(credit.style.getPropertyValue('--sheet-lift')).toBe('300.0px');
    el.dataset.landscape = 'true'; // a side panel: the credit stays at its bottom left place
    await frame();
    expect(credit.style.getPropertyValue('--sheet-lift')).toBe('');
    el.dataset.landscape = 'false';
    await frame();
    expect(credit.style.getPropertyValue('--sheet-lift')).toBe('300.0px');
    el.remove();
    await frame();
    expect(credit.style.getPropertyValue('--sheet-lift')).toBe('');
    stop();
  });

  it('follows a sheet that only moves by its transform, as in a slide, a drag and a dismissal', async () => {
    document.body.innerHTML = '<div class="app-container"></div>';
    const host = document.querySelector('.app-container');
    const credit = document.createElement('a');
    host.append(credit);
    const el = panel('bus-stop-board', { left: 0, landscape: 'false', host });
    el.getBoundingClientRect = () => ({ width: 366, height: 300 });
    el.style.bottom = '0px';
    const stop = watchSidePanelEdge({ current: null }, document, { lift: [{ current: credit }] });
    const lift = () => credit.style.getPropertyValue('--sheet-lift');
    await new Promise((done) => { setTimeout(done, 300); }); // at rest: the watch has stopped reading
    el.dataset.dragging = 'true';
    for (const [y, expected] of [[40, '260.0px'], [90, '210.0px'], [0, '300.0px'], [348, '0.0px']]) {
      el.style.transform = `matrix(1, 0, 0, 1, 0, ${y})`;
      await frame();
      expect(lift()).toBe(expected);
    }
    stop();
  });

  it.each([
    ['a bottom sheet', 0, 300, 266], // 34 px of safe area: the node adds it again in its own `bottom`
    ['a card that floats above the edge (the Renfe train card in a wide window)', 46, 120, 132],
  ])('lifts by the top edge of %s', async (_name, bottom, height, lift) => {
    document.body.innerHTML = '<div class="app-container"></div>';
    document.documentElement.style.setProperty('--sheet-gap', '46px');
    const host = document.querySelector('.app-container');
    const credit = document.createElement('a');
    host.append(credit);
    const el = panel('renfe-train-panel', { left: 0, host });
    delete el.dataset.landscape;
    el.style.bottom = `${bottom}px`;
    el.getBoundingClientRect = () => ({ width: 366, height });
    const stop = watchSidePanelEdge({ current: null }, document, { lift: [{ current: credit }] });
    await frame();
    expect(credit.style.getPropertyValue('--sheet-lift')).toBe(`${lift}.0px`);
    stop();
    document.documentElement.style.removeProperty('--sheet-gap');
  });
});
