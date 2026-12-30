// @vitest-environment jsdom
import React, { useState } from 'react';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import LazyWhatsNewModal from './LazyWhatsNewModal';
import { hasSeenWhatsNew } from '../utils/whatsNew';

const chunk = vi.hoisted(() => ({ fail: false, loads: 0 }));
vi.mock('./WhatsNewModal', async (original) => {
  chunk.loads += 1;
  if (chunk.fail) throw new Error('offline');
  return original();
});
// Vitest wraps the factory's error, so every failure here counts as a missing file.
vi.mock('../utils/chunkReload', () => ({ isChunkLoadError: () => true, reloadOnceForNewBuild: () => false }));

function Host() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>open</button>
      {open && <LazyWhatsNewModal isOpen onClose={() => setOpen(false)} />}
    </>
  );
}

const click = async (name) => {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
};

beforeEach(() => { window.localStorage.clear(); });
afterEach(cleanup);

it('a failed load can be closed without marking it seen, and the next opening loads it', async () => {
  chunk.fail = true;
  render(<Host />);
  await click('open');
  expect(screen.getByRole('status').textContent).toContain('This part could not load');
  await click('Close');
  expect(screen.queryByRole('status')).toBeNull();
  expect(hasSeenWhatsNew()).toBe(false);

  chunk.fail = false;
  await click('open');
  expect(await screen.findByRole('dialog')).toBeTruthy();
  expect(hasSeenWhatsNew()).toBe(false);
  await click('Got it');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(hasSeenWhatsNew()).toBe(true);
});
