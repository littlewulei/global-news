import {
integer,
sqliteTable,
text,
uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const CONTINENTS = [
  "亚洲",
  "欧洲",
  "北美洲",
  "南美洲",
  "非洲",
  "大洋洲",
  "南极洲",
] as const;

export const CATEGORIES = [
  "热点新闻",
  "社会民生",
  "时政金融",
  "科技",
  "娱乐八卦",
] as const;

export const EDITIONS = ["morning", "afternoon"] as const;

export const reports = sqliteTable(
  "reports",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    date: text("date").notNull(),
    edition: text("edition", { enum: EDITIONS }).notNull().default("morning"),
    overview: text("overview").notNull().default(""),
    generatedAt: integer("generated_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [uniqueIndex("idx_reports_date_edition").on(t.date, t.edition)],
);

export const newsItems = sqliteTable("news_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  reportId: integer("report_id")
    .notNull()
    .references(() => reports.id),
  continent: text("continent", { enum: CONTINENTS }).notNull(),
  category: text("category", { enum: CATEGORIES }).notNull(),
  title: text("title").notNull(),
  summary: text("summary").notNull().default(""),
  sourceName: text("source_name"),
  sourceUrl: text("source_url"),
  isHeadline: integer("is_headline").notNull().default(0),
  rank: integer("rank").notNull().default(100),
});
