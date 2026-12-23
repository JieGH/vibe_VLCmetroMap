// The text colour, white or black, that reads better on a hex background (WCAG contrast). A mid-tone colour always reaches 4.58:1 with one of the two.
const channel = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrastRatio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
export const readableText = (background, light = '#ffffff', dark = '#000000') =>
  (contrastRatio(background, light) >= contrastRatio(background, dark) ? light : dark);
