// The motion of the bus marker (#192), pure: what is drawn this frame from what the estimator says now. No clock, no DOM.
//   - the disc glides forward to the estimate and never backwards; a new departure starts where its estimate is;
//   - the stretch is the estimate's, whole, but its tail never goes below the furthest start drawn; a dot held by "never backwards" fades after 20 s and returns when it moves;
//   - beside the stop sign the disc steps aside and keeps its side until it is clear.
export const HELD_FADE_MS = 20000;
const CATCH_UP_MS = 2000; // a longer gap (a hidden page) is not animated
const MIN_SPEED_MPS = 14; // the glide, in metres a second, at least; half the remaining gap a second when that is more
const SIGN_FAR_PX = 44;
const SIGN_NEAR_PX = 26;

const FRAME_MS = 16;
/**
 * The time to glide for at a tick, from the gap since the last one: while it animates, the gap; after an idle tick (a 1 s
 * timer) one frame, or the first frame of a glide would jump a second; after a gap over 2 s, the whole gap (a hidden page
 * catches up at once); null (the first tick ever) is the same.
 */
export const frameDtMs = (elapsedMs, wasMoving) => {
  if (elapsedMs == null) return Infinity;
  return wasMoving || elapsedMs > CATCH_UP_MS ? elapsedMs : Math.min(elapsedMs, FRAME_MS);
};

// floor: the furthest start drawn for this departure (a dot's place, a stretch's tail); it survives a result with no position.
export const newMotion = () => ({ id: null, disp: null, floor: 0, heldSince: null });

/**
 * @param {ReturnType<typeof newMotion>} mem
 * @param {{depId: string, along: number|null, held: boolean, kind: string, stretch: [number, number]|null}} est estimateBus' result
 * @param {{nowMs: number, dtMs: number, boardAlong: number, reduced: boolean}} ctx
 * @returns {{mem, view: {along: number|null, stretch: [number, number]|null, faded: boolean, moving: boolean}}}
 */
export const stepMotion = (mem, est, { nowMs, dtMs, boardAlong, reduced }) => {
  const m = mem.id === est.depId ? mem : newMotion();
  if (est.along == null) return { mem: { ...m, id: est.depId, disp: null, heldSince: null }, view: { along: null, stretch: null, faded: false, moving: false } };
  let disp = m.disp;
  if (disp == null || reduced || dtMs > CATCH_UP_MS) disp = Math.max(disp ?? est.along, est.along);
  else if (est.along > disp) disp = Math.min(est.along, disp + (Math.max(MIN_SPEED_MPS, (est.along - disp) / 2) * dtMs) / 1000);
  const along = Math.min(disp, boardAlong);
  const heldSince = est.held ? m.heldSince ?? nowMs : null;
  let stretch = null;
  let floor = m.floor;
  if (est.kind === 'stretch' && est.stretch) {
    const a = Math.min(boardAlong, Math.max(est.stretch[0], floor));
    stretch = [a, Math.max(a, Math.min(boardAlong, est.stretch[1]))]; // floor past the end: from the floor to the stop, no stretch
    floor = a;
  } else floor = Math.max(floor, along);
  return {
    mem: { id: est.depId, disp, floor, heldSince },
    view: { along, stretch, faded: heldSince != null && nowMs - heldSince > HELD_FADE_MS, moving: disp < est.along - 0.5 },
  };
};

/**
 * Which side of the route the disc steps to, and how far (0 to 1), from its screen distance to the stop sign. The shift is
 * smooth in the distance, and the side, once chosen, stays until the disc is clear: it never swaps.
 * @param {-1|0|1} side the side kept so far (0: none)
 * @param {number} distPx
 * @param {(sign: 1|-1) => number} scoreOf higher is the better side; asked only when a side must be chosen
 */
export const stepSide = (side, distPx, scoreOf) => {
  const k = Math.min(1, Math.max(0, (SIGN_FAR_PX - distPx) / (SIGN_FAR_PX - SIGN_NEAR_PX)));
  if (k === 0) return { side: 0, shift: 0 };
  return { side: side || (scoreOf(1) >= scoreOf(-1) ? 1 : -1), shift: k * k * (3 - 2 * k) };
};
