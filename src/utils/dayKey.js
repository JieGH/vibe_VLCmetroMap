// Service Day keys (YYYYMMDD). Plain JS with no imports so build scripts can load it too.
const pad = (n) => String(n).padStart(2, '0');
export const keyOf = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
export const dateOfKey = (key) => new Date(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, Number(key.slice(6, 8)));
/** Services running on a Service Day in a bundled calendar: its own date in the build week, else its weekday's list. */
export const servicesOnDay = (calendar, key) => calendar?.dates?.[key] ?? calendar?.weekdays?.[dateOfKey(key).getDay()] ?? [];
