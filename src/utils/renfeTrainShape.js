// Our own front view of a train (#281), one drawing for the map image (canvas Path2D) and RenfeMark (inline SVG).
// 24 x 24 grid, filled with the even-odd rule: the window and the two lights are holes, so the white behind shows through.
export const TRAIN_VIEWBOX = 24;
export const TRAIN_PATH = [
  'M9 1h6a4 4 0 0 1 4 4v14H5V5a4 4 0 0 1 4-4z', // body, rounded roof
  'M8.5 4h7a1.5 1.5 0 0 1 1.5 1.5V10H7V5.5A1.5 1.5 0 0 1 8.5 4z', // window
  'M8.5 13.4a1.6 1.6 0 1 0 0 3.2a1.6 1.6 0 1 0 0-3.2z', // left light
  'M15.5 13.4a1.6 1.6 0 1 0 0 3.2a1.6 1.6 0 1 0 0-3.2z', // right light
  'M6.5 19h3.5l-1 3.5H5.5z', // left rail
  'M14 19h3.5l1 3.5h-3.5z', // right rail
].join('');
