// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { syncSidePanelEdge } from './sidePanelEdge';

const panel = (cls, { left, landscape = 'true', hidden = false }) => {
  const el = document.createElement('aside');
  el.className = `station-panel ${cls}`;
  el.dataset.landscape = landscape;
  if (hidden) el.style.visibility = 'hidden';
  el.style.right = '16px';
  el.getBoundingClientRect = () => ({ width: 1440 - 16 - left });
  Object.defineProperty(el, 'offsetParent', { value: { getBoundingClientRect: () => ({ right: 1440 }) } });
  document.body.append(el);
  return el;
};

describe('syncSidePanelEdge', () => {
  let stack;
  beforeEach(() => {
    document.body.innerHTML = '';
    stack = document.createElement('div');
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 1440, configurable: true });
  });

  it('stands 12px left of a panel that is not a Station panel', () => {
    panel('glass-panel flight-board', { left: 880 });
    syncSidePanelEdge(stack);
    expect(stack.style.getPropertyValue('--side-panel-right')).toBe('572px'); // 1440 - 880 + 12
  });

  it('follows the panel on top when another is hidden under it', () => {
    panel('journey', { left: 700, hidden: true });
    panel('status-sheet', { left: 1000 });
    syncSidePanelEdge(stack);
    expect(stack.style.getPropertyValue('--side-panel-right')).toBe('452px');
  });

  it('clears when the panel closes or is a bottom sheet', () => {
    const el = panel('a', { left: 880 });
    syncSidePanelEdge(stack);
    el.dataset.landscape = 'false';
    syncSidePanelEdge(stack);
    expect(stack.style.getPropertyValue('--side-panel-right')).toBe('');
  });
});
