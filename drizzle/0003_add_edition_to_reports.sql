CREATE TABLE reports_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  edition TEXT NOT NULL DEFAULT 'morning',
  overview TEXT NOT NULL DEFAULT '',
  generated_at INTEGER NOT NULL,
  UNIQUE(date, edition)
);
--> statement-breakpoint
INSERT INTO reports_new (id, date, edition, overview, generated_at)
  SELECT id, date, 'morning', overview, generated_at FROM reports;
--> statement-breakpoint
DROP TABLE reports;
--> statement-breakpoint
ALTER TABLE reports_new RENAME TO reports;
