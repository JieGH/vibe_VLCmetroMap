import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import ZoomButtons from './ZoomButtons';

describe('ZoomButtons', () => {
  it('renders a named + and - button', () => {
    const html = renderToStaticMarkup(<ZoomButtons map={null} />);
    expect(html).toContain('aria-label="Zoom in"');
    expect(html).toContain('aria-label="Zoom out"');
    expect(html.match(/<button type="button"/g)).toHaveLength(2);
  });
});
