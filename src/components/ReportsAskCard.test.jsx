import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import ReportsAskCard from './ReportsAskCard';

describe('ReportsAskCard', () => {
  it('is a dialog with two equal answers and the policy link', () => {
    const html = renderToStaticMarkup(<ReportsAskCard onAnswer={() => {}} onClose={() => {}} />);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('No, thanks');
    expect(html).toContain('Allow');
    expect(html).toContain('https://xarxa.net/privacy');
    const styles = [...html.matchAll(/<button[^>]*style="([^"]*)"/g)].map((m) => m[1]);
    expect(styles).toHaveLength(2);
    expect(styles[0]).toBe(styles[1]);
  });
});
