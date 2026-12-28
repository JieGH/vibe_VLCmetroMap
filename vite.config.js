import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { renfeUpstreamUrl, RENFE_USER_AGENT } from './netlify/functions/renfe-proxy.js'
import serviceStatus from './netlify/functions/service-status.js'
import flights from './server/flights/flights.js'
import flightTimetable from './server/flights/timetable.js'
import { mapViewChunk } from './scripts/mapPreload.mjs'
import { workerUrl } from './scripts/maplibreWorker.cjs'
import { collectLicenses } from './scripts/licensesCore.mjs'
import { buildCsp, inlineScriptHashes } from './scripts/csp.mjs'

// The release number the owner bumps (android/version.properties), shown in the menu and About: one source for web, iPhone and Android.
const releaseVersion = fs.readFileSync('android/version.properties', 'utf8').match(/^versionName=(.+)$/m)[1].trim();

// The commit this build was made from, short: shown beside the version so a tester can tell which build is
// running. Hosts that build from a tarball set the commit in the environment; otherwise ask git.
const gitSha = (() => {
  const fromEnv = process.env.WORKERS_CI_COMMIT_SHA || process.env.COMMIT_REF || process.env.CF_PAGES_COMMIT_SHA;
  if (fromEnv) return fromEnv.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
})();

// https://vite.dev/config/
const renfeDevProxy = (target) => ({
  target,
  changeOrigin: true,
  headers: { 'User-Agent': RENFE_USER_AGENT },
  bypass: (req, res) => {
    if (renfeUpstreamUrl(req.url.split('?')[0])) return undefined;
    res.statusCode = 404;
    res.end('{"error":"Not found"}');
    return false;
  },
  rewrite: (p) => p.replace(/^\/api\/renfe/, '').split('?')[0],
});

export default defineConfig({
  define: {
    __APP_RELEASE__: JSON.stringify(releaseVersion),
    __GIT_SHA__: JSON.stringify(gitSha),
    __MAPLIBRE_WORKER_URL__: JSON.stringify(workerUrl()),
  },
  plugins: [
    react(),
    {
      // The open source list of About (#410), made from the installed packages. Imported only when its row opens, so it is a chunk of its own.
      name: 'licenses',
      resolveId: (id) => (id === 'virtual:licenses' ? '\0virtual:licenses' : undefined),
      load: (id) => (id === '\0virtual:licenses'
        ? `export default ${JSON.stringify(collectLicenses(process.cwd(), [{ name: 'Overpass (font)', license: 'OFL-1.1', file: 'public/fonts/OFL.txt' }]))}`
        : undefined),
    },
    {
      name: 'preload-map-chunk',
      // No preload for the map worker: measured, it delays the first visit by 0.1 s to 0.8 s (#357).
      transformIndexHtml(html, ctx) {
        if (!ctx.bundle) return; // dev server: modules load on demand
        return [{ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `/${mapViewChunk(ctx.bundle)}` }, injectTo: 'head' }];
      },
    },
    {
      // The page's Content-Security-Policy (scripts/csp.mjs), as a meta tag so the website and both apps share it.
      // Build only: the dev server needs inline scripts and a socket for hot reload.
      name: 'content-security-policy',
      transformIndexHtml: {
        order: 'post',
        handler(html, ctx) {
          if (!ctx.bundle) return;
          const content = buildCsp({ scriptHashes: inlineScriptHashes(html), play: process.env.VITE_PLAY === '1' });
          // The charset goes first: a browser looks for it only in the first 1024 bytes, and the policy is almost that long.
          return {
            html: html.replace(/<meta charset="UTF-8"\s*\/?>\s*/, ''),
            tags: [{ charset: 'UTF-8' }, { 'http-equiv': 'Content-Security-Policy', content }].map((attrs) => ({ tag: 'meta', attrs, injectTo: 'head-prepend' })),
          };
        },
      },
    },
    {
      name: 'service-status-api',
      configureServer(server) {
        server.middlewares.use('/api/service-status', async (req, res) => {
          const out = await serviceStatus(new Request('http://localhost/api/service-status', { method: req.method }));
          res.writeHead(out.status, Object.fromEntries(out.headers));
          res.end(await out.text());
        });
      },
    },
    {
      name: 'flights-api',
      configureServer(server) {
        server.middlewares.use('/api/flights', async (req, res) => {
          const out = await flights(new Request('http://localhost/api/flights', { method: req.method }));
          res.writeHead(out.status, Object.fromEntries(out.headers));
          res.end(await out.text());
        });
        server.middlewares.use('/api/flight-timetable', async (req, res) => {
          const out = await flightTimetable(new Request(new URL(req.originalUrl, 'http://localhost'), { method: req.method }));
          res.writeHead(out.status, Object.fromEntries(out.headers));
          res.end(await out.text());
        });
      },
    },
    {
      name: 'feedback-mock-api',
      configureServer(server) {
        server.middlewares.use('/api/feedback', (req, res) => {
          if (req.method !== 'POST') {
            res.statusCode = 405;
            res.setHeader('Content-Type', 'application/json');
            return res.end(JSON.stringify({ error: 'method not allowed' }));
          }
          let body = '';
          req.on('data', (chunk) => { body += chunk; });
          req.on('end', () => {
            try {
              const data = JSON.parse(body || '{}');
              if (!data.message || !data.message.trim()) {
                res.statusCode = 400;
                res.setHeader('Content-Type', 'application/json');
                return res.end(JSON.stringify({ error: 'message is required' }));
              }
              const cleanMsg = data.message.trim().slice(0, 1000);
              const timestamp = new Date().toISOString();

              const forwarded = req.headers['x-forwarded-for'];
              const clientIp =
                (forwarded ? String(forwarded).split(',')[0].trim() : null) ||
                req.socket?.remoteAddress ||
                '127.0.0.1';

              console.log('\n================== [FEEDBACK RECEIVED] ==================');
              console.log(`Time:     ${timestamp}`);
              console.log(`IP:       ${clientIp}`);
              console.log(`Message:  ${cleanMsg}`);
              if (data.email) console.log(`Email:    ${data.email}`);
              if (data.metadata) console.log(`Metadata: ${JSON.stringify(data.metadata)}`);
              console.log('=========================================================\n');

              try {
                const entry = JSON.stringify({
                  timestamp,
                  ip: clientIp,
                  message: cleanMsg,
                  email: data.email || null,
                  metadata: data.metadata || null,
                }) + '\n';
                fs.appendFileSync(path.resolve('feedback.log.jsonl'), entry, 'utf-8');
              } catch {}

              const loadedEnv = loadEnv('development', process.cwd(), '');
              const token = loadedEnv.TELEGRAM_BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN;
              const chatId = loadedEnv.TELEGRAM_CHAT_ID || process.env.TELEGRAM_CHAT_ID || '5007040501';
              if (token && chatId && typeof globalThis.fetch === 'function') {
                const esc = (s) => (s ? String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : '');
                const safeMsg = esc(cleanMsg);
                const safeEmail = esc(data.email || '');
                const metadata = data.metadata;
                const versionStr = metadata?.appVersion
                  ? `v${metadata.appVersion}${metadata.gitSha ? ` (${metadata.gitSha})` : ''}`
                  : '';

                const lines = [
                  `📬 <b>New Feedback on Xarxa</b>\n`,
                  `💬 <b>Message:</b>`,
                  `${safeMsg}\n`,
                  `👤 <b>User & Device Info:</b>`,
                ];
                if (metadata?.platform) lines.push(`• <b>Platform:</b> ${esc(metadata.platform)}`);
                if (metadata?.device && metadata.device !== 'Unknown') lines.push(`• <b>Device:</b> ${esc(metadata.device)}`);
                if (metadata?.screen) lines.push(`• <b>Screen:</b> <code>${esc(metadata.screen)}</code>`);
                if (metadata?.timezone) lines.push(`• <b>Timezone:</b> <code>${esc(metadata.timezone)}</code>`);
                if (metadata?.language) lines.push(`• <b>Language:</b> <code>${esc(metadata.language)}</code>`);
                if (versionStr) lines.push(`• <b>Version:</b> <code>${esc(versionStr)}</code>`);
                if (safeEmail) lines.push(`• <b>Contact:</b> <code>${safeEmail}</code>`);
                lines.push(`⏱ <b>Time:</b> <code>${esc(timestamp)}</code>`);

                const text = lines.join('\n');
                globalThis.fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML' }),
                }).catch(() => {});
              }

              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({
                success: true,
                message: 'Feedback received',
                receivedMessage: cleanMsg,
                clientIp,
              }));
            } catch {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: 'invalid json' }));
            }
          });
        });
      },
    },
  ],
  test: {
    // Agent worktrees live under .claude/worktrees with their own copy of
    // every test; without this `npm test` runs them all as well.
    exclude: ['**/node_modules/**', '**/dist/**', '.claude/**'],
    globalSetup: ['./vitest.globalSetup.js'],
  },
  optimizeDeps: {
    exclude: ['maplibre-gl']
  },
  build: {
    // MapView is lazy-loaded with React.lazy so the initial bundle stays lean (~300 kB)
    // while MapLibre and its basemap stack load asynchronously in their own chunk.
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'react-vendor';
          }
        },
      },
    },
  },
  server: {
    // The dev server hands out project files, so keep the Play key's passwords from it. The rest is Vite's own default list, which this replaces.
    fs: { deny: ['keystore.properties', '.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**'] },
    // FGV's CORS policy admits only FGV's own sites, so a browser has to reach
    // its live feed through this same-origin proxy. The native iOS app calls
    // FGV directly — see arrivalStore.js. In production
    // netlify/functions/metro-proxy.js does the same forwarding; keep the two
    // targets in sync. See ADR-0005.
    proxy: {
      // Renfe sends no CORS header either (#214). Same allow-list as netlify/functions/renfe-proxy.js; the rest is a 404.
      // tiempo-real.renfe.com first: its paths are a subset of what the /api/renfe entry below would send to gtfsrt.
      '^/api/renfe/(renfe-visor|renfe-json-cutter)/': { ...renfeDevProxy('https://tiempo-real.renfe.com') },
      '/api/renfe': { ...renfeDevProxy('https://gtfsrt.renfe.com') },
      '/api/metro': {
        target: 'https://www.fgv.es',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/metro/, '/fgv/app/es/api/v1/V'),
      }
    }
  }
})
