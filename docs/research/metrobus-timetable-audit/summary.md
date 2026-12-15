# MetroBus timetable audit (#203)

Sweep of `/stops/code/{code}/times?date=20261215` (Tuesday) for all 1,141 snapshot stops, one request at a time with a 300 ms pause, plus one `/estimacion/ocupacion/{code}` call per stop. Run at about 03:00 local, so live estimations were mostly empty (53 stops had buses). Per-stop data: `results.csv`. Script: `scripts/audit_metrobus_timetable.cjs`.

## Counts

| Group | Stops |
|---|---|
| Timetable has departures for 2026-12-15 | 1,104 |
| Empty and correct: stop only served by a night line (153N, 134N, 140N, 182N) with no service that day; estimations also empty | 37 |
| Empty because of a data or parse fault (API body) | 0 |
| API body above ~50 KB, so slower than the 4.5 s app timeout (fault before the fix) | 31 |
| Same, after the fix (20 s timetable timeout) | 0 |

The 31 stops are the busiest ones (stop 4083: 98 KB, 7.6 s; 700: 76 KB, 6.5 s; 760: 62 KB, 5.3 s). The count is estimated from body size (about 80 ms per KB, uncompressed, measured with `curl` at several stops), not from a replay of the app's timeout.

Running the app's parse path (`parseMetrobusTimetable`, `matchMetrobusLine`, `metrobusTimetableFill`) over all 1,141 saved responses: departures in the API 1,104, stops where our parser yields none 0, stops where the 2 h fill is empty although a departure lies within 2 h, at nine times of day, 0. Before and after are identical here, because the fault is in the request, not the parse.

## Hypotheses tested

| Hypothesis | Result |
|---|---|
| Endpoint wants `stop_id`, not `stop_code` | No. `/old/stops` has `stop_id == stop_code` for all 1,142 stops. |
| Service Day key wrong at midnight or 04:00 | No. At 03:00 `serviceDayOf` gives 20261214 (yesterday) and the API returns a full day for it (checked at the 53 stops with live buses and a few night stops). |
| Rows skipped by `isLastStop` | No stop has only terminus rows. |
| Hour keys outside 05-29 dropped | Keys `04` (45 stops) and `30` (1 stop) exist and are parsed correctly (`hour*60+minute`). |
| Line names not matching the snapshot (suffix letters) | No. Every timetable line is in the stop's snapshot `lines` (0 extras). Lines in the snapshot but absent from the timetable are night lines and lines not running on a Tuesday. |
| Shared Stop asks with the EMT code | Not tested against live data (no Shared Stop is empty). |
| Failure cached for the day | No. A failed timetable returns `[]` and is not cached. |
| 2 h fill window excludes rows | No (see above). |
| **Request times out before the large body arrives** | **Yes, cause 1.** |

## Causes found and fixes

1. **Timeout.** The timetable is sent uncompressed, and the API takes about 80 ms per KB: 5-8 s at busy stops. `request()` aborted every call after `METROBUS_TIMEOUT_MS` = 4,500 ms, returned `[]`, and the board retried every 20 s with the same timeout, so those stops never got a timetable while the fast estimation call (about 0.1 s) showed live buses. Fix: `METROBUS_TIMETABLE_TIMEOUT_MS` = 20,000 ms for the timetable call. Regression test built from the real 98 KB response (`docs/research/metrobus-samples/times-stop-4083-20261215.json`) with an 8 s delayed fetch.
2. **Live rows waited for the timetable.** `BusStopBoard` awaited both calls together, so a slow timetable also delayed the live rows. Each call now lands on its own (the "train first" pattern of ADR-0011); "settled" and the failure message still wait for both.

## Stop 3736 "Camí de Cebolla 16"

Not a bug in `buildSnapshot`. The stop is in `/old/stops` and inside the map region, and `/stops/code/3736/routes` lists 117N, 110B and 119N, but none of those lines includes it in `/routes/{id}/stops` (both directions), and its timetable is `{}` (`times-stop-3736-20261215-empty.json`). The snapshot derives a stop's lines from the line stop lists, so it correctly has no line. It looks like an API data inconsistency (a retired or misfiled stop).

## Other faults

- None found in the snapshot: no stop without lines, no duplicate codes, no empty names, and every stop line exists in `lines.json`.
- Not checked: bad coordinates beyond the map region filter, and estimation errors during the day (the sweep ran at night).
- Open: the timetable payload is large and uncompressed; the app only fetches it on demand per stop and Service Day, and caches it in memory.
