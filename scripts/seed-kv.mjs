// Seeds every report in data/ into the global-news-data KV namespace.
// Usage: node scripts/seed-kv.mjs [kv-namespace-id]
// Defaults to the production namespace id in wrangler.toml.
//
// Writes, for each data/report-*.json:
//   report:<YYYY-MM-DD>:<morning|afternoon> -> the full report JSON
// and finally:
//   reports:index -> data/index.json
//
// Each write goes through the Muse Cloudflare connector CLI
// (/opt/hatch/bin/cloudflare execute), which asks the user for approval.

import { readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const KV_NAMESPACE_ID =
  process.argv[2] ?? "c4aa85bbe9dd4761ab0fd6b595cf26e0";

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

const files = readdirSync(join(root, "data"))
  .filter((f) => f.startsWith("report-") && f.endsWith(".json"))
  .sort();
for (const f of files) {
  const report = JSON.parse(readFileSync(join(root, "data", f), "utf8"));
  putValue(`report:${report.date}:${report.edition}`, JSON.stringify(report));
}

const index = readFileSync(join(root, "data", "index.json"), "utf8");
putValue("reports:index", index);
console.log("seed done");
