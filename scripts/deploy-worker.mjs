// Deploys worker/worker.js to the news-sites Worker via the Muse
// Cloudflare connector CLI (/opt/hatch/bin/cloudflare execute).
//
// Why the chunking: a single CLI argument cannot exceed ~128KB, and the
// built worker.js (~270KB, frontend inlined) does not fit in one execute
// call. So the script is split into 5 chunks, each PUT to a temporary KV
// key, then one final execute call reads the chunks back from KV,
// reassembles them, uploads the Worker script (with the NEWS_KV binding),
// and deletes the temporary keys. Each execute call asks the user for
// approval; if any approval times out, stop — do not retry silently.
// Re-running the script is safe: same keys are overwritten, same script
// uploaded.
//
// Usage: node scripts/deploy-worker.mjs [kv-namespace-id]
// Defaults to the production namespace id in wrangler.toml.

import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const NS = process.argv[2] ?? "c4aa85bbe9dd4761ab0fd6b595cf26e0";
const CHUNKS = 5;

function cfExecute(code) {
  const res = spawnSync(
    "/opt/hatch/bin/cloudflare",
    ["execute", "--arguments-json", JSON.stringify({ code })],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  console.log(res.stdout);
  if (res.stderr) console.error(res.stderr);
  if (res.status !== 0) {
    throw new Error(`cloudflare execute failed (exit ${res.status})`);
  }
  return res.stdout;
}

const workerJs = readFileSync(join(root, "worker", "worker.js"), "utf8");
const size = Math.ceil(workerJs.length / CHUNKS);
for (let i = 0; i < CHUNKS; i++) {
  const chunk = workerJs.slice(i * size, (i + 1) * size);
  const key = `tmp:worker-chunk:${i}`;
  cfExecute(
    `async () => { await cloudflare.request({ method: "PUT", path: \`/accounts/\${accountId}/storage/kv/namespaces/${NS}/values/${key}\`, body: ${JSON.stringify(chunk)}, contentType: "text/plain" }); return { key: ${JSON.stringify(key)}, bytes: ${chunk.length} }; }`,
  );
}

cfExecute(
  `async () => { const NS = ${JSON.stringify(NS)}; let code = ""; for (let i = 0; i < ${CHUNKS}; i++) { code += await cloudflare.request({ method: "GET", path: \`/accounts/\${accountId}/storage/kv/namespaces/\${NS}/values/tmp:worker-chunk:\${i}\` }); } if (code.length !== ${workerJs.length}) throw new Error("assembled length mismatch: " + code.length); const metadata = { main_module: "worker.js", bindings: [{ type: "kv_namespace", name: "NEWS_KV", namespace_id: NS }] }; const form = new FormData(); form.append("metadata", new Blob([JSON.stringify(metadata)], { type: "application/json" })); form.append("worker.js", new Blob([code], { type: "application/javascript+module" }), "worker.js"); const up = await cloudflare.request({ method: "PUT", path: \`/accounts/\${accountId}/workers/scripts/news-sites\`, body: form }); for (let i = 0; i < ${CHUNKS}; i++) { await cloudflare.request({ method: "DELETE", path: \`/accounts/\${accountId}/storage/kv/namespaces/\${NS}/values/tmp:worker-chunk:\${i}\` }); } return { uploaded: true, bytes: code.length }; }`,
);
console.log("deploy done");
