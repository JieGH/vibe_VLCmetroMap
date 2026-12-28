// @vitest-environment jsdom
// The memo of TrainRow (#314): a tick draws only the rows that look different, and never leaves an old look behind.
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import TrainRow from './TrainRow';
import { clockAt } from '../utils/countdownHeat';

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

  // Line 1 and line 2 of the time cell (#374).
  const lines = () => [...document.querySelectorAll('.station-arrival-due > div')];
  const below = () => lines()[1];
  const seen = (el) => [...el.childNodes].filter((n) => n.className !== 'visually-hidden').map((n) => n.textContent).join(''); // what the eye reads, not the screen reader's words
  const sched = (min) => clockAt(AT + min * 60_000);

  it('shows the scheduled clock on line 1 and nothing below for a train on time with more than 10 minutes to go', () => {
    render(row({ scheduledMs: AT + 11 * 60_000 }));
    expect(seen(lines()[0])).toBe(sched(11));
    expect(below()).toBeUndefined();
  });

  it('shows the countdown below from "10 min", and not at "11 min"', () => {
    const { rerender } = render(row({ scheduledMs: AT + 629_000 }));
    expect(seen(below())).toBe('10min');
    expect(seen(lines()[0])).toBe(clockAt(AT + 629_000));
    rerender(row({ scheduledMs: AT + 630_000 }));
    expect(below()).toBeUndefined();
  });

  it('keeps the scheduled clock big and normal while the countdown runs, quiet until 2 minutes and then red', () => {
    const { rerender } = render(row({ scheduledMs: AT + 125_000 }));
    expect(lines()[0].style.color).toBe('var(--text-primary)');
    expect(seen(below())).toBe('2min');
    expect(below().style.color).toBe('var(--text-secondary)');
    rerender(row({ scheduledMs: AT + 125_000, now: AT + 10_000 }));
    expect(below().style.color).toBe('var(--status-hurry-fill)');
    expect(lines()[0].style.color).toBe('var(--text-primary)');
  });

  it.each([1, 4])('shows %i minutes late as its new clock, quiet, never a countdown, with no Delayed or On time word', (late) => {
    render(row({ scheduledMs: AT, delayMin: late, now: AT - 5 * 60_000 }));
    expect(seen(lines()[0])).toBe(clockAt(AT));
    expect(seen(below())).toBe(clockAt(AT + late * 60_000));
    expect(below().style.color).toBe('var(--text-secondary)');
    expect(screen.queryByText('On time')).toBeNull();
    expect(screen.queryByText('Delayed', { exact: false })).toBeNull();
  });

  it('shows 5 minutes late as its new clock in orange, and Delayed +5 min on line 2 of the destination', () => {
    render(row({ scheduledMs: AT, delayMin: 5, now: AT - 5 * 60_000 }));
    expect(seen(below())).toBe(clockAt(AT + 5 * 60_000));
    expect(below().style.color).toBe('var(--status-change-text)');
    expect(screen.getByText('Delayed +5 min')).toBeTruthy();
  });

  it('turns the new clock of a late train red within 2 minutes of its real departure, and keeps the clock under 30 seconds', () => {
    const { rerender } = render(row({ scheduledMs: AT - 5 * 60_000, delayMin: 6, now: AT - 60_000 })); // leaves in 60 s
    expect(seen(below())).toBe(clockAt(AT + 60_000));
    expect(below().style.color).toBe('var(--status-hurry-fill)');
    rerender(row({ scheduledMs: AT - 5 * 60_000, delayMin: 6, now: AT - 10_000 })); // leaves in 10 s
    expect(seen(below())).toBe(clockAt(AT + 60_000));
    expect(below().style.color).toBe('var(--status-hurry-fill)');
    expect(screen.queryByTestId('station-arriving-dot')).toBeNull();
  });

  it('shows 3 minutes late and 119 seconds from leaving as a red clock, not a countdown', () => {
    render(row({ scheduledMs: AT, delayMin: 3, now: AT + 180_000 - 119_000 }));
    expect(seen(below())).toBe(clockAt(AT + 180_000));
    expect(below().style.color).toBe('var(--status-hurry-fill)');
  });

  it('says Arriving in red below for a train on time under 30 seconds, with no blinking dot', () => {
    render(row({ scheduledMs: AT + 20_000 }));
    expect(seen(below())).toBe('Arriving');
    expect(below().style.color).toBe('var(--status-hurry-fill)');
    expect(screen.queryByTestId('station-arriving-dot')).toBeNull();
  });

  it('strikes the scheduled clock of a Cancelled Train and shows nothing below', () => {
    render(row({ cancelled: true, delayMin: 20 }));
    expect(lines()[0].style.textDecoration).toBe('line-through');
    expect(below()).toBeUndefined();
  });

  it('tells a screen reader which time is scheduled and which is new, and says Scheduled only once', () => {
    const { rerender } = render(row({ scheduledMs: AT + 20 * 60_000, delayMin: 3, live: undefined, platform: undefined }));
    const hidden = () => [...document.querySelectorAll('.visually-hidden')].map((e) => e.textContent);
    expect(hidden()).toEqual(['Scheduled ', 'Expected ']);
    rerender(row({ scheduledMs: AT + 20 * 60_000, live: undefined, platform: undefined })); // on time, not live, nothing below: the status word says it
    expect(hidden()).toEqual(['Scheduled']);
    rerender(row({ scheduledMs: AT + 5 * 60_000, live: undefined, platform: undefined })); // a countdown below: the time says it
    expect(hidden()).toEqual(['Scheduled ']);
    rerender(row({ scheduledMs: AT + 20 * 60_000, platform: undefined }));
    expect(hidden()).toEqual(['On time']);
  });

  it('does not draw a row again for a tick while it is on time with 40 minutes to go, but does at 10 minutes, each minute after, 2 minutes and 30 seconds', () => {
    const at = (sec, isLive = true) => { const now = AT + 40 * 60_000 - sec * 1000; return row({ scheduledMs: AT + 40 * 60_000, now, live: { isLive, seenAt: now } }); };
    const { rerender } = render(at(2400));
    rerender(at(2390));
    rerender(at(2000));
    expect(drawn).toHaveBeenCalledTimes(1);
    rerender(at(629)); // "10 min" appears
    expect(drawn).toHaveBeenCalledTimes(2);
    rerender(at(569)); // 9
    expect(drawn).toHaveBeenCalledTimes(3);
    rerender(at(125));
    expect(drawn).toHaveBeenCalledTimes(4);
    rerender(at(115)); // red
    expect(drawn).toHaveBeenCalledTimes(5);
    rerender(at(25)); // Arriving
    expect(drawn).toHaveBeenCalledTimes(6);
    rerender(at(25, false)); // the live mark changes
    expect(drawn).toHaveBeenCalledTimes(7);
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

  it('is never red on an arrival: quiet or orange, also seconds before it comes in (#464)', () => {
    const { rerender } = render(row({ arrival: true, scheduledMs: AT + 60_000 }));
    expect(below().style.color).toBe('var(--text-secondary)');
    rerender(row({ arrival: true, scheduledMs: AT + 10_000 }));
    expect(below().style.color).toBe('var(--text-secondary)');
    rerender(row({ arrival: true, scheduledMs: AT - 5 * 60_000, delayMin: 6 }));
    expect(below().style.color).toBe('var(--status-change-text)');
    rerender(row({ arrival: true, scheduledMs: AT, delayMin: 1 }));
    expect(below().style.color).toBe('var(--text-secondary)');
  });
});
