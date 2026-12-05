// Syncs one new report into KV and updates data/index.json.
// Usage: node scripts/sync-kv.mjs <data/report-<YYYY-MM-DD>-<morning|afternoon>.json> [kv-namespace-id]
// Defaults to the production namespace id in wrangler.toml.
//
// Steps:
//   1. Reads the report JSON.
//   2. Updates data/index.json (new entry first, deduped by date+edition).
//   3. PUTs report:<date>:<edition> and the updated reports:index into KV
//      via the Muse Cloudflare connector CLI (asks the user for approval).
// Safe to re-run: same date+edition overwrites the same keys.

import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const KV_NAMESPACE_ID =
  process.argv[3] ?? "c4aa85bbe9dd4761ab0fd6b595cf26e0";

const reportPath = process.argv[2];
if (!reportPath) {
  console.error("usage: node scripts/sync-kv.mjs <report-json> [kv-namespace-id]");
  process.exit(1);
}
const report = JSON.parse(readFileSync(reportPath, "utf8"));
if (!report.date || !report.edition || !Array.isArray(report.items)) {
  throw new Error("not a valid report JSON (needs date, edition, items)");
}

function cfExecute(code) {
  const res = spawnSync(
    "/opt/hatch/bin/cloudflare",
    ["execute", "--arguments-json", JSON.stringify({ code })],
    { encoding: "utf8" },
  );
  if (res.status !== 0) {
    console.error(res.stdout, res.stderr);
    throw new Error(`cloudflare execute failed (exit ${res.status})`);
  }
  return res.stdout;
}

function putValue(key, value) {
  const code = `async () => { return cloudflare.request({ method: "PUT", path: \`/accounts/\${accountId}/storage/kv/namespaces/${KV_NAMESPACE_ID}/values/${key}\`, body: ${JSON.stringify(value)}, contentType: "text/plain" }); }`;
  cfExecute(code);
  console.log(`KV put ${key} (${value.length} bytes)`);
}

// 1. Update the local index (newest first, deduped by date+edition).
const indexPath = join(root, "data", "index.json");
const index = JSON.parse(readFileSync(indexPath, "utf8"));
index.reports = index.reports.filter(
  (r) => !(r.date === report.date && r.edition === report.edition),
);
index.reports.unshift({
  date: report.date,
  edition: report.edition,
  generated_at: report.generated_at,
  item_count: report.items.length,
  overview: report.overview,
});
writeFileSync(indexPath, JSON.stringify(index));
console.log(`index.json updated (${index.reports.length} reports)`);

// 2. Write the report and the index to KV.
putValue(`report:${report.date}:${report.edition}`, JSON.stringify(report));
putValue("reports:index", JSON.stringify(index));
console.log("sync done");
