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

  it('puts the number, the status and the note on line 2, filling only Last call', () => {
    const cells = row({ number: 'VY1 / IB2', labels: [{ role: 'change', text: 'Delayed +1h 10m' }, { role: 'hurry', text: 'Last call' }], note: 'Works' });
    expect(cells[0].querySelectorAll('div')[1].textContent).toBe('VY1 / IB2Delayed +1h 10mLast callWorks');
    expect(screen.getByText('Delayed +1h 10m').style.background).toBe('');
    expect(screen.getByText('Delayed +1h 10m').style.color).toBe('var(--status-change-text)');
    expect(screen.getByText('Last call').style.background).toBe('var(--status-hurry-fill)');
  });
});
