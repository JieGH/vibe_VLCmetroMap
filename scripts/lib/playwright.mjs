// Playwright from the npx cache, so it is no dependency of the app (run `npx playwright --version` once).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

export function playwright() {
  const req = createRequire(import.meta.url);
  const npx = path.join(os.homedir(), '.npm/_npx');
  for (const d of fs.readdirSync(npx)) { const p = path.join(npx, d, 'node_modules/playwright-core'); if (fs.existsSync(p)) return req(p); }
  throw new Error('Playwright not found: run `npx playwright --version` once');
}
