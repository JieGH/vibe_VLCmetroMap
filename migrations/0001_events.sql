-- The Usage Log (ADR-0029): one row per event the app sends. No IP address, email, user agent or exact position.
CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,       -- UTC, ISO 8601
  day TEXT NOT NULL,      -- Europe/Madrid date, YYYY-MM-DD
  session TEXT,
  type TEXT NOT NULL,
  name TEXT,
  platform TEXT,
  lang TEXT,
  country TEXT,
  city TEXT,
  version TEXT,
  detail TEXT             -- small JSON
);
CREATE INDEX events_day ON events (day);
