# Board Check: our Cercanías board against the Adif board

**Date:** 2026-12-22. Context: [ADR-0024](../adr/0024-all-trains-boards-at-valencia-nord-and-sorolla.md) decision 11, #270, roadmap #266.

`npm run check:board -- <stopId>` (for example `65000`) builds the app's own board for a Renfe stop, reads the Adif board of the same stop, prints both side by side and lists the differences for Cercanías trains. It exits 0 when the boards agree, 1 on differences, 2 when a board could not be read.

## How it works

- **Our board.** `renfeBoardRows` with the bundled timetable (`loadRenfeTimetable`), `fetchRenfeTrains` (GTFS-RT, 2 requests) and `fetchRenfeSalidas` (1 request), the same calls as `useRenfeBoard`. The script loads the app code through Vite's SSR loader (extensionless imports, `import.meta.glob`) and rewrites the app's relative `/api/renfe/...` URLs to `gtfsrt.renfe.com` and `tiempo-real.renfe.com` with a browser `User-Agent`, as the native app does.
- **Adif board.** `subscribeAdifBoard` and `adifBoardRows` (Node's global `WebSocket`), one socket, first board only, 15 s timeout.
- **Comparison.** `compareBoards` in `src/services/boardCheck.js` (pure, tested). Rows are matched by train number: any number of our trip (`24326|14444`) against Adif's commercial number, else its technical number (a road replacement is `84041` on Adif and `24041` in our timetable). Only Adif rows with a Cercanías line are compared. Our board stops at 14 rows, so Adif rows later than our last row are not counted as missing.
- **Differences.** On Adif and not on ours, on ours and not on Adif, delay differing by 2 min or more, platform, destination (accents and case ignored; a spelling-only difference is printed as a note).

## Limits

- The Adif hub has no board for every station. On 2026-12-22 it answered for Nord 65000, Castelló 65300, Cabanyal 65003 and La Font de Sant Lluís 65002, and did not for Xàtiva 64100, Gandia 69110, Silla 64200, Sagunt 65200, Sant Isidre 66212 and Sueca 69103 (the script exits 2 after 15 s).
- A one-minute-old board differs from a run made a minute later; read single rows with that in mind.
- The first findings are #272 (platform), #273 (destination), #274 (Regional rows shown as C6) and #275 (C6 trip numbers).
