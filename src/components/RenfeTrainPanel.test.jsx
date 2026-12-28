// @vitest-environment jsdom
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import RenfeTrainPanel from './RenfeTrainPanel';

const hook = vi.hoisted(() => ({ useRenfeBoard: vi.fn(() => ({ rows: null, nowSec: 0 })) }));
vi.mock('../utils/useRenfeBoard', () => hook);

afterEach(() => { cleanup(); hook.useRenfeBoard.mockClear(); });

const train = (over = {}) => ({ tripId: '4049X24037C2', line: 'C2', ts: Date.now(), nextStop: 'renfe:65001', delaySec: 0, ...over });

describe('RenfeTrainPanel (#218)', () => {
  it('joins the train to a row under any number of a merged trip', () => {
    hook.useRenfeBoard.mockReturnValue({ rows: [{ number: '35419', numbers: ['35419', '14404'], destination: 'Gandia', min: 600, live: false }], nowSec: 0 });
    render(<RenfeTrainPanel tripId="1440412026-12-15" trains={[train({ tripId: '1440412026-12-15', line: 'C2' })]} onClose={() => {}} />);
    expect(screen.getByText(/Gandia/)).toBeTruthy();
    hook.useRenfeBoard.mockReturnValue({ rows: null, nowSec: 0 });
  });

  it('names the next station, never its number', () => {
    const { container } = render(<RenfeTrainPanel tripId="4049X24037C2" trains={[train()]} onClose={() => {}} />);
    expect(container.textContent).toContain('Roca-Cúper');
    expect(container.textContent).not.toContain('65001');
  });

  it('follows the live train after a poll and keeps the last data when it leaves the feed', () => {
    const { rerender, container } = render(<RenfeTrainPanel tripId="4049X24037C2" trains={[train()]} onClose={() => {}} />);
    expect(container.textContent).not.toMatch(/\+?7/);
    rerender(<RenfeTrainPanel tripId="4049X24037C2" trains={[train({ delaySec: 420 })]} onClose={() => {}} />);
    expect(container.textContent).toMatch(/7/);
    rerender(<RenfeTrainPanel tripId="4049X24037C2" trains={[]} onClose={() => {}} />);
    expect(container.textContent).toMatch(/7/);
    expect(container.querySelector('aside').style.opacity).toBe('');
  });

  describe('time to the next stop past 60 minutes (#279)', () => {
    const rowAt = (min, dueMin) => hook.useRenfeBoard.mockReturnValue({ rows: [{ numbers: ['24037'], destination: 'Gandia', min, live: false }], nowSec: (min - dueMin) * 60 });
    const panel = () => render(<RenfeTrainPanel tripId="4049X24037C2" trains={[train()]} onClose={() => {}} />).container.textContent;
    afterEach(() => hook.useRenfeBoard.mockReturnValue({ rows: null, nowSec: 0 }));

    it('60 minutes stays "60 min"', () => {
      rowAt(1000, 60);
      expect(panel()).toContain('· 60 min');
    });

    it('61 minutes shows the clock time of the stop instead', () => {
      rowAt(1000, 61);
      const text = panel();
      expect(text).toContain('· 16:40');
      expect(text).not.toContain('61 min');
    });

    it('the clock wraps after midnight: service-day minute 1455 is 00:15', () => {
      rowAt(1455, 61);
      expect(panel()).toContain('· 00:15');
    });
  });

  describe('colours (#316)', () => {
    const panel = (over, board = { rows: null, nowSec: 0 }, trains) => { hook.useRenfeBoard.mockReturnValue(board); return render(<RenfeTrainPanel tripId="4049X24037C2" trains={trains ?? [train(over)]} onClose={() => {}} />).container; };
    afterEach(() => hook.useRenfeBoard.mockReturnValue({ rows: null, nowSec: 0 }));

    it('the platform is the place label, BUS stays BUS', () => {
      const c = panel({ platform: '3' });
      expect(screen.getByText('Platform 3').style.background).toBe('var(--status-place-fill)');
      cleanup();
      panel({ platform: 'BUS' });
      expect(screen.getByText('BUS').style.color).toBe('var(--status-place-text)');
      expect(c.textContent).not.toMatch(/Platform BUS/);
    });

    it('a delay from 5 minutes is orange, a smaller one is quiet, and an hour reads 1h 10m', () => {
      panel({ delaySec: 5 * 60 });
      expect(screen.getByText('+5 min').style.color).toBe('var(--status-change-text)');
      cleanup();
      panel({ delaySec: 4 * 60 });
      expect(screen.getByText('+4 min').style.color).toBe('');
      cleanup();
      const c = panel({ delaySec: 70 * 60 });
      expect(c.textContent).toContain('1h 10m');
      expect(c.textContent).not.toContain('70 min');
    });

    it.each([['left the feed', []], ['has an old place', [train({ platform: '3', delaySec: 6 * 60, ts: Date.now() - 3_600_000 })]]])('a train that %s goes quiet and says its data is old, with no text faded by opacity', (_, later) => {
      const { rerender, container: c } = render(<RenfeTrainPanel tripId="4049X24037C2" trains={[train({ platform: '3', delaySec: 6 * 60 })]} onClose={() => {}} />);
      expect(screen.queryByText('Last known data')).toBeNull();
      rerender(<RenfeTrainPanel tripId="4049X24037C2" trains={later} onClose={() => {}} />);
      expect(screen.getByText('Last known data')).toBeTruthy();
      expect(c.innerHTML).not.toMatch(/opacity/);
      expect(screen.getByText(/Next station/).parentElement.style.color).toBe('var(--text-secondary)');
      expect(screen.getByText('Platform 3').style.background).toBe('var(--status-past-fill)');
      expect(screen.getByText('+6 min').style.color).toBe('');
    });
  });

  describe('Cancelled Train (#287)', () => {
    it('says "Cancelled" with the shared look and shows no time, delay or live wording', () => {
      hook.useRenfeBoard.mockReturnValue({ rows: [{ numbers: ['24037'], destination: 'Gandia', min: 1000, live: false, cancelled: true }], nowSec: 990 * 60, cancelled: new Set(['24037']) });
      const { container } = render(<RenfeTrainPanel tripId="4049X24037C2" trains={[train({ delaySec: 420 })]} onClose={() => {}} />);
      const word = screen.getByText('Cancelled');
      expect(word.style.color).toBe('var(--status-off-text)');
      expect(word.style.background).toBe('var(--status-off-fill)');
      expect(screen.getByText(/Gandia/).getAttribute('style')).toContain('line-through');
      expect(container.textContent).not.toMatch(/min|\d{2}:\d{2}|on time|7|Due|scheduled/i);
      hook.useRenfeBoard.mockReturnValue({ rows: null, nowSec: 0 });
    });
  });
});

describe('RenfeTrainPanel shape (#476)', () => {
  const card = (width, height) => {
    window.innerWidth = width; window.innerHeight = height;
    return render(<RenfeTrainPanel tripId="4049X24037C2" trains={[train()]} onClose={() => {}} />).container.querySelector('aside').style;
  };
  afterEach(() => { window.innerWidth = 1024; window.innerHeight = 768; });

  it('ends on the screen edge on an upright phone', () => {
    const style = card(375, 667);
    expect(style.bottom).toBe('0px');
    expect(style.borderRadius).toBe('var(--radius) var(--radius) 0 0');
    expect(style.padding).toContain('var(--sheet-gap)');
  });

  it('stays a floating card in a wide window', () => {
    const style = card(1024, 768);
    expect(style.bottom).toBe('calc(12px + env(safe-area-inset-bottom, 0px))');
    expect(style.borderRadius).toBe('var(--radius)');
    expect(style.padding).toBe('12px 16px');
  });
});
