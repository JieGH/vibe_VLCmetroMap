# 9. Android keeps the Capacitor WebView, with Material 3 chrome gated to Android

Date: 2026-10-24

## Status

Accepted.

## Context

The Android app is the same React build as the website and the iOS app, in a Capacitor WebView. To feel native on Android and pass Play review it needs the system back button, the system theme, a location rationale, Material 3 styling, a release signing path and Play listing material. The question was whether to get there by rewriting the app in Kotlin with Jetpack Compose and a native map.

## Decision

Keep the Capacitor WebView. Add Android-specific behaviour in the web layer, gated by `Capacitor.getPlatform() === 'android'` (`src/utils/platform.js`), so the website and iOS are unchanged: Material 3 chrome (since removed, see the addendum), `md-` prefixed components, the back-button priority in `androidBack.js`, system theme following, and a location rationale dialog. Native code stays small (the activity, manifest, signing, R8, and a one-method settings plugin). Since v1.34.0 (#418, #421) the settings plugin has a second method, `setTheme`: the bars' icons and the window colour follow the app's theme, and a chosen Light or Dark is kept natively (`app_theme`) so a cold start does not flash the phone's colour. The activity also builds the screen anew when Android ends the WebView's process (#432), and passes on a new system text size without a restart (#426).

A Kotlin rewrite is rejected for now because:

- **The map is MapLibre GL JS.** The vector-tile styling, the sprite and glyph handling, the layer ordering and the train markers are written against the web engine. MapLibre Native has a different style and layer API, so every layer and interaction would be re-done and re-verified, and the offline basemap strategy would change with it.
- **The offline basemap needs the pmtiles range workaround.** `valencia.pmtiles` is read by HTTP range request through `boundedRangeSource.js` because Capacitor's Android asset server mishandles ranges (see development.md). That is solved, tested and contained in the WebView; a native rewrite would need its own tile source.
- **The timetable walker places the trains.** ADR-0001's schedule-walking engine, arrival memory and rate budget are plain JavaScript shared with the website and iOS. Porting means maintaining two implementations of the hardest logic in the project and keeping them in agreement.
- **About 5,000 lines of tested JavaScript** (the vitest suite is the safety net) would be rewritten with no tests, for an app with one maintainer.

## Consequences

- One codebase for three targets; a fix to the engine or map ships everywhere.
- The Android feel depends on CSS and the WebView; scrolling, text rendering and the keyboard are the WebView's, not Compose's. This is accepted.
- Any Android-only code must stay behind `isAndroid()`, and web/iOS behaviour is covered by the existing tests.
- Revisit if the WebView proves unable to meet a Play policy or a performance bar on target devices, or if the map moves to MapLibre Native for other reasons.

## Addendum (1.8.1): the Capacitor build is the only APK

The separate native Kotlin app (`android-native/`) was removed from `main` in 1.8.1; its source stays, frozen, on the branch `native/kotlin-app` (commit 308e47c). It had fallen behind the web app, and everything it did could be had by packaging the website with Capacitor, which this ADR had already chosen to keep. The APK on GitHub releases is now built from `android/` (`scripts/release-apk.sh`) and is named `Xarxa-capacitor.apk`. The Android behaviours above (back button, system theme, location rationale) are unchanged and still gated by `isAndroid()`.

The Material 3 skin (`src/android.css`) is switched off: the Capacitor app draws the same interface as the website and the iOS app, and has the same theme choice (Auto by default since v1.34.0, #418). The website is the reference; the other platforms follow it. The back button (since #484 also on the website, see the last addendum), the location rationale and the settings shortcut remain Android-only behaviour. `src/android.css` and its tests were deleted in v1.34.0 (#436); git history has the skin.

> Note, 2026-12-25 (#359): the apps no longer carry `valencia.pmtiles`; they read the basemap in 64 KiB parts through its manifest, so the range workaround above is not used on a device. The text above is left as it was written.

## Addendum (2026-12-29, #484): Back also works on the website, in Android browsers

Decided, built in #487. Back was Android-app-only, so on the website it left the site while a sheet was open. In an Android browser the website follows the same rules (`src/utils/androidBack.js`) and the same handler as the app. The website's tester pop-up and "site has moved" notice are layers above all others, and the welcome screen is none.

The browser reports Back through `CloseWatcher`, one at a time and only while a layer is open, so Back still leaves the site when nothing is open. History entries were rejected: Chrome's Back skips entries that a page adds without a tap, so several Backs in a row could leave the site. Only the Flight Board keeps its entry, for Forward and for links. Desktop and iPhone browsers are left alone, although some know `CloseWatcher`, and an Android browser without it behaves as before.
