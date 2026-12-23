// Which Flights have left the Flight Board (ADR-0027 decision 9). The server applies it on every read and the app applies it
// between polls, so a flight does not wait for the next answer to go.
const MIN = 60_000;

// shortcut: Aena has no departure or bags time, so a departed flight's expected time stands for when it left and an arrival's
// expected time for its bags; upgrade if a real moment is ever recorded.
const leavesAt = (f) => {
  if (f.status === 'cancelled') return f.scheduled + 120 * MIN;
  if (f.status === 'departed') return f.expected + 15 * MIN;
  if (f.status === 'bags' || f.status === 'finished') return f.expected + 30 * MIN;
  return Infinity;
};

export const onBoard = (flights, now) => flights.filter((f) => now < leavesAt(f));
