# Permissions and their rationale

Declared in `android/app/src/main/AndroidManifest.xml` (Capacitor), which declares INTERNET, ACCESS_COARSE_LOCATION, ACCESS_FINE_LOCATION and `uses-feature` location, location.gps and location.network all `required=false`, so devices without GPS can still install. The native app also declares ACCESS_NETWORK_STATE, and its merged manifest adds ACCESS_WIFI_STATE from MapLibre (both normal permissions, no Play declaration needed). Anything not listed here must not be added without updating this file, [data-safety.md](data-safety.md) and the privacy policy.

| Permission | Why | Required to use the app? |
|---|---|---|
| `INTERNET` | Fetch live departures from FGV's public API. | Yes, for live data. |
| `ACCESS_COARSE_LOCATION` | Find the nearest station when the viewer answers the first-start location question, uses the locate button, or already allowed it. | No. |
| `ACCESS_FINE_LOCATION` | Same, with enough precision to choose between stations a few hundred metres apart. | No. |

Play policy, read 2026-12-27. The background location form (https://support.google.com/googleplay/android-developer/answer/9799150) is tied to `ACCESS_BACKGROUND_LOCATION`, which the app does not request, so it does not apply. A separate declaration for precise location does apply (see below). The Location policy (https://support.google.com/googleplay/android-developer/answer/9888170) asks for the least scope necessary (coarse over fine, foreground over background), no use once no longer needed, and never for advertising or analytics. We request both coarse and fine so Android 12+ users can grant either; the app also works on an approximate fix only when it is accurate enough, otherwise it says the location is too rough.

## Precise location declaration (due 27 January 2027)

Google's page (https://support.google.com/googleplay/android-developer/answer/17033915) says "All apps requesting precise location (`ACCESS_FINE_LOCATION`) must complete a declaration in the Play Console." It becomes available in December 2026, apps in scope are subject to enforcement from 27 January 2027, and 60-day self extensions are offered. The page does not exempt foreground-only use. The form asks which user-facing features need `ACCESS_FINE_LOCATION` (a list that includes navigation and live tracking, or "Other") and why `ACCESS_COARSE_LOCATION` or the location button is not enough. Fill it in the Play Console before the date; the owner does this. Give the live position during a trip while the app is open as the reason. "Nearest station" alone is a weak reason. The location button (Android 17+) is the page's required method for one-time use; do not rely on it for the live trip.

Not requested: background location, notifications, contacts, storage, camera, microphone, advertising ID.

## How location is asked for

1. The app never raises the system prompt cold. On Android, before the first system prompt, `LocationRationale` (an M3-style dialog) explains that location is used to find the nearest station, and what the developer receives (that station's name; for routes from your location, a start point rounded to about 100 m). **Continue** raises the system prompt; **Not now** does not, and the locate button can be pressed later.
2. Launch-time auto-locate (ADR-0008, ADR-0010) runs if location was already granted, and asks once on a first launch. The one first-launch prompt that ADR-0008 allows on native is preceded by the same dialog on Android.
3. A refusal is final until the viewer changes it. When the system reports "denied", a snackbar with an **Open settings** action is shown; the action calls the `AppSettings.open()` plugin method from `src/services/openSettings.js`.

## Native piece the web code expects (Capacitor app only)

`AppSettings.open()` must exist as a Capacitor plugin registered on Android (name `AppSettings`) that starts `Settings.ACTION_APPLICATION_DETAILS_SETTINGS` with `package:` and the id of the installed app. If it is missing, the snackbar still shows but the button does nothing. The native app uses Compose and opens settings directly.

## Play Console text for the permissions declaration

"Location is used to find and show the nearest stations and to plan routes from it. The developer receives the nearest station's name and, for routes from or to the user's location, that point rounded to about 100 m. The app works fully without it."
