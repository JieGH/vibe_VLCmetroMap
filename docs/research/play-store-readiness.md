# Play Store readiness: findings, menu advice and plan

Date: 2026-12-27. Tracking issue: #391. Status: the review as it was on that day. What was decided and done since is in #391 and its sub-issues; where the two differ, the issues win.

**How it was checked.** Four read-only audits (Play policy, Android quality standards, app code, privacy and rights), then the real Play bundle `Xarxa-v1.33.0-play.aab` ran on emulators with Android 7, 9, 16 and 17 (17 with 16 KB memory pages). Marks: **[device]** seen on an emulator, **[code]** traced in the code, **[policy]** read on Google's page, **[judgement]** our reading, not legal advice.

## Result

Nothing found stops the technical upload of the bundle once the upload key is active (2026-12-28 21:42). The recommendation is still to ship phase 1 first, as v1.34.0, because the closed test is also reviewed by Google, and the public privacy policy and the first run are the weakest parts today.

What already passes: target API 36, 16 KB pages, no native libraries, HTTPS only, few permissions, own package id, GitHub updater off in the Play build, start offline with map and timetables, edge to edge on Android 17, tablet and landscape layout, keyboard in the contact form, 130% system text.

## Dates

| Date | What | Source |
|---|---|---|
| 2026-12-28 21:42 | Upload key active | #391 |
| 2027-01-27 | Precise location declaration due. It covers every app with `ACCESS_FINE_LOCATION`, also one that targets API 36. The form was announced for December 2026; a 60-day extension is offered. The new location *button* is only for API 37 | [17033915](https://support.google.com/googleplay/android-developer/answer/17033915) |
| 2027-02-01 | Trader or non-trader status declared by existing accounts (new accounts: at once). Missing it can block updates or remove the app | [17594752](https://support.google.com/googleplay/android-developer/answer/17594752) |
| 14 days in a row | At least 12 testers opted in. A tester who leaves and returns starts again | [14151465](https://support.google.com/googleplay/android-developer/answer/14151465) |

## Findings

### Must fix before the closed test

| # | Finding | Evidence | Smallest change | Size |
|---|---|---|---|---|
| A1 | **Usage reports start before anybody is told.** The first event leaves 2 s after launch, and the switch is at the end of the legal screen, after about 900 words | `src/App.jsx:281`, `src/utils/reportsSwitch.js`; [device] | Ask once at first start, with two equal buttons, and send nothing before the answer. Play wants disclosure outside a menu when users would not expect the collection [policy, judgement]; EU and Spanish rules point to consent [judgement] | M |
| A2 | **The public privacy policy is unfinished.** It says "Not checked by a professional", describes only the metro, says Android asks GitHub for updates, names an old email, and ties location only to the locate button | `docs/capacitor/privacy-policy.md` lines 3, 7, 68, 82, 112, 114 | Correct it, publish it in Spanish and English as a real page on xarxa.net, and enter that address in Play. `https://xarxa.net/privacy` answers today, but shows the app, not a policy | M |
| A3 | **The app has no link to the policy**, and its privacy text leaves out location and the direct calls to FGV, EMT, MetroBus and Renfe. It also says only Telegram sees the approximate place, but the log keeps it (#343) | `src/utils/legalInfo.js:56-68` | Add the link and the missing points | S |
| A4 | **"Open source" is not true.** The licence says All Rights Reserved | `en.js:308, 338`, `es.js:304, 334`, same in `ca.js` | Remove the words | S |
| A5 | **The menu says "📍 Sistema FGV Metrovalència"**, which reads like an official app. The "unofficial" line names only FGV | `es.js:84`, `aboutModal.unofficial` | "App no oficial", naming FGV, EMT, MetroBus, Renfe and Aena | S |
| A6 | **Logos without permission.** 46 airline logos copied from a Google server, and a red "m" metro mark. Play: no third-party logos without permission | `public/airlines`, `ModeMarks.jsx`, `MapView.jsx:931`; [9888072](https://support.google.com/googleplay/android-developer/answer/9888072) | Airline code on a neutral badge, and the plain red disc that the store images already use. This also makes the store images match the app | M |
| A7 | **An old WebView freezes on the splash for ever** (the browser engine inside Android). Seen on Android 7 and 9 with their factory WebView | [device], `old-webview.jpg`; `capacitor.config.json` | `android.minWebViewVersion: 111` and a small "update Android System WebView" page | S |
| A8 | **The clock and battery vanish** with the phone in dark mode and the app set to Light: white on white | [device], `clock-and-board.jpg` picture 1; `App.jsx:408` | Set the bar style in `applyTheme`, Android only | S |
| A9 | **Play and APK installs look the same** in the Usage Log, and the app shows `v2026.12.26 4c28784` instead of 1.33.0, so a tester cannot tell you the version | `telemetry.js` `getPlatform`, `VersionPill` | Send "Android Play", show the version number | S |
| A10 | **Build from the branch only.** `main` still has the GitHub updater on for every Android build, which Play forbids | `feat/play-store-build` | Merge the branch into `main` first | S |

### Should fix before production

| # | Finding | Evidence | Smallest change | Size |
|---|---|---|---|---|
| B1 | **Departures board cuts names on a phone**: "Aerop…", "Semi…", "Av. de…" | [device], `clock-and-board.jpg` picture 2; `DashboardBoard.jsx` | Show it only on wide screens (see the menu), or lower the minimum text size | S |
| B2 | **At 200% system text the time covers the platform number** at Nord, the top bar shows "N…", "So…", and the language buttons overlap. 130% is fine | [device], `nord-text-200.jpg`, `large-text.jpg` | Let the row wrap, let the top bar show icons only, stack the settings | M |
| B3 | **With the menu open, the top bar still works**: tapping Nord opens the board *behind* the menu | [device], `clock-and-board.jpg` picture 4 | Close the menu when another sheet opens | S |
| B4 | **Leaving with Back throws the app away**; the next start loses the map position | [device]; `App.jsx:1076` | `minimizeApp()` instead of `exitApp()` | S |
| B5 | **Light or Dark is forgotten at every start** | [device]; `App.jsx:121` | Store it like the text size | S |
| B6 | **Nav without location is a dead end**: one sentence, no button | [device], `large-text.jpg` picture 3; `useGetMeHere.js` | Always offer Try again, and Settings when denied | S |
| B7 | **Outside Valencia, locate opens an empty map with an empty board.** A Google reviewer abroad would see this | [device] | Say "You are outside the area Xarxa covers" and leave the map alone | S |
| B8 | **Wrong or missing help when location is refused or GPS is off**; a refusal can also be restored from backup | [code] `userLocation.js:332`, `classifyError` | Correct messages; ask again on a button press; leave that file out of the backup | S |
| B9 | **Back skips a step** inside the journey planner | [code] `androidBack.js` | Give the planner its own Back step, as the Flight Board has | M |
| B10 | **Changing the system text size reloads the app** and closes the open board | [device] | Add `fontScale` to `configChanges`, then test | S |
| B11 | **Timetables use the phone's time zone** (known, #228) | [code] | One Madrid-time helper | M |
| B12 | **Missing credits.** OpenStreetMap is not credited on or near the map; EMT, Renfe and CartoCiudad data (CC BY) and the open source packages are not credited | [code] `MapView.jsx:1177` | Small "© OpenStreetMap" on the map, one Sources and licences page | S |
| B13 | **Flood risk.** One Telegram message per visit and station, and a call to `/api/region` every minute. The audit estimates 5,000 to 6,500 sessions a day before the free Cloudflare limit, if that is the plan in use | [code] `regionCheck.js:45`; #326 | Finish #326; check the region at start and on network change only | S |
| B14 | **The app closes if Android kills its WebView** | [code] | Handle `onRenderProcessGone` | M |

### Nice to have

- Lilac bars at the top and bottom on phones with a WebView older than version 140 [device]. Set the window background to the app colour. S
- The English splash "Live Map & Real-time Arrivals" shows in every language, and dark in light theme [device]. Remove the line. S
- The first start is always Spanish, also on an English phone [device]. Follow the phone when it is English, Spanish or Valencian.
- Touch areas below Google's 48 dp: settings buttons 35, close buttons 32, "Novedades" 20 [device]. Enlarge the invisible area only. S
- A screen reader hears "m" for every metro station on the map [device]. Search covers the task. M
- Unused parts: `FileProvider` with all external storage, `google-services` block. Removed in #436.
- R8 optimised rules, `Content-Security-Policy`. S each

### Checked and not a fault

The app went blank after returning from the home screen on one emulator. With hardware graphics it did not happen again, so it was the emulator.

## Menu: what to keep, move and remove

![Menu and legal screen today](play-store-readiness/menu-today.jpg)

**What is good and should stay:** rows with an icon, one hairline between them, one sheet, the compact settings. The problem is not the look. The menu mixes four jobs (settings, places to go, status of the app, legal), and the legal screen puts everything into one scroll of about 900 words, where the only useful control, the reports switch, comes last.

### Is each element needed?

| Element | Needed? | Advice |
|---|---|---|
| Text size, theme, language | Yes, used often | Keep at the top. Stack them when the text is large |
| Tablón de salidas | Not on a phone | Keep on wide screens, hide on phones (B1) |
| Vuelos del aeropuerto | Duplicate | "Aeropuerto" is always in the top bar. Remove it here |
| "📍 Sistema FGV Metrovalència" | No, and harmful | Remove (A5) |
| `v2026.12.26 4c28784` | A version yes, this form no | Show "1.34.0" on the About page. The code in grey is for you, not for riders |
| Novedades | Useful, not in the menu | Move to About. It opens by tapping the version |
| Información legal y licencias | Yes, but too much in one place | Split in three: About, Privacy, Sources and licences |
| Contactar con el autor | Yes | Keep. Play wants a contact |
| "Hecho en València por Jie" | Your choice, not required | Move to About. Remove the hidden triple tap: it silently stops that person's reports for good |

Inside the legal screen:

| Element | Needed? | Advice |
|---|---|---|
| Privacy text | **Yes**, Play requires a policy link or text in the app | Own menu row, three short sentences, the switch at the top, link to the full policy |
| "Not official" | **Yes** | First line of About, one line in the menu footer |
| Map and data credits | **Yes**, the licences ask for it | One line each: name, licence, link |
| Open source packages and font | **Yes**, the licences ask for it | One closed row that opens a list |
| Copyright, "as is" text | Short form is enough | One sentence |
| Trenes en directo 0 / Confirmados 0 | No | Remove. It says nothing to a rider and shows 0 when offline |
| Long texts on where each notice comes from | No, not at this length | Move to the policy page |
| Airline logo text | Only while the logos stay | Goes away with A6 |

### Proposed menu

```
 Xarxa                                  <
 Metro, bus y tren en directo

 [ - M + ]   [ sol luna auto ]   [EN ES VAL]
 ------------------------------------------
 Tablón de salidas           (wide screens)
 ------------------------------------------
 Contactar                                >
 Privacidad                               >
 Acerca de Xarxa                          >
 ------------------------------------------
 App no oficial · 1.34.0
```

- **Privacidad:** the switch first, then what is sent, where it goes and how long it stays, then "Política completa" (xarxa.net) and the contact.
- **Acerca de Xarxa:** what it is, not official, version and Novedades, Fuentes y licencias, Hecho en València por Jie.

On a phone the part below the settings goes from eight things to tap or read to four, and the switch from the end of 900 words to two taps. It is a change of content, not of style: the same rows, colours and sheet. The website and the iPhone get the same menu; only there does "Get the Android app" stay, on the website.

Contact form: remove "Abrir incidencia en GitHub" from the apps and the long note under it; one line with a link to Privacidad is enough.

### First-start question (A1), proposed text

_Not built. On 2026-12-27 the owner decided there is no first-start question: reports are on by default with a switch under Privacy (#406, ADR-0029 decision 15a)._

> **¿Nos ayudas a mejorar Xarxa?**
> Si quieres, la app envía qué estaciones y funciones usas y los errores. Sin nombre, sin cuenta y sin tu posición exacta. Puedes cambiarlo en Privacidad.
> [ No, gracias ]  [ Permitir ]  · Política de privacidad

It should come before the location question, never on top of it. Cost to know: many people will say no, so the daily report will show less.

## Plan

Each phase is one release with the usual checks, including the 21-minute speed comparison.

**Phase 0, owner, in the Play Console and outside (now)**
1. Find 15 to 20 people with an Android phone; 12 must stay for 14 days in a row.
2. Declare trader status. A free hobby app without ads is probably a non-trader, but you answer for it.
3. Fill the precise location form if it is there. Reason to give: live position during a trip (navigation) while the app is open. "Nearest station" alone is weak, because Google names it as a case for the button.
4. Fill the Health form ([every app](https://support.google.com/googleplay/android-developer/answer/14738291), also in closed testing), Government (No), News (No), content rating.
5. Back up both signing keys offline. Register `com.jielei.Xarxa` (the GitHub APK) under Android developer verification, or later phones will make it harder to install.
6. Ask MetroBus (ADR-0018 says production waits for this), FGV, EMT and Aena for permission or their terms. Play counts use of a service against its terms as a violation ([9888379](https://support.google.com/googleplay/android-developer/answer/9888379)).

**Phase 1, v1.34.0: ready for review**
1. Merge `feat/play-store-build` into `main` (A10).
2. Privacy: policy page, new privacy screen (A1 to A3; no first-start question, see the decision table).
3. The new menu and About page (A4, A5, A9, B1, B3, B5, B12).
4. Neutral marks for airlines and metro (A6).
5. Android shell: WebView check, status bar, Back, window colour (A7, A8, B4).
6. Correct `data-safety.md`, `permissions-rationale.md`, `play-compliance-check.md`, `release-checklist.md` (it suggests a staged first release, which Play does not offer) and the listing: "QUÉ INCLUYE" instead of "QUÉ VIENE", MetroBus and CartoCiudad as sources, the `play-es` images, a brighter feature graphic with the map.
7. Upload, read Google's pre-launch report, then send the closed test for review after your yes.

**Phase 2, v1.35.0: during the 14 days**
B2, B6 to B11, B13, B14, plus what testers report. A real update during the test also helps the production form, which asks what you changed.

**Phase 3: production**
English and Valencian listings, tablet screenshots, the production form, then a full first release. Staged rollout only works for later updates.

## Decisions for the owner

| # | Question | Advice |
|---|---|---|
| 1 | Ask before sending usage reports? | **Decided 2026-12-27: no question; the switch is on by default and sits under Privacy** (#406, reversed the same day). Whether EU or Spanish rules require consent has not been checked by a professional (#403) |
| 2 | Remove the airline logos and the "m"? | Yes, everywhere, so the website stays the reference |
| 3 | The new menu, with Flights and the board gone on phones? | Yes. Build a prototype first and look at it on your phone |
| 4 | Keep asking for location at first start? | Keep it (ADR-0008), but be ready to move it to the locate button if Google objects |
| 5 | Start in the phone's language? | Yes, for the three languages |

## Not verified

- Play Console: saved answers, the privacy address there, whether the location form is live, trader status.
- A real phone, real speed and memory, TalkBack by ear. Emulator only.
- The legal points (A1, trader status, logos, operator terms) need a professional. Whether Google accepts the location reason is Google's decision.
- Reports were switched off in the test app before it went online, so the tests should not be in the Usage Log.
