// Colour maths shared by the contrast tests.
export const parts = (c) => (c.startsWith('#') ? [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).concat(1) : c.match(/[\d.]+/g).map(Number).concat(1).slice(0, 4));
// A see-through shade over a solid colour, as the browser paints it.
export const over = (shade, base) => {
  const [r, g, b, a] = parts(shade);
  const p = parts(base);
  return `#${[r, g, b].map((v, i) => Math.round(v * a + p[i] * (1 - a)).toString(16).padStart(2, '0')).join('')}`;
};
