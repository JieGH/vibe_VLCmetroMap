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

  it('follows the live train after a poll and keeps the last data when it leaves the feed', () => {
    const { rerender, container } = render(<RenfeTrainPanel tripId="4049X24037C2" trains={[train()]} onClose={() => {}} />);
    expect(container.textContent).not.toMatch(/\+?7/);
    rerender(<RenfeTrainPanel tripId="4049X24037C2" trains={[train({ delaySec: 420 })]} onClose={() => {}} />);
    expect(container.textContent).toMatch(/7/);
    rerender(<RenfeTrainPanel tripId="4049X24037C2" trains={[]} onClose={() => {}} />);
    expect(container.textContent).toMatch(/7/);
    expect(container.querySelector('aside').style.opacity).toBe('0.6');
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

  describe('Cancelled Train (#287)', () => {
    it('says "Cancelled" with the shared look and shows no time, delay or live wording', () => {
      hook.useRenfeBoard.mockReturnValue({ rows: [{ numbers: ['24037'], destination: 'Gandia', min: 1000, live: false, cancelled: true }], nowSec: 990 * 60, cancelled: new Set(['24037']) });
      const { container } = render(<RenfeTrainPanel tripId="4049X24037C2" trains={[train({ delaySec: 420 })]} onClose={() => {}} />);
      const word = screen.getByText('Cancelled');
      expect(word.getAttribute('style')).toContain('font-weight: 700');
      expect(screen.getByText(/Gandia/).getAttribute('style')).toContain('line-through');
      expect(container.textContent).not.toMatch(/min|\d{2}:\d{2}|on time|7|Due|scheduled/i);
      hook.useRenfeBoard.mockReturnValue({ rows: null, nowSec: 0 });
    });
  });
});
