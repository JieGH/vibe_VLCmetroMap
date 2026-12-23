# 25. Cancelled trains and service notes

Date: 2026-12-22

## Status

Accepted (grilling 2026-12-22; the owner asked for the recommended answers to be taken as given). Tracked in #283: decisions 1, 2, 4, 6 and 7 are built for Cercanías trains and Adif's list (#284, #285, #287, #288); long-distance cancellations (#289) wait for the recording (#286). The look in decision 2 is changed by [ADR-0028](0028-one-colour-language-for-the-boards.md): on the Renfe boards the word Cancelled is a label and the scheduled time stays. Changes decision 6 of [ADR-0024](0024-all-trains-boards-at-valencia-nord-and-sorolla.md) (the 14-row cap).

## Context

The boards show a cancelled train as a normal scheduled one, and a trip that runs by road as a train. Facts checked on 2026-12-22:

- Renfe's `trip_updates` (Cercanías, all of Spain) and `trip_updates_LD` mark a cancellation as `scheduleRelationship: CANCELED` with only a trip id: no stop, no time and no running day. A Cercanías trip id starts with the network number (`40` is Valencia).
- A long-distance trip id is five digits of train number, one digit for the part of the route, and a date. **That date is the start of a timetable period, not the day the train runs**: train 05071 runs on 2026-12-23 under the id `0507112026-12-21`.
- Adif's hub sends about the next 16 hours of departures and no departed trains. Its `status` was only ever `scheduled` or `running`. No cancelled train has been seen in it, so it is unknown whether Adif marks or removes one.
- Adif's `observation` holds a free text for 15 of the 144 trains on Nord's list, such as "Por carretera desde Xátiva" or "En autobús desde Valencia Joaquín Sorolla."

## Decisions

1. **Whole list.** The All-trains Boards show every departure Adif sends, with a "Tomorrow" line at the day change. Adif's window is the limit; no second timetable is added. Other Renfe boards keep `BOARD_ROWS`, because their Timetable tab has the whole day.
2. **A Cancelled Train stays visible** in its place, struck through, with "Cancelled" instead of a time, until its scheduled time. A row that silently disappears would leave the user waiting.
3. **Only an operator's word counts.** A train that vanishes from a list is never called cancelled.
4. **Today only.** A Renfe cancellation applies to trains of the current Service Day, because the feed gives no running day.
5. **Whole trains only.** A train of which just one part is cancelled is not marked.
6. **Journeys never plan on a Cancelled Train.**
7. **Service Notes are shown in Adif's words**, untranslated: a wrong translation of a disruption is worse than a Spanish or Valencian text.
8. **Record first.** Long-distance cancellations are built only after a one-day recording shows what Adif sends (#286).

## Consequences

- Cercanías cancellations need no new request: the app already reads that feed.
- Long-distance cancellations need one more feed (`trip_updates_LD`, already allowed by the proxy), read only while one of the two boards is open.
- Iryo and Ouigo cancellations stay unknown unless Adif reports them.
- We report cancellations; we do not predict them.
