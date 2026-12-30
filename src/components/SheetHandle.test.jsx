// @vitest-environment jsdom
// A bottom sheet has no expand button: its drag handle is a button that toggles the size. A side panel keeps the button.
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import BoardSheet from './BoardSheet';
import { keepTap } from './SheetHandle';

const mount = (width) => { window.innerWidth = width; return render(<BoardSheet title="T" label="T" closeLabel="Close" onClose={() => {}} />); };
const handle = () => screen.getByTestId('station-drag-handle');
afterEach(cleanup);

describe('the size of a sheet', () => {
  it('bottom sheet: a tap on the handle toggles it, and there is no expand button', () => {
    const { container } = mount(390);
    expect(container.querySelector('.station-panel-expand')).toBeNull();
    expect(handle().tagName).toBe('BUTTON');
    expect(handle().getAttribute('data-drag-handle')).toBe('true'); // useDragToDismiss lets a drag start on it
    expect(handle().getAttribute('aria-label')).toBe('Collapse station panel'); // this sheet opens expanded
    expect(handle().getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(handle());
    expect(handle().getAttribute('aria-label')).toBe('Expand station panel');
    expect(handle().getAttribute('aria-expanded')).toBe('false');
  });

  it('a tap on the name in the header does not resize the sheet, and the header takes the tap itself', () => {
    const { container } = mount(390);
    const head = container.querySelector('.station-panel-header');
    const props = head[Object.keys(head).find((k) => k.startsWith('__reactProps'))];
    expect(props.onClick).toBe(keepTap); // all jsdom can show of it: Chrome's touch targeting is not there
    fireEvent.click(head.querySelector('h2'));
    expect(handle().getAttribute('aria-expanded')).toBe('true');
  });

  it('a drag on the handle is not a tap', () => {
    mount(390);
    const at = (type, clientY) => fireEvent(handle(), new MouseEvent(type, { bubbles: true, clientY, button: 0 }));
    at('pointerdown', 500);
    at('pointermove', 530);
    at('pointerup', 530);
    fireEvent.click(handle()); // the click a browser sends after the pointerup
    expect(handle().getAttribute('aria-expanded')).toBe('true');
  });

  it('side panel: no handle, the button stays', () => {
    const { container } = mount(1280);
    expect(screen.queryByTestId('station-drag-handle')).toBeNull();
    expect(container.querySelector('.station-panel-expand')).toBeTruthy();
  });
});
