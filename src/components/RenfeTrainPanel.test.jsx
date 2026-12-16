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
  it('loads every Cercanias line for a Regional train', () => {
    render(<RenfeTrainPanel tripId="1440412026-12-15" trains={[train({ tripId: '1440412026-12-15', line: 'Regional' })]} onClose={() => {}} />);
    expect(hook.useRenfeBoard.mock.calls[0][1]).toEqual(['C1', 'C2', 'C3', 'C5', 'C6']);
  });

  it('joins the train to a row under any number of a merged trip', () => {
    hook.useRenfeBoard.mockReturnValue({ rows: [{ number: '35419', numbers: ['35419', '14404'], destination: 'Gandia', min: 600, live: false }], nowSec: 0 });
    render(<RenfeTrainPanel tripId="1440412026-12-15" trains={[train({ tripId: '1440412026-12-15', line: 'Regional' })]} onClose={() => {}} />);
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
});
