# 38. Timetable countdown when the Metro feed is down

Date: 2027-01-01

## Status

Accepted. The Station board: #559. The metro cards at a pin: #560. An empty answer got its own line, "No live trains" (decision 7), by #563. Decisions 1, 4, 5 and 6 and the last paragraph changed by #563: no live times means the feed is down, from the first try. Buses and Renfe boards follow since ADR-0039, which replaces the last paragraph of the decisions for them.

## Context

When FGV's live feed failed, the board showed an orange box with two messages that contradicted each other, and went on counting down the last live times. Once the last answer was over 90 s old the rows got the dotted yellow signal, whose screen reader text calls them timetable times, which they were not. The owner asked for timetable times as a countdown with a calendar sign, a few words saying why, and at most 3 retries 3 s apart, and approved the third mock-up.

## Decisions

1. **Retry budget.** An open Station board, and each metro card at a pin or at the viewer's location, asks once, then retries 3 times, 3 s apart, counted from when the failed try ended. A try has failed when there is no answer, an error, or an answer without a train the list would show (a train that has left does not count). Each try is one request with the 4 s limit of ADR-0006, without the store's own second attempt. After that it tries once a minute, and the first answer with trains brings the live rows back. A retry skips the 60 s memory pause when Arrival Memory holds no train, or it would only read the empty answer again. When the remembered trains have all left, that is no failed try either: the list asks FGV, and only that answer decides. While the feed answers with trains, it asks about every 75 s (a check every 15 s, counted from the start of the last try, inside the 60 s memory pause). A board that joins a request already in flight (from the sweep or the prefetch of the Stations around an open board) inherits that request's two attempts. That is accepted.
2. **No quick retries** after a 429, a block or the refusal backoff: the list switches to the timetable at once, and the next try is a minute later. Being offline switches at once too.
3. **Only an open place retries.** Each card follows its own Station, so one can be down beside a live one. The sweep, the map and route planning keep their two attempts, so an outage does not multiply requests. The one change: the map's fetch for the Station that was just picked is one try, because the board's first try joins it.
4. **Timetable times replace older live times, at the first failed try.** Every row is then a Scheduled Departure of the next 2 hours, with a calendar sign (15 px on the board and on the cards of the Metro tab; none in the two-column "All" view, see ADR-0039 decision 8). When none leaves in that time, the list shows the next 5 of the Service Day, and when there is none left it says so ("End of service" once the timetable says that; on an All-night Service or a night with longer service, that the timetable does not have those trains). An old live time looks exact and is not: nobody knows whether that train is delayed, cancelled or gone. The timetable says plainly what should run. The two are never mixed, so one sign on a row and one line above the list are enough to read it.
5. **End of service stays.** An answer without trains is not a failed try once the timetable says that service is over (the rule of `useServiceEnded`, so never on an All-night Service or a night with longer service): the list says "End of service" without the line, and asks no sooner than a good one. When the last answer was empty, the line goes as soon as "End of service" shows, without waiting for the next try; after an error or no answer it may stay beside it. The open list reads the timetable when such an answer arrives and shows the loading dots until it has, so neither message flashes. The store knows no timetables. Before the first answer, rows from Arrival Memory or a page that was hidden stay, without a sign once older than 90 s.
6. **The outage is remembered** for each Station until an answer with trains, also one heard by the sweep; an answer without trains ends none. It holds whether the latest answer was empty, so a reopened board shows the same line and the timetable at once, and starts a new series of tries.
7. **One line, no box.** One line stands above "Due" and follows the latest answer: "Feed is down" (no answer, an error, a refusal) with a red crossed signal; "No live trains" (FGV answers without trains and service is running) with the same red signal (grey until #566, changed by the owner); "You're offline", with it too, when the device reports no connection. Without a connection nothing is sent and nothing is retried: the line and the timetable show at once, also over live rows. Once the connection is back, "You're offline" stays until the first try has answered. In the narrow column of a pin the line is smaller and stays on one line on a 360 px phone at the normal Font size.
8. **A new series** starts when the page comes back from being hidden and when the connection returns. A change of connection on a hidden page sends nothing. A list that already shows the timetable keeps it until a good answer.

The dotted yellow signal stays for buses, Renfe boards (trains without tracking) and route planning. A Metro list has no orange "No live trains right now" box and no timetable fill without live rows (#563); the fill below live rows stays. A good list whose last row leaves shows the loading dots until its next check, at most 15 s later, has asked FGV. Buses keep their banner.

## Alternatives

- **Keep counting down the last live times:** what happened before. The numbers grow wrong without showing it.
- **Retry inside the store for every caller:** one place, but the sweep asks about 20 Stations, so an outage would double its requests.

## Consequences

- One failed request replaces live rows with the timetable, until a retry 3 s later answers.
- During a disruption with no trams (Alfauir, 2027-01-01: power failure between Trinitat and Tossal del Rei), the list counts down timetable times of trams that do not run, and says "No live trains" because FGV answered. The red "Disruption" button is then the only hint. The owner chose one rule for all cases.
- A Station with no train due for a while, outside the end of service (early morning, just after the last departure while the 10 minute grace lasts), reads "No live trains".
- Timetable times ignore delays and cancellations.
