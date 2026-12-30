import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as mapStyle from '../src/utils/mapStyle';
import { regionPictureStamp, webpWidth, WIDTH, LIMIT } from './regionPictureCore.mjs';
import pin from './basemap_pin.json';
import made from './region_picture.json';

const file = (theme) => fs.readFileSync(path.join(import.meta.dirname, '../src/assets', `region-${theme}.webp`));

describe('the committed Region Pictures', () => {
  it('were made from the pinned map data and the map colours of today', () => {
    expect(made, 'The map data or the map colours changed: run `npm run make:region-picture` and commit the result.')
      .toEqual(regionPictureStamp(pin, mapStyle));
  });

  it.each(Object.keys(mapStyle.THEME_FLAVOURS))('%s is 1536 px wide and at most 150 kB', (theme) => {
    expect(webpWidth(file(theme))).toBe(WIDTH);
    expect(file(theme).length).toBeLessThanOrEqual(LIMIT);
  });
});
