import { it, expect } from 'vitest';
import { escapeHtml } from './escapeHtml';

it('turns markup into text, and nothing into an empty string', () => {
  expect(escapeHtml(`<img onerror="x">'&`)).toBe('&lt;img onerror=&quot;x&quot;&gt;&#39;&amp;');
  expect(escapeHtml(null)).toBe('');
});
