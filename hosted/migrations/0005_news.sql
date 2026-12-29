-- The scheduler owns the single shared edition. Readers get only its snapshot.
CREATE TABLE news_cache (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  day TEXT NOT NULL,
  snapshot TEXT,
  validators TEXT,
  audit TEXT
);
