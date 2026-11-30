// @vitest-environment jsdom
import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import SearchBar from './SearchBar';

afterEach(cleanup);

it('a bus line result shows only facts the line has (#190 M4)', () => {
  const { container } = render(<SearchBar stations={[]} isOpen onSelectStation={() => {}} onSelectBusLine={() => {}} onSelectBusStop={() => {}} />);
  const input = container.querySelector('input');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: '19' } });
  expect(document.body.textContent).toMatch(/EMT València · \d+ stops/);
  expect(document.body.textContent).not.toContain('undefined');
});
