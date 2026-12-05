# 同步机制 SYNC

新闻的生成和同步分两段，Worker 本身永远不拉新闻。

## 1. 生成（Muse，08:00 / 16:00 北京时间）

Muse 里「全球新闻」空间的两个定时任务每天生成一版报告：

- `quan-qiu-xin-wen-morning-report` — 每天 08:00，生成上午版
- `quan-qiu-xin-wen-afternoon-report` — 每天 16:00，生成下午版

生成时搜索实时新闻、整理成约 30–37 条（带中文摘要、来源名和原文链接），
存进空间的数据库。**不要动这两个任务**，它们是新闻的唯一来源。

## 2. 同步（Muse，08:10 / 16:10 北京时间）

每次生成后 10 分钟，两个同步任务把新报告写进 Cloudflare KV 和本仓库：

- `global-news-sync-morning` — 每天 08:10，同步上午版
- `global-news-sync-afternoon` — 每天 16:10，同步下午版

同步任务的每一步（由 Muse 的定时任务执行）：

1. 从空间读出最新一版报告：调用空间的 `getReport` action，
   参数为当天日期和对应版次（`morning` / `afternoon`）。
2. 把报告全文保存为仓库里的 `data/report-<YYYY-MM-DD>-<edition>.json`，
   并更新 `data/index.json`（新版插到最前面，按日期 + 版次去重）。
3. 把同一份报告写进 KV：
   - key `report:<YYYY-MM-DD>:<edition>`，值为报告全文 JSON；
   - key `reports:index`，值为更新后的 `{ reports: [...] }`。
   写 KV 用 Cloudflare 连接器（`cloudflare execute` 调 KV API），
   也可以跑本仓库的脚本：`node scripts/sync-kv.mjs data/report-<...>.json`。
4. 把更新后的 `data/` 文件推送到 GitHub（`littlewulei/global-news`）。

## 3. Worker 读取（实时）

`news.19890302.xyz` 的 Worker（`news-sites`）收到 `./actions` 请求时
直接读 KV：`listReports` 读 `reports:index`，`getReport` 读对应的
`report:<date>:<edition>`。页面不缓存数据（`cache-control: no-cache`），
所以 KV 一更新，网站上立刻能看到新版。

## 手动操作

```bash
# 同步一份报告（会同时更新 data/index.json 和 KV）
node scripts/sync-kv.mjs data/report-2026-12-06-morning.json

# 全量重播：把 data/ 里所有报告重新写进 KV
node scripts/seed-kv.mjs
```

## 如果同步失败

- 同步任务失败不会影响网站：网站继续显示 KV 里已有的最新一版。
- 下一次同步会把漏掉的版补上（`sync-kv.mjs` 按日期 + 版次去重，
  重跑是安全的）。
- 如果某版在空间里根本没生成（生成任务失败），同步任务应跳过并
  汇报，不要往 KV 里写空报告。
