import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi, afterEach } from 'vitest';
import StationPanel, { LiveFailureBanner, EXPANDED_SHEET_HEIGHT, SPLIT_LAYOUT, SPLIT_SHEET_BOTTOM, multimodalSheetGeometry } from './StationPanel';
import arrivalStore from '../services/arrivalStore';
import CompactMetroSection from './CompactMetroSection';
import { translate } from '../i18n';

describe('StationPanel component', () => {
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

  it('renders as a floating card with margins and uniform rounded corners in portrait', () => {
    const html = renderToStaticMarkup(
      <StationPanel station={sampleStation} theme="dark" onClose={() => {}} />
    );
    expect(html).toBeTruthy();

    // Renders the station panel container with glass-panel utility
    expect(html).toContain('glass-panel');
    expect(html).toContain('station-panel');
    expect(html).toContain('data-landscape="false"');

    // Floating card positioning matching the menu card: 12px gap from left/right/bottom
    expect(html).toContain('left:12px');
    expect(html).toContain('right:12px');
    expect(html).toContain('bottom:calc(12px + env(safe-area-inset-bottom, 0px))');
    expect(html).toContain('border-radius:16px');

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

    // Expand toggle is a compact visual Maximize/Minimize button integrated next to the close button
    expect(gpsHtml).toContain('station-panel-expand');
    expect(gpsHtml).toContain('lucide-maximize-2');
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
    expect(pingHtml).toContain('station-panel-expand');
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
    expect(html).toContain('station-panel-expand');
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

  it('split view weights the Bus column wider than Trains and sits lower while collapsed', () => {
    const html = renderToStaticMarkup(
      <StationPanel station={sampleStation} theme="dark" isPin onClose={() => {}} />
    );
    expect(html).toContain('grid-template-columns:1fr 1.25fr');
    expect(html).toContain('bottom:' + SPLIT_SHEET_BOTTOM);
    expect(SPLIT_SHEET_BOTTOM).toContain('env(safe-area-inset-bottom');
  });

  it('#107: collapsed sheet has identical bottom and height on All, Metro and EMT', () => {
    const g = ['split', 'metro', 'bus'].map((t) => multimodalSheetGeometry(t, false));
    expect(g[1]).toEqual(g[0]);
    expect(g[2]).toEqual(g[0]);
    expect(g[0].bottom).toBe(SPLIT_SHEET_BOTTOM);
    expect(g[0].bodyHeight).toBe('min(50dvh, 400px)');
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

  describe('Connecting Trains (#217)', () => {
    afterEach(() => vi.unstubAllGlobals());
    const render = (coordinates) => renderToStaticMarkup(
      <StationPanel station={{ ...sampleStation, geometry: { type: 'Point', coordinates } }} theme="dark" variant="A" isPin={true} onClose={() => {}} />,
    );
    const XATIVA = [-0.377375, 39.467186];
    const FAR = [-0.3382369876, 39.4649391174]; // Marítim: no Renfe station within 450 m

    it('is absent with the flag off', () => {
      vi.stubGlobal('location', { search: '' });
      expect(render(XATIVA)).not.toContain('renfe-connecting-trains');
    });

    it('sits below the Metro section in the Metro column with ?renfe=1 at a matched station', () => {
      vi.stubGlobal('location', { search: '?renfe=1' });
      const html = render(XATIVA);
      expect(html).toContain('renfe-connecting-trains');
      expect(html).toContain('Connecting Trains');
      expect(html).toContain('València-Estació del Nord');
      expect(html.indexOf('compact-metro-section')).toBeLessThan(html.indexOf('renfe-connecting-trains'));
    });

    it('renders nothing with the flag on where no Renfe station is in range', () => {
      vi.stubGlobal('location', { search: '?renfe=1' });
      expect(render(FAR)).not.toContain('renfe-connecting-trains');
    });
  });
});
