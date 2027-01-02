# Play Console: Data safety form

Answers for the Data safety section, for the one Android app Play distributes: the Capacitor app built by `npm run aab` under the package id `com.jielei.xarxa.nativeapp`. The native Kotlin app was removed in 1.8.1. Rules re-read on 2026-12-27 at https://support.google.com/googleplay/android-developer/answer/10787469. They match the app's behaviour as built; re-check them whenever a dependency, permission or network call is added.

**Updated 23 December 2026 (#325):** the app sends usage events to the developer's Telegram chat and to a Usage Log in a Cloudflare database restricted to the EU, deleted after 90 days (see the [privacy policy](https://xarxa.net/privacy)). The earlier "No data collected" answers no longer apply. From v1.34.0 (#406) the reports are optional: on by default, with a switch under Privacy that turns them off at once. The app does not ask at the first start. Feedback is separate and goes only when the person sends it. Google's page says "optional" includes the ability to opt in, and that you may declare optional collection only if every user can opt in or out, so the report data types below are declared as optional. Re-check this after v1.34.0 ships. Check the classifications below against Google's definitions before you submit the form; they have not been checked by a professional.

**Filed in Play Console on 26 December 2026** (saved, not yet sent for review) before the question above existed. Re-file it for v1.34.0 with the answers below: approximate location stays required, because the server derives it from the IP address of any request to `xarxa.net`, including a feedback message; usage and error data are optional.

## Overview questions

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | **Yes** |
| Is all of the user data collected by your app encrypted in transit? | Yes. All calls use HTTPS. |
| Do you provide a way for users to request that their data be deleted? | Yes, by email to the contact in the privacy policy. |
| Account creation | None. |

## Location

Play defines "collect" as "transmitting data from your app off a user's device". Precise location is an area under 3 km2; approximate is 3 km2 or more (https://support.google.com/googleplay/android-developer/answer/10787469).

- The server derives city, region and country from the IP address: declare **approximate location**.
- Pins the user drops and the ends of a route (including the user's own location) are rounded to about 100 m on the device before they are sent. This is under 3 km2, so declare **precise location** as well, to be safe. No exact position leaves the phone.
- Locating yourself sends the name of the nearest station and a "locate" feature event, not the position.
- The IP address is not stored in the Usage Log and Telegram no longer gets it.

## What the app sends

- Usage events, error reports and API trouble to the developer, through `xarxa.net` (Cloudflare), into Telegram and the Usage Log, as listed in the privacy policy. They are on by default and the person can turn them off in Privacy.
- Feedback (text, and an email address if the user gives one) only when the user sends it. The text is stored as written in Telegram and in the Usage Log; the email goes to Telegram only.
- Search text never reaches our server, but the app sends it to the CartoCiudad geocoder. Google counts data sent to a third party, so the form declares it as collected and shared, optional, for app functionality.
- Requests to FGV's, EMT València's, MetroBus's (`api.softoursistemas.com`) and Renfe's public arrivals services, to Adif's station boards (`info.adif.es`, València Nord and Joaquín Sorolla), and to the city of València's bus position service (`geoportal.valencia.es`, one line at a time, every 30 seconds while a journey shows the bus the person waits for; it names the line, never the location). They name a station or stop and carry no account, advertising ID or device ID. As with any HTTPS request, those servers see the phone's IP address. Android calls `https://www.fgv.es/...` directly. When our server does not answer, the apps also ask Aena (`www.aena.es`) for the airport's timetable, read the notices on Aena's page of Valencia airport, read Metrovalencia's notices from FGV (`www.fgv.es`) and `www.metrovalencia.es` (its home page list with a POST that names only the language), and read the MetroBus notices from Met Go (`metgovalencia.com`) and Renfe's notices from `gtfsrt.renfe.com` with the pages of `renfe.com` they point to, and, only while the EMT tab of the Service Status sheet is open, read EMT's notices from one page of `www.emtvalencia.es` (about 2 MB) (ADR-0040).
- Fallback map servers: the map is bundled, and only when it cannot be used the app asks CARTO (`*.basemaps.cartocdn.com`) or Esri (`server.arcgisonline.com`) for tiles, and `protomaps.github.io` for the letter shapes. A tile request names a map square, not the person, and those servers see the IP address.
- No analytics, advertising or attribution SDKs. No cookies.

## Data types, one by one

| Category | Collected | Shared |
|---|---|---|
| Location (approximate, precise) | Yes | No (Cloudflare and Telegram carry it for the developer; confirm they count as service providers) |
| Personal info (email address, only in feedback the user sends) | Yes, optional | No |
| Messages: other in-app messages (feedback text, only when the user sends it) | Yes, optional | No |
| Financial info, health, photos, audio, files | No | No |
| App activity: app interactions (stations, stops, lines, features, pins, routes) | Yes, optional (on by default, the person can turn them off) | No |
| App activity: in-app search history | Yes, optional (sent to CartoCiudad, not to us) | Yes |
| Web browsing | No | No |
| App info and performance (crash logs, diagnostics, API trouble) | Yes, optional (on by default, the person can turn them off) | No |
| Device or other IDs | No (no advertising or device ID; the Session id is random, lives only in memory and is not a device ID, which the owner should confirm; the IP address is seen by the server and not stored in the log; Telegram gets the browser string with errors and feedback) | No |

## Local storage

The app keeps preferences on the phone only: language, light or dark theme, text size, the choice on the reports switch, feature switches, update checks, what is new, and whether the install banner or launch location prompt has already been shown. Cached arrival data and the last service notices of the networks are also kept locally. A trip in progress (its start and destination, planned stops and times) is kept locally until the user ends it or it is long over (2 hours after its planned arrival), so that it survives a restart. These stored items are not uploaded.

## Security practices section

- Data is encrypted in transit: yes (HTTPS only; the app sets `usesCleartextTraffic=false` and a network security config; Play advises TLS/HTTPS).
- Data deletion request: by email (see the privacy policy). Events in the Usage Log are deleted after 90 days (an event can stay up to two days longer); Telegram messages stay until the developer deletes them. Because events hold no name, email address or IP address, a request may need help from the user, such as the time and the stops opened. Uninstalling removes everything the app stores on the phone.
- Committed to follow the Play Families Policy: no, the app is not directed at children. Target audience in Play Console: choose 18 and over, or 13 and over; do not select any group under 13 (https://support.google.com/googleplay/android-developer/answer/9285070).
- Ads declaration: "No ads". Advertising ID declaration: the app does not use it and neither manifest declares `com.google.android.gms.permission.AD_ID`; answer "No" (https://support.google.com/googleplay/android-developer/answer/6048248).
- Independent security review: no.
