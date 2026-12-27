// Fails the build when the built page has an inline script its own policy blocks: the browser would skip it without a word to the user.
import fs from 'node:fs';
import path from 'node:path';
import { inlineScriptHashes } from './csp.mjs';

const html = fs.readFileSync(path.resolve(import.meta.dirname, '../dist/index.html'), 'utf8');
const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1].replaceAll('&#39;', "'") ?? '';
const blocked = inlineScriptHashes(html).filter((h) => !policy.includes(`'${h}'`));
if (!policy || blocked.length) { console.error('dist/index.html: no Content-Security-Policy, or it blocks an inline script (#436).', blocked); process.exit(1); }
