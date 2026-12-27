import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, it, expect } from 'vitest';
import { SCREEN_PRESET_THRESHOLDS } from './utils/screenPreset';

const css = readFileSync(resolve(__dirname, 'index.css'), 'utf-8');
const androidCss = readFileSync(resolve(__dirname, 'android.css'), 'utf-8');

describe('Top bar CSS layout stability', () => {

  const extractMediaSection = (queryRegex) => {
    const match = css.match(queryRegex);
    expect(match).toBeTruthy();
    return match[1];
  };

  it('scopes desktop top-bar left positioning inside min-width media query', () => {
    const desktopSection = extractMediaSection(/@media\s*\(\s*min-width:\s*769px\s*\)\s*\{([\s\S]*?)\n\}/);
    expect(desktopSection).toContain('left: calc(var(--sidebar-width) + 40px)');
    expect(desktopSection).toContain('.top-bar-container.sidebar-collapsed');
    expect(desktopSection).toContain('--bar-left: var(--bar-left-collapsed)');
    expect(css).toContain('--bar-left-collapsed: calc(20px + env(safe-area-inset-left, 0px))');
  });

  it('locks top-bar-container geometry identically on mobile without leaking desktop constraints', () => {
    // Root level must not impose desktop-specific left or max-width that leaks into mobile
    const rootTopBar = css.match(/\.top-bar-container\s*\{([^}]*)\}/)?.[1] || '';
    expect(rootTopBar).not.toContain('left: 360px');
    expect(rootTopBar).not.toContain('transition: left');

    const mobileSection = extractMediaSection(/@media\s*\(\s*max-width:\s*768px\s*\)\s*\{([\s\S]*?)\n\}/);
    expect(mobileSection).toContain('.top-bar-container');
    expect(mobileSection).toContain('max-width: none');
    expect(mobileSection).toContain('left: 12px');
    expect(mobileSection).toContain('right: 12px');
    expect(mobileSection).toContain('transition: none');
    expect(mobileSection).toContain('left: calc(12px + env(safe-area-inset-left, 0px))'); // a phone turned sideways keeps the bar clear of its notch
    expect(mobileSection).toContain('right: calc(12px + env(safe-area-inset-right, 0px))');
  });

  it('keeps the menu button a 52px-wide circle stretched to the search bar\'s height on mobile', () => {
    const mobileSection = extractMediaSection(/@media\s*\(\s*max-width:\s*768px\s*\)\s*\{([\s\S]*?)\n\}/);
    const rule = mobileSection.match(/\.sidebar-toggle-btn\s*\{([^}]*)\}/)?.[1] || '';
    expect(rule).toContain('width: 52px');
    expect(rule).toContain('align-self: stretch');
    expect(rule).toContain('flex-shrink: 0');
    expect(css).toMatch(/\.search-bar-container\s*\{[^}]*min-height: 52px/);
  });

  it('styles magnifier search button with matching 52px dimensions and glass overlay', () => {
    expect(css).toMatch(/\.search-toggle-btn/);
    expect(css).toMatch(/\.search-overlay\s*\{[^}]*position:\s*fixed/);
    expect(css).toMatch(/\.search-backdrop\s*\{[^}]*position:\s*absolute/);
  });

  it('opens the search at its button on a wide window, with a clear backdrop and no change below 769px (#386)', () => {
    const wide = css.match(/@media \(min-width: 769px\) \{\s*\/\* The search opens[\s\S]*?\n\}/)?.[0] || '';
    expect(wide).toMatch(/\.search-backdrop\s*\{\s*background:\s*transparent/);
    expect(wide).toMatch(/\.search-overlay\.sidebar-collapsed\s*\{[^}]*62px/);
    expect(css).toMatch(/\.search-backdrop\s*\{[^}]*rgba\(0, 0, 0, 0\.45\)/);
  });
});

describe('Global text selection prevention', () => {
  it('disables text selection and touch callout globally on html and body', () => {
    const htmlBodyMatch = css.match(/html,\s*body\s*\{([^}]*)\}/)?.[1] || '';
    expect(htmlBodyMatch).toContain('user-select: none');
    expect(htmlBodyMatch).toContain('-webkit-user-select: none');
    expect(htmlBodyMatch).toContain('-webkit-touch-callout: none');
  });

  it('disables text selection on root container and buttons', () => {
    const rootMatch = css.match(/#root\s*\{([^}]*)\}/)?.[1] || '';
    expect(rootMatch).toContain('user-select: none');
    expect(rootMatch).toContain('-webkit-user-select: none');

    const buttonMatch = css.match(/(?:^|\n)button\s*\{([^}]*)\}/)?.[1] || '';
    expect(buttonMatch).toContain('user-select: none');
    expect(buttonMatch).toContain('-webkit-user-select: none');
    expect(buttonMatch).toContain('-webkit-touch-callout: none');
  });

  it('preserves text selection and editing callouts for editable inputs and textareas', () => {
    const inputMatch = css.match(/input,\s*textarea\s*\{([^}]*)\}/)?.[1] || '';
    expect(inputMatch).toContain('user-select: text');
    expect(inputMatch).toContain('-webkit-user-select: text');
    expect(inputMatch).toContain('-webkit-touch-callout: default');
  });
});

describe('Sidebar dismiss backdrop', () => {
  it('defines fixed full-screen backdrop under sidebar and top bar', () => {
    const backdropMatch = css.match(/\.sidebar-backdrop\s*\{([^}]*)\}/)?.[1] || '';
    expect(backdropMatch).toContain('position: fixed');
    expect(backdropMatch).toContain('inset: 0');
    expect(backdropMatch).toContain('z-index: 35');
    expect(backdropMatch).toContain('pointer-events: none');
    expect(backdropMatch).toContain('opacity: 0');
  });

  it('enables pointer events when active', () => {
    const activeMatch = css.match(/\.sidebar-backdrop\.active\s*\{([^}]*)\}/)?.[1] || '';
    expect(activeMatch).toContain('pointer-events: auto');
    expect(activeMatch).toContain('opacity: 1');
  });
});

describe('Font size scaling and menu controls', () => {
  it('defines --font-scale on :root and per data-font-size attribute', () => {
    expect(css).toContain('--font-scale: 1;');
    expect(css).toContain("[data-font-size='small']");
    expect(css).toContain('--font-scale: 0.9;');
    expect(css).toContain("[data-font-size='default']");
    expect(css).toContain('--font-scale: 1;');
    expect(css).toContain("[data-font-size='large']");
    expect(css).toContain('--font-scale: 1.15;');
    expect(css).toContain("[data-font-size='xlarge']");
    expect(css).toContain('--font-scale: 1.3;');
    expect(css).toContain("[data-font-size='xxlarge']");
    expect(css).toContain('--font-scale: 1.5;');
  });

  it('android.css text follows --font-scale instead of pinning fixed px (#117)', () => {
    const bare = androidCss.replace(/\/\*[\s\S]*?\*\//g, '');
    const decls = bare.match(/(?:^|[;{\s])(?:font-size|line-height):[^;}]*/g) || [];
    expect(decls.length).toBeGreaterThan(0);
    const fixed = decls.filter((d) => /\d+px/.test(d) && !d.includes('var(--font-scale'));
    expect(fixed).toEqual([]);
  });

  it('scales html font-size dynamically using --font-scale', () => {
    expect(css).toContain('html {\n  font-size: calc(16px * var(--font-scale, 1));\n}');
  });

  it('styles font size segmented control in sidebar', () => {
    expect(css).toContain('.font-size-control-group');
    expect(css).toContain('.font-size-option-btn');
    expect(css).toContain('.font-size-option-btn.active');
    expect(css).toContain('.font-size-option-preview');
    expect(css).toContain('.font-size-option-label');
  });
});

describe('Map markers follow the Text Size setting (#103)', () => {
  const ruleFor = (selector) => {
    const re = /([^{}]+)\{([^}]*)\}/g;
    let m;
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
    while ((m = re.exec(bare))) {
      const sels = m[1].split(',').map((x) => x.trim());
      if (sels.includes(selector) && m[2].includes('zoom')) return m[2];
    }
    return '';
  };

  it('draws EMT stop markers 15% bigger than the Text Size scale', () => {
    expect(ruleFor('.emt-stop-badge')).toContain('zoom: calc(var(--font-scale, 1) * 1.15)');
  });

  it('draws metro station markers 10% smaller than that (1.15 * 0.9)', () => {
    expect(ruleFor('.metro-station-badge')).toContain('zoom: calc(var(--font-scale, 1) * 1.035)');
  });

  it.each([
    '.live-bus-pill',
    '.station-floating-chart',
    '.bus-floating-chart',
  ])('scales %s by --font-scale (1 at default, so default is unchanged)', (selector) => {
    expect(ruleFor(selector)).toContain('zoom: var(--font-scale, 1)');
  });
});

describe('Map stays clickable under overlays (stops and pings)', () => {
  const rule = (selector) => {
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    while ((m = re.exec(bare))) {
      if (m[1].split(',').map((x) => x.trim()).includes(selector)) return m[2];
    }
    return '';
  };

  it('the top bar container lets taps through; only its children take them', () => {
    expect(rule('.top-bar-container')).toContain('pointer-events: none');
    expect(rule('.top-bar-container > *')).toContain('pointer-events: auto');
  });

  it('the sidebar backdrop does not catch map clicks on a wide desktop window', () => {
    expect(css).toMatch(/@media \(min-width: 1600px\) \{\s*\.sidebar-backdrop\.active \{ pointer-events: none; \}/);
  });
});

describe('Welcome screen splash styles and animation timings', () => {
  it('defines fixed full-screen splash overlay at z-index 10000', () => {
    const splashMatch = css.match(/\.welcome-screen\s*\{([^}]*)\}/)?.[1] || '';
    expect(splashMatch).toContain('position: fixed');
    expect(splashMatch).toContain('inset: 0');
    expect(splashMatch).toContain('z-index: 10000');
    expect(splashMatch).toContain('background-color: var(--bg-base)');
  });

  it('fades out smoothly with transition to hidden', () => {
    const fadeMatch = css.match(/\.welcome-screen--fading\s*\{([^}]*)\}/)?.[1] || '';
    expect(fadeMatch).toContain('opacity: 0');
    expect(fadeMatch).toContain('visibility: hidden');
    expect(fadeMatch).toContain('pointer-events: none');
  });

  it('styles the static Xarxa splash logo and content without line-draw animations', () => {
    expect(css).toContain('.welcome-screen-logo-wrap');
    expect(css).toContain('.welcome-screen-logo');
    expect(css).not.toMatch(/animation:\s*welcomeLineDrawIn/);
  });
});

describe('Station dismiss backdrop', () => {
  // A full-screen, pointer-capturing backdrop over the map blocked drag and
  // scroll-zoom while a Station was selected. Removed in favour of MapView's
  // own click handler, which already dismisses on an outside tap.
  it('no longer defines a full-screen backdrop over the map canvas', () => {
    expect(css).not.toMatch(/\.station-backdrop\s*\{/);
  });
});

describe('Map attribution control', () => {
  const mapView = readFileSync(resolve(__dirname, 'components/MapView.jsx'), 'utf8');

  it('is switched off: the credits live in About, not in an (i) button on the map', () => {
    expect(mapView).toContain('attributionControl: false');
    expect(css).not.toContain('maplibregl-ctrl-attrib');
  });
});

describe('Bottom sheet drag handle styles', () => {
  it('configures sheet drag handle wrap with touch-action none and grab cursor', () => {
    const wrapMatch = css.match(/\.sheet-drag-handle-wrap\s*\{([^}]*)\}/)?.[1] || '';
    expect(wrapMatch).toContain('touch-action: none');
    expect(wrapMatch).toContain('cursor: grab');
    expect(wrapMatch).toContain('display: flex');
    expect(wrapMatch).toContain('justify-content: center');
  });

  it('defines centered pill geometry for sheet drag handle', () => {
    const pillMatch = css.match(/\.sheet-drag-handle\s*\{([^}]*)\}/)?.[1] || '';
    expect(pillMatch).toContain('width: 36px');
    expect(pillMatch).toContain('height: 4px');
    expect(pillMatch).toContain('border-radius: 999px');
  });

  it('hides mobile-only drag handle on desktop and displays it on mobile viewports', () => {
    const mobileOnlyRoot = css.match(/\.mobile-only-drag-handle\s*\{([^}]*)\}/)?.[1] || '';
    expect(mobileOnlyRoot).toContain('display: none');

    const mobileSection = css.match(/@media\s*\(\s*max-width:\s*768px\s*\)\s*\{([\s\S]*?)\n\}/)?.[1] || '';
    expect(mobileSection).toContain('.mobile-only-drag-handle');
    expect(mobileSection).toContain('display: flex');
  });

  it('contains overscroll on feedback modal and search results to prevent viewport dragging', () => {
    const feedbackContent = css.match(/\.feedback-modal-content\s*\{([^}]*)\}/)?.[1] || '';
    expect(feedbackContent).toContain('overscroll-behavior: contain');

    const feedbackBody = css.match(/\.feedback-modal-body\s*\{([^}]*)\}/)?.[1] || '';
    expect(feedbackBody).toContain('overscroll-behavior: contain');

    const searchResults = css.match(/\.search-bar-results\s*\{([^}]*)\}/)?.[1] || '';
    expect(searchResults).toContain('overscroll-behavior: contain');
  });

  it('applies touch-action constraints on top bar and feedback modal backdrop', () => {
    const topBar = css.match(/\.top-bar-container\s*\{([^}]*)\}/)?.[1] || '';
    expect(topBar).toContain('touch-action: none');

    const feedbackBackdrop = css.match(/\.feedback-modal-backdrop\s*\{([^}]*)\}/)?.[1] || '';
    expect(feedbackBackdrop).toContain('touch-action: none');

    const searchBarContainer = css.match(/\.search-bar-container\s*\{([^}]*)\}/)?.[1] || '';
    expect(searchBarContainer).toContain('touch-action: pan-y');
  });
});

describe('Search overlay caret (#141)', () => {
  it('opens with an opacity-only animation, so the focused input is never moving and the caret lands on it', () => {
    const keyframes = css.match(/@keyframes slideDown\s*\{([\s\S]*?)\n\}/)?.[1] || '';
    expect(keyframes).toContain('opacity');
    expect(keyframes).not.toContain('transform');
  });
});

describe('EMT zoomed-out dots and tight label (#108)', () => {
  const rule = (selector) => {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return css.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'))?.[1] || '';
  };

  it('turns non-selected EMT badges into 8px round dots under data-emt-stage="dot"', () => {
    const dot = rule('.map-container[data-emt-stage="dot"] .emt-stop-badge:not(.is-selected)');
    expect(dot).toContain('width: 8px');
    expect(dot).toContain('height: 8px');
    expect(dot).toContain('border-radius: 50%');
    expect(dot).toContain('font-size: 0');
  });

  it('hides the EMT text and the spawned line chips in dot mode', () => {
    expect(rule('.map-container[data-emt-stage="dot"] .emt-stop-badge:not(.is-selected) > span')).toContain('display: none');
    expect(rule('.map-container[data-emt-stage="dot"] .bus-floating-chart:not(.is-selected) > *')).toContain('display: none');
  });

  it('keeps a 24px invisible hit area on dots', () => {
    const hit = css.match(/\.emt-stop-badge:not\(\.is-selected\)::after,[^{]*\{([^}]*)\}/)?.[1] || '';
    expect(hit).toContain('width: 24px');
    expect(hit).toContain('height: 24px');
  });

  it('never targets the selected stop or metro stations with dot rules', () => {
    const dotSection = css.slice(css.indexOf('Zoomed-out dots (#108)'), css.indexOf('A station or stop is selected'));
    expect(dotSection).not.toContain('metro-station');
    expect(dotSection).not.toMatch(/\.emt-stop-badge\s*[{,]/);
  });
});

describe('Fade everything else, incl. chip boxes and trains (#114)', () => {
  const rule = (selector) => {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return css.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'))?.[1] || '';
  };

  it('fades non-selected grouped chip boxes to ~0.4 under data-has-selection', () => {
    const sel = '.map-container[data-has-selection="true"] .station-floating-chart:not(.is-selected),\n.map-container[data-has-selection="true"] .bus-floating-chart:not(.is-selected)';
    const body = css.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}'))?.[1] || '';
    expect(body).toMatch(/opacity:\s*0\.(35|4|45)\b/);
  });

  it('transitions chip boxes and train markers in <= 200ms', () => {
    expect(css).toMatch(/\.bus-floating-chart\s*\{\s*transition:\s*opacity 0\.2s/);
    expect(css).toMatch(/\.ml-vehicle-marker-inner\s*\{\s*transition:\s*opacity 0\.2s/);
  });

  it('never fades the selected chart', () => {
    expect(css).not.toMatch(/data-has-selection="true"\]\s+\.(bus|station)-floating-chart\s*[,{]/);
  });
});

describe('EMT line numbers at street zoom (#116)', () => {
  const rule = (selector) => {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return css.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'))?.[1] || '';
  };

  it('is driven by one container attribute, no data-emt-dots left', () => {
    expect(css).toContain('data-emt-stage="dot"');
    expect(css).not.toContain('data-emt-dots');
  });

  it('keeps the line chips hidden until the lines stage', () => {
    expect(rule('.emt-stop-lines')).toContain('display: none');
    expect(rule('.map-container[data-emt-stage="lines"] .emt-stop-badge.has-lines .emt-stop-lines')).toContain('display: grid');
  });

  it('hides the EMT logo in the lines stage and drops the red box', () => {
    expect(rule('.map-container[data-emt-stage="lines"] .emt-stop-badge.has-lines > .emt-stop-logo')).toContain('display: none');
    expect(rule('.map-container[data-emt-stage="lines"] .emt-stop-badge.has-lines')).toContain('background: transparent');
  });

  it('hides the marker under the selected stop highlight so the stop is drawn once', () => {
    expect(css).toContain('.map-container .emt-stop-badge.is-selected,\n.map-container .metro-station-badge.is-selected {');
    const hidden = rule('.map-container .metro-station-badge.is-selected');
    expect(hidden).toContain('opacity: 0 !important');
    expect(hidden).toContain('pointer-events: none');
  });

  it('stacks the chips in exactly two columns so dense stops stay compact', () => {
    const lines = rule('.emt-stop-lines');
    expect(lines).toContain('grid-template-columns: repeat(2, auto)');
    expect(lines).not.toContain('flex-wrap');
  });

  it('styles chips like the BusBadge (EMT red, white bold number)', () => {
    const chip = rule('.emt-stop-chip');
    expect(chip).toContain('#D62828');
    expect(chip).toContain('font-weight: 900');
  });
});

describe('Squarer bus line badges (#121)', () => {
  const chip = css.match(/\.emt-stop-chip\s*\{([^}]*)\}/)?.[1] || '';

  it('makes the map line chip a square minimum (min-width equals height) with tight padding', () => {
    expect(chip).toMatch(/height:\s*14px/);
    expect(chip).toMatch(/min-width:\s*14px/);
    expect(chip).toMatch(/padding:\s*0 2px/);
  });

  it('keeps chip height, font size, colour and radius, and never fixes the width', () => {
    expect(chip).toContain('font-size: calc(9px / var(--text-zoom, 1))'); // 9px at normal text size (#425)
    expect(chip).toContain('border-radius: 3px');
    expect(chip).toContain('background: #D62828');
    expect(chip).not.toMatch(/(^|[\s;])width:/);
  });

  it('does not override the bus badge geometry in android.css', () => {
    expect(androidCss).not.toMatch(/\.bus-badge/);
    expect(androidCss).not.toMatch(/\.emt-stop-chip/);
  });
});

describe('Wide desktop sidebar (#125)', () => {
  const wide = `(min-width: ${SCREEN_PRESET_THRESHOLDS.desktopMinWidth}px)`;
  const block = css.match(/@media\s*\(min-width:\s*(\d+)px\)\s*\{\s*:root\s*\{([^}]*)\}/);

  it('widens the sidebar at the same width as the desktop preset', () => {
    expect(block).toBeTruthy();
    expect(`(min-width: ${block[1]}px)`).toBe(wide);
    const w = Number(block[2].match(/--sidebar-width:\s*(\d+)px/)[1]);
    expect(w).toBeGreaterThanOrEqual(400);
    expect(w).toBeLessThanOrEqual(440);
  });

  it('keeps the default (phone/tablet) width at 320px via one variable', () => {
    expect(css).toMatch(/:root\s*\{[^}]*--sidebar-width:\s*320px/);
    expect(css).toMatch(/\.sidebar\s*\{[^}]*width:\s*var\(--sidebar-width\)/);
  });

  it('offsets the top bar, hub chips and collapse transform by the variable', () => {
    expect(css).toContain('left: calc(var(--sidebar-width) + 40px)');
    expect(css).toMatch(/max-width:\s*calc\(100vw - var\(--sidebar-width\) - 60px\)/);
    expect(css).toMatch(/\.hub-chips-container\.sidebar-open\s*\{\s*left:\s*calc\(var\(--sidebar-width\) \+ 40px\)/);
    expect(css).toMatch(/\.sidebar\.collapsed\s*\{[^}]*translateX\(calc\(-1 \* \(var\(--sidebar-width\) \+ 40px\)\)\)/);
  });

  it('leaves the mobile sidebar rules unchanged', () => {
    const m = css.match(/@media\s*\(max-width:\s*768px\)\s*\{([\s\S]*?)\n\}/)[1];
    expect(m).toMatch(/\.sidebar\s*\{[^}]*width:\s*auto/);
    expect(m).toContain('height: 70vh');
  });

  it('does not give the wide sidebar a fixed pixel height', () => {
    const wideBlock = css.match(/@media\s*\(min-width:\s*1600px\)\s*\{\s*:root[\s\S]*?\n\}/)[0];
    expect(wideBlock).not.toMatch(/\.sidebar\s*\{[^}]*height:\s*\d+px/);
  });
});

describe('Chosen-stop highlight chips (one layout at every zoom)', () => {
  const rule = (selector) => {
    const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return css.match(new RegExp(esc + '\\s*\\{([^}]*)\\}'))?.[1] || '';
  };

  it('uses a grid whose column count comes from --focus-cols', () => {
    const grid = rule('.focus-chip-grid');
    expect(grid).toContain('display: grid');
    expect(grid).toMatch(/grid-template-columns:\s*repeat\(var\(--focus-cols,\s*1\),\s*var\(--focus-col-w,\s*22px\)\)/);
    expect(grid).toContain('justify-content: center');
  });

  it('gives every chip one fixed size, never a zoom-dependent one', () => {
    const chip = rule('.focus-chip');
    expect(chip).toContain('width: 22px');
    expect(chip).toContain('height: 18px');
    expect(chip).not.toMatch(/\bvw\b|\bem\b|%/);
  });

  it('a 4-character chip sizes to its text instead of the fixed 22px', () => {
    const wide = rule('.focus-chip-wide');
    expect(wide).toContain('width: auto');
    expect(wide).toContain('min-width: 22px');
    expect(wide).toContain('overflow: visible');
  });

  it('centres an odd last chip across both columns', () => {
    const last = rule('.focus-chip-last-odd');
    expect(last).toContain('grid-column: 1 / -1');
    expect(last).toContain('justify-self: center');
  });

  it('follows Text Size like the other chip boxes', () => {
    expect(css).toMatch(/\.bus-floating-chart\s*\{\s*zoom:\s*var\(--font-scale, 1\)/);
  });
});

describe('Big system text (#425)', () => {
  it('keeps the top bar names visible: their growth is capped and the bar wraps, nothing is hidden', () => {
    expect(css).toMatch(/\.quick-btn > span \{[^}]*font-size: calc\(\.68rem \* min\(1, 1\.3 \/ var\(--text-zoom, 1\)\)\)/);
    expect(css).not.toMatch(/\.quick-btn > span:not\(\.ss-level\) \{ display: none/);
    expect(css).toContain(":root[data-text-zoom='big'] .top-bar-container { flex-wrap: wrap; }");
  });

  it('lets the boards and the stop name wrap and gives the sheet a gap under the two-row bar', () => {
    expect(css).toContain(".station-arrivals-table:not(.board-table) tbody > tr > td:nth-child(2) > div,");
    expect(css).toContain(":root[data-text-zoom='big'] .station-panel-header div:has(> h2) { flex-wrap: wrap !important; }");
    expect(css).toContain(":root[data-text-zoom='big'] { --sheet-top-extra: 8px; }");
  });

  it('shrinks the text of the stop chips on the map back into their fixed boxes', () => {
    expect(css).toContain('font: 800 calc(15px / var(--text-zoom, 1))/1');
  });
});
