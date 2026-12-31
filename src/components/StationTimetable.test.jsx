import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';

// Effects don't run in static markup, so the data hook's first useState starts out loaded.
const loaded = {
  calendar: { feedEnd: '20991231', dates: { 20261128: ['S'] }, stops: { 1: 'Colón' } },
  lines: [],
};
let first = true;
vi.mock('react', async (orig) => {
  const R = await orig();
  const useState = (v) => R.useState(first && v === null ? ((first = false), loaded) : v);
  return { ...R, useState, default: { ...R, useState } };
});
const { default: StationTimetable } = await import('./StationTimetable');

describe('StationTimetable bar', () => {
  it('shows the date/time button and line filter for several lines, with no day strip', () => {
    first = true;
    const html = renderToStaticMarkup(
      <StationTimetable kind="bus" stopId="1" lineIds={['19', '92']} now={new Date(2026, 10, 28, 10, 0).getTime()} pill={null} />,
    );
    expect(html).toMatch(/aria-label="[^"]*Choose day and time"/);
    expect(html).toContain('aria-label="Filter by line"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).not.toContain('aria-label="Day"');
    expect(html).not.toContain('Leave now');
    expect(html).not.toContain('In 1 hour');
  });

  it('MetroBus departures show when the bundled EMT calendar has expired', () => {
    first = true;
    const html = renderToStaticMarkup(
      <StationTimetable kind="bus" stopId="1" lineIds={['19']} now={new Date(2100, 0, 5, 10, 0).getTime()} pill={null}
        extra={{ lines: ['170'], departures: [{ line: '170', headsign: 'Lliria', min: 11 * 60, start: 11 * 60, lineLast: 1700, network: 'metrobus' }] }} />,
    );
    expect(html).toContain('Lliria');
    expect(html).not.toContain('role="status"');
  });
});
