# Xarxa privacy policy

_Play requires a privacy policy link to complete the Data safety form, even for apps that collect nothing, and it must be on the store listing and reachable in the app (https://support.google.com/googleplay/android-developer/answer/10787469). Publish this text at a stable public URL (for example the project's GitHub Pages site or a page in this repository) and enter that URL in Play Console. Replace the contact line if the contact address changes._

**Effective date:** 23 December 2026

Xarxa ("the app") is a free, independent map of the Metrovalencia metro and tram network. This policy explains what the app does with information. In short: it has no accounts, ads or cookies, but it does send usage events and error reports to the developer.

## What we collect

The app and the website send these events through Xarxa's server (`xarxa.net`) to the developer's private Telegram chat:

- **Visits:** your IP address and the approximate location (city, region, country) derived from it, platform, screen size, language, time zone, referrer, page address and the time.
- **Stations opened:** the station name, its lines and zone, your IP address and approximate location, platform and the time. This includes the nearest station when you locate yourself.
- **Pins you drop by tapping the map:** the exact coordinates of the pin, your approximate location, platform and the time.
- **Navigation routes you open or start:** the names and coordinates of the start and destination, the stops, lines, walking distances and journey time, your approximate location, platform and the time. When the start or destination is your own location, its coordinates are rounded to about 100 m on your device before they are sent.
- **Errors:** the error text and stack trace, page address, browser or device identification string, IP address and approximate location. If the live bus or train service refuses or fails, a report with the failure, request counts, platform, IP address and approximate location.
- **Feedback,** only when you send it: your message, your email address if you give one, your IP address, approximate location and device details.

The messages for pins and routes do not contain your IP address, although the server receives it, as with any internet connection, and uses it to derive the approximate location and to limit repeated messages. Telegram stores the messages under its own privacy policy. They stay in the developer's chat until deleted; to ask for deletion, use the contact below. Xarxa has no accounts, sign-in, advertising or cookies.

## Your location

If you use the locate button, the app asks Android for your location. The app uses the location on your phone to work out which metro stations and bus stops are nearest and to draw a dot on the map. After you locate yourself, the app keeps following your position, but only while the app is open on screen; it stops when you close or leave the app, and it never tracks you in the background. To save battery it reads your position less often while you stand still. Your exact position is not sent to the developer. What is sent is the name of the nearest station when you locate yourself and, if you open or start a route from or to your location, that point rounded to about 100 m (see above). A pin you place yourself by tapping the map is sent with its exact coordinates. You can refuse the permission and still use the whole app; only the locate button needs it. You can withdraw the permission at any time in Android Settings, Apps, Xarxa, Permissions.

## Live departure times

To show live departures the Android apps contact the information service that FGV's own app uses (Ferrocarrils de la Generalitat Valenciana, `www.fgv.es`) directly over an encrypted (HTTPS) connection. These requests name a station; they do not include your location, an account, an advertising identifier or any other identifier of you or your device. As with any internet connection, FGV's servers can see your device's IP address when you connect. FGV's own privacy policy applies to its service.

To show live city-bus arrivals the app contacts the public information service of EMT València (`geoportal.emtvalencia.es`) over an encrypted (HTTPS) connection. These requests name a bus stop number, and only when you open a stop, a pin or your own location; they do not include your location, an account, an advertising identifier or any other identifier of you or your device. As with any internet connection, EMT's servers can see your device's IP address when you connect. EMT València's own privacy policy applies to its service.

The app also asks the city of València's bus position service (`geoportal.valencia.es`) over an encrypted (HTTPS) connection for the buses of one line, every 30 seconds, only while a journey shows the bus you are waiting for and the app is open on screen. The request names the line; it does not include your location, an account, an advertising identifier or any other identifier of you or your device. As with any internet connection, the city's servers can see your device's IP address when you connect. The city's own privacy policy applies to its service.

To show the service status of the networks (notices of FGV and Metrovalencia, EMT València, Met Go and Renfe), the app asks Xarxa's own server (`xarxa.net`) over an encrypted (HTTPS) connection when it opens, when you return to it and every 5 minutes while it is on screen. The request does not include your location, an account or any other identifier of you or your device; the server can see your IP address, as with any internet connection. The server reads the notices from FGV, Metrovalencia, EMT València, Met Go and Renfe, so those operators see our server and not you.

To show the flight board of Valencia Airport, the app asks Xarxa's own server (`xarxa.net`) over an encrypted (HTTPS) connection while the board is open: at once, every 30 seconds while the screen is visible and when you return to it. The request does not include your location, an account or any other identifier of you or your device, and the text you type in the board's search stays on your phone. Our server asks Aena (`aena.es`) for the flights and shares the answer between visitors, so Aena sees our server and not your phone, and does not get your IP address from us. Your phone does not contact Aena to show the board; only if you open the link to Aena's page does your browser go there. The server can see your IP address, as with any internet connection. The flights belong to Aena and the times are not official.

On Android, the app asks GitHub (`api.github.com`) over an encrypted (HTTPS) connection for the newest version of the app, at most once a day and when you tap Check for updates. The request contains no personal data, but GitHub can see your device's IP address.

## Address search

When you type in the search bar or in the destination field of the journey planner, the text you type is sent from your device, directly and over an encrypted (HTTPS) connection, to the CartoCiudad geocoder (`www.cartociudad.es`) after a short pause in typing, once you have typed at least three characters. The request carries only that text and a filter for the city and province of València. It does not include your location. As with any internet connection, CartoCiudad's server can see your device's IP address when you connect. The text is not sent to Xarxa's server.

## Information stored on your phone

The app stores your preferences (language, text size, theme choice, and whether it has already explained location or shown an install banner) and recently fetched departure times on your phone so that it works faster. This stays on your phone and is removed when you uninstall the app or clear its storage.

## Children

The app is a general-purpose public-transport tool and does not knowingly collect information from anyone, including children.

## Third parties

The app contains no advertising code and no third-party analytics code; the events above are sent by the app's own code. It uses open-source libraries (the main ones, MapLibre Native, OpenStreetMap data and Protomaps PMTiles, are credited under About in the app; the full list is in the source code repository) and open map data (OpenStreetMap contributors). They run on your phone and do not send your data anywhere.

## Changes

If this policy changes, the new version will be published at the same address with a new effective date.

## Contact

Questions: open an issue at https://github.com/JieGH/vib_metroValencia/issues or write to jieleicn@gmail.com.

Xarxa is not affiliated with, endorsed by or operated by FGV, Metrovalencia or EMT València.
