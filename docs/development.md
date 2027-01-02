# Development notes

The detail behind the [README](../README.md): how each build works, what exists only to keep a platform working, how a train is placed, and where the data comes from. `CONTEXT.md` is the glossary and `docs/adr/` holds the decisions.

## Running the app

The same React app ships three ways: as a website, and as Capacitor apps (iOS, and an APK) via [Capacitor](https://capacitorjs.com). Both build from the same `src/`; nothing in the app code branches on which one you're using except `arrivalStore.js`'s fetch, explained below.

### Web

```bash
npm run dev        # http://localhost:5173, hot-reloading
npm run dev:phone  # same, but bound to 0.0.0.0 — open the printed
                   # Network URL on a phone on the same Wi-Fi
npm run build      # production bundle → dist/
npm run preview    # serves dist/ as it would be deployed
```

`npm run dev` and `dev:phone` proxy `/api/metro/*` to FGV's live arrivals feed through Vite's dev server. This isn't optional plumbing — FGV's CORS policy admits only FGV's own sites, so a browser cannot call the feed directly; a same-origin proxy can. The Capacitor apps have no such limit and call FGV directly. See [ADR-0005](adr/0005-live-arrivals-come-straight-from-fgv.md).

### Self-hosting on your network

`npm run serve` (`server/`) is a zero-dependency local production server for running the map from your own machine on a LAN. It pre-compresses text assets with brotli and gzip, serves hashed assets as `immutable` with strong ETags, answers HTTP `Range` requests (`206`) for the 40 MB offline basemap without gzip-wrapping them, and proxies `/api/metro/horarios-prevision-3/{id}` (and nothing else, so it cannot be used as an open proxy) to FGV. It also serves `/api/flights` (the Flight Board, ADR-0027), `/api/service-status` and the other routes of the app, each by its own handler.

Behind that route (`server/prevision.js`), the server hides FGV's ~6% hang tail and shares answers across devices on the same Wi-Fi:
- **Coalescing & 10 s cache:** concurrent requests for the same Station share one upstream call, and a `200` is reused for 10 s with an `X-Prevision-Age-Ms` header so the client anchors `Target Arrival Timestamp` on `Date.now() - ageMs` without clock-skew error.
- **Hedging & deadline:** if FGV has not answered after 1200 ms, one duplicate request is sent and the first answer wins; after 3500 ms it returns `504`.
- **Bounded concurrency:** paired with the client's 8-in-flight parallel queue, cold full-network sync drops from ~26 s to ~3.9 s ([ADR-0006](adr/0006-self-host-on-the-lan-with-a-prevision-only-proxy.md)).

```bash
npm run build                 # once, and after every change
npm run serve                 # prints: Serving dist/ on http://192.168.x.x:8080
npm run serve -- --port 9000  # or PORT=9000 npm run serve
npm run measure               # operator latency through the proxy or straight to FGV (proxy, fgv)
npm run bench -- load         # page timings under fixed network and CPU: load, tasks, render, session (needs a build)
npm run bench -- compare      # the speed gate: HEAD against origin/main and the fixed limits, about 21 min (20.5 measured), quiet machine
```

`npm run build` also fails when the gzip size of the first visit (entry, preloads, stylesheet, map chunk, map worker) is more than 3 % over `firstVisitGzip.baselineBytes` in `scripts/speed_limits.json`. Raise the baseline only on purpose, and say why in the commit. Cloudflare measures about 2 kB more than an arm64 Mac (x64 Node has another zlib), so leave at least 3 kB of room. The What's New texts are in `src/i18n/translations/whatsNew/` and load with their window.

`npm run bench -- tasks --only route,routeWarm` measures the first route twice: `route` plans 2.5 s after the Station opens, `routeWarm` (#363) after `--warm` ms more (default 8000), so data loaded in the background has arrived, and it adds `longMs` and `blockMs` (the longest task and the blocking time while the Station was open). `routeWarm` is not part of the speed gate.

`routeWarm --locate` taps the locate button first, as a person who is already located. `secondStation` (a second Station is tapped `--gap` ms, default 1000, after the first one's arrivals; `done` is its arrivals, `live` its operator answer; `--log-requests` prints the request log) and `panAfterStation` (the map is dragged then; `done` is the time until it has drawn) measure what the background load costs. Both are `optIn`: not in the default tasks, so `record` and the speed gate leave them out.

`streetZoom` (#451) pinches in from the start view to street level (zoom about 16); `done` is the time from the start of the gesture until the last map part or draw, `parts` and `kB` what it loaded. It is `optIn` too, but the speed gate names it, because it is what more map data makes slower. `render --only street` drags at that level on a slow phone; it is not in the gate, because zoom 13 and zoom 14 data both gave 0 late frames.

`tasks --only zoomOut` (#510) zooms from zoom 15.5 to 11 in 0.6 s at 4 places not seen before and reports the empty time (`emptyMs`, neither tile nor Region Picture), its largest share (`emptyPct`), the picture-only time (`roughMs`), late frames and `done`. The browser is held on the Mac's slow cores (`taskpolicy -b`), because Chrome's CPU throttle does not reach the map worker. It is not a phone, and it is not in the speed gate.

`npm run bench -- compare [--against <commit>] [--only ...]` builds HEAD and the live commit (default `origin/main`) from `git archive` in temporary folders, runs the bench against both, alternating, and prints one table.

- Each line must be within its margin of the last version and under its `limit` in `scripts/speed_limits.json`. `target` is the goal of the roadmap ticket; lower `limit` when a ticket reaches it.
- A measure is the median of its runs (the mean of the middle two for an even count) and needs a valid value from most of them. A run whose bench process exits with anything but 0 counts as no value.
- A failed line runs again with more repetitions. Only the failed measures take the new values, and only a second fail counts.
- Ctrl-C, SIGTERM or SIGHUP stops the running child, removes the temporary folders and exits 130 with no result file.
- A full run (no `--only`) writes `.cache/bench/gate/<sha>.json`, pass or fail. It needs the recording from `npm run bench -- record`.
- The pre-push hook is `scripts/pre-push.sh`. `npm install` runs `scripts/install_pre_push.sh` (the `prepare` script), which copies it to `$(git rev-parse --git-common-dir)/hooks/pre-push` only when no pre-push hook is there or it is an older copy of ours. It never sets `core.hooksPath` and never touches another hook, so the owner's `.git/hooks/pre-commit` secret check keeps working in every worktree and branch. In a folder without `scripts/pre_push_gate.mjs` (an older branch, another worktree) it refuses every push to `main` and lets other branches through.
- The hook refuses a push to `main` without a passing result for the pushed commit (or for an earlier one with only `*.md` and `docs/` changes since) that was measured against the live commit (or one that differs from it by documents only).
- An accepted loss: raising `limit` is not enough, because the comparison against the last version still fails. Only the owner adds `"accepted": { "against": "<sha of the live version>", "limit": <value> }` to the measure, in a commit that says why. The comparison against the last version then also passes while the old side's commit starts with `against` (at least 7 characters) and the new value is at most `accepted.limit`. It expires by itself when the live version changes, and the fixed `limit` still has to hold. The commit with `accepted` needs its own full compare, and the table marks the line `pass (accepted loss)`. There is no bypass flag.

Open the printed address on a phone on the same Wi-Fi. The server listens on every network interface (`0.0.0.0`) with no authentication, so run it only on a network you trust. The machine needs to reach `www.fgv.es`, which answers connections from Spain.

### Production deployment (Netlify)

The live site above runs on [Netlify](https://netlify.com), auto-rebuilding and republishing on every push to `main` — no manual deploy step. Netlify reads the build command and publish directory straight from [`netlify.toml`](../netlify.toml); no dashboard configuration is needed beyond connecting the repo.

A static host has no dev server, so two things exist purely to cover what the dev proxy above did, and are easy to break by "cleaning up" without knowing why:

- **[`netlify/functions/metro-proxy.js`](../netlify/functions/metro-proxy.js)** replaces the Vite dev proxy in production, forwarding `/api/metro/*` to FGV's live feed so the browser build stays same-origin. FGV does not answer Netlify's servers, so the public website uses the earlier relay (reshaped to FGV's format) by default; the Capacitor apps and `npm run dev` use FGV. Set the Netlify environment variable `METRO_SOURCE` to `auto` (FGV first, relay if unreachable) or `fgv` to change that; see [`docs/fgv-api.md`](fgv-api.md). Its FGV target must be kept in sync with `vite.config.js`'s dev proxy by hand — nothing enforces the two match.
- **`fetch:basemap` runs as part of the Netlify build command**, not just locally: the offline PMTiles archive is gitignored (see [Data pipeline](#data-pipeline)) and 404s in production without it. The script downloads the pinned archive (`scripts/basemap_pin.json`: one fixed file with a sha256, a GitHub Release asset of this repository; a wrong checksum or a failed download stops the build, in CI as well, so the old deploy stays live and never goes out without its map; `prepare_basemap.cjs` also stops when the local archive is not the pinned one and tells you to run `npm run fetch:basemap`). Only `node scripts/fetch_basemap.cjs --new` extracts a new build from Protomaps, and it prints the values for the pin; Protomaps keeps only about the last week of daily builds, which is why we keep our own copy. The `go-pmtiles` CLI that `--new` downloads publishes differently-named release assets per OS — hyphenated `.zip` on Darwin, underscored `.tar.gz` on Linux — so the script picks the filename and extraction method for whichever platform the build runs on, Netlify's Linux build image included.

Free-hosting options considered (GitHub Pages, Netlify, Vercel, Cloudflare Pages) and why Netlify won: [`docs/research/free-github-hosting.md`](research/free-github-hosting.md).

### iOS (native app)

The native shell is a thin Capacitor wrapper: the same web build, running full-screen in a WKWebView, packaged as a real `.app`. No server, no Wi-Fi dependency for the UI — only the live arrivals need a network connection, same as the website.

**Prerequisites**

- A Mac with the full **Xcode** app installed (not just the Command Line Tools — `xcodebuild -version` should report a real version, not a CLT-only error)
- An Apple ID signed into Xcode (Xcode → Settings → Accounts). A free personal account is enough to run on your own device; it just needs re-installing from Xcode roughly every 7 days. A paid developer account removes that limit.
- An iPhone, connected by USB the first time

**Build and run**

```bash
npm install        # installs @capacitor/core, @capacitor/ios, @capacitor/cli
npm run ios:sync   # npm run build, then copies dist/ into ios/App/App/public
npm run ios:open   # opens ios/App/App.xcodeproj in Xcode
```

Then, in Xcode:

1. Select the **App** target → **Signing & Capabilities** → set **Team** to your Apple ID.
2. In the toolbar's device dropdown, choose your iPhone under **iOS Device** (not a simulator).
3. Press **Run** (▶ / Cmd-R).

First launch, iOS blocks the app as an "Untrusted Developer": on the phone, go to **Settings → General → VPN & Device Management** and trust the developer profile, then open the app from the home screen.

**After any code change**, re-run `npm run ios:sync` (or `npm run build`, which runs `npx cap sync ios` in `postbuild`) before hitting Run again in Xcode — it rebuilds the web bundle and re-copies it into the native project. Xcode doesn't watch `src/` itself.

### Capacitor app (APK)

The same Capacitor wrapper, in [`android/`](../android/), packaged as an `.apk`. Like the iOS app it calls FGV directly from the phone (4 requests in flight, Strategic Hubs first), with no server and no proxy, completing the first full Network Sync in about 5 seconds.

**Just want to install it?** Download `Xarxa-capacitor.apk` from the [latest release](https://github.com/JieGH/vibe_VLCmetroMap/releases/latest) and open it on an Android 7.0 or newer phone. It is a debug-signed build, not a Play Store release, so Android asks you to allow installs from your browser and may warn that the app is unverified. The release notes carry its SHA-256. It has been run on an Android emulator and on a physical phone; FGV has to answer your connection, which it does in Spain and may not elsewhere.

**Build it yourself**

- [Android Studio](https://developer.android.com/studio), which bundles the JDK and SDK, or a JDK 21 plus the Android SDK command-line tools with platform 36.
- An Android phone with USB debugging on, or an emulator.

```bash
npm install
npm run capacitor:sync   # npm run build, then copies dist/ into the Capacitor project
npm run capacitor:open   # opens android/ in Android Studio, then press Run (▶)
```

Without Android Studio: `cd android && ./gradlew assembleDebug` writes `app/build/outputs/apk/debug/app-debug.apk`, and `adb install -r` puts it on a connected phone. After any code change, re-run `npm run capacitor:sync`. `npm run apk` builds and signs the release APK (`android/build/Xarxa-capacitor.apk`) with the sideload key; `scripts/release-apk.sh <tag>` also attaches it to a GitHub release.

For publishing to Google Play see [`docs/capacitor/`](capacitor/): [release checklist](capacitor/release-checklist.md) (keystore, `npm run aab`, 16 KB alignment, target SDK, pre-launch report), [store listing](capacitor/play-listing.md), [Data safety answers](capacitor/data-safety.md), [privacy policy](https://xarxa.net/privacy) and [permissions](capacitor/permissions-rationale.md). The version lives only in `android/version.properties`; release signing reads the untracked `android/keystore.properties` (template: `keystore.properties.example`).

Android-only behaviour, all gated by `isAndroid()` in `src/utils/platform.js` so the web and iOS are unchanged (see [ADR-0009](adr/0009-android-native-chrome-over-webview.md)):

- **Licence list** (About, "Fuentes y licencias"): the build makes it from the installed production packages (`scripts/licensesCore.mjs`, imported as `virtual:licenses` only when the row is opened). A package without a licence text stops the build: add its publisher's file to `scripts/licenses/`.
- **Back button** (also the website in Android browsers, the one entry here that is not app-only): `src/utils/androidBack.js` decides, as a pure function, which layer to close; `BACK_PRIORITY` there is the list, from the website's pop-ups and the dialogs through About, dashboard, search overlay, menu and sheets to the line filter. A layer with steps of its own answers an event first: `FLIGHT_BACK`, `JOURNEY_BACK`, `END_TRIP_BACK`, `ABOUT_BACK`. `App.jsx` has one handler for both. In the app, the `@capacitor/app` listener calls it and moves the app to the background when no layer is open. On the website (`isAndroidWebWithBack`: an Android user agent and `CloseWatcher`) `App.jsx` keeps one `CloseWatcher` while a layer is open and none otherwise, so Back then leaves the site; the welcome screen is no layer there.
- **Look and theme:** the same as the website and iOS. The Material 3 skin of ADR-0009 is gone (`src/android.css` deleted in #436), and every platform follows the phone's light or dark setting until the person picks one in the menu (`src/utils/themeMode.js`, `src/utils/systemTheme.js`).
- **Location rationale:** `src/components/LocationRationale.jsx` (class names `md-*`) is shown before the first system location prompt via `locate({ beforePrompt })`; declining returns status `declined` and no prompt. A refusal shows a snackbar whose **Open settings** action calls the `AppSettings.open()` native plugin (`src/services/openSettings.js`).
- **No animated welcome screen** on Android.
- **Update check** (`src/services/appUpdate.js`, `useAppUpdate.js`, `components/UpdateCard.jsx`). The app asks `api.github.com/repos/JieGH/vibe_VLCmetroMap/releases/latest` (no key, no user data, 8 s timeout) and compares the tag with `App.getInfo().version` (the versionName). It checks after launch and when the app returns to the foreground, at most once per 24 h (failures count), and on a tap on **Check for updates** in the sidebar (10 s guard). The newest known version is kept in `localStorage`, so the dot on the menu row survives a restart. The "Update available" card opens once per version and at most once per 3 days, only when the map is idle (`idle` in `App.jsx`: map ready, and no welcome, location dialog, modal, dashboard, search, sidebar, journey or trip, station or stop sheet). Without working storage there is no automatic prompt. The card's links are the constants `APK_URL` and `RELEASE_URL` (`src/utils/appDownload.js`); nothing from GitHub's answer is ever opened. A plain `<a href>` to github.com leaves the WebView: Capacitor's `BridgeWebViewClient` passes it to `Bridge.launchIntent`, which starts `ACTION_VIEW` for any host other than the app's own. The privacy text lists the request, on Android only.
  - **Release requirement:** an update is offered only when the GitHub release marked **Latest** is not a draft or pre-release, has an uploaded asset named exactly `Xarxa-capacitor.apk`, and has a tag `vX.Y.Z` higher than the installed versionName. A release without the APK (for example `--latest=false`) is no update.
  - **Limits:** the user still taps the downloaded file to install it, Android may ask to allow installs from the browser, and unauthenticated GitHub API calls are rate limited per IP (60 per hour), which one check a day stays far below.

**Layout.** What floats beside the Side Panel is measured in JavaScript, not copied into the CSS: `--side-panel-right` is set by `src/utils/sidePanelEdge.js` (the locate and zoom buttons use it) and `--top-bar-width` by `App.jsx` (the Sideways Phone panel uses it). The layout limits (769 px, 500 px, 35rem, 400 px) live in `src/utils/layout.js`, and a test ties them to the CSS. Change them there and let the test tell you what else to change. See [ADR-0031](adr/0031-wide-windows-and-sideways-phones.md).

Five things exist purely to make Android work, and are easy to break by "cleaning up" without knowing why:

- **`noCompress 'pmtiles'` in `android/app/build.gradle`.** Since #359 the apps no longer carry `valencia.pmtiles` (see the `public/basemap/` bullet), so this line and the next bullet only matter for a build that still holds the archive. The offline basemap (`valencia.pmtiles`) is read by HTTP range request, one tile at a time. Deflated inside the APK it cannot be seeked without decompressing up to 40 MB per read; storing it uncompressed lets the asset server seek straight to each tile.
- **`src/utils/boundedRangeSource.js`.** (Not used on a device that has the parts manifest, which is every app since #359.) Capacitor's Android local server answers a `Range` request for the 40 MB basemap archive with `206` and a correct `Content-Range`, then streams the rest of the whole file instead of stopping at the end of the range — or answers `200` for ranges past byte 0. On Android the archive is read through a source that takes only the requested byte slice, cancels the rest, and refuses a whole-file answer to a non-zero range.
- **`src/utils/uiScale.js`.** The interface is drawn at 88% on Android (CSS `zoom` on the root, with the full-screen containers stretched back out in `index.css`, because zoom does not scale viewport units). Not done through the viewport meta tag: in this WebView that widens the layout without shrinking the display and cuts off the right edge.
- **The location permissions** in `android/app/src/main/AndroidManifest.xml`. The geolocation plugin does not add them, and the locate button needs them.
- **The icon and splash** in `android/app/src/main/res/` are generated from the iOS artwork (`AppIcon-512@2x.png` and the 2732 px splash, on the brand dark `#1D1D29`): launcher icons at every density, adaptive-icon foregrounds with the glyph at 75% so a round mask does not clip its arms, splash backgrounds in every size, and the Android 12+ system splash icon (`drawable-nodpi/splash_icon.png`, glyph at 70%), which otherwise shows a default icon on white. The system splash and the window take the page colour of the phone's theme (`splash_background` in `values` and `values-night`: `#f0f2f5` and `#121212`, the same as `--bg-base`); the page splash follows the app's theme. Regenerate them with `sips` if the artwork changes.

Two things exist purely to make both native build paths work, and are easy to break by "cleaning up" without knowing why:

- **`capacitor.config.json`'s `plugins.CapacitorHttp.enabled`.** WKWebView's and Android WebView's `fetch` is still browser `fetch` — subject to CORS. Enabling `CapacitorHttp` patches `fetch` to route through native networking instead, which has no CORS restriction. `arrivalStore.js` checks `Capacitor.isNativePlatform()` and on that path calls FGV directly, which is why the native apps see FGV when the public website cannot; the web build uses the same-origin proxy above.
- **`capacitor.config.json`'s `android.minWebViewVersion` (111) and `server.errorPath` (`public/webview.html`).** 111 is the Chrome version of Vite's default build target (`baseline-widely-available`) and of `color-mix()`, the newest CSS feature in use; the build lowers CSS nesting. An older WebView (the browser engine inside Android) gets `webview.html`, plain ES5 in three languages, that says to update Android System WebView and links to it on the Play website (an `https` link: `market://` does nothing on a phone without Play). Capacitor shows the page only for a main-frame load error of the app's own page, so a failed fetch or no network never shows it. On Android 7 Capacitor reads the version of Chrome, not of the WebView; Huawei's WebView keeps Capacitor's own minimum (10). Without WebGL2 (`src/utils/webgl2.js`) the map area shows `loadFailed.noWebgl` in place of the map and the rest of the app runs (#417).
- **When Android ends the WebView's process** (memory, or a crash), `MainActivity.onPageGone` builds the screen anew, at most 3 times a minute (`RestartLimit.java`), then closes the app. Try it on an emulator image with root: `adb root`, then `adb shell "kill -9 \$(pgrep -f 'webview:sandboxed_process')"`. The Java tests: `./gradlew :app:testDebugUnitTest` in `android/`, with `JAVA_HOME` and `ANDROID_HOME` as in `scripts/release-apk.sh`; `npm test` does not run them.
- **`public/vendor/maplibre/<hash>/maplibre-gl-worker.mjs`.** MapLibre resolves its own web-worker URL from `import.meta.url`, which Vite's bundler never emits as an actual file — the map's lines and tiles render in `npm run dev` (Vite serves the real file from `node_modules` directly) but silently fail in any production build, native app included. The worker is therefore an unmodified copy kept as a static asset. Its folder name is a hash of its bytes (`scripts/maplibreWorker.cjs`, the one source for `vite.config.js` and `MapView`), so a page never pairs new map code with an old worker; `/vendor/maplibre/*` is cached for one day only, because the host answers a missing file with HTML and a longer cache would keep that answer. `scripts/sync_maplibre_worker.cjs` runs before every build and every `npm run dev`, writes the copy and deletes nothing; after an upgrade of `maplibre-gl` run it and commit the new folder. MapLibre restarts its workers from the same URL when the browser killed them in the background, so a page opened before a deploy asks for the worker path of its own version. Keep the old path for that: an old hash folder may be deleted one release after the `maplibre-gl` update that replaced it. A person deletes it. (The flat copy of v1.29, `public/vendor/maplibre/maplibre-gl-worker.mjs`, went in v1.34.0.)

### Content-Security-Policy

One policy for the website and both apps lives in `scripts/csp.mjs`. A build puts it into `index.html` as a meta tag (`vite.config.js`), with a hash for the one inline script; the dev server sets none. `frame-ancestors` only works as a header, so `public/_headers` sets it. A new server the app calls must be added to `scripts/csp.mjs`; `scripts/csp.test.js` fails when src names a host the policy lacks, or the policy names one src does not use. The operator readers under `netlify/status-sources` that the apps also run (ADR-0040) count as src there: add a new one to `READERS` in that test. Styles keep `'unsafe-inline'` because the start screen in `index.html` uses style attributes. The Google Play build (`VITE_PLAY=1`) leaves `api.github.com` out.

## How a train gets on the map

1. **Boot.** As soon as the map mounts (before the basemap style even finishes loading), the first Network Sync dispatches the 4 Strategic Hubs first, followed by the remaining 16 Major Stations (`src/data/live_stations.json`), through a bounded parallel queue (8 in flight on web, 4 on native). Meanwhile the Alameda-inspired splash (`WelcomeScreen.jsx`) fades on the compositor as soon as the map is ready, or after 1000 ms at the latest (Android shows only its system splash).
2. **Predictions land.** FGV answers with upcoming trains grouped by Line (`horarios-prevision-3/{stationId}`), and the store stamps each with an absolute `Target Arrival Timestamp` (`Date.now() - ageMs + seconds * 1000`, minus the Propagation Lag: 15 s for metro, 10 s for trams on Lines 4, 6, 8 and 10). `arrivalStore` keeps these in memory and in `sessionStorage`, coalescing notifications to once per animation frame.
3. **Positions are walked.** `trainPositionEngine` steps back along the line's station chain from the station a train is due at, spending each segment's real timetabled interval and dwelling at each platform, until the countdown is used up. Where the same vehicle is predicted at two stations, the nearest sighting anchors the walk and the pair settles the direction.
4. **The map animates.** `MapView` walks live Vehicles once per frame, eases each marker towards its new anchor, and writes marker DOM attributes only when they change.
5. **Network Sync.** Every two minutes the 20 Major Stations are refetched through the bounded queue, because predictions age out after ~18 minutes.

Lines with no live predictions fall back to simulated trains. They are drawn hollow and dashed — they are a headway guess, not a reported train, and must never look like one.

### Why some live trains look faint

A marker is drawn at the confidence its position actually carries. Two things blur it, and neither is the prediction's age on its own — `targetTimestamp` is absolute, so a prediction sitting in memory keeps counting down correctly and the walk gets *more* accurate as the train approaches. What blurs it is the length of the walk (the feed states every time to a whole minute, so each segment spent carries ±30s, accumulating as √n) and the time since the last sync (the train drifting from what the API predicted). Both convert to metres at the line's commercial speed, and 200 m to 1 km of uncertainty takes a marker from full strength down to 0.45.

A train that has run out of prediction — past its arrival time and past the dwell, dead-reckoning forward at timetable speed — sits below all of that, at 0.35. It gets a floor of its own because uncertainty is measured in metres and therefore scales with line speed: on line 1 at 11 m/s a full-length countdown alone is already 991 m of doubt, so without the separation a dead-reckoned train there would look identical to one that still has a prediction to spend. That state is not about age either — a prediction fetched a second ago can already be in it.

The drift half of that is the weakest number here. Nothing in this repo measures how far a train strays from what the API predicted; the rate is calibrated so two missed syncs cost about what a full-length countdown costs on a median line. [#4](https://github.com/JieGH/vib_metroValencia/issues/4) is the live watch that would replace it with a measurement.

### Why the walk, not a speed constant

The engine used to place a train by multiplying its countdown by one commercial speed. Real segments run from 3.9 m/s (Machado → Alboraia Palmaret) to 16.9 m/s (La Pobla de Farnals → Rafelbunyol), so no constant fits. Measured against live data — pairs where the API reported one vehicle at two stations, making the gap between timestamps ground truth — the walk cut mean timing error from 74s to 18s and mean position error from 534m to 130m, and was closer on 39 of 40 pairs.

The residual is dominated by the feed quantising every time to a whole minute. `Colón → Alameda` is timetabled at 60s and consistently runs ~100s.

## Data pipeline

The app imports four generated files (`gtfs_expanded.json`, `segment_times.json`, `live_stations.json`, and `metro_lines.json`). All are committed; the feeds they come from are not.

```bash
npm run fetch:gtfs     # download the current feed into a dated directory
npm run build:data     # regenerate gtfs_expanded.json + segment_times.json
npm run fetch:basemap  # the offline basemap: tiles, glyphs and sprites
npm run fetch:metrobus # the MetroBus network snapshot (lines, stops, shapes) in src/data
npm run build:metrobus-timetables # bundle the stop timetable: 7 days from today, cached in .cache/metrobus-times
npm run build:renfe-timetables # bundle the Renfe Cercanías and Regional timetable and the long-distance trains into src/data/renfe (--refetch downloads the feeds again)
npm run build:stop-timetables # the EMT stop timetables from the newest EMT feed; then run the next line
node scripts/fetch_emt_stops.cjs --supplement-only # the EMT stops' lines from those timetables
npm run sweep          # sweep all 143 stations on FGV and measure vehicle coverage
npm test               # confirm the network still looks sane
```

- **`src/data/renfe/avld.json`** — the long-distance trains of València Nord and Joaquín Sorolla, with running days ([ADR-0032](adr/0032-departures-arrivals-and-timetable-tabs.md)). **Refetch before its last long-distance day, `lastDay` in the file** (2027-01-24 in the copy of 2026-12-28): `npm run build:renfe-timetables -- --refetch`. After that day the two boards have no long-distance rows, because the app does not guess from the weekday.
- **`src/data/emt_stops.json`** — EMT stops: names and positions from the city's layer 226 (`node scripts/fetch_emt_stops.cjs`), `lines` from the stop timetables that call there from the day of the run, because the city lists sublines (79/80 are C2, 89/90 are C3). A stop with no such timetable keeps the city's lines; with `--supplement-only` it keeps the lines of the committed file instead. The script refuses to write (exit 1) when the stop timetables end less than a week ahead.
- **`src/data/gtfs_expanded.json`** — every station with the lines it serves, plus line geometry.
- **`src/data/segment_times.json`** — median seconds between consecutive station arrivals, per line. ~440 segments, 12 KB. This is what the walk spends.
- **`src/data/live_stations.json`** — the 4 Strategic Hubs and 20 Major Stations the app asks FGV about. Chosen by measured coverage under FGV's 8-train-per-Station cap, not by hand: `npm run sweep` asks FGV about every Station, saves the sweep under `data/sweeps/`, and recommends the set that sees the most live Vehicles (86% across the saved sweeps, up from 36%); `npm run sweep -- report data/sweeps/*.json` merges saved sweeps. Re-sweep when the timetable changes.
- **`src/data/metro_lines.json`** — the Track Geometry the engine projects onto. Simplified to 3 m tolerance by `npm run build:geometry` (5,747 → 988 points, 414 KB → 29 KB) because the engine imports it synchronously, so it ships in the JS chunk and has to be small. The script stamps the file and **refuses to run on an already-stamped one** — re-running would measure drift against its own output. To re-simplify: `git checkout src/data/metro_lines.json` first, then run it. Always follow with `npm test`: the track-geometry-fidelity tests fail if simplification drops a station out of a chain.
- **`public/line4_osm.geojson`** — line 4's finer OSM alignment, `fetch`ed at runtime rather than imported, so it was never in the bundle. It must live in `public/`: served from `src/` it resolved in dev and 404'd in production, where the failure was swallowed and line 4 quietly fell back to the coarser `metro_lines.json` alignment.
- **`data/line4_osm_raw_overpass.json`** — the raw Overpass dump that `npm run build:line4` converts into the file above. Committed rather than gitignored, which [ADR-0003](adr/0003-gtfs-feeds-are-refetchable-input.md) would otherwise argue against, because it is **not** currently refetchable: `scripts/fetch_line4_overpass.cjs` needs `node-fetch` and `osmtogeojson`, and neither is a dependency. Gitignore it once that script can actually run.
- **`public/basemap/`** — the offline basemap, ~40 MB, **gitignored**: a PMTiles extract of the Valencia region, widened to the whole Renfe Cercanías network (Castelló, Barracas, Utiel, Moixent) from [Protomaps](https://protomaps.com), plus the glyphs and sprites its style needs. Vector rather than raster, because every keyless raster provider stops having real tiles around zoom 16 — Esri's Gray Canvas serves a "map data not yet available" placeholder above it, and CARTO's keyless tiles come back stamped "API KEY REQUIRED". Vector has no such ceiling: the archive stops at zoom 14, the first zoom whose tiles hold the small streets and their names (#448; zoom 15 would double the size again for almost no extra name), and MapLibre draws it sharp at 20, because it is rendering geometry rather than stretching pixels. It is also genuinely offline — read straight off disk in the native app, and in parts on the web (by HTTP range request where there is no manifest), so a visitor pulls the handful of tiles they look at rather than all 40 MB. For hosts that cannot answer Range requests, `scripts/prepare_basemap.cjs` also cuts it into 64 KiB parts in `public/basemap/parts/` (plus the previous release's 512 KiB parts) whenever the manifest, the part size or a part does not match the archive. The apps carry the basemap once: before `cap sync`, `npm run build` runs the `capacitor:copy:before` script (`scripts/trim_app_basemap.cjs`), which removes the archive and the previous 512 KiB parts from `dist/` before the copy. It deletes nothing unless the manifest and all its current parts are in `dist/` (the build fails otherwise). Capacitor runs the same script by itself before every copy, so a bare `npx cap sync` is covered too, but there a failure only skips the copy and `cap` still exits 0, and it never touches `public/`. With `CI=true` no sync runs, so the web deploy keeps the archive and both sets. Do not deploy a `dist/` that has been synced: pages opened before the deploy still need the previous parts. Refetchable input rather than committed data, on [ADR-0003](adr/0003-gtfs-feeds-are-refetchable-input.md)'s reasoning: 40 MB of binary has no business in git history. **The app falls back to online raster tiles when it is absent**, so a local clone that never fetched it still shows a map — just one that stops resolving past zoom 16.
- **`src/assets/region-light.webp` and `region-dark.webp`** — the Region Pictures ([ADR-0034](adr/0034-a-region-picture-under-the-map.md)): the geometry of our own map style over the whole `bbox` of `scripts/basemap_pin.json`, shown under the tiles below zoom 14. Committed, because the website's build has no browser. **Remake them after new map data (a new pin) or a change of map colours or style** (also a `protomaps-themes-base` update): `npm run fetch:basemap`, `npm run make:region-picture` (needs Playwright in the npx cache), look at both pictures, and commit them with `scripts/region_picture.json`, which records what they were made from. `scripts/regionPicture.test.js` fails until you do. `?mapPicture=0` turns the picture off on a device.
- **`docs/demo.gif` and `docs/demo.mp4`** — the recording at the top of this file, both derived from one screen capture off a phone. Committed rather than gitignored because a README that renders nothing is worse than 3 MB of history, but kept deliberately small: the original was a 30 MB, 1080×1920, 60 fps HEVC file, which is both larger than the rest of the repository put together and unplayable outside Safari. To replace them from a new recording:

  ```bash
  ffmpeg -i recording.MP4 -an -vf "scale=540:-2,fps=30" -c:v libx264 -profile:v main \
         -pix_fmt yuv420p -crf 28 -movflags +faststart docs/demo.mp4
  ffmpeg -ss 0.5 -t 10 -i recording.MP4 -vf "fps=10,scale=288:-1:flags=lanczos,palettegen=stats_mode=diff:max_colors=128" pal.png
  ffmpeg -ss 0.5 -t 10 -i recording.MP4 -i pal.png \
         -lavfi "fps=10,scale=288:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5" docs/demo.gif
  ```

  The GIF is what the README shows, because GitHub strips a `<video>` tag pointing at a path inside the repository but renders an animated GIF inline. The MP4 is linked beside it for anyone who wants it at full size.
- **`src/data/network_overlay.json`** — corrections applied on top of the feed. **Empty is the healthy state.** It exists because the feed bundled in July 2026 had already expired and predated lines 5 and 7 returning east of Alameda, while the live API was reporting trains bound for Marítim. A fresh feed made the overlay redundant; its `history` records why it existed. The one standing entry is Fira València, a trade-fair stop that a feed without a fair leaves out (ADR-0003); keep it at a refresh.

**Refetch the feed when positions look wrong.** A GTFS feed carries a service calendar that expires, and a lapsed feed yields a timetable with no trips for today. The scripts always take the newest dated directory.

## Known limits

- **Branches.** A line is modelled as one polyline with a scalar distance along it, which cannot represent a fork. Lines 5 and 7 run north to Machado, line 1 to Torrent Avinguda, and line 8 through the line 6 corridor, but none of those branches are in `metro_lines.json`. Stations more than 250 m off their line's geometry are held out of its chain and listed in `trainPositionEngine.offTrackStations` — better an honest gap than a train drawn on the wrong track.
- **The public website cannot reach FGV.** FGV never answers connections from Netlify's servers: a diagnostic from the deployed function (AWS us-east-2) timed out on FGV's API, with plain and browser-like headers alike, and on the FGV homepage, while the old relay answered in 1.8 s. So the public website serves live arrivals from that relay ([`netlify/functions/metro-proxy.js`](../netlify/functions/metro-proxy.js)), with its rate limits and thinner coverage, while the iOS and Android apps, `npm run dev`, and `npm run serve` (from a Spanish connection) use FGV directly. Set `METRO_SOURCE` to switch the Netlify function over if hosted where FGV answers. Details in [`docs/fgv-api.md`](fgv-api.md), [ADR-0005](adr/0005-live-arrivals-come-straight-from-fgv.md), and [ADR-0006](adr/0006-self-host-on-the-lan-with-a-prevision-only-proxy.md).
- **Station ids.** The GTFS `stop_id` space and the live API's id space disagree for most stations; `/api/metro/horarios-prevision-3/<id>` uses the API's. Never hand-write one — derive it from `paradas_api.json`. A wrong id fails silently, and `npm test` guards the ones we hardcode.
- **The eastern stations have no arrival endpoint.** Ayora, Amistat and Aragó carry trains and appear in search, but the API exposes no station id for them, so they have no arrivals card of their own.
- **The APK release path is new.** The GitHub APK is still debug-signed, so Android warns it is unverified; the Play Store route (signed `.aab`, R8 on) is described in [`docs/android/release-checklist.md`](android/release-checklist.md) and has not yet been through a Play pre-launch report. On Android 7, "round" launcher icons show the square art rather than a circle crop.
- **Markers sometimes never appear in `npm run dev`.** A `StrictMode` double-mount races MapLibre's `style.load` over shared marker refs, so the map can load with no stations and no trains at all. It looks exactly like broken data and it is not — it does not happen in a production build. Reload, or see [#8](https://github.com/JieGH/vib_metroValencia/issues/8). Check `vite preview` or `npm run serve` before believing a rendering bug is real.

## Start language

The app starts in the phone's first language when that is Spanish, Valencian or English, and in English otherwise (`src/i18n/I18nContext.jsx`, #433). Only a language picked in the app is stored, and it always wins.

## Text sizes

Two things make text bigger. The app's own Font size sets `data-font-size` on the page. The phone's system text size makes Android's WebView enlarge every font while boxes in px stay as they are; `applyTextZoom` in `src/utils/fontSize.js` measures it.

- `--text-zoom` is the system part alone (1 at normal size). Divide by it where a text must stay inside a fixed box, such as a map mark.
- `data-text-zoom="big"` is on the page when both together reach 1.5. Use it for a layout that needs room (stacked rows, a second line). The two largest Font sizes have the same rules in `BoardRow.css` and `FlightBoard.css`; keep them equal.

Check a change at 200% on an emulator: `adb shell settings put system font_scale 2.0`.

## Dialogs

Every dialog gets `ref={trapFocus} tabIndex={-1}` (`src/utils/trapFocus.js`): the focus moves in, Tab stays inside, and closing gives the focus back. Mark the control that should have it first with `data-autofocus`; without one the dialog itself takes it, so a phone's keyboard stays closed. A mark on the map gets its name from `asMapButton` (`src/utils/mapMarkerA11y.js`).
