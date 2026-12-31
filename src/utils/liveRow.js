// A row is live when it came from the live feed and was heard recently.
// 90 s, not the 60 s freshness: Metro is refetched 60 to 75 s after its last answer, which would flicker yellow each minute.
export const ROW_LIVE_MS = 90000;

// Heard time: a bus row's seenAt, a Metro row's fetchedAt. Rows handed in without one (tests, props) use isLive alone.
export const isRowLive = (row, now) => {
  const heardAt = row.seenAt ?? row.fetchedAt;
  return Boolean(row.isLive) && (heardAt == null || now - heardAt < ROW_LIVE_MS);
};
