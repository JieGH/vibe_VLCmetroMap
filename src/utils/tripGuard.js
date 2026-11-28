// While a trip is active nothing may replace its sheet by accident.
// Map taps are ignored; deliberate UI picks (search results) ask first via `ask`.
// Outside a trip the action runs untouched.
export function guardTrip({ onTrip, source, action, ask }) {
  if (!onTrip) return action();
  if (source === 'ui') ask(action);
  return undefined;
}
