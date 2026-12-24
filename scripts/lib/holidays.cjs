// Public holidays observed in València city, 2026-12 to 2027-12 (YYYYMMDD). Sources: DOGV-C-2026-8641 (Decreto 42/2026, regional 2027),
// and the city's two local days (22 January, 5 April), reported but not yet seen in the DOGV; Easter 2027 is 28 March (computed).
// Bus and train timetables of a holiday are not the pattern of its weekday, so `weekdays` skips them (#329). Extend before 2028.
const HOLIDAYS = new Set([
  '20261208', '20261225',
  '20270101', '20270106', '20270122', '20270319', '20270326', '20270329', '20270405',
  '20270501', '20271009', '20271012', '20271101', '20271206', '20271208', '20271225',
]);

const nextKey = (k) => new Date(Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8) + 1)).toISOString().slice(0, 10).replace(/-/g, '');
const weekdayOfKey = (k) => new Date(Date.UTC(+k.slice(0, 4), +k.slice(4, 6) - 1, +k.slice(6, 8))).getUTCDay();
// 2 ordinary, 1 the eve of a holiday (late buses run Friday-style), 0 a holiday.
const rank = (k) => (HOLIDAYS.has(k) ? 0 : HOLIDAYS.has(nextKey(k)) ? 1 : 2);

/** { 0..6: services } of the last ordinary date of each weekday (0 = Sunday); else its last eve, else its last date (#329). */
const weekdaysOf = (dates) => {
  const best = {};
  for (const k of Object.keys(dates).sort()) {
    const d = weekdayOfKey(k);
    if (!(d in best) || rank(k) >= rank(best[d])) best[d] = k;
  }
  return Object.fromEntries(Object.entries(best).map(([d, k]) => [d, dates[k]]));
};

module.exports = { HOLIDAYS, weekdaysOf };
