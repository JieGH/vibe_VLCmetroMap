import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi, afterEach } from 'vitest';
import StationPanel, { LiveFailureBanner, EXPANDED_SHEET_HEIGHT, COLLAPSED_SHEET_HEIGHT, SPLIT_LAYOUT } from './StationPanel';
import { sheetPx, JOURNEY_SHEET_MIN } from '../utils/journeySheet';
import arrivalStore from '../services/arrivalStore';
import CompactMetroSection from './CompactMetroSection';
import { translate } from '../i18n';

describe('StationPanel component', () => {
  afterEach(() => vi.unstubAllGlobals());

  const sampleStation = {
    properties: {
      name: 'Xàtiva',
      lines: ['3', '5', '9'],
      apiId: 10,
    },
  };

  it('renders nothing when station is null', () => {
    const html = renderToStaticMarkup(
      <StationPanel station={null} theme="dark" onClose={() => {}} />
    );
    expect(html).toBe('');
  });

  it('ends on the screen edge in portrait, with side margins, round top corners and no bottom border', () => {
    const html = renderToStaticMarkup(
      <StationPanel station={sampleStation} theme="dark" onClose={() => {}} />
    );
    expect(html).toBeTruthy();

    // Renders the station panel container with glass-panel utility
    expect(html).toContain('glass-panel');
    expect(html).toContain('station-panel');
    expect(html).toContain('data-landscape="false"');

    // 12 px gap left and right as the menu card; the bottom runs to the screen edge (#476)
    expect(html).toContain('left:12px');
    expect(html).toContain('right:12px');
    expect(html).toContain('bottom:0;');
    expect(html).toContain('border-radius:var(--radius) var(--radius) 0 0');
    expect(html).toContain('border-bottom:none');

    // Station name rendered
    expect(html).toContain('Xàtiva');

    // Station header icon rendered on the left as a red dot emblem with custom 'm'
    expect(html).toContain('data-testid="station-header-icon"');
    expect(html).toContain('>m<');
    expect(html).toContain('#E2001A');

    // Station line badges rendered underneath station name
    expect(html).toContain('station-header-line-badge');
    expect(html).toContain('>3<');
    expect(html).toContain('>5<');
    expect(html).toContain('>9<');
  });

  // A full-screen backdrop used to sit above the map canvas to catch an
  // outside tap and dismiss the panel — but being on top of the map, it also
  // swallowed drag and scroll-zoom gestures meant for the map itself.
  // MapView's own click handler already deselects the Station on a
  // background tap without that side effect, so the backdrop is gone.
  it('does not render a backdrop over the map that would block drag or zoom', () => {
    const html = renderToStaticMarkup(
      <StationPanel station={sampleStation} theme="dark" onClose={() => {}} />
    );

    expect(html).not.toContain('station-backdrop');
  });

  it('renders all arrival trains in a single unified list ranked by closest arrival time', () => {
    const now = Date.now();
    arrivalStore.memory.set('10', {
      stationId: 10,
      stationName: 'Xàtiva',
      fetchedAt: now,
      arrivals: [
        {
          line: '9',
          destination: 'Riba-roja de Túria',
          vehicleId: '903',
          lineColor: '#996633',
          lineName: 'Line 9',
          targetTimestamp: now + 600 * 1000,
          isLive: true,
        },
        {
          line: '3',
          destination: 'Rafelbunyol',
          vehicleId: '301',
          lineColor: '#E2001A',
          lineName: 'Line 3',
          targetTimestamp: now + 120 * 1000,
          isLive: true,
        },
        {
          line: '3',
          destination: 'Rafelbunyol',
          vehicleId: '302',
          lineColor: '#E2001A',
          lineName: 'Line 3',
          targetTimestamp: now + 240 * 1000,
          isLive: true,
        },
      ],
    });

    const html = renderToStaticMarkup(
      <StationPanel station={sampleStation} theme="dark" onClose={() => {}} />
    );

    // No split into primary big rows vs compact rest rows
    expect(html).not.toContain('station-primary-arrivals');
    expect(html).not.toContain('station-arrival-badge--hero');
    expect(html).not.toContain('station-arrival-badge--compact');

    // Unified table contains all arrivals with uniform badge and row styling
    expect(html).toContain('station-arrivals-table');
    expect(html).toContain('station-line-badge');
    expect(html).toContain('station-arrival-due');

    // Ranked strictly by closest arrival time: 2 min -> 4 min -> 10 min
    const idx2min = html.indexOf('>2<');
    const idx4min = html.indexOf('>4<');
    const idx10min = html.indexOf('>10<');
    expect(idx2min).toBeGreaterThan(-1);
    expect(idx4min).toBeGreaterThan(idx2min);
    expect(idx10min).toBeGreaterThan(idx4min);
    expect(html).not.toContain('station-arrival-vehicle');
  });

  it('renders a pulsing visual dot when a train is arriving (<= 30s)', () => {
    const now = Date.now();
    arrivalStore.memory.set('10', {
      stationId: 10,
      timestamp: now,
      isFresh: true,
      arrivals: [
        {
          line: '3',
          destination: 'Aeroport',
          targetTimestamp: now + 20 * 1000, // 20s = arriving
          isLive: true,
        },
      ],
    });

    const html = renderToStaticMarkup(
      <StationPanel station={sampleStation} theme="dark" onClose={() => {}} />
    );

    expect(html).toContain('data-testid="station-arriving-dot"');
    expect(html).toContain('Arriving');
  });

  it('renders drag handle in portrait mode and hides it in landscape mode', () => {
    // In default Node test environment, window is undefined, which defaults to portrait
    const portraitHtml = renderToStaticMarkup(
      <StationPanel station={sampleStation} theme="dark" onClose={() => {}} />
    );
    expect(portraitHtml).toContain('data-testid="station-drag-handle"');
    expect(portraitHtml).toContain('sheet-drag-handle-wrap');
    expect(portraitHtml).toContain('sheet-drag-handle');

    // In landscape mode (window.innerWidth >= 820)
    const origWindow = globalThis.window;
    try {
      globalThis.window = {
        innerWidth: 1024,
        addEventListener: () => {},
        removeEventListener: () => {},
      };
      const landscapeHtml = renderToStaticMarkup(
        <StationPanel station={sampleStation} theme="dark" onClose={() => {}} />
      );
      expect(landscapeHtml).not.toContain('data-testid="station-drag-handle"');
    } finally {
      if (origWindow === undefined) {
        delete globalThis.window;
      } else {
        globalThis.window = origWindow;
      }
    }
  });

  it('marks each row live or not, and the header carries no status badge', () => {
    const now = Date.now();
    arrivalStore.memory.set('10', {
      stationId: 10,
      stationName: 'Xàtiva',
      fetchedAt: now,
      arrivals: [
        {
          line: '3',
          destination: 'Rafelbunyol',
          vehicleId: '301',
          lineColor: '#E2001A',
          lineName: 'Line 3',
          targetTimestamp: now + 120 * 1000,
          isLive: true,
        },
      ],
    });

    const liveHtml = renderToStaticMarkup(
      <StationPanel station={sampleStation} theme="dark" onClose={() => {}} />
    );
    expect(liveHtml).not.toContain('station-status-badge');
    expect(liveHtml).not.toContain('station-confirmed-badge');
    expect(liveHtml).not.toContain('>LIVE<');
    expect(liveHtml.match(/data-testid="live"/g)).toHaveLength(1);
    expect(liveHtml).not.toContain('not-live');
    expect(liveHtml).not.toContain('>confirmed just now<');

    // Stale memory state
    arrivalStore.memory.set('10', {
      stationId: 10,
      stationName: 'Xàtiva',
      fetchedAt: now - 120 * 1000,
      arrivals: [
        {
          line: '3',
          destination: 'Rafelbunyol',
          vehicleId: '301',
          lineColor: '#E2001A',
          lineName: 'Line 3',
          targetTimestamp: now + 120 * 1000,
          isLive: true,
        },
      ],
    });

    const memoryHtml = renderToStaticMarkup(
      <StationPanel station={sampleStation} theme="dark" onClose={() => {}} />
    );
    expect(memoryHtml).not.toContain('station-status-badge');
    expect(memoryHtml).not.toContain('station-confirmed-badge');
    expect(memoryHtml.match(/data-testid="not-live"/g)).toHaveLength(1);
    expect(memoryHtml).not.toContain('data-testid="live"');
    expect(memoryHtml).not.toContain('>confirmed 2 min ago<');
  });

  it('shows waiting dots and the timetable, not the no-live-trains sentence, until the first answer', () => {
    const kept = arrivalStore.memory.get('10'); // later tests lean on this entry
    arrivalStore.memory.delete('10');
    const html = renderToStaticMarkup(
      <StationPanel station={sampleStation} theme="dark" onClose={() => {}} />
    );
    if (kept) arrivalStore.memory.set('10', kept);
    expect(html).toContain('data-testid="arrivals-loading"');
    expect(html).not.toContain(translate('en', 'stationPanel.noLiveTrains'));
    expect(html).not.toContain('data-testid="live"');
    expect(html).not.toContain('data-testid="not-live"');
  });

  it('marks nearby stations each by their own heard time', () => {
    const now = Date.now();
    const row = (fetchedAt) => [{ line: '3', destination: 'Rafelbunyol', seconds: 300, isLive: true, fetchedAt }];
    const nearbyMetro = [
      { name: 'Fresh', lines: ['3'], walkMin: 2, arrivals: row(now - 5_000) },
      { name: 'Stale', lines: ['3'], walkMin: 3, arrivals: row(now - 200_000) },
    ];
    const html = renderToStaticMarkup(<CompactMetroSection isPinMode nearbyMetro={nearbyMetro} now={now} />);
    expect(html.match(/data-testid="live"/g)).toHaveLength(1);
    expect(html.match(/data-testid="not-live"/g)).toHaveLength(1);
    expect(html.indexOf('data-testid="live"')).toBeLessThan(html.indexOf('data-testid="not-live"'));
  });

  describe('clock time past 60 minutes (#278)', () => {
    afterEach(() => vi.useRealTimers());
    const at = (h, m, day = 22) => new Date(2026, 11, day, h, m).getTime();
    const frozen = () => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(at(20, 57)); };

    it('the Station panel shows the expected clock, no min, from 61 minutes and wraps after midnight', () => {
      frozen();
      const kept = arrivalStore.memory.get('10'); // later tests lean on this entry
      arrivalStore.memory.set('10', {
        stationId: 10, stationName: 'Xàtiva', fetchedAt: at(20, 57),
        arrivals: [
          { line: '3', destination: 'Rafelbunyol', lineColor: '#E2001A', lineName: 'Line 3', targetTimestamp: at(21, 57), isLive: true },
          { line: '3', destination: 'Aeroport', lineColor: '#E2001A', lineName: 'Line 3', targetTimestamp: at(21, 58), isLive: true },
          { line: '5', destination: 'Night', lineColor: '#E2001A', lineName: 'Line 5', targetTimestamp: at(0, 15, 23), isLive: true },
        ],
      });
      const html = renderToStaticMarkup(<StationPanel station={sampleStation} theme="dark" onClose={() => {}} />);
      if (kept) arrivalStore.memory.set('10', kept); else arrivalStore.memory.delete('10');
      expect(html).toContain('>60<');
      expect(html).toContain('>21:58<');
      expect(html).toContain('>00:15<');
      expect(html.match(/>min</g)).toHaveLength(1);
    });

    const metroRow = (targetTimestamp, seconds) => ({ line: '3', destination: 'Rafelbunyol', seconds, targetTimestamp, isLive: true });

    it('the nearby Metro cards count to 60 then show the clock; the narrow view prints no tick after it', () => {
      const now = at(20, 57);
      const nearbyMetro = [{ name: 'Colón', lines: ['3'], walkMin: 2, arrivals: [metroRow(at(21, 56), 3540), metroRow(at(21, 57), 3600), metroRow(at(21, 58), 3660)] }];
      const html = renderToStaticMarkup(<CompactMetroSection isPinMode nearbyMetro={nearbyMetro} now={now} compact />);
      expect(html).toContain('>59<');
      expect(html).toContain('>60<');
      expect(html).toContain('>21:58<');
      expect(html.match(/′/g)).toHaveLength(2);
      const wide = renderToStaticMarkup(<CompactMetroSection isPinMode nearbyMetro={nearbyMetro} now={now} />);
      expect(wide).toContain('>21:58<');
      expect(wide.match(/>min</g)).toHaveLength(2);
    });

    it('the main Metro list shows the clock after midnight as 00:15', () => {
      const now = at(23, 10);
      const html = renderToStaticMarkup(<CompactMetroSection stationName="Colón" arrivals={[metroRow(at(0, 15, 23), 3900)]} nearbyMetro={[]} now={now} compact />);
      expect(html).toContain('>00:15<');
      expect(html).not.toContain('′');
    });
  });

  it('has no footer or recentre button', () => {
    const html = renderToStaticMarkup(
      <StationPanel station={sampleStation} theme="dark" onClose={() => {}} />
    );
    expect(html).not.toContain('station-panel-recentre');
    expect(html).not.toContain('<footer');
  });

  it("renders Variant A as a streamlined multimodal transit hub with promoted tabs, <> expand button and close button", () => {
    // 1. With GPS user location
    const gpsHtml = renderToStaticMarkup(
      <StationPanel
        station={sampleStation}
        theme="dark"
        variant="A"
        onClose={() => {}}
        userLocation={{ coordinates: [-0.377, 39.467] }}
        isPin={true}
      />
    );

    // Redundant "Where you're at" row is removed to reduce card height
    expect(gpsHtml).not.toMatch(/Where you(&#x27;|')re at/);
    expect(gpsHtml).not.toContain('GPS Location');
    expect(gpsHtml).not.toContain('5 min walk');
    expect(gpsHtml).toContain('>Bus<');
    expect(gpsHtml).toContain('Trains');
    expect(gpsHtml).not.toContain('station-header-meta');

    // Multimodal tabs promoted to top bar: All on far left, then Metro logo, then EMT logo (text 'Trains' and 'Bus' removed from tab buttons)
    const tabsNav = gpsHtml.slice(gpsHtml.indexOf('class="station-multimodal-tabs"'), gpsHtml.indexOf('</nav>'));
    expect(tabsNav).toContain('>All<');
    expect(tabsNav).not.toContain('>Trains<');
    expect(tabsNav).not.toContain('>Bus<');
    expect(gpsHtml).not.toContain('Dual Split');

    const idxAll = tabsNav.indexOf('>All<');
    const idxMetro = tabsNav.indexOf('aria-label="Metro train departures"');
    const idxBus = tabsNav.indexOf('aria-label="EMT bus departures"');
    expect(idxAll).toBeGreaterThan(-1);
    expect(idxMetro).toBeGreaterThan(idxAll);
    expect(idxBus).toBeGreaterThan(idxMetro);

    // No expand button in a bottom sheet: the drag handle is the size button
    expect(gpsHtml).not.toContain('station-panel-expand');
    expect(gpsHtml).toContain('aria-label="Expand station panel"');
    expect(gpsHtml).toContain('station-panel-close');

    // In split view, stop walk distances and foot icons are hidden to preserve UI space
    expect(gpsHtml).not.toContain('walk-mark');

    // 2. With Map Ping
    const pingHtml = renderToStaticMarkup(
      <StationPanel
        station={sampleStation}
        theme="dark"
        variant="A"
        onClose={() => {}}
        userLocation={{ coordinates: [-0.377, 39.467], isMapClick: true }}
        isPin={true}
      />
    );
    expect(pingHtml).not.toContain('Map Ping');
    expect(pingHtml).not.toContain('5 min walk');
    expect(pingHtml).toContain('>Bus<');
    expect(pingHtml).not.toContain('station-panel-expand');
    expect(pingHtml).toContain('station-panel-close');
  });

  it("renders an individual metro station with only departures and no double side view or bus tabs", () => {
    const html = renderToStaticMarkup(
      <StationPanel
        station={sampleStation}
        theme="dark"
        variant="A"
        onClose={() => {}}
        userLocation={{ coordinates: [-0.377, 39.467] }}
      />
    );

    // Shows station header with name and lines
    expect(html).toContain('Xàtiva');
    expect(html).toContain('station-header-meta');
    expect(html).toContain('station-header-icon');
    expect(html).not.toContain('station-panel-expand');
    expect(html).toContain('station-panel-close');

    // Shows only metro arrivals table
    expect(html).toContain('station-arrivals-table');

    // Does NOT render multimodal tabs or autobus column
    expect(html).not.toContain('station-multimodal-tabs');
    expect(html).not.toContain('multimodal-dual-scroll-container');
    expect(html).not.toContain('>Bus<');
  });

  it('sizes the expanded portrait sheet to clear the top bar using both safe-area insets', () => {
    expect(EXPANDED_SHEET_HEIGHT).toContain('env(safe-area-inset-top');
    expect(EXPANDED_SHEET_HEIGHT).toContain('env(safe-area-inset-bottom');
  });

  it('the CSS heights and the px the map is padded for agree, with a bottom safe area', () => {
    // Works the CSS out for one screen: 667 px high, no top inset, 34 px at the bottom.
    const px = (css, vh = 667) => Function('min', `return ${css
      .replace(/env\(safe-area-inset-bottom[^)]*\)/g, '34').replace(/env\([^)]*\)/g, '0')
      .replace('var(--sheet-gap)', '46').replace('var(--sheet-top-extra, 0px)', '0')
      .replace(/([\d.]+)dvh/g, `($1*${vh}/100)`).replace(/px/g, '').replace(/calc/g, '')}`)(Math.min);
    vi.stubGlobal('document', { documentElement: {} });
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '46px' }));
    expect(px(COLLAPSED_SHEET_HEIGHT)).toBeCloseTo(sheetPx('medium', 667));
    expect(px(EXPANDED_SHEET_HEIGHT)).toBeCloseTo(sheetPx('large', 667));
    expect(px(JOURNEY_SHEET_MIN)).toBeCloseTo(sheetPx('min', 667));
  });

  it("Where you're at: both columns run to the screen edge and their last card clears the safe area", () => {
    const html = renderToStaticMarkup(
      <StationPanel station={sampleStation} theme="dark" isPin onClose={() => {}} />
    );
    expect(html).toContain('padding:8px 6px 0;'); // no space under the columns
    expect(html.match(/padding-bottom:calc\(8px \+ var\(--sheet-end, 0px\)\)/g)).toHaveLength(2);
  });

  it('split view weights the Bus column wider than Trains and ends on the screen edge like every sheet', () => {
    const html = renderToStaticMarkup(
      <StationPanel station={sampleStation} theme="dark" isPin onClose={() => {}} />
    );
    expect(html).toContain('grid-template-columns:1fr 1.25fr');
    expect(html).toContain('bottom:0;');
  });


  it('#111: split layout trims dead space so bus cards start further left', () => {
    expect(SPLIT_LAYOUT).toEqual({ columns: '1fr 1.25fr', gap: 0, sidePadding: 6, metroPadRight: 10, busPadLeft: 10 });
    // The divider is the metro column's borderRight: 10 px from the metro cards, 10 px to the bus
    // cards (the same 10 px as the gap between two bus cards) = 10 + 1 + 0 + 10 = 21 (was 6 + 1 + 10 + 6 = 23).
    const deadStrip = SPLIT_LAYOUT.metroPadRight + 1 + SPLIT_LAYOUT.gap + SPLIT_LAYOUT.busPadLeft;
    expect(deadStrip).toBe(21);
    const html = renderToStaticMarkup(
      <StationPanel station={sampleStation} theme="dark" isPin onClose={() => {}} />
    );
    expect(html).toContain('gap:0');
    expect(html).toContain('padding-right:10px;border-right:1px solid');
    expect(html).toContain('padding-left:10px');
    expect(html).toContain('padding:8px 6px');
  });

  describe('#165 Now | Timetable', () => {
    const render = () => renderToStaticMarkup(<StationPanel station={sampleStation} theme="dark" onClose={() => {}} />);
    const en = (key) => translate('en', key).replace(/'/g, '&#x27;');

    it('opens on the Now tab', () => {
      arrivalStore.memory.clear();
      const html = render();
      expect(html).toMatch(/aria-selected="true"[^>]*>Now</);
      expect(html).toMatch(/aria-selected="false"[^>]*>Timetable</);
      expect(html).not.toContain('station-timetable-row');
    });

    it('shows one banner with the failed-fetch wording and a Timetable button when the live list is stale with an error', () => {
      const now = Date.now();
      arrivalStore.memory.set('10', {
        stationId: 10, stationName: 'Xàtiva', fetchedAt: now, fetchError: 'arrivals.errors.updateFailed',
        arrivals: [{ line: '3', destination: 'Rafelbunyol', lineColor: '#E2001A', lineName: 'Line 3', targetTimestamp: now + 120000, isLive: true }],
      });
      // The memory entry's own error is only carried by the cached view while it is fresh.
      const html = render();
      arrivalStore.memory.clear();
      expect(html).toContain(en('stationPanel.liveFailFetch'));
      expect(html).toContain('Timetable →');
      expect(html.match(/role="status"/g)).toHaveLength(1);
    });

    it('words the banner differently for "no trains" and "fetch failed"', () => {
      const t = (key) => translate('en', key);
      const text = (el) => JSON.stringify(el);
      const fail = LiveFailureBanner({ kind: 'fetch', onOpen() {}, t });
      const empty = LiveFailureBanner({ kind: 'empty', onOpen() {}, t });
      expect(text(fail)).toContain("Live times aren't loading. Check the timetable.");
      expect(text(empty)).toContain('No live trains right now. Check the timetable.');
    });

    it('the banner button opens the Timetable tab', () => {
      let opened = 0;
      const el = LiveFailureBanner({ kind: 'empty', onOpen: () => { opened += 1; }, t: (k) => k });
      const findButton = (node) => {
        if (!node || typeof node !== 'object') return null;
        if (node.type === 'button') return node;
        const kids = [].concat(node.props?.children ?? []);
        for (const k of kids) { const hit = findButton(k); if (hit) return hit; }
        return null;
      };
      findButton(el).props.onClick();
      expect(opened).toBe(1);
    });
  });

  it('has a Flight Board row at the metro station Aeroport only, and only when it is offered', () => {
    const render = (name, onOpenFlights) => renderToStaticMarkup(
      <StationPanel station={{ properties: { name, lines: ['3', '5'], apiId: 1 } }} theme="dark" onClose={() => {}} onOpenFlights={onOpenFlights} />
    );
    expect(render('Aeroport', () => {})).toContain('Flights at Valencia Airport');
    expect(render('Aeroport')).not.toContain('Flights at Valencia Airport');
    expect(render('Xàtiva', () => {})).not.toContain('Flights at Valencia Airport');
  });
});
