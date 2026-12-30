import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildVectorNoLabels } from '../src/utils/mapStyle';
import { regionPictureStamp, FLAVOURS, webpWidth } from './regionPictureCore.mjs';
import pin from './basemap_pin.json';
import made from './region_picture.json';

const file = (theme) => fs.readFileSync(path.join(import.meta.dirname, '../src/assets', `region-${theme}.webp`));

describe('the committed Region Pictures', () => {
  it('were made from the pinned map data and the map colours of today', () => {
    expect(made, 'The map data or the map colours changed: run `npm run make:region-picture` and commit the result.')
      .toEqual(regionPictureStamp(pin, buildVectorNoLabels));
  });

  it.each(Object.keys(FLAVOURS))('%s is 1536 px wide and at most 150 kB', (theme) => {
    expect(webpWidth(file(theme))).toBe(1536);
    expect(file(theme).length).toBeLessThanOrEqual(150_000);
  });
});
