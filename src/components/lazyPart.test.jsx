// @vitest-environment jsdom
import React from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { it, expect, vi, afterEach } from 'vitest';
import { lazyPart } from './lazyPart';

vi.mock('../utils/chunkReload', () => ({ isChunkLoadError: (e) => /dynamically imported|Unable to preload CSS/.test(e?.message || ''), reloadOnceForNewBuild: () => false }));
vi.mock('../i18n', () => ({ useTranslation: () => ({ t: (k) => k }) }));

const chunkError = () => new TypeError('Failed to fetch dynamically imported module');
const Failed = ({ onRetryLoad }) => <button onClick={onRetryLoad}>failed-retry</button>;
const Real = ({ name }) => <p>real {name}</p>;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
afterEach(() => { cleanup(); document.head.innerHTML = ''; });

it('shows Failed on a chunk error, and a retry loads the real part with its props', async () => {
  const load = vi.fn().mockRejectedValueOnce(chunkError()).mockResolvedValue({ default: Real });
  const Part = lazyPart(load, Failed);
  render(<Part name="x" />);
  await flush();
  await act(async () => { fireEvent.click(screen.getByText('failed-retry')); });
  await flush();
  expect(load).toHaveBeenCalledTimes(2);
  expect(screen.getByText('real x')).toBeTruthy();
});

it('makes a fresh attempt on a new mount after a failure', async () => {
  const load = vi.fn().mockRejectedValueOnce(chunkError()).mockResolvedValue({ default: Real });
  const Part = lazyPart(load, Failed);
  const first = render(<Part name="y" />);
  await flush();
  first.unmount();
  render(<Part name="y" />);
  await flush();
  expect(screen.getByText('real y')).toBeTruthy();
});

it('lets a real code error reach the boundary', async () => {
  const Part = lazyPart(() => Promise.reject(new Error('boom')), Failed);
  class Boundary extends React.Component {
    state = { err: null };
    static getDerivedStateFromError(err) { return { err }; }
    render() { return this.state.err ? <p>caught {this.state.err.message}</p> : this.props.children; }
  }
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<Boundary><Part /></Boundary>);
  await flush();
  expect(screen.getByText('caught boom')).toBeTruthy();
});

it('requests a failed stylesheet again before the retry loads', async () => {
  const link = document.createElement('link');
  link.rel = 'stylesheet'; link.href = '/a.css';
  document.head.appendChild(link);
  link.dispatchEvent(new Event('error')); // jsdom never loads it; a browser reports the failure like this
  const order = [];
  const load = vi.fn(async () => { order.push('load'); if (load.mock.calls.length === 1) throw chunkError(); return { default: Real }; });
  const Part = lazyPart(load, Failed);
  render(<Part name="z" />);
  await flush();
  await act(async () => { fireEvent.click(screen.getByText('failed-retry')); });
  const copy = document.querySelector('link[rel="stylesheet"]');
  expect(copy).not.toBe(link);
  expect(order).toEqual(['load']); // the retry waits for the stylesheet
  await act(async () => { copy.onload(); });
  await flush();
  expect(order).toEqual(['load', 'load']);
  expect(screen.getByText('real z')).toBeTruthy();
});
