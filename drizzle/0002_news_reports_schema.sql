DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL UNIQUE,
  overview TEXT NOT NULL DEFAULT '',
  generated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE news_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  report_id INTEGER NOT NULL REFERENCES reports(id),
  continent TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  source_name TEXT,
  source_url TEXT,
  is_headline INTEGER NOT NULL DEFAULT 0,
  rank INTEGER NOT NULL DEFAULT 100
);
--> statement-breakpoint
CREATE INDEX idx_news_items_report ON news_items(report_id);
