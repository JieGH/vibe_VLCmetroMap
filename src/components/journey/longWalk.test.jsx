// @vitest-environment jsdom
import React from 'react';
import { render, cleanup } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { WalkSize } from './journeyParts';
import { translate } from '../../i18n';

afterEach(cleanup);

const text = (leg) => render(<WalkSize leg={leg} />).container.textContent;

describe('Walk Leg size (#247)', () => {
  it('keeps the short form at 800 m', () => {
    expect(text({ metres: 800, minutes: 11 })).toMatch(/^800 m · /);
  });

  it('says the length and time of a walk over 800 m', () => {
    expect(text({ metres: 2100, minutes: 27 })).toMatch(/2[.,]1 km.*27/);
    expect(text({ metres: 801, minutes: 11 })).toMatch(/0[.,]8 km/);
  });

  it('is translated in ca, es and en', () => {
    const v = { km: '2.1', n: 27 };
    expect(translate('en', 'journey.longWalk', v)).toBe('Long walk: 2.1 km, 27 min');
    expect(translate('es', 'journey.longWalk', v)).toBe('Caminata larga: 2.1 km, 27 min');
    expect(translate('ca', 'journey.longWalk', v)).toBe('Caminada llarga: 2.1 km, 27 min');
  });
});
