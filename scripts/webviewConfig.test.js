import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

const config = JSON.parse(fs.readFileSync('capacitor.config.json', 'utf8'));

// 111 is the Chrome version of Vite's default build target (baseline-widely-available) and of color-mix(), the newest feature the CSS needs (#417).
describe('old Android System WebView (#417)', () => {
  it('sends a WebView older than 111 to the page that says to update it', () => {
    expect(config.android.minWebViewVersion).toBe(111);
    const page = fs.readFileSync(`public/${config.server.errorPath}`, 'utf8');
    for (const word of ['Android System WebView', 'play.google.com/store/apps/details?id=com.google.android.webview']) expect(page).toContain(word);
    for (const lang of ['es', 'ca', 'en']) expect(page).toContain(`<section lang="${lang}">`);
  });
});
