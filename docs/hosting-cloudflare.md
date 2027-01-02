# Hosting on Cloudflare Workers

The public site can run on Cloudflare Workers (`wrangler.jsonc`, `worker/index.js`). Two things differ from Netlify, and both broke the first deploy:

1. **The basemap must be fetched and cut.** Workers static assets ignore `Range` requests (see "Why the basemap is shipped in parts"), so the archive ships as small parts, and it is gitignored, so a build that only runs `npm run build` ships no basemap at all (the path then answers with the app's HTML, and the map fails to load). Fetch it at build time: `fetch_basemap.cjs` downloads the pinned 40 MB archive (`scripts/basemap_pin.json`, a zoom 14 extract, a file of a GitHub Release of this repository, checked against its sha256), and MapLibre overzooms vector tiles past zoom 14. On Workers Builds the archive is then deleted, because only the parts ship (below). A failed or wrong download fails the build (exit 1), so the old deploy stays live; the site never goes out without its street map.
2. **There is no `/api/metro/*` route.** On Netlify that is `netlify/functions/metro-proxy.js`. The Worker calls the same handler for `/api/metro/*` and serves everything else from `dist/`. FGV does not answer datacentre hosts (ADR-0005), so `METRO_SOURCE` defaults to the relay (`vars` in `wrangler.jsonc`). Without it the page shows no live trains.

## Dashboard settings (Workers Builds)

| Setting | Value |
|---|---|
| Build command | `npm run fetch:basemap && npm run build` |
| Deploy command | `npx wrangler deploy` |
| Build variable | none needed |

The deploy picks up `wrangler.jsonc` from the repository root. Change `METRO_SOURCE` there (`relay`, `auto` or `fgv`) rather than in the dashboard, so it is versioned.

## Check a deploy

- `curl -sI https://<site>/basemap/valencia.pmtiles` is `200` with a size of 40017547 bytes on Netlify (on Workers the archive is gone and only the parts answer), not `text/html`.
- `curl -s https://<site>/api/metro/horarios-prevision-3/7` is JSON with `previsiones`.

To try it locally: build with the capped archive, then `npx wrangler dev --local`.

## Live arrivals: FGV directly

FGV answers Cloudflare's edge (checked from the Madrid colo: 100 of 100 requests after the hedge was added), so `METRO_SOURCE` is `fgv` in `wrangler.jsonc` and the third-party relay is not used on this host. About 1 in 20 requests to FGV never answers; the proxy sends a second attempt after 1200 ms and allows 3.5 s in all (ADR-0006). If FGV ever refuses Cloudflare, set `METRO_SOURCE` to `auto` to fall back to the relay. The proxy forwards only `/api/metro/horarios-prevision-3/{id}`, as a read.

### Which branch builds

In Workers & Pages, Settings, Build, Branch control: the production branch is `main`; turn off "Builds for non-production branches", or `main` keeps building too. If `main` still builds, look for a second project connected to the same repository.

### Why the basemap is shipped in parts

Workers static assets do not honour HTTP `Range` on a cache hit: they answer a range request with a 200 and the whole file, and PMTiles then refuses it, so the map stays blank in some browsers (it worked in others, which made it look random). On Workers Builds `fetch_basemap.cjs` therefore runs `scripts/split_basemap.cjs`, which cuts the archive into 64 KiB parts (about 611 files in `basemap/parts/`, named `valencia.<archive hash>-64k.p<N>`, so another archive or part size never reuses a name a browser holds for a year) with a manifest (`valencia.pmtiles.json`, which says which `version` to read) and removes the full file. A pin may carry `previous`, the archive and part layout that pages opened before a deploy still ask for; `split_basemap.cjs` cuts those parts too, and the release after drops `previous` again (the 512 KiB parts `valencia.pmtiles.p0` ... went that way in v1.34.0). `MapView` loads the manifest first and, when it exists, reads tiles through `src/utils/chunkedSource.js`; Range requests on the single archive are used only where there is no manifest. A first view fetches only the few parts it needs (about 1.8 MB).

At the next archive change: run `node scripts/fetch_basemap.cjs --new`, upload the archive as a GitHub Release asset, and replace the whole of `scripts/basemap_pin.json` with what it prints. The printed `previous` is today's archive in the `versioned` layout with the current part size, so pages opened on this release keep finding their parts (`previous` is cut from the cached archive, so run `npm run fetch:basemap` once more). For a new part size with the same archive, first set `previous` to today's pin with `"layout": "versioned"` and the part size that is live (`"chunkSize": 65536`), then change `CHUNK_SIZE`; open pages still ask for the old parts. When both change, run `--new` before you touch `CHUNK_SIZE`. In a release that changes neither, the pin has no `previous`.

## Flight Board off switch

`/api/flights` (ADR-0027) runs on Cloudflare, the LAN server and Vite dev, not on Netlify. If Aena or another source asks us to stop, set the secret and the board disappears from the app without a new app version:

- Off: `npx wrangler secret put FLIGHT_BOARD_OFF` and enter `1`. `/api/flights` and `/api/flight-timetable` then answer `{"off":true}` without reading any source, and `/api/service-status` gains `"flightBoard": false`, which the app already requests and uses to hide its entries.
- On again: `npx wrangler secret delete FLIGHT_BOARD_OFF` (any value other than `1` also counts as on).
- `npm run check:flights` reads Aena's live boards with the app's own reader (one request per direction, and one for the timetable list the app reads itself) and exits 1 when one is broken; `npm run check:airports` lists airports of Aena's 14-day feed that our name table lacks.
- The secret survives deploys. Cached answers (`max-age` 60 on the status route, 15 on flights) make it take up to about a minute, plus the app's own poll.

## Usage Log

The Usage Log (ADR-0029) is the D1 database `xarxa-usage` (binding `USAGE_DB`, EU jurisdiction, table `events`). It exists already; new migrations in `migrations/` are applied with `npx wrangler d1 migrations apply xarxa-usage --remote` (`--local` for the local copy).

- **Reading it on the Mac:** `npm run usage` writes the log and the reports to `usage/` (git-ignored); see [usage-log.md](usage-log.md).
- **Daily report:** the cron trigger `0 6 * * *` (06:00 UTC, 07:00 or 08:00 in Valencia) runs the Worker's `scheduled` handler (`server/usage/dailyReport.js`). It sends one Telegram message about the Madrid day before and then deletes events older than 90 days, also when reading or sending failed.
- **A failed run:** if D1 cannot be read or Telegram refuses the message, the handler ends in an error after the delete, so the cron trigger's past events show the run as failed, and the Worker's logs hold a line `[usage] daily report failed`. (Request logs are off, because they keep visitors' IP addresses.) A day without any event still sends a report, so no message at all means the run did not happen or failed.
- **Test the handler locally:** apply the migrations with `--local`, add rows with `npx wrangler d1 execute xarxa-usage --local --command "INSERT ..."` (use yesterday's Madrid date in `day`), run `npx vite build` once for `dist/`, then `npx wrangler dev --local --test-scheduled --port 8799` and call `curl -X POST "http://localhost:8799/cdn-cgi/local/explorer/api/local/scheduled?worker=vibe-vlcmetromap" -H 'Content-Type: application/json' -d '{"cron":"0 6 * * *"}'` (the `/__scheduled` route is answered by the assets here). Wrangler reads `.env` too, so put a dummy `TELEGRAM_BOT_TOKEN` in a temporary `.dev.vars` (git-ignored; delete it after) to be sure no real message goes out; Telegram then refuses it and the outcome is `exception`, which also tests the failure path.

## Which servers the page may contact

`scripts/csp.mjs` lists them (Content-Security-Policy); the build writes the list into the page, for the website and the apps. A new server must be added there, or the browser blocks it. Cloudflare features that add a script to the page (Web Analytics, Rocket Loader) are blocked too.

## The privacy policy page

`/privacy` (Spanish) and `/privacy/en` are the static files `public/privacy.html` and `public/privacy/en.html`. Workers static assets answer an exact file before `not_found_handling: single-page-application` falls back to the app, so no worker code or redirect is needed; `/privacy/` redirects (307) to `/privacy`. Both pages and `/privacy/*` are `no-cache` in `public/_headers`. The app has no service worker, so nothing else can serve an old copy. Check a deploy with `curl -s https://xarxa.net/privacy | grep '<title>'`: it must say "Política de privacidad", not the app's title. Text and maintenance: [capacitor/privacy-policy.md](capacitor/privacy-policy.md).

## Cache lifetimes (`public/_headers`, `netlify.toml`)

- `/assets/*` and `/basemap/parts/*` are cached for a year (`immutable`): their names change with their bytes (a content hash in the build, the archive hash and part size in a part). `/vendor/maplibre/*` is cached for one day (`public, max-age=86400`): the worker's folder is named after its bytes, but a missing worker is answered with HTML (next point) and nothing would heal a year-long copy. `/fonts/*` is cached for a week, because the font keeps its name when its bytes change. The manifest `/basemap/valencia.pmtiles.json`, the old 512 KiB parts in `/basemap/` and `index.html` are not cached long.
- **A missing file is answered with the app's page, status 200, and the rule of its path.** Workers static assets apply `_headers` to that fallback, so a part missing during a deploy (not yet everywhere) could be kept as HTML for a year under the part's name. `chunkedSource.js` checks every part (content type, length) and, on a bad one, asks again with `cache: 'reload'`, which replaces the stored copy. The same read recovers when the part exists by then; otherwise the next read does. It cannot heal a copy held by the CDN edge; the part names are new with every archive, so after a deploy has reached every location the name exists everywhere. The same weakness exists for `/assets/*` (a missing script is stored as HTML for a year); nothing checks those answers.
