// Actions for 全球新闻: daily global news reports by continent and category.
//
// Data flow: refreshDailyReport (scheduled every morning + manual button)
// runs a battery of ctx.tool.web_search queries, distills the real results
// with ctx.inference.complete into a structured Chinese report, and stores
// one report per Asia/Shanghai day. getReport / listReports only read what
// is stored — they never fabricate a report.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq } from "drizzle-orm";
import * as schema from "./schema";

const CONTINENT_ENUM = z.enum([
  "亚洲",
  "欧洲",
  "北美洲",
  "南美洲",
  "非洲",
  "大洋洲",
  "南极洲",
]);
const CATEGORY_ENUM = z.enum([
  "热点新闻",
  "社会民生",
  "时政金融",
  "科技",
  "娱乐八卦",
]);

type Continent = z.infer<typeof CONTINENT_ENUM>;
type Category = z.infer<typeof CATEGORY_ENUM>;

function shanghaiDateOf(d: Date): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function shanghaiToday(): string {
  return shanghaiDateOf(new Date());
}

const EDITION_ENUM = z.enum(["morning", "afternoon"]);
type Edition = z.infer<typeof EDITION_ENUM>;

/** Before 13:00 Asia/Shanghai counts as the morning edition's window. */
function shanghaiEditionNow(): Edition {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Shanghai",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(new Date()),
  );
  return hour < 13 ? "morning" : "afternoon";
}

const itemShape = z.object({
  id: z.number(),
  continent: CONTINENT_ENUM,
  category: CATEGORY_ENUM,
  title: z.string(),
  summary: z.string(),
  source_name: z.string().nullable(),
  source_url: z.string().nullable(),
  is_headline: z.boolean(),
  rank: z.number(),
});

const reportShape = z.object({
  date: z.string(),
  edition: EDITION_ENUM,
  overview: z.string(),
  generated_at: z.string(),
  items: z.array(itemShape),
});

// ---------------------------------------------------------------------------
// Search battery: each query carries a fallback continent/category used only
// when inference is unavailable; inference itself re-classifies from content.
// ---------------------------------------------------------------------------

const QUERIES: { q: string; continent: Continent; category: Category }[] = [
  { q: "今日全球热点新闻 头条", continent: "亚洲", category: "热点新闻" },
  { q: "亚洲 新闻 今日 热点", continent: "亚洲", category: "热点新闻" },
  { q: "亚洲 时政 新闻 今日", continent: "亚洲", category: "时政金融" },
  { q: "中国 社会民生 新闻 今日", continent: "亚洲", category: "社会民生" },
  { q: "欧洲 新闻 今日 热点", continent: "欧洲", category: "热点新闻" },
  { q: "欧洲 时政 金融 新闻 今日", continent: "欧洲", category: "时政金融" },
  { q: "美国 北美洲 新闻 今日 热点", continent: "北美洲", category: "热点新闻" },
  { q: "美国 时政 金融 市场 新闻 今日", continent: "北美洲", category: "时政金融" },
  { q: "南美洲 拉丁美洲 新闻 今日", continent: "南美洲", category: "热点新闻" },
  { q: "非洲 新闻 今日", continent: "非洲", category: "热点新闻" },
  { q: "澳大利亚 大洋洲 新闻 今日", continent: "大洋洲", category: "热点新闻" },
  { q: "全球 科技新闻 今日 AI", continent: "亚洲", category: "科技" },
  { q: "technology news today", continent: "北美洲", category: "科技" },
  { q: "全球 金融市场 股市 新闻 今日", continent: "北美洲", category: "时政金融" },
  { q: "娱乐新闻 今日 明星 影视", continent: "亚洲", category: "娱乐八卦" },
  { q: "entertainment celebrity news today", continent: "北美洲", category: "娱乐八卦" },
  { q: "南极洲 科考 研究 新闻", continent: "南极洲", category: "科技" },
  { q: "global top news today world", continent: "欧洲", category: "热点新闻" },
];

type RawItem = {
  title: string;
  url: string | null;
  source: string | null;
  snippet: string;
  hintContinent: Continent;
  hintCategory: Category;
};

function cleanText(s: string): string {
  return s
    .replace(/[#>*_`]+/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(
      /Last Updated:\s*(UNKNOWN|less than \d+ hours? ago|\d+\s*(?:days?|hours?|minutes?) ago)/gi,
      " ",
    )
    .replace(
      /Last Crawl:\s*(UNKNOWN|less than \d+ hours? ago|\d+\s*(?:days?|hours?|minutes?) ago)/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
}

async function collectRawItems(ctx: Ctx): Promise<RawItem[]> {
  const settled = await Promise.allSettled(
    QUERIES.map(async (spec) => {
      const res = await ctx.tool.web_search(spec.q);
      const results = res.content.results ?? [];
      return results.slice(0, 2).map(
        (r): RawItem => ({
          title: cleanText(r.title ?? ""),
          url: r.url ?? null,
          source: r.source ?? null,
          snippet: cleanText(r.snippet ?? "").slice(0, 450),
          hintContinent: spec.continent,
          hintCategory: spec.category,
        }),
      );
    }),
  );
  const seen = new Set<string>();
  const out: RawItem[] = [];
  for (const s of settled) {
    if (s.status !== "fulfilled") continue;
    for (const item of s.value) {
      if (!item.title) continue;
      const key = (item.url ?? item.title).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

const distilledItemSchema = z.object({
  continent: CONTINENT_ENUM,
  category: CATEGORY_ENUM,
  title: z.string().min(1),
  summary: z.string().min(1),
  source_name: z.string().nullable(),
  source_url: z.string().nullable(),
  is_headline: z.boolean(),
  rank: z.number().int().min(1).max(100),
});

const chunkSchema = z.object({
  items: z.array(distilledItemSchema).min(1),
});

type Distilled = {
  overview: string;
  items: z.infer<typeof distilledItemSchema>[];
};

function listingOf(raw: RawItem[]): string {
  return raw
    .map(
      (r, i) =>
        `${i + 1}. [${r.hintContinent}/${r.hintCategory}] 标题：${r.title}\n来源：${r.source ?? "未知"} | 链接：${r.url ?? "无"}\n摘要片段：${r.snippet}`,
    )
    .join("\n\n");
}

async function distillChunk(
  ctx: Ctx,
  date: string,
  edition: Edition,
  raw: RawItem[],
): Promise<z.infer<typeof distilledItemSchema>[]> {
  const prompt = [
    `今天是 ${date}（Asia/Shanghai），这是${edition === "morning" ? "上午版" : "下午版"}全球新闻日报的一部分素材。下面是从公开新闻搜索收集到的新闻素材（带来源与链接），请整理成中文新闻条目。${edition === "afternoon" ? "下午版应优先收录今天最新进展与上午之后的新动态。" : ""}`,
    "",
    "要求：",
    "1. 只能使用素材中真实出现的事实，不要编造素材里没有的人名、数字、引语或事件；素材是聚合页时，从片段里拆出其中具体的单条新闻，不要把聚合页本身当作一条新闻。",
    "2. 从素材中选出最多 10 条最有价值的新闻。每条归入恰好一个大洲（亚洲、欧洲、北美洲、南美洲、非洲、大洋洲、南极洲，按新闻发生地或主体所在地判断，不要照抄素材的提示标签）和恰好一个类型（热点新闻、社会民生、时政金融、科技、娱乐八卦）。",
    "3. 每条写一个准确的中文标题和 1–2 句中文摘要，摘要不要包含“Last Updated”“Last Crawl”等抓取元信息；source_name 与 source_url 必须原样复制对应素材条目的来源与链接，没有链接时 source_url 为 null。",
    "4. 本批中最重要的 1–2 条标记 is_headline=true，其余为 false；rank 表示本批内的重要程度排序，1 最重要，不要重复。",
    "",
    "素材：",
    listingOf(raw),
  ].join("\n");

  const res = await ctx.inference.complete(prompt, {
    schema: chunkSchema,
    timeout_secs: 180,
  });
  return res.items;
}

async function distill(
  ctx: Ctx,
  date: string,
  edition: Edition,
  raw: RawItem[],
): Promise<Distilled> {
  // Chunked distillation: one inference call per ~10 raw items keeps each
  // structured response small enough to validate reliably.
  const chunks: RawItem[][] = [];
  for (let i = 0; i < raw.length && chunks.length < 4; i += 10) {
    chunks.push(raw.slice(i, i + 10));
  }
  const settled = await Promise.allSettled(
    chunks.map((c) => distillChunk(ctx, date, edition, c)),
  );
  const items: z.infer<typeof distilledItemSchema>[] = [];
  for (const s of settled) {
    if (s.status === "fulfilled") items.push(...s.value);
  }
  if (items.length === 0) {
    throw new Error("all distillation chunks failed");
  }

  // Headlines first, then by the rank each chunk assigned.
  items.sort((a, b) => {
    if (a.is_headline !== b.is_headline) return a.is_headline ? -1 : 1;
    return a.rank - b.rank;
  });

  // Cross-chunk same-event dedupe: different chunks can each surface the
  // same event from a different source/angle. One small inference pass over
  // just the titles picks which indices to drop; on any failure we keep all.
  let deduped = items;
  try {
    const titleList = items
      .map((it, i) => `${i}. ${it.title}`)
      .join("\n");
    const res = await ctx.inference.complete(
      `下面是一份新闻日报的条目标题（带序号）。请找出报道同一事件的重复条目（同一事件的不同来源或不同角度也算重复，例如同一场听证会的现场报道与市场反应报道）。对每组重复，只保留信息最完整的一条，其余序号放入 drop 列表。没有重复时 drop 为空。不要把仅仅话题相关但事件不同的条目判为重复。\n\n${titleList}`,
      {
        schema: z.object({ drop: z.array(z.number().int().min(0)) }),
        timeout_secs: 120,
      },
    );
    const dropSet = new Set(res.drop);
    if (dropSet.size > 0 && dropSet.size < items.length) {
      deduped = items.filter((_, i) => !dropSet.has(i));
    }
  } catch {
    deduped = items;
  }

  let headlineCount = 0;
  const ranked = deduped.map((it, i) => {
    const isHeadline = it.is_headline && headlineCount < 6;
    if (isHeadline) headlineCount += 1;
    return { ...it, is_headline: isHeadline, rank: i + 1 };
  });
  // If dedupe removed headlines, promote the next items so the headline
  // block is not left nearly empty.
  if (headlineCount < 3) {
    for (const it of ranked) {
      if (headlineCount >= 4) break;
      if (!it.is_headline) {
        it.is_headline = true;
        headlineCount += 1;
      }
    }
  }

  let overview: string | null = null;
  try {
    const topTitles = ranked
      .slice(0, 10)
      .map((it) => `- ${it.title}`)
      .join("\n");
    overview = await ctx.inference.complete(
      `今天是 ${date}（Asia/Shanghai），这是全球新闻日报${edition === "morning" ? "上午版" : "下午版"}。下面是本版最重要的新闻标题，请写一段 120–200 字的中文今日全球概览，概括今天世界的主线与看点，不要逐条罗列，不要编造标题之外的具体数字或引语。\n\n${topTitles}`,
      { schema: z.string(), timeout_secs: 120 },
    );
  } catch {
    overview = null;
  }
  if (!overview || overview.trim().length < 20) {
    const topTitles = ranked
      .slice(0, 3)
      .map((i) => i.title.replace(/[。！？.!?]+$/, ""))
      .join("；");
    overview = `今日要闻速览：${topTitles}。更多新闻已按七大洲与五大类型整理如下。`;
  }
  return { overview, items: ranked };
}

function fallbackDistill(raw: RawItem[]): Distilled {
  const items = raw.slice(0, 32).map((r, i) => ({
    continent: r.hintContinent,
    category: r.hintCategory,
    title: r.title.slice(0, 120),
    summary: r.snippet.slice(0, 200),
    source_name: r.source,
    source_url: r.url,
    is_headline: i < 5,
    rank: i + 1,
  }));
  const topTitles = items
    .slice(0, 3)
    .map((i) => i.title.replace(/[。！？.!?]+$/, ""))
    .join("；");
  return {
    overview: `今日要闻速览：${topTitles}。更多新闻已按七大洲与热点、社会民生、时政金融、科技、娱乐八卦五大类型整理如下，详情见各条摘要与来源。`,
    items,
  };
}

async function loadReportByDate(
  ctx: Ctx,
  date: string,
  edition: Edition,
) {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.reports)
    .where(
      and(
        eq(schema.reports.date, date),
        eq(schema.reports.edition, edition),
      ),
    )
    .limit(1);
  const report = rows[0];
  if (!report) return null;
  const items = await db
    .select()
    .from(schema.newsItems)
    .where(eq(schema.newsItems.reportId, report.id))
    .orderBy(asc(schema.newsItems.rank));
  return { report, items };
}

function toReportPayload(
  stored: NonNullable<Awaited<ReturnType<typeof loadReportByDate>>>,
): z.infer<typeof reportShape> {
  return {
    date: stored.report.date,
    edition: stored.report.edition,
    overview: stored.report.overview,
    generated_at: stored.report.generatedAt.toISOString(),
    items: stored.items.map((it) => ({
      id: it.id,
      continent: it.continent,
      category: it.category,
      title: it.title,
      summary: it.summary,
      source_name: it.sourceName ?? null,
      source_url: it.sourceUrl ?? null,
      is_headline: it.isHeadline === 1,
      rank: it.rank,
    })),
  };
}

export const Actions = {
  listReports: defineAction({
    description:
      "Lists all stored news reports (two editions per day: morning and afternoon), newest first, with item counts.",
    request: z.object({}),
    response: z.object({
      reports: z.array(
        z.object({
          date: z.string(),
          edition: EDITION_ENUM,
          overview: z.string(),
          generated_at: z.string(),
          item_count: z.number(),
        }),
      ),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.reports)
        .orderBy(desc(schema.reports.date), desc(schema.reports.generatedAt));
      const out = [];
      for (const r of rows) {
        const items = await db
          .select({ id: schema.newsItems.id })
          .from(schema.newsItems)
          .where(eq(schema.newsItems.reportId, r.id));
        out.push({
          date: r.date,
          edition: r.edition,
          overview: r.overview,
          generated_at: r.generatedAt.toISOString(),
          item_count: items.length,
        });
      }
      return { reports: out };
    },
  }),

  getReport: defineAction({
    description:
      "Returns the stored news report for a date (YYYY-MM-DD, Asia/Shanghai) and edition (morning/afternoon). With only a date it prefers that day's afternoon edition, then morning; with neither it returns the most recently generated report. Null report means none has been generated yet.",
    request: z.object({
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      edition: EDITION_ENUM.optional(),
    }),
    response: z.object({
      report: reportShape.nullable(),
      today: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.date && args.edition) {
        const stored = await loadReportByDate(ctx, args.date, args.edition);
        return {
          report: stored ? toReportPayload(stored) : null,
          today: shanghaiToday(),
        };
      }
      if (args.date) {
        for (const ed of ["afternoon", "morning"] as Edition[]) {
          const stored = await loadReportByDate(ctx, args.date, ed);
          if (stored) {
            return { report: toReportPayload(stored), today: shanghaiToday() };
          }
        }
        return { report: null, today: shanghaiToday() };
      }
      const latest = await db
        .select()
        .from(schema.reports)
        .orderBy(desc(schema.reports.generatedAt))
        .limit(1);
      const row = latest[0];
      if (!row) return { report: null, today: shanghaiToday() };
      const stored = await loadReportByDate(ctx, row.date, row.edition);
      return {
        report: stored ? toReportPayload(stored) : null,
        today: shanghaiToday(),
      };
    },
  }),

  refreshDailyReport: defineAction({
    description:
      "Generates (or regenerates) one edition of the global news report by searching the live web and distilling the results. Date defaults to today in Asia/Shanghai; edition (morning/afternoon) defaults to the current Asia/Shanghai edition window. Run twice daily by schedule (morning and afternoon) and from the manual update button.",
    request: z.object({
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      edition: EDITION_ENUM.optional(),
    }),
    response: z.object({
      ok: z.literal(true),
      date: z.string(),
      edition: EDITION_ENUM,
      item_count: z.number(),
      generated_at: z.string(),
    }),
    async handler(ctx, args): Promise<{
      ok: true;
      date: string;
      edition: Edition;
      item_count: number;
      generated_at: string;
    }> {
      const date = args.date ?? shanghaiToday();
      const edition: Edition = args.edition ?? shanghaiEditionNow();
      const raw = await collectRawItems(ctx);
      if (raw.length === 0) {
        throw new Error("新闻搜索暂时没有返回结果，请稍后再试。");
      }
      let distilled: Distilled;
      try {
        distilled = await distill(ctx, date, edition, raw);
      } catch {
        try {
          // Retry once with a smaller material set; the full battery can
          // exceed what one structured inference call reliably returns.
          distilled = await distill(ctx, date, edition, raw.slice(0, 22));
        } catch {
          distilled = fallbackDistill(raw);
        }
      }
      if (distilled.items.length === 0) {
        distilled = fallbackDistill(raw);
      }

      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.reports)
        .where(
          and(
            eq(schema.reports.date, date),
            eq(schema.reports.edition, edition),
          ),
        )
        .limit(1);
      const now = new Date();
      let reportId: number;
      if (existing[0]) {
        reportId = existing[0].id;
        await db
          .update(schema.reports)
          .set({ overview: distilled.overview, generatedAt: now })
          .where(eq(schema.reports.id, reportId));
        await db
          .delete(schema.newsItems)
          .where(eq(schema.newsItems.reportId, reportId));
      } else {
        const inserted = await db
          .insert(schema.reports)
          .values({
            date,
            edition,
            overview: distilled.overview,
            generatedAt: now,
          })
          .returning({ id: schema.reports.id });
        const row = inserted[0];
        if (!row) throw new Error("保存新闻报告失败。");
        reportId = row.id;
      }

      // Deduplicate by title and keep source URLs only when they came from
      // the collected search results verbatim.
      const validUrls = new Set(
        raw.map((r) => r.url).filter((u): u is string => !!u),
      );
      const seenTitles = new Set<string>();
      const values = [];
      for (const it of distilled.items) {
        const key = it.title.trim().toLowerCase();
        if (!key || seenTitles.has(key)) continue;
        seenTitles.add(key);
        values.push({
          reportId,
          continent: it.continent,
          category: it.category,
          title: it.title.trim().slice(0, 200),
          summary: it.summary.trim().slice(0, 600),
          sourceName: it.source_name?.trim() ? it.source_name.trim() : null,
          sourceUrl:
            it.source_url && validUrls.has(it.source_url)
              ? it.source_url
              : null,
          isHeadline: it.is_headline ? 1 : 0,
          rank: it.rank,
        });
      }
      if (values.length > 0) {
        await db.insert(schema.newsItems).values(values);
      }

      ctx.invalidateQueries();
      return {
        ok: true as const,
        date,
        edition,
        item_count: values.length,
        generated_at: now.toISOString(),
      };
    },
  }),
} satisfies ActionsModule;
