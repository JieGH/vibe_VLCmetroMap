# 39. Buses and trains follow the metro when their feed is down

Date: 2027-01-02

## Status

Accepted. Extends ADR-0038 to EMT, MetroBus and the Renfe boards, and replaces its sentences that buses keep their banner and that the dotted yellow signal stays for buses and Renfe boards.

## Context

After ADR-0038 a bus board still showed the orange box and went on counting down its last live minutes. A Renfe board, which always starts from the timetable, only turned its signals yellow and did not say why. The owner asked for the metro's behaviour on all of them.

## Decisions

1. **Same series, same words.** ADR-0038 decisions 1, 2, 4, 5, 6, 7 and 8 hold for an open bus stop board and for the bus cards at a pin: timetable times from the first failed try, 3 retries 3 s apart, then one try a minute, no quick retries after a refusal or a 429. A working bus board keeps its 20 s refresh. An answer without buses says "No live buses", with the same red signal as every line (owner, 2027-01-02).
2. **Each network on its own.** A Shared Stop has two feeds. Only the network without live times changes to timetable times with the calendar sign; the other keeps its live rows in the same list, in time order. The line then names the network ("EMT: feed is down"). This is an exception to "never mixed" in ADR-0038: inside one network the two are still never mixed, and each row carries its sign (not in "All", decision 8).
3. **Bus cards at a pin** retry only for the stops that already load (the nearest four, more after scrolling), inside the request budget of ADR-0013. A card whose last live bus has left asks its operator again, as a metro list does (ADR-0038); it has no refresh while live rows show.
4. **Renfe keeps its layout.** The scheduled clock time, platform and countdown stay. While no source that the list uses answers, rows carry the calendar sign instead of the yellow signal (not in "All", decision 8), no delay is shown, and the line says "Feed is down" or "You're offline". There is no "No live trains": Renfe reports only trains that run or are about to leave, so it would show on a normal day.
5. **Nord and Sorolla.** While Adif's rows show there is no line. When only Adif fails, the note about Iryo and Ouigo stays and the Cercanías rows may be live. Without a connection the bundled rows, the note and "You're offline" show at once.
6. The dotted yellow signal stays for a single train without tracking while the feed works, and for route planning.
7. **A diverted EMT line** (owner, 2027-01-02, #569). EMT answers such a line with the error "LÍNIA DESVIADA" and no time. Its Scheduled Departures of the next 2 hours stand among the other rows with a red question mark in a circle in place of the calendar sign, in the quiet text colour, and not in the timetable list below too. No word on the row: "Diversion" stands once above "Due", with the same sign. It shares that line with "No live buses", and takes the line above where both do not fit. This holds beside live rows, and after an answer with only diverted lines. It comes from the last good answer alone, not from the service notices: a failed try or no connection shows the calendar sign. A line that has a live bus in the same answer is not marked. MetroBus reports no diversions.
8. **No live or timetable sign in the two-column "All" view** (owner, 2027-01-02, #578). The two columns leave too little width for the destination, so its Metro, EMT, MetroBus and Renfe rows have no signal and no calendar. The tab of each network shows them; the Connecting Trains cards have only the calendar there, as before. The line above "Due" stays, because it takes no width from a destination, and so does the sign of a diverted line, because that bus may not stop here.

## Alternatives

- **The whole list of a Shared Stop changes to the timetable:** one sign for all rows, but it hides good live times because of the other operator.
- **"No live trains" on Renfe boards:** the same words everywhere, but a false alarm on quiet lines.

## Consequences

- During an outage an open board sends at most 4 requests in the first 10 s for each network, then one a minute, which is fewer than the 20 s refresh before.
