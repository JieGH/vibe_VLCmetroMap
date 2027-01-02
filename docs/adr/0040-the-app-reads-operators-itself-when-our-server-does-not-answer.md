# 40. The app reads operators itself when our server does not answer

Date: 2027-01-02

## Status

Accepted (owner, 2027-01-02). Built for all the reads of decision 4 (#572 to #575), released in 1.53.0. Metrovalencia's notices added on 2027-01-02 (#579, #580; decisions 4 and 5). EMT's notices added on 2027-01-02 (#582; decisions 4, 5 and 6). Changes [ADR-0026](0026-operator-notices-and-network-status.md) decision 11 and [ADR-0027](0027-flight-board-for-valencia-airport.md) decision 13 for this one case.

## Context

On 2027-01-02 xarxa.net could not be reached from a Spanish network because its shared addresses were blocked there. The Android app kept its metro, Renfe and bus arrivals, which it reads from the operators itself, but lost the flights and all Operator Notices, which come through our server. The website cannot do the same: most operators do not let a browser read their data (no CORS).

## Decisions

1. **Our server stays the normal route.** It reads once for everyone, filters, and can be corrected without an app update. A Direct Read happens only when it does not answer.
2. **"Does not answer"** is no connection, a certificate error, a timeout, a 5xx or an answer that is not ours. A valid answer that says No data or off is an answer: the app does not go around it, so an operator's refusal is not worked around.
3. **Our server is asked first at every ordinary check**, and its first good answer replaces everything read directly. There is no faster retry.
4. **Direct Reads, native apps only:** the airport's Timetable, the Metrovalencia, EMT, MetroBus and Renfe notices, and the notices of Aena's airport page. Metrovalencia's three sources (FGV's incident feed, the home page list and the lift notices page) are shown together once all have answered or failed. A source that fails is replaced by its last Direct Read while that is under 60 minutes old and not from before our server's last answer; without one the answer is partial. When all three fail, the saved notices stay. When our server answers and fails again while a lift page read before that answer is still kept, its answer stays on screen until the lift page is read again, at the first check after 10 minutes: a new incident then shows later, but the full list is not replaced by a partial one. EMT's notices are read only while the EMT tab of the Service Status sheet is on screen, never at the start, for a board or for a line badge: one page in the app's language (Valencian for Valencian, Spanish otherwise; about 1.9 MB on 2027-01-02, with about 20 s to arrive), at most every 10 minutes, and not while the notices on hand are under 10 minutes old.
5. **Not read directly:** the Flight Board (30 s reads and the lag guard need shared history). EMT's light data address is not used either: it does not say which notices are active.
6. **The last good notices are saved on the device**, for all networks, and shown with their own time under the same 60-minute rule as today, also after the app was closed. This is how EMT notices survive a short failure while the EMT tab is not opened.
7. **The off switch of the Flight Board still counts:** the app remembers the last value it heard, also after a restart, and while it is off it reads nothing from Aena. A switch turned while our server cannot be reached is heard only when it answers again.
8. **No more requests than our server would make:** at most one read per source in the interval the server uses, only while the app is visible and the data is on screen or due. The interval is counted while the app runs. A read that got no whole answer may be tried again after a minute; a page cut short is no answer, and where a source has three addresses (the airport's pages, Metrovalencia's languages) one whole answer is enough to count the interval. The Timetable is asked once per direction while the board is open.
9. **The airport without its flight count is a partial answer**, so an empty list never reads as Normal. It replaces an older saved answer of the airport, so a saved count of cancelled flights is then lost.
10. **Switch:** on by default, `?directRead=0` turns it off on the device.

## Alternatives

- **Always direct:** fewer requests to us, but every phone asks each operator, an operator's redesign needs an app update, and the off switch is lost.
- **A second address of our own:** simpler, but it is on shared addresses too. It can still be added later.

## Consequences

- An operator sees the phone's IP address in this case, so the privacy texts must say so.
- The readers run in two places. They stay one code, used by the server and the app. In the app they send a desktop User-Agent, as on the server, because Aena and Renfe may answer a phone's own differently.
- A reader that breaks is mended on the server at once and in the app with its next update.
