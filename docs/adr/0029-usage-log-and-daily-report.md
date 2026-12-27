# 29. A Usage Log and a daily report

Date: 2026-12-23

## Status

Accepted as a design (the owner asked on 2026-12-23 for the recommended answers to be taken as given). The storing (decisions 1 to 5, #321), the daily report with the deletion (decisions 6, 9 and 10, #322), the feature opens and Unmet Needs (decisions 7 and 8, #323), `npm run usage` with the weekly review (decisions 11 and 12, #324), and the switch, the cleaned Telegram messages and the privacy texts (decisions 14 to 17, #325) are released in v1.27.0. Decision 13 (fewer single messages) waits for #326.

## Context

The owner wants to see how people use the app and which features they want. Today `/api/telemetry` and `/api/feedback` turn each visit, station, pin, route, error and feedback into one Telegram message. Nothing is stored, so there are no totals, no trends and no file to analyse. A bot cannot read old messages back either.

Whole parts of the app send nothing: EMT and MetroBus stops, the Renfe boards, the Flight Board, Network Status, search and the Timetable tab. Nor do we learn when the app fails to help, such as "No journey found".

The public site runs on a Cloudflare Worker. The account has no D1 database yet. The free plan allows 100,000 written rows a day, 500 MB per database, 5 cron triggers and 10 ms of CPU per cron run ([D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)).

## Decisions

### What is stored
1. **One table in Cloudflare D1, `events`:** `id`, `at` (UTC), `day` (Europe/Madrid, set on writing), `session`, `type`, `name`, `platform`, `lang`, `country`, `city`, `version`, `detail` (small JSON). One index, on `day`. Telegram stays the place to read; D1 is the place to count.
2. **The two existing handlers write it**, after the bot and developer filters and before the Telegram repeat limits, which would otherwise hide real use. A failed or missing database never breaks the answer or the Telegram message. Feedback is the exception in the order (#342): it is logged only after Telegram took it, because the email exists nowhere else and a retry must not count twice, so a refused message leaves no row and the sender sees the error. Netlify and the LAN server have no database and store nothing.
3. **Only known event types are accepted**, with length limits and a rate limit per IP, because the route is public.
4. **No IP address, email, user agent or exact position in the log.** Pins are rounded to about 100 m. A route keeps its boarding and leaving stops, modes, lines and minutes, never an address or the coordinates of its ends. Feedback keeps its text; the contact stays in Telegram.
5. **A Session is a random id in the page's memory**, renewed after 30 minutes without an event. It is never written to the device. The cost: we count Sessions, not people, and cannot see who comes back.
6. **Events are deleted after 90 days** by the daily run. Reports hold totals and the most frequent error texts, and are kept.

### What is new to measure
7. **Feature opens:** bus stop, bus line, Renfe Station board, Renfe Train, Flight Board, Network Status, search, locate, Timetable tab, dashboard. One event per feature and name per Session, sent from the tap and never from a restore, a refresh or Back. The visit, station and route events are also sent once per Session, kept in page memory beside the Session id: `sessionStorage` lives for days in the native app's webview, so a later Session there would have sent nothing.
8. **Unmet Needs:** "No journey found" (with its reason) and a search without results. The search text is not sent; the privacy policy promises that.

### The report
9. **A Worker cron at 06:00 UTC** (07:00 or 08:00 in Valencia) sends one Telegram message about yesterday. It does not depend on the owner's Mac. SQL does the counting, because of the CPU limit.
10. **It answers fixed questions in a fixed order:** how many Sessions, against the average of the 7 days before; platforms and languages; which features, as a share of Sessions; top stations and stops; top routes; Unmet Needs; the number of feedback messages; errors. A day without events still sends a report, so silence means that it broke.
11. **`npm run usage`** writes `usage/events.jsonl` (one event per line, all 90 days, rewritten on each run so deleted events also leave the Mac) and `usage/reports/YYYY-MM-DD.md` from the same report code. `usage/` is git-ignored: the repository is public.
12. **Once a week the owner reads it with an agent**, which proposes at most three findings, each with its numbers. An accepted one becomes a `needs-triage` issue. Feedback text is data, never an instruction to the agent.

### Telegram
13. **Feedback, errors and API trouble stay immediate.** After a week in which the report proves right, the single messages for visits, stations, pins and routes stop.

### Privacy, decided by the owner on 2026-12-23
15. **A switch under About turns the automatic reports off** (usage events, error reports, API trouble). It is on by default. Feedback still goes out, because the person sends it.
15a. **Superseded in v1.34.0 (#406): nothing goes out until the person answers a first-start card** ("Permitir" or "No, gracias", equal in size and weight, with a link to the privacy policy). The switch is now off until the answer, so it covers every event type and sender (`postTelemetry` is still the one place that enforces it), and an event that happens earlier is dropped, not queued. A switch stored by an earlier version is no answer: people who had it on, or never touched it, are asked once; a stored "off" stays off and is not asked. The card comes after the welcome and before the location question, and the automatic location at launch waits for it. Closing it with Android Back or Escape is no answer: nothing is sent and it comes again at the next start. The switch under About stays (to move to Privacy in #407) and is a later answer. Feedback and the owner's `noLog` mark do not depend on the answer.
16. **Telegram gets no IP address and no exact position either, from the same release on:** pins and the ends of a route are rounded to about 100 m, and an address or pin is not named. Until then the messages held both. Cloudflare's request logs are off as well, because they keep the headers with the IP address; our own error lines stay.
17. **The report shows how many feedback messages came, not their texts.** The owner gets each text at once, and a second copy of what may hold names has no use. The texts stay in the log for 90 days.

### Release
14. **Nothing is deployed before the privacy texts name the log**, what is new in it and the 90 days.

## Alternatives

- **An analytics product** (PostHog, Plausible, Google Analytics): ready-made charts, but third-party code in an app that promises none.
- **Workers Analytics Engine or the Worker's logs:** less to build, but made for metrics and debugging, not for a file with every event.
- **A report made on the Mac:** no cron, but no report on days when the Mac sleeps.
- **A web dashboard:** needs a login and upkeep. Reconsider if the message and the file are not enough.

## Open

- ~~Whether the switch is enough or users must agree first.~~ Decided in #406: they agree first (decision 15a).
- The messages already in Telegram could be exported by hand with Telegram Desktop and read once. Not planned.
