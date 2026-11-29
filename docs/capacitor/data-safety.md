# Play Console: Data safety form

Answers for the Data safety section, for both Android apps (Capacitor `com.jielei.Xarxa` and native `com.jielei.xarxa.nativeapp`; they behave the same). Rules verified 2026-10-25 against https://support.google.com/googleplay/android-developer/answer/10787469. They match the app's behaviour as built; re-check them whenever a dependency, permission or network call is added.

**Updated 29 November 2026:** the app now sends usage events to the developer through Telegram (see [privacy-policy.md](privacy-policy.md)), so the earlier "No data collected" answers no longer apply. Check the classifications below against Google's definitions before you submit the form.

## Overview questions

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | **Yes** |
| Is all of the user data collected by your app encrypted in transit? | Yes. All calls use HTTPS. |
| Do you provide a way for users to request that their data be deleted? | Yes, by email to the contact in the privacy policy. |
| Account creation | None. |

## Location

Play defines "collect" as "transmitting data from your app off a user's device". Precise location is an area under 3 km2; approximate is 3 km2 or more (https://support.google.com/googleplay/android-developer/answer/10787469).

- A route from or to the user's location sends that point rounded to about 100 m. This is under 3 km2, so declare **precise location**.
- The server derives city, region and country from the IP address: declare **approximate location**.
- Dropped pins send exact coordinates of a point the user chose on the map.
- Locating yourself sends the name of the nearest station.

## What the app sends

- Usage events and error reports to the developer, through `xarxa.net` and Telegram, as listed in the privacy policy.
- Requests to FGV's and EMT València's public arrivals services. They name a station or stop and carry no account, advertising ID or device ID. As with any HTTPS request, those servers see the phone's IP address. Android calls `https://www.fgv.es/...` directly.
- No analytics, advertising or attribution SDKs. No cookies.

## Data types, one by one

| Category | Collected | Shared |
|---|---|---|
| Location (approximate, precise) | Yes | No (Telegram carries it to the developer; confirm it counts as a service provider) |
| Personal info (email address, only in feedback the user sends) | Yes, optional | No |
| Financial info, health, in-app messages, photos, audio, files | No | No |
| App activity (stations, pins, routes) | Yes | No |
| Web browsing | No | No |
| App info and performance (crash logs, diagnostics) | Yes | No |
| Device or other IDs | No (no advertising or device ID; the IP address and user agent are sent) | No |

## Local storage

The app keeps preferences on the phone only: language, text size and whether the install banner or launch location prompt has already been shown. Cached arrival data is also kept locally. These stored items are not uploaded.

## Security practices section

- Data is encrypted in transit: yes (HTTPS only; both apps set `usesCleartextTraffic=false` and a network security config; Play advises TLS/HTTPS).
- Data deletion request: by email (see the privacy policy). Uninstalling removes everything the app stores on the phone.
- Committed to follow the Play Families Policy: no, the app is not directed at children. Target audience in Play Console: choose 18 and over, or 13 and over; do not select any group under 13 (https://support.google.com/googleplay/android-developer/answer/9285070).
- Ads declaration: "No ads". Advertising ID declaration: the app does not use it and neither manifest declares `com.google.android.gms.permission.AD_ID`; answer "No" (https://support.google.com/googleplay/android-developer/answer/6048248).
- Independent security review: no.
