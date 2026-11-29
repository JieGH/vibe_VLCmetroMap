// Runs only the prototype tests (*.proto.js). The app's vitest config never matches them, so `npm test` is unaffected.
import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['prototype/**/*.proto.js'], environment: 'jsdom' } });
