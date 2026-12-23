# Xarxa privacy policy

_Play requires a privacy policy link to complete the Data safety form, even for apps that collect nothing, and it must be on the store listing and reachable in the app (https://support.google.com/googleplay/android-developer/answer/10787469). Publish this text at a stable public URL (for example the project's GitHub Pages site or a page in this repository) and enter that URL in Play Console. Replace the contact line if the contact address changes. **Not checked by a professional:** the legal basis below (legitimate interest), whether people must agree before the app sends usage events, and the transfer of data to Telegram outside the EU have NOT been checked by a lawyer or data protection professional. Have them checked before you rely on this text. The effective date must be the release date of the version that ships these texts._

**Effective date:** 23 December 2026

Xarxa ("the app") is a free, independent map of the Metrovalencia metro and tram network. This policy explains what the app does with information. In short: it has no accounts, ads or cookies, but it does send usage events and error reports to the developer, unless you turn them off (see "How to object").

## Who is responsible

The developer, Jie Lei (named in the LICENSE of the source code), is responsible for the data described here. Contact is at the end of this policy.

## What we collect, and why

We collect this to see how the app is used, find faults and learn which features people need. When you send feedback, we use it to read and answer what you wrote.

The app and the website send these events through Xarxa's server (`xarxa.net`):

- **Usage:** visits; the Metro, EMT, MetroBus and Renfe stations and stops you open (including the nearest station when you locate yourself); bus lines and Renfe trains; and when you use the Flight Board, Network Status, search, locate, the Timetable or the dashboard. These events carry names such as a station, stop or line, never the text you typed.
- **Pins and routes:** the pins you drop by tapping the map and the routes you open or start. Your device rounds positions to about 100 m before it sends them. A route carries its stops, lines, walking distance and journey time. A pin, an address or your own place is never named.
- **Unmet Needs:** that "No journey found" was shown (with its reason: no route, regional trains only, or no stop near) and that a search found nothing. The text you typed is never sent to us.
- **Errors and API trouble:** the error text and where it happened, the page address without its query string and, if the live bus or train service refuses or fails, which service, how it failed and how many requests were made. We remove email addresses, IP addresses and coordinates from error texts, but a text could still hold something we did not expect.
- **Feedback,** only when you send it: your message, your email address if you give one, and device details.

Each event also carries the time, a Session id, the platform (web, iOS or Android), your language, the app version and the approximate location (city, region, country) that our server derives from your IP address.

A **Session id** is a random code that groups the events of one visit. The app keeps it only in memory and never saves it on your phone, in a cookie or in a web address. It ends after 30 minutes without an event or when you close the page or the app, and then a new one starts. It does not identify you, and we cannot see who comes back.

## Where it goes, and how long it stays

Your events go to two places.

- **The developer's private Telegram chat.** Visits, stations opened, pins, routes, errors, API trouble and feedback become a message at once; feature opens and Unmet Needs go only to the Usage Log. Depending on the event, a message shows the approximate location (city, region, country), the platform, the screen size, language and time zone, the browser or device identification string and, for visits, the site you came from. With feedback it also shows your email address, if you gave one. Telegram does not delete messages automatically; they stay in the chat until the developer deletes them.
- **A Usage Log** in a database of Cloudflare, restricted to the EU. The log keeps the event, the fields listed above and, for feedback, your message. It deletes each event after 90 days. The deletion runs once a day, so an event can stay up to two days longer. The developer can copy the log to a computer to analyse it; that copy is replaced each time the developer makes a new one, and deleted events then leave it too.

Every morning the developer also gets a **daily report** in Telegram about the day before. It holds totals: Sessions, platforms, languages, features used, top stations, stops and routes, Unmet Needs and the number of feedback messages (not their text). It also names the most frequent errors, with the cleaned error text. Reports are kept.

## What is left out

- The Usage Log has no IP address, email address, user agent (browser identification string), exact position, address or search text.
- Telegram no longer receives your IP address or exact positions. It does receive the approximate location, the device details and, with feedback, the email address, as described above.
- Our server and Cloudflare see your IP address, as any server does when you connect. We use it to work out the approximate location, to limit repeated events and to leave out the developer's own device. It is not stored in the Usage Log.
- Feedback text is stored as you wrote it, in Telegram and in the Usage Log. Do not write there anything you do not want us to keep.
- Messages sent to Telegram before this version of the policy can still hold your IP address, exact positions of pins and the ends of routes, and the names of addresses. We have not deleted them.
- A website tab still open on the previous version sends exact pins and address names to our server until you reload it. The server rounds the positions to about 100 m and removes the names before it stores or forwards them. Versions of the app installed before this change send only errors, API trouble and feedback, and have no switch to turn that off; update the app to get it.

## Who processes the data

- **Cloudflare** hosts `xarxa.net`, runs our server and holds the Usage Log.
- **Telegram** delivers the messages to the developer's chat. Telegram may process data outside the EU.

## Legal basis

For usage events, errors and API trouble, our legal basis is our legitimate interest in running and improving the app (Article 6(1)(f) of the GDPR). For feedback, it is handling the message you chose to send us, which is also our legitimate interest.

## Your rights

You can ask us for access to your data, for its erasure, for restriction of its use, and you can object to it. You can also complain to the Spanish data protection authority, the AEPD (www.aepd.es).

Events carry no name, email address or IP address, so we cannot link them to a person without something that identifies you. If you make a request, help us find your events: tell us roughly when you used the app, what you opened (such as the stations or stops) and which platform and city. We cannot look events up by a Session id, because your phone does not keep it. Feedback you sent can be found by its text and, in Telegram, by your email address.

## How to object

In the app, open About, then Privacy, and turn off **Send usage and error reports**. It is on by default. When it is off, the app sends no usage events, errors or API trouble. This takes effect at once and the choice stays on your device. Feedback still goes out when you send it, because you are the one sending it. Turning it off does not delete what was sent earlier; write to us for that. The switch does not stop the requests the app needs to work, such as service status and flights (see below). They carry no identifier of you.

## Your location

If you use the locate button, the app asks Android for your location. The app uses the location on your phone to work out which metro stations and bus stops are nearest and to draw a dot on the map. After you locate yourself, the app keeps following your position, but only while the app is open on screen; it stops when you close or leave the app, and it never tracks you in the background. To save battery it reads your position less often while you stand still. Your exact position is not sent to the developer. What is sent is the name of the nearest station when you locate yourself and, if you open or start a route from or to your location, that point rounded to about 100 m (see above). A pin you place yourself by tapping the map is also rounded to about 100 m on your device before it is sent. You can refuse the permission and still use the whole app; only the locate button needs it. You can withdraw the permission at any time in Android Settings, Apps, Xarxa, Permissions.

## Live departure times

To show live departures the Android apps contact the information service that FGV's own app uses (Ferrocarrils de la Generalitat Valenciana, `www.fgv.es`) directly over an encrypted (HTTPS) connection. These requests name a station; they do not include your location, an account, an advertising identifier or any other identifier of you or your device. As with any internet connection, FGV's servers can see your device's IP address when you connect. FGV's own privacy policy applies to its service.

To show live city-bus arrivals the app contacts the public information service of EMT València (`geoportal.emtvalencia.es`) over an encrypted (HTTPS) connection. These requests name a bus stop number, and only when you open a stop, a pin, your own location or a journey; they do not include your location, an account, an advertising identifier or any other identifier of you or your device. As with any internet connection, EMT's servers can see your device's IP address when you connect. EMT València's own privacy policy applies to its service.

The app also asks the city of València's bus position service (`geoportal.valencia.es`) over an encrypted (HTTPS) connection for the buses of one line, every 30 seconds, only while a journey shows the bus you are waiting for and the app is open on screen. The request names the line; it does not include your location, an account, an advertising identifier or any other identifier of you or your device. As with any internet connection, the city's servers can see your device's IP address when you connect. The city's own privacy policy applies to its service.

To show the service status of the networks (notices of FGV and Metrovalencia, EMT València, Met Go and Renfe), the app asks Xarxa's own server (`xarxa.net`) over an encrypted (HTTPS) connection when it opens, when you return to it and every 5 minutes while it is on screen. The request does not include your location, an account or any other identifier of you or your device; the server can see your IP address, as with any internet connection. The server reads the notices from FGV, Metrovalencia, EMT València, Met Go and Renfe, so those operators see our server and not you.

To show the flight board of Valencia Airport, the app asks Xarxa's own server (`xarxa.net`) over an encrypted (HTTPS) connection while the board is open: at once, every 30 seconds while the screen is visible and when you return to it. The request does not include your location, an account or any other identifier of you or your device, and the text you type in the board's search stays on your phone. Our server asks Aena (`aena.es`) for the flights and shares the answer between visitors, so Aena sees our server and not your phone, and does not get your IP address from us. Your phone does not contact Aena to show the board; only if you open the link to Aena's page does your browser go there. The server can see your IP address, as with any internet connection. The flights belong to Aena and the times are not official.

On Android, the app asks GitHub (`api.github.com`) over an encrypted (HTTPS) connection for the newest version of the app, at most once a day and when you tap Check for updates. The request contains no personal data, but GitHub can see your device's IP address.

To show live MetroBus arrivals the app contacts the service behind MetroBus's own stop times (`api.softoursistemas.com`) over an encrypted (HTTPS) connection, only when you open a stop, a pin, your own location or a journey. To show Renfe trains the installed apps contact Renfe (`gtfsrt.renfe.com` and `tiempo-real.renfe.com`) directly, while the website asks through Xarxa's server. These requests do not include your location or any identifier of you or your device. As with any internet connection, those servers can see your device's IP address when you connect directly.

The app asks Xarxa's own server which country your connection comes from, when it opens, every minute while it is in use and when you return to it, because FGV and EMT can refuse connections from outside Spain. Only the country code comes back, and it is not stored.

The map comes with the app or from `xarxa.net`. When that map is not available, the app loads map images from Esri (`server.arcgisonline.com`) or CARTO (`basemaps.cartocdn.com`), and it can load map lettering from `protomaps.github.io`. Those servers see your IP address and which part of the map is on screen.

## Address search

When you type in the search bar or in the destination field of the journey planner, the text you type is sent from your device, directly and over an encrypted (HTTPS) connection, to the CartoCiudad geocoder (`www.cartociudad.es`) after a short pause in typing, once you have typed at least three characters. The request carries only that text and a filter for the city and province of València. It does not include your location. As with any internet connection, CartoCiudad's server can see your device's IP address when you connect. The text is not sent to Xarxa's server.

## Information stored on your phone

The app stores your preferences (language, text size, whether the reports switch is on, which feature switches are set, and whether it has already explained location, shown an install banner or shown what is new), when it last looked for an update, a mark on the developer's own devices, and recently fetched departure times, so that it works faster. Until you close it, it also remembers which errors it has already reported. This stays on your phone and is removed when you uninstall the app or clear its storage.

## Children

The app is a general-purpose public-transport tool and does not knowingly collect information from anyone, including children.

## Third parties

The app contains no advertising code and no third-party analytics code; the events above are sent by the app's own code to our own server. It uses open-source libraries (the main ones, MapLibre Native, OpenStreetMap data and Protomaps PMTiles, are credited under About in the app; the full list is in the source code repository) and open map data (OpenStreetMap contributors). They run on your phone and do not send your data anywhere.

## Changes

If this policy changes, the new version will be published at the same address with a new effective date.

## Contact

Questions: open an issue at https://github.com/JieGH/vib_metroValencia/issues or write to jieleicn@gmail.com.

Xarxa is not affiliated with, endorsed by or operated by FGV, Metrovalencia or EMT València.
