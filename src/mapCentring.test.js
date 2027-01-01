import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// MapView has no DOM test environment: pin the wiring of the usable-area rule by source.
const mapView = readFileSync(new URL('./components/MapView.jsx', import.meta.url), 'utf8');
// The measuring itself, shared with Heading-up (#546).
const measure = readFileSync(new URL('./utils/measurePadding.js', import.meta.url), 'utf8');

describe('selection centring is wired to measured values', () => {
  it('measures the sheet from its resting layout, not an estimate', () => {
    expect(measure).toContain('restingSheetRect(');
    expect(measure).toContain('panel.offsetParent');
    expect(measure).not.toMatch(/offsetHeight\s*\|\|\s*0\)\s*\+\s*16/);
    expect(measure).not.toContain('panelHeight');
  });

  it('re-centres the same target when the sheet or the map is resized', () => {
    expect(mapView).toContain('new ResizeObserver(');
    expect(mapView).toMatch(/observer\.observe\(panel\)/);
    expect(mapView).toMatch(/observer\.observe\(map\.getContainer\(\)\)/);
    expect(mapView).toContain('samePadding(padding, focusPaddingRef.current)');
    expect(mapView).toContain('recentreOnResize(map, coords, padding)');
  });

  it('leaves the camera to a Journey that is shown: a turned phone must not centre the map on the destination (#385)', () => {
    expect(mapView).toMatch(/const recentre = \(\) => \{\n\s*frame = 0;\n\s*if \(journeyOverlayRef\.current \|\| map\.getContainer\(\)\.dataset\.headingUp\) return;/);
  });

  it('counts the open menu beside the map, from its resting place, and never the bottom sheet of a phone (#384)', () => {
    expect(measure).toMatch(/menu && window\.innerWidth > MOBILE_BREAKPOINT_PX \? restingSheetRect\(/);
    expect(measure).toContain('document.querySelector(OPEN_MENU)');
    expect(measure).toContain('menuRect: menuRest &&');
  });

  it('centres a Renfe Station too, but only on a wide window (#384)', () => {
    expect(mapView).toMatch(/focusCoordsRef\.current = null;[^\n]*\n\s*if \(window\.innerWidth <= MOBILE_BREAKPOINT_PX \|\| !selectedRenfeStation\.coordinates\) return undefined;/);
    expect(mapView).toMatch(/recentreOnResize[\s\S]*?\}, \[selectedStation, selectedBusStop, selectedRenfeStation, readyMap\]\);/);
  });

  it('centres it once per Station and again on a new map, never on a second tap (#384)', () => {
    expect(mapView).toContain('}, [selectedRenfeStation?.id, readyMap]);');
  });

  it('records the padding the selection centred under, so the observer never restarts that ease', () => {
    expect(mapView.match(/focusPaddingRef\.current = panelAwarePadding\(map, \{ hasPanel: true \}\)/g)).toHaveLength(3);
  });

  it('keeps a single selection-focus pair of calls: closing the sheet never moves the camera (#95)', () => {
    expect(mapView).toContain('Closing never moves the camera (#95)');
    expect(mapView).toMatch(/observer\.disconnect\(\)/);
  });
});

describe('the map is always flat (#544, ADR-0036)', () => {
  it('takes no tilt by touch, mouse or keyboard, and still turns', () => {
    expect(mapView).toMatch(/maxPitch: 0,/);
    expect(mapView).toMatch(/touchPitch: false,/);
    expect(mapView).not.toMatch(/dragRotate|touchZoomRotate|disableRotation/);
  });
});
