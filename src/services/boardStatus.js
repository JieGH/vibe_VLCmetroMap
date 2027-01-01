// The Service Status sheet a board asks for (ADR-0037). ServiceStatusBar draws it, outside the board's React tree, so its taps and
// drags never reach the board, which stays mounted under it.
import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

let sheet = null; // { id: of the button that opened it, opener, network: the tab shown, board: what the board says now }
const listeners = new Set();
const set = (next) => { sheet = next; listeners.forEach((l) => l()); };
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };

export const openBoardStatus = (next) => set(next);
export const showBoardStatusTab = (network) => set({ ...sheet, network });
export const updateBoardStatus = (id, board) => { if (sheet?.id === id) set({ ...sheet, board }); };
/** Without a word: the board went, or a pick replaced what is on screen. `id`: only the sheet of that button. */
export const dropBoardStatus = (id) => { if (sheet && (id === undefined || sheet.id === id)) set(null); };
/** The user closed it: the focus goes back to the button. The sheet goes first, as the board under it is hidden and cannot take it. */
export const closeBoardStatus = () => {
  if (!sheet) return;
  const { opener } = sheet;
  flushSync(() => set(null));
  opener.focus({ preventScroll: true });
};

const isOpen = (id) => () => sheet !== null && (id === undefined || sheet.id === id);
export const useBoardStatus = () => useSyncExternalStore(subscribe, () => sheet, () => sheet);
/** Whether the sheet is open, that of the button `id` if given. A boolean, so a board is not rendered again by what it sends. */
export const useBoardStatusOpen = (id) => useSyncExternalStore(subscribe, isOpen(id), isOpen(id));
