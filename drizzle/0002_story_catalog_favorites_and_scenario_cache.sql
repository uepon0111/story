DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE stories (
  region TEXT NOT NULL,
  kind TEXT NOT NULL,
  story_key TEXT NOT NULL,
  title TEXT NOT NULL,
  unit TEXT,
  unit_seq INTEGER,
  chapter_no INTEGER,
  assetbundle_name TEXT NOT NULL,
  outline TEXT,
  start_at INTEGER,
  closed_at INTEGER,
  episodes_json TEXT NOT NULL,
  PRIMARY KEY (region, kind, story_key)
);
--> statement-breakpoint
CREATE TABLE scenario_cache (
  cache_key TEXT PRIMARY KEY,
  lines_json TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE favorites (
  fav_key TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE catalog_meta (
  region TEXT PRIMARY KEY,
  refreshed_at INTEGER NOT NULL,
  story_count INTEGER NOT NULL DEFAULT 0
);
