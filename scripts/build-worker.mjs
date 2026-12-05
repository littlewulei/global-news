// Builds the deployable Worker script (worker/worker.js) from the
// frontend build (client/dist) and the Worker source (worker/src/index.js).
//
// The frontend is inlined into a single HTML file (JS + CSS embedded), and
// that HTML is embedded into worker.js as a JSON string literal, so the
// Worker is fully self-contained: no asset routes, no external fetches.
//
// Usage: node scripts/build-worker.mjs
// Output: worker/worker.js

import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = join(root, "client", "dist");

let html = readFileSync(join(distDir, "index.html"), "utf8");
const assets = readdirSync(join(distDir, "assets"));

const jsFile = assets.find((f) => f.endsWith(".js"));
const cssFile = assets.find((f) => f.endsWith(".css"));
if (!jsFile || !cssFile) {
  throw new Error("client/dist/assets must contain one .js and one .css file");
}

const js = readFileSync(join(distDir, "assets", jsFile), "utf8").replace(
  /<\/script/gi,
  "<\\/script",
);
const css = readFileSync(join(distDir, "assets", cssFile), "utf8").replace(
  /<\/style/gi,
  "<\\/style",
);

html = html.replace(
  /<link[^>]*rel="stylesheet"[^>]*>/,
  `<style>${css}</style>`,
);
html = html.replace(
  /<script[^>]*type="module"[^>]*><\/script>/,
  `<script type="module">${js}</script>`,
);
if (!html.includes("<script type=\"module\">")) {
  throw new Error("failed to inline the JS bundle into index.html");
}

const workerSrc = readFileSync(
  join(root, "worker", "src", "index.js"),
  "utf8",
);
if (!workerSrc.includes("__INDEX_HTML__")) {
  throw new Error("worker/src/index.js is missing the __INDEX_HTML__ placeholder");
}

const workerJs = workerSrc.replace(
  "const INDEX_HTML = __INDEX_HTML__;",
  `const INDEX_HTML = ${JSON.stringify(html)};`,
);
if (!workerJs.includes("const INDEX_HTML = \"<!doctype html>")) {
  throw new Error("failed to embed the inlined HTML into worker.js");
}
writeFileSync(join(root, "worker", "worker.js"), workerJs);

console.log(`worker/worker.js written (${workerJs.length} bytes, HTML ${html.length} bytes)`);
