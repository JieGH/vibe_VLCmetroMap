// Regression tests for #93 (streamlined top bar) and #88 (BusStopBoard live polling).
// The repo has no DOM environment, so these assert on source and CSS text.
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, it, expect } from 'vitest';
import { EMT_CACHE_TTL_MS } from './services/emtArrivalService';

const read = (p) => readFileSync(resolve(__dirname, p), 'utf-8');
const app = read('App.jsx');
const css = read('index.css');
const board = read('components/BusStopBoard.jsx');

const topBar = app.slice(
  app.indexOf('className={`top-bar-container'),
  app.indexOf('{/* Search Overlay Modal */}')
);

describe('top navigation bar (#93)', () => {
  it('holds the hamburger toggle, one round search button and the quick buttons, no Feedbacks button; the status button is the last of the quick buttons', () => {
    expect(topBar).toContain('sidebar-toggle-btn');
    expect(topBar).toContain('ss-search');
    expect(topBar).toContain('<QuickAccess');
    expect(topBar).toMatch(/<QuickAccess[\s\S]*\{serviceStatusOn\(\) && <ServiceStatusBar[^>]*\/>\}\s*<\/QuickAccess>/); // the child of QuickAccess, after the other quick buttons
    expect(css).not.toContain('ss-strip'); // nothing hangs under the bar any more
    expect(app).not.toMatch(/FeedbackChip/);
    expect((topBar.match(/<button/g) || []).length).toBe(2); // the quick buttons are in QuickAccess
    expect(topBar.indexOf('sidebar-toggle-btn')).toBeLessThan(topBar.indexOf('ss-search'));
    expect(topBar.indexOf('ss-search')).toBeLessThan(topBar.indexOf('<QuickAccess'));
  });

  it('no longer carries the language toggle or the theme switch', () => {
    expect(topBar).not.toMatch(/LanguageToggle|<Sun|<Moon|SunMoon|SearchBar/);
    expect(app).not.toMatch(/import LanguageToggle/);
  });

  it('keeps language and theme reachable from the sidebar menu', () => {
    const sidebar = read('components/Sidebar.jsx');
    expect(sidebar).toMatch(/setLanguage/);
    expect(sidebar).toMatch(/onSelectTheme/);
  });

  it('the magnifier toggles the search overlay and exposes aria state', () => {
    expect(topBar).toMatch(/setStatusNetwork\(null\);.*setIsSearchOpen\(\(prev\) => !prev\)/);
    expect(topBar).toContain('aria-expanded={isSearchOpen}');
    expect(topBar).toContain("aria-label={t('searchBar.placeholder')}"); // the name the old wide button had
    expect(app).toMatch(/\{isSearchOpen && \(/);
  });

  it('the search field and the hamburger button share one glass style, 42px high (52px before 1.45.0)', () => {
    const shared = css.match(/\.sidebar-toggle-btn,\s*\.search-field\s*\{([^}]*)\}/)?.[1] || '';
    expect(css).toContain('--bar-h: max(42px,');
    expect(shared).toContain('width: var(--bar-h)');
    expect(shared).toContain('height: var(--bar-h)');
  });

  it('the buttons of the 42px bar have a 48px area to hit, the quick ones only up and down (#529)', () => {
    const list = css.match(/([^{}]*\.hit-area) \{\s*position: relative/)[1];
    for (const c of ['.quick-btn', '.ss-search', '.sidebar-toggle-btn', '.search-close-btn']) expect(list).toContain(c + ',');
    expect(css).toMatch(/\.quick-btn \{ --hit-l: 0px; --hit-r: 0px; \}/);
  });

  it('feedback stays reachable and opens the feedback modal (now via the sidebar)', () => {
    expect(app).toContain('onOpenFeedback={() => setIsFeedbackOpen(true)}');
    expect(app).toMatch(/<FeedbackModal[\s\S]*isOpen=\{isFeedbackOpen\}/);
  });
});

describe('BusStopBoard live refresh wiring (#88)', () => {
  it('polls on the cache TTL (20 s) with a forced refresh', () => {
    expect(EMT_CACHE_TTL_MS).toBe(20000);
    expect(board).toMatch(/visibleInterval\(\(\) => loadArrivals\(true\), EMT_CACHE_TTL_MS/); // skips while hidden (#341)
    expect(board).toContain('fetchStopArrivals(cleanCode, { forceRefresh: force })');
  });

  it('fetches on mount and clears the interval and ignores late results on close', () => {
    expect(board).toMatch(/loadArrivals\(\);\s*\n\s*\/\/ Auto-refresh/);
    expect(board).toMatch(/isMounted = false;\s*stopInterval\(\)/);
    expect(board).toContain('if (isMounted)');
  });

  it('does not start polling without a stop code', () => {
    expect(board).toMatch(/if \(!stop \|\| !cleanCode\) return undefined;/);
  });

  it('derives the numeric code from stopCode, code or id, tolerating P- prefixes', () => {
    expect(board).toContain('stop.stopCode || stop.code || stop.id');
    expect(board).toContain('normalizeStopCode(rawCode)');
  });
});
