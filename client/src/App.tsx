import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";

type Report = NonNullable<ApiResponse<typeof api, "getReport">["report"]>;
type NewsItem = Report["items"][number];

const CONTINENTS = [
  "亚洲",
  "欧洲",
  "北美洲",
  "南美洲",
  "非洲",
  "大洋洲",
  "南极洲",
] as const;

const CATEGORIES = [
  "热点新闻",
  "社会民生",
  "时政金融",
  "科技",
  "娱乐八卦",
] as const;

function weekdayOf(date: string): string {
  const d = new Date(`${date}T00:00:00+08:00`);
  return new Intl.DateTimeFormat("zh-CN", {
    weekday: "long",
    timeZone: "Asia/Shanghai",
  }).format(d);
}

function formatDateLabel(date: string): string {
  const [y = "", m = "", d = ""] = date.split("-");
  return `${y}年${Number(m)}月${Number(d)}日`;
}

function formatGeneratedAt(iso: string): string {
  // generated_at is a creation instant; the report's day/edition are
  // Asia/Shanghai based, so render the generation time in that zone too.
  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Shanghai",
  }).format(new Date(iso));
}

function ItemRow({ item, showContinent }: { item: NewsItem; showContinent: boolean }) {
  const title = <span className="font-display">{item.title}</span>;
  return (
    <article className="border-b border-[var(--border)] py-4 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className="font-semibold text-[var(--accent)]">{item.category}</span>
        {showContinent && (
          <span className="text-[var(--dim)]">{item.continent}</span>
        )}
        {item.is_headline && (
          <span className="bg-[var(--accent)] px-1.5 py-0.5 font-semibold text-white">
            头条
          </span>
        )}
      </div>
      <h3 className="mt-1.5 text-[17px] font-bold leading-snug text-[var(--text)]">
        {item.source_url ? (
          <a
            href={item.source_url}
            target="_blank"
            rel="noreferrer"
            className="underline-offset-4 hover:underline"
          >
            {title}
          </a>
        ) : (
          title
        )}
      </h3>
      {item.summary && (
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">
          {item.summary}
        </p>
      )}
      <div className="mt-2 flex items-center gap-3 text-xs text-[var(--dim)]">
        {item.source_name && <span>来源：{item.source_name}</span>}
        {item.source_url && (
          <a
            href={item.source_url}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-[var(--accent)] underline-offset-2 hover:underline"
            aria-label={`阅读原文：${item.title}`}
          >
            阅读原文 →
          </a>
        )}
      </div>
    </article>
  );
}

function Chip({
  active,
  onClick,
  children,
  label,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
  label?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label ?? children}
      aria-pressed={active}
      onClick={onClick}
      className={`shrink-0 rounded-full border px-3.5 text-sm transition-colors ${
        active
          ? "border-[var(--text)] bg-[var(--text)] font-semibold text-[var(--bg)]"
          : "border-[var(--border)] bg-transparent text-[var(--dim)]"
      }`}
    >
      {children}
    </button>
  );
}

type Edition = "morning" | "afternoon";
const EDITION_LABEL: Record<Edition, string> = {
  morning: "上午版",
  afternoon: "下午版",
};

export function App() {
  const queryClient = useQueryClient();
  const [selectedDate, setSelectedDate] = useState<string | undefined>(undefined);
  const [selectedEdition, setSelectedEdition] = useState<Edition | undefined>(
    undefined,
  );
  const [continent, setContinent] = useState<string>("全部");
  const [category, setCategory] = useState<string>("全部");
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ["reports"],
    queryFn: () => api.listReports({}),
  });

  const reportQuery = useQuery({
    queryKey: ["report", selectedDate ?? "latest", selectedEdition ?? "any"],
    queryFn: () =>
      api.getReport({
        ...(selectedDate ? { date: selectedDate } : {}),
        ...(selectedDate && selectedEdition
          ? { edition: selectedEdition }
          : {}),
      }),
  });

  const refresh = useMutation({
    mutationFn: async () => await api.refreshDailyReport({}),
    onSuccess: (res) => {
      setRefreshError(null);
      setSelectedDate(res.date);
      setSelectedEdition(res.edition);
      setContinent("全部");
      setCategory("全部");
      queryClient.invalidateQueries({ queryKey: ["reports"] });
      queryClient.invalidateQueries({ queryKey: ["report"] });
    },
    onError: (err) => {
      setRefreshError(
        err instanceof Error ? err.message : "更新失败，请稍后再试。",
      );
    },
  });

  const report = reportQuery.data?.report ?? null;
  const today = reportQuery.data?.today ?? "";
  const dates = listQuery.data?.reports ?? [];

  const headlines = useMemo(
    () => (report ? report.items.filter((i) => i.is_headline) : []),
    [report],
  );

  const filtered = useMemo(() => {
    if (!report) return [];
    return report.items.filter(
      (i) =>
        (continent === "全部" || i.continent === continent) &&
        (category === "全部" || i.category === category),
    );
  }, [report, continent, category]);

  const grouped = useMemo(() => {
    if (continent !== "全部") return null;
    return CONTINENTS.map((c) => ({
      continent: c,
      items: filtered.filter((i) => i.continent === c),
    }));
  }, [filtered, continent]);

  const isToday = report != null && report.date === today;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-10 sm:px-6">
        {/* Masthead rule */}
        <div className="border-b-4 border-double border-[var(--text)] pb-3 pt-5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              {report ? (
                <>
                  <p className="font-display text-2xl font-black leading-tight sm:text-3xl">
                    {formatDateLabel(report.date)}
                  </p>
                  <p className="mt-0.5 text-sm text-[var(--dim)]">
                    {weekdayOf(report.date)} · 全球新闻日报 ·{" "}
                    <span className="font-semibold text-[var(--accent)]">
                      {EDITION_LABEL[report.edition]}
                    </span>
                    {isToday ? " · 今日" : ""}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-display text-2xl font-black leading-tight sm:text-3xl">
                    全球新闻日报
                  </p>
                  <p className="mt-0.5 text-sm text-[var(--dim)]">
                    按七大洲与五大类型整理，每天上午、下午各更新一版
                  </p>
                </>
              )}
            </div>
            <button
              type="button"
              aria-label="更新当前时段报告"
              onClick={() => refresh.mutate()}
              disabled={refresh.isPending}
              className="rounded-full bg-[var(--accent)] px-4 text-sm font-semibold text-white disabled:opacity-60"
            >
              {refresh.isPending ? "正在搜集新闻…" : "更新当前时段"}
            </button>
          </div>
          {report && (
            <p className="mt-2 text-xs text-[var(--dim)]">
              本期共 {report.items.length} 条 · 生成于{" "}
              {formatGeneratedAt(report.generated_at)}
            </p>
          )}
          {refreshError && (
            <p role="alert" className="mt-2 text-sm text-[var(--accent)]">
              {refreshError}
            </p>
          )}
          {refresh.isPending && (
            <p className="mt-2 text-sm text-[var(--dim)]">
              正在搜索全球新闻并整理成稿，通常需要一两分钟…
            </p>
          )}
        </div>

        {/* Date / edition history */}
        {dates.length > 1 && (
          <nav aria-label="历史报告" className="mt-4">
            <div className="flex gap-2 overflow-x-auto pb-1">
              {dates.map((r) => {
                const active =
                  (report?.date ?? "") === r.date &&
                  (report?.edition ?? "") === r.edition;
                return (
                  <button
                    key={`${r.date}-${r.edition}`}
                    type="button"
                    aria-label={`查看 ${r.date} ${EDITION_LABEL[r.edition]}报告`}
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedDate(r.date);
                      setSelectedEdition(r.edition);
                      setContinent("全部");
                      setCategory("全部");
                    }}
                    className={`shrink-0 rounded-full border px-3 text-sm ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]"
                        : "border-[var(--border)] text-[var(--dim)]"
                    }`}
                  >
                    {r.date.slice(5).replace("-", "/")}{" "}
                    {r.edition === "morning" ? "上午" : "下午"}
                    {r.date === today ? " · 今日" : ""}
                  </button>
                );
              })}
            </div>
          </nav>
        )}

        {reportQuery.isPending && (
          <p className="py-16 text-center text-sm text-[var(--dim)]">
            正在加载新闻报告…
          </p>
        )}

        {reportQuery.isError && (
          <div className="py-16 text-center">
            <p className="text-sm text-[var(--dim)]">报告加载失败。</p>
            <button
              type="button"
              aria-label="重试加载"
              onClick={() => reportQuery.refetch()}
              className="mt-3 rounded-full border border-[var(--border)] px-4 text-sm"
            >
              重试
            </button>
          </div>
        )}

        {!reportQuery.isPending && !reportQuery.isError && !report && (
          <div className="py-16 text-center">
            <p className="font-display text-xl font-bold">这一版报告还没生成</p>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-[var(--dim)]">
              每天上午 8:00 和下午 16:00 会各自动搜集全球新闻生成一版报告。你也可以现在就生成当前时段的一版。
            </p>
            <button
              type="button"
              aria-label="生成今日报告"
              onClick={() => refresh.mutate()}
              disabled={refresh.isPending}
              className="mt-5 rounded-full bg-[var(--accent)] px-5 font-semibold text-white disabled:opacity-60"
            >
              {refresh.isPending ? "正在搜集新闻…" : "生成今日报告"}
            </button>
          </div>
        )}

        {report && (
          <>
            {/* Overview */}
            {report.overview && (
              <section aria-label="今日概览" className="mt-5">
                <h2 className="text-xs font-bold tracking-[0.2em] text-[var(--accent)]">
                  今日概览
                </h2>
                <p className="font-display mt-2 text-[17px] font-medium leading-relaxed">
                  {report.overview}
                </p>
              </section>
            )}

            {/* Headlines */}
            {headlines.length > 0 && (
              <section
                aria-label="今日头条"
                className="mt-6 border-y-2 border-[var(--text)] py-4"
              >
                <h2 className="text-xs font-bold tracking-[0.2em] text-[var(--accent)]">
                  今日头条
                </h2>
                <ol className="mt-2">
                  {headlines.map((h, idx) => (
                    <li
                      key={h.id}
                      className="flex gap-3 border-b border-[var(--border)] py-3 last:border-b-0"
                    >
                      <span className="font-display text-2xl font-black leading-none text-[var(--accent)]">
                        {idx + 1}
                      </span>
                      <div>
                        {h.source_url ? (
                          <a
                            href={h.source_url}
                            target="_blank"
                            rel="noreferrer"
                            className="font-display text-lg font-bold leading-snug underline-offset-4 hover:underline"
                          >
                            {h.title}
                          </a>
                        ) : (
                          <span className="font-display text-lg font-bold leading-snug">
                            {h.title}
                          </span>
                        )}
                        <p className="mt-0.5 text-xs text-[var(--dim)]">
                          {h.continent} · {h.category}
                          {h.source_name ? ` · ${h.source_name}` : ""}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {/* Filters */}
            <section aria-label="筛选" className="mt-6 space-y-2.5">
              <div className="flex flex-wrap gap-2" role="group" aria-label="按大洲筛选">
                <Chip active={continent === "全部"} onClick={() => setContinent("全部")} label="全部大洲">
                  全部大洲
                </Chip>
                {CONTINENTS.map((c) => (
                  <Chip
                    key={c}
                    active={continent === c}
                    onClick={() => setContinent(c)}
                    label={`只看${c}`}
                  >
                    {c}
                  </Chip>
                ))}
              </div>
              <div className="flex flex-wrap gap-2" role="group" aria-label="按类型筛选">
                <Chip active={category === "全部"} onClick={() => setCategory("全部")} label="全部类型">
                  全部类型
                </Chip>
                {CATEGORIES.map((c) => (
                  <Chip
                    key={c}
                    active={category === c}
                    onClick={() => setCategory(c)}
                    label={`只看${c}`}
                  >
                    {c}
                  </Chip>
                ))}
              </div>
            </section>

            {/* Items */}
            <section aria-label="新闻列表" className="mt-2">
              {filtered.length === 0 && (
                <p className="py-10 text-center text-sm text-[var(--dim)]">
                  这个筛选下今天没有新闻，换个大洲或类型看看。
                </p>
              )}
              {grouped
                ? grouped.map((g) => (
                    <div key={g.continent} className="mt-6">
                      <div className="flex items-baseline justify-between border-b-2 border-[var(--text)] pb-1.5">
                        <h2 className="font-display text-xl font-black">
                          {g.continent}
                        </h2>
                        <span className="text-xs text-[var(--dim)]">
                          {g.items.length > 0 ? `${g.items.length} 条` : ""}
                        </span>
                      </div>
                      {g.items.length === 0 ? (
                        <p className="py-4 text-sm text-[var(--dim)]">
                          今日暂无重大报道。
                        </p>
                      ) : (
                        g.items.map((item) => (
                          <ItemRow key={item.id} item={item} showContinent={false} />
                        ))
                      )}
                    </div>
                  ))
                : filtered.map((item) => (
                    <ItemRow key={item.id} item={item} showContinent />
                  ))}
            </section>

            <footer className="mt-10 border-t border-[var(--border)] pt-4 text-xs leading-relaxed text-[var(--dim)]">
              每条新闻均附原始来源，可点「阅读原文」查看全文。报告每天上午
              8:00、下午 16:00 各更新一版，历史报告可通过上方按钮切换查看。
            </footer>
          </>
        )}
      </main>
    </div>
  );
}
