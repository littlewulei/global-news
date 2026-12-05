# 全球新闻 global-news

每天两次（上午 8:00、下午 16:00，北京时间）的全球新闻简报站，部署在
Cloudflare Worker 上：https://news.19890302.xyz

每版约 30–37 条真实新闻，带中文摘要、来源和原文链接，按七大洲 ×
五大类（热点新闻、社会民生、时政金融、科技、娱乐八卦）整理，可按大洲 /
类型筛选、按日期和上午 / 下午版翻历史。

## 它是怎么跑的

- **新闻生成在 Muse 里**：每天 8:00 和 16:00 的定时任务搜索实时新闻、
  整理成报告，存在 Muse 的「全球新闻」空间里。Worker 本身不拉新闻、
  不编造链接。
- **同步到 Cloudflare KV**：每次新报告生成后 10 分钟（08:10、16:10），
  同步任务把报告写进 KV 命名空间 `global-news-data`（见 `docs/SYNC.md`），
  并同步一份到本仓库的 `data/` 目录。
- **Worker 只负责提供页面和数据**：`worker/src/index.js` 提供 React 前端
  （`client/dist` 构建产物内联成单文件）和 `./actions` 接口（`listReports` /
  `getReport`），数据读 KV。页面上的「更新」按钮在 Worker 上无法生成新
  闻，会明确提示下次自动更新的时间。

## 目录结构

```
client/            React 前端源码（TypeScript + Vite 构建产物在 client/dist）
server/            原始空间的服务端 action 源码（Muse 运行时用，Worker 不用）
drizzle/           原始空间的数据库迁移（Muse 运行时用，Worker 不用）
data/              已发布报告的 JSON 快照（每版一份）+ index.json（报告索引）
worker/
  src/index.js     Worker 源码（前端 + ./actions 接口）
  worker.js        部署用的构建产物（前端已内联，见 scripts/build-worker.mjs）
scripts/
  build-worker.mjs 从 client/dist 生成 worker/worker.js
  seed-kv.mjs      把 data/ 里的全部报告写进 KV（首次部署 / 全量重播）
  sync-kv.mjs      把一份新报告写进 KV 并更新索引（每天两次的同步任务用）
docs/SYNC.md       同步机制的完整说明
wrangler.toml      Worker 配置（名字、KV 绑定）
```

## 本地构建与部署

```bash
# 重新构建 Worker（前端改动后）
node scripts/build-worker.mjs

# 全量播种 KV（首次部署时）
node scripts/seed-kv.mjs

# 部署新版 Worker 脚本（需要 Cloudflare 权限；域名绑定保持不变）
# 通过 Muse 的 Cloudflare 连接器上传（脚本会自动分块上传，
# 因为单次调用的参数放不下整个 worker.js）：
node scripts/deploy-worker.mjs
```

## 数据格式

每份报告（`data/report-<YYYY-MM-DD>-<morning|afternoon>.json`）：

```json
{
  "date": "2026-12-05",
  "edition": "afternoon",
  "generated_at": "2026-12-05T08:05:39.239Z",
  "overview": "当日总览…",
  "items": [
    {
      "id": 142, "rank": 1, "is_headline": true,
      "continent": "欧洲", "category": "时政金融",
      "title": "…", "summary": "…",
      "source_name": "8to5.eu",
      "source_url": "https://…"
    }
  ]
}
```

KV 的 key：`report:<YYYY-MM-DD>:<morning|afternoon>` 存整份报告，
`reports:index` 存 `{ reports: [...] }`（ newest first，只有摘要字段）。
