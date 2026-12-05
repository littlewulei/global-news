// 全球新闻 — Cloudflare Worker
//
// Serves the React frontend (a single inlined HTML build, see
// scripts/build-worker.mjs) and the ./actions API the frontend talks to.
// Data lives in the `global-news-data` KV namespace, bound as NEWS_KV:
//
//   report:<YYYY-MM-DD>:<morning|afternoon>  -> one full report (JSON)
//   reports:index                             -> { reports: [...] } newest first
//
// The Worker never generates news itself: reports are produced by Muse
// (twice daily, 08:00 / 16:00 Asia/Shanghai) and synced into KV by a
// scheduled sync job. See docs/SYNC.md.
//
// __INDEX_HTML__ is replaced at build time (scripts/build-worker.mjs) with
// the inlined frontend as a JSON string literal.

const INDEX_HTML = __INDEX_HTML__;

const REFRESH_NOTE =
  "新闻在 Muse 里每天 8:00 和 16:00 自动生成，Worker 上不能直接生成，请稍后再来查看最新一版。";

function shanghaiToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function listReports(env) {
  const raw = await env.NEWS_KV.get("reports:index", "json");
  return { reports: raw?.reports ?? [] };
}

async function getReport(env, args) {
  const { reports } = await listReports(env);
  if (reports.length === 0) return { report: null, today: shanghaiToday() };

  let target = null;
  if (args?.date && args?.edition) {
    target = reports.find(
      (r) => r.date === args.date && r.edition === args.edition,
    );
  } else if (args?.date) {
    // With only a date, prefer that day's afternoon edition, then morning.
    target =
      reports.find((r) => r.date === args.date && r.edition === "afternoon") ||
      reports.find((r) => r.date === args.date && r.edition === "morning");
  } else {
    target = reports[0]; // most recently generated
  }

  if (!target) return { report: null, today: shanghaiToday() };
  const report = await env.NEWS_KV.get(
    `report:${target.date}:${target.edition}`,
    "json",
  );
  return { report: report ?? null, today: shanghaiToday() };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/actions" && request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: "请求不是有效的 JSON。" }, { status: 400 });
      }
      // The frontend sends camelCase action names (listReports, getReport,
      // refreshDailyReport); match case-insensitively for safety.
      const name = String(body.action ?? "").toLowerCase();
      const args = body.args ?? {};
      try {
        if (name === "listreports") {
          return Response.json({ data: await listReports(env) });
        }
        if (name === "getreport") {
          return Response.json({ data: await getReport(env, args) });
        }
        if (name === "refreshdailyreport") {
          return Response.json({ error: REFRESH_NOTE });
        }
        return Response.json(
          { error: `未知的操作：${body.action}` },
          { status: 400 },
        );
      } catch (e) {
        return Response.json(
          { error: `读取新闻数据失败：${e.message}` },
          { status: 500 },
        );
      }
    }

    if (url.pathname === "/" || url.pathname === "/index.html") {
      return new Response(INDEX_HTML, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-cache",
        },
      });
    }

    return new Response("Not found", { status: 404 });
  },
};
