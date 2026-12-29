-- At most one row per publisher. Claim and last successful titles share one atomic row.
CREATE TABLE news_daily (
  id TEXT PRIMARY KEY CHECK(id IN ('techxplore','govuk','mit')),
  day TEXT NOT NULL,
  checked INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending','ok','empty','failed')),
  success INTEGER,
  items TEXT NOT NULL DEFAULT '[]' CHECK(length(items)<=4096)
);
