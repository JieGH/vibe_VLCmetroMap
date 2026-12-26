// @vitest-environment jsdom
// The row of the station boards (#373): destination, place and time in three cells.
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import BoardRow from './BoardRow';

afterEach(cleanup);
const row = (props) => { render(<table><tbody><BoardRow rowKey="a" node={<b>C1</b>} name="Gandia" time={{ big: '10:30' }} {...props} /></tbody></table>); return screen.getAllByRole('cell'); };

describe('BoardRow', () => {
  it('has three cells: destination with its identity, the place, the time', () => {
    const cells = row({ place: { text: '6', word: 'Platform' } });
    expect(cells).toHaveLength(3);
    expect(cells[0].textContent).toBe('C1Gandia');
    expect(cells[1].textContent).toBe('Platform 6');
    expect(screen.getByText('6').style.background).toBe('var(--status-place-fill)');
    expect(cells[2].textContent).toBe('10:30');
  });

  it('has an empty place cell and no second line when there is nothing for it, but a screen reader still hears a hidden status', () => {
    const cells = row({ labels: [{ text: 'On time', hidden: true }] });
    expect(cells[1].textContent).toBe('');
    expect(cells[0].querySelectorAll('div')).toHaveLength(1);
    expect(screen.getByText('On time').className).toBe('visually-hidden');
  });

  it('lets a name break after a slash, also when it is a button (#376)', () => {
    row({ name: 'Karlsruhe/Baden-Baden', nameProps: { 'aria-label': 'x' } });
    expect(screen.getByRole('button').innerHTML).toBe('Karlsruhe/<wbr>Baden-Baden');
  });

  it('puts the number, the status and the note on line 2, filling only Last call', () => {
    const cells = row({ number: 'VY1 / IB2', labels: [{ role: 'change', text: 'Delayed +1h 10m' }, { role: 'hurry', text: 'Last call' }], note: 'Works' });
    expect(cells[0].querySelectorAll('div')[1].textContent).toBe('VY1 / IB2Delayed +1h 10mLast callWorks');
    expect(screen.getByText('Delayed +1h 10m').style.background).toBe('');
    expect(screen.getByText('Delayed +1h 10m').style.color).toBe('var(--status-change-text)');
    expect(screen.getByText('Last call').style.background).toBe('var(--status-hurry-fill)');
  });

  it('puts the scheduled clock on line 1 in normal text and the line below in its role, quiet without one, and all quiet for a past row (#374)', () => {
    const time = { big: '10:30', bigWord: 'Scheduled', below: '10:40', belowWord: 'Expected' };
    const cell = (props) => { cleanup(); return row(props)[2]; };
    const lines = (c) => [...c.querySelectorAll(':scope > div')];
    let c = cell({ time });
    expect(lines(c)[0].style.color).toBe('var(--text-primary)');
    expect(lines(c)[1].style.color).toBe('var(--text-secondary)');
    expect(c.textContent).toBe('Scheduled 10:30Expected 10:40');
    expect(lines(cell({ time: { ...time, belowRole: 'change' } }))[1].style.color).toBe('var(--status-change-text)');
    expect(lines(cell({ time: { ...time, belowRole: 'hurry' } }))[1].style.color).toBe('var(--status-hurry-fill)');
    c = cell({ time: { ...time, belowRole: 'change' }, past: true });
    expect(lines(c).map((l) => l.style.color)).toEqual(['var(--text-secondary)', 'var(--text-secondary)']);
    expect(lines(cell({ time: { big: '10:30' } }))).toHaveLength(1);
  });
});
