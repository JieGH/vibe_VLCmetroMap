# 38. Timetable countdown when the Metro feed is down

Date: 2027-01-01

## Status

Accepted. The Station board: #559. The metro cards at a pin: #560.

## Context

When FGV's live feed failed, the board showed an orange box with two messages that contradicted each other, and went on counting down the last live times. Once the last answer was over 90 s old the rows got the dotted yellow signal, whose screen reader text calls them timetable times, which they were not. The owner asked for timetable times as a countdown with a calendar sign, a few words saying why, and at most 3 retries 3 s apart, and approved the third mock-up.

## Decisions

1. **Retry budget.** An open Station board, and each metro card at a pin or at the viewer's location, asks once, then retries 3 times, 3 s apart, counted from when the failed try ended. Each try is one request with the 4 s limit of ADR-0006, without the store's own second attempt. After that it tries once a minute, and the first good answer brings the live rows back. While the feed answers, it asks about every 75 s (a check every 15 s, counted from the start of the last try, inside the 60 s memory pause). A board that joins a request already in flight (from the sweep or the prefetch of the Stations around an open board) inherits that request's two attempts. That is accepted.
2. **No quick retries** after a 429, a block or the refusal backoff: the list switches to the timetable at once, and the next try is a minute later. Being offline switches at once too.
3. **Only an open place retries.** Each card follows its own Station, so one can be down beside a live one. The sweep, the map and route planning keep their two attempts, so an outage does not multiply requests. The one change: the map's fetch for the Station that was just picked is one try, because the board's first try joins it.
4. **Timetable times replace older live times.** Once the retries are spent, every row is a Scheduled Departure of the next 2 hours, with a calendar sign (15 px on the board, 13 px in the narrow cards). When none leaves in that time, the list shows the next 5 of the Service Day, and when there is none left it says so ("End of service" once the timetable says that; on an All-night Service or a night with longer service, that the timetable does not have those trains). An old live time looks exact and is not: nobody knows whether that train is delayed, cancelled or gone. The timetable says plainly what should run. The two are never mixed, so one sign on a row and one line above the list are enough to read it.
5. **During the retries** a board with live rows keeps them, green. A board without any shows the timetable after the first failure. Rows already older than 90 s when a series starts (from Arrival Memory, or a page that was hidden) do not count as live rows: they have no sign until an answer, and the first failure replaces them.
6. **The outage is remembered** for each Station until its next good answer. A reopened board shows the line and the timetable at once, and starts a new series of tries.
7. **One line, no box.** "Official feed is down", or "You're offline" when the device reports no connection, stands above "Due" with a red crossed signal. Without a connection nothing is sent and nothing is retried: the line and the timetable show at once, also over live rows. Once the connection is back, "You're offline" stays until the first try has answered. In the narrow column of a pin the line is smaller and stays on one line on a 360 px phone at the normal Font size.
8. **A new series** starts when the page comes back from being hidden and when the connection returns. A change of connection on a hidden page sends nothing. A list that already shows the timetable keeps it until a good answer.

The dotted yellow signal stays for buses, Renfe boards (trains without tracking) and route planning. "End of service" and "No live trains right now" are unchanged while the feed answers.

## Alternatives

- **Keep counting down the last live times:** what happened before. The numbers grow wrong without showing it.
- **Retry inside the store for every caller:** one place, but the sweep asks about 20 Stations, so an outage would double its requests.

## Consequences

- A short failure of about 12 s or more replaces live rows with the timetable, until the next try a minute later.
- Timetable times ignore delays and cancellations.
