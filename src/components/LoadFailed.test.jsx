import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import LoadFailed from './LoadFailed';

describe('LoadFailed', () => {
  it('shows the retry button only when there is something to retry', () => {
    expect(renderToStaticMarkup(<LoadFailed textKey="loadFailed.noWebgl" />)).not.toContain('<button');
    expect(renderToStaticMarkup(<LoadFailed textKey="loadFailed.map" onRetryLoad={() => {}} />)).toContain('<button');
  });
});
