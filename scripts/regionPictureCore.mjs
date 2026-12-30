// What the committed Region Pictures were made from (#511): scripts/make_region_picture.mjs writes it, regionPicture.test.js compares.
import crypto from 'node:crypto';

export const FLAVOURS = { dark: 'dark', light: 'white' }; // theme -> Protomaps flavour, as in MapView

export const regionPictureStamp = (pin, layersOf) => ({
  archive: pin.sha256,
  bbox: pin.bbox,
  layers: Object.fromEntries(Object.entries(FLAVOURS).map(([theme, flavour]) => [theme, crypto.createHash('sha256').update(JSON.stringify(layersOf(flavour))).digest('hex')])),
});

// Width from the WebP header: a plain lossy file (VP8) or the extended form (VP8X).
export const webpWidth = (file) => (file.toString('latin1', 12, 16) === 'VP8X' ? file.readUIntLE(24, 3) + 1 : file.readUInt16LE(26) & 0x3fff);
