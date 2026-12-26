# Play Console: Data safety form

Answers for the Data safety section, for both Android apps (Capacitor `com.jielei.Xarxa` and native `com.jielei.xarxa.nativeapp`; they behave the same). Rules verified 2026-10-25 against https://support.google.com/googleplay/android-developer/answer/10787469. They match the app's behaviour as built; re-check them whenever a dependency, permission or network call is added.

**Updated 23 December 2026 (#325):** the app sends usage events to the developer's Telegram chat and to a Usage Log in a Cloudflare database restricted to the EU, deleted after 90 days (see [privacy-policy.md](privacy-policy.md)). The earlier "No data collected" answers no longer apply. A switch under About, Privacy, "Send usage and error reports" turns the usage, error and API trouble reports off; it is on by default and feedback is not affected. Check the classifications below against Google's definitions before you submit the form; they have not been checked by a professional.

**Filed in Play Console on 26 December 2026** (saved, not yet sent for review) with the answers below. Approximate location is declared as required, because the feedback form and the server requests show it even with the reports switch off; everything else is optional.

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

- Usage events, error reports and API trouble to the developer, through `xarxa.net` (Cloudflare), into Telegram and the Usage Log, as listed in the privacy policy. The user can turn them off in About.
- Feedback (text, and an email address if the user gives one) only when the user sends it. The text is stored as written in Telegram and in the Usage Log; the email goes to Telegram only.
- Search text never reaches our server, but the app sends it to the CartoCiudad geocoder. Google counts data sent to a third party, so the form declares it as collected and shared, optional, for app functionality.
- Requests to FGV's, EMT València's, MetroBus's (`api.softoursistemas.com`) and Renfe's public arrivals services. They name a station or stop and carry no account, advertising ID or device ID. As with any HTTPS request, those servers see the phone's IP address. Android calls `https://www.fgv.es/...` directly.
- No analytics, advertising or attribution SDKs. No cookies.

## Data types, one by one

| Category | Collected | Shared |
|---|---|---|
| Location (approximate, precise) | Yes | No (Cloudflare and Telegram carry it for the developer; confirm they count as service providers) |
| Personal info (email address, only in feedback the user sends) | Yes, optional | No |
| Messages: other in-app messages (feedback text, only when the user sends it) | Yes, optional | No |
| Financial info, health, photos, audio, files | No | No |
| App activity: app interactions (stations, stops, lines, features, pins, routes) | Yes | No |
| App activity: in-app search history | Yes, optional (sent to CartoCiudad, not to us) | Yes |
| Web browsing | No | No |
| App info and performance (crash logs, diagnostics, API trouble) | Yes | No |
| Device or other IDs | No (no advertising or device ID; the Session id is random, lives only in memory and is not a device ID, which the owner should confirm; the IP address is seen by the server and not stored in the log; Telegram gets the browser string with errors and feedback) | No |

## Local storage

The app keeps preferences on the phone only: language, text size, whether the reports switch is on, feature switches, update checks, what is new, and whether the install banner or launch location prompt has already been shown. Cached arrival data is also kept locally. These stored items are not uploaded.

## Security practices section

- Data is encrypted in transit: yes (HTTPS only; both apps set `usesCleartextTraffic=false` and a network security config; Play advises TLS/HTTPS).
- Data deletion request: by email (see the privacy policy). Events in the Usage Log are deleted after 90 days (an event can stay up to two days longer); Telegram messages stay until the developer deletes them. Because events hold no name, email address or IP address, a request may need help from the user, such as the time and the stops opened. Uninstalling removes everything the app stores on the phone.
- Committed to follow the Play Families Policy: no, the app is not directed at children. Target audience in Play Console: choose 18 and over, or 13 and over; do not select any group under 13 (https://support.google.com/googleplay/android-developer/answer/9285070).
- Ads declaration: "No ads". Advertising ID declaration: the app does not use it and neither manifest declares `com.google.android.gms.permission.AD_ID`; answer "No" (https://support.google.com/googleplay/android-developer/answer/6048248).
- Independent security review: no.
