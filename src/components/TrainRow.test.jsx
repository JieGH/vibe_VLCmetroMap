// @vitest-environment jsdom
// The memo of TrainRow (#314): a tick draws only the rows that look different, and never leaves an old look behind.
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import TrainRow from './TrainRow';

const drawn = vi.hoisted(() => vi.fn());
vi.mock('./BoardRow', async (orig) => { const { default: Row } = await orig(); return { default: (props) => { drawn(); return <Row {...props} />; } }; });
afterEach(() => { cleanup(); drawn.mockClear(); });

const AT = Date.parse('2026-12-22T10:00:00+01:00');
const row = (over) => <table><tbody><TrainRow rowKey="a" nodeKey="C1" node={<b>C1</b>} destination="Gandia" platform="3" scheduledMs={AT + 600_000} delayMin={0} live={{ isLive: true, seenAt: AT }} now={AT} {...over} /></tbody></table>;

describe('TrainRow', () => {
  it('is not drawn again on a tick that changes nothing it shows, and is when the minute changes', () => {
    const { rerender } = render(row());
    rerender(row({ now: AT + 10_000 }));
    expect(drawn).toHaveBeenCalledTimes(1);
    rerender(row({ now: AT + 40_000 }));
    expect(drawn).toHaveBeenCalledTimes(2);
    expect(screen.getByText('9')).toBeTruthy();
  });

  it('turns red at 2 minutes although the number stays the same', () => {
    const colour = () => screen.getByText('2').closest('td > div').style.color;
    const { rerender } = render(row({ scheduledMs: AT + 125_000 }));
    expect(colour()).toBe('var(--text-primary)');
    rerender(row({ scheduledMs: AT + 125_000, now: AT + 10_000 }));
    expect(colour()).toBe('var(--status-hurry-fill)');
  });

  it('draws a new badge when nodeKey changes', () => {
    const { rerender } = render(row());
    rerender(row({ nodeKey: 'C2', node: <b>C2</b> }));
    expect(screen.getByText('C2')).toBeTruthy();
  });

  it('says BUS, not a platform called BUS, when a bus replaces the train', () => {
    render(row({ platform: 'BUS' }));
    expect(screen.getByText('BUS').style.background).toBe('var(--status-place-fill)');
  });
});
