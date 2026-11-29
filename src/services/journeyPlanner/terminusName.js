// Matching of terminus names between the timetable and the live feeds.

const plainName = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
/** The timetable and live spell a terminus alike up to accents and punctuation, or one contains the other ("Torrent" / "Torrent Av."). */
export const sameTerminus = (a, b) => {
  const x = plainName(a);
  const y = plainName(b);
  return Boolean(x && y && (x === y || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x)))));
};
