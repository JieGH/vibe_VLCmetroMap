import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import SearchBar from './SearchBar';

describe('SearchBar component', () => {
  it('renders search input with accessible placeholder and search icon', () => {
    const html = renderToStaticMarkup(
      <SearchBar
        onSelectStation={() => {}}
        onSelectLine={() => {}}
        activeLineFilter={[]}
        selectedStation={null}
      />
    );

    expect(html).toContain('class="search-bar"');
    expect(html).toContain('class="search-bar-input"');
    expect(html).toContain('search-bar-icon');
  });

  it('renders search bar structure with combobox role and listbox controls', () => {
    const html = renderToStaticMarkup(
      <SearchBar
        onSelectStation={() => {}}
        onSelectLine={() => {}}
        activeLineFilter={[]}
        selectedStation={null}
      />
    );

    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-controls="search-bar-listbox"');
  });

  it('renders popular stations suggestions when opened with autoFocus', () => {
    const html = renderToStaticMarkup(
      <SearchBar
        autoFocus
        onSelectStation={() => {}}
        onSelectLine={() => {}}
        activeLineFilter={[]}
        selectedStation={null}
      />
    );

    expect(html).toContain('search-suggest');
    expect(html).toContain('Xàtiva');
  });

  it('suggests the ten top stations, popular places and popular streets, and no buses', () => {
    const html = renderToStaticMarkup(
      <SearchBar autoFocus onSelectStation={() => {}} onSelectLine={() => {}} activeLineFilter={[]} selectedStation={null} />
    );
    expect(html.match(/search-suggest-station"/g)).toHaveLength(10);
    expect(html).toContain('Popular stations');
    expect(html).toContain('Popular places');
    expect(html).toContain('Popular streets');
    expect(html).not.toContain('Popular buses');
    expect(html).not.toContain('search-suggest-line');
  });
});
