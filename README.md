# Review Feed Inspector

在浏览器里对比同一商户的 Google Shopping 商品 Feed 和 Product Reviews XML，定位标识及变体冲突，输出人工修复清单。面向拿得到两份真实文件的商家与代理。首版免费，无账户、上传、自动修改或平台提交。

**P0 已完成本地开发，等待部署和线上 QA-16。** 商品 RSS/CSV/TSV 与评论 XML 2.5 支持本地对比、筛选、复制摘要与报告下载。评论 XML 2.4 仅预览。浏览器只做结构和标识检查，无法确认平台实际匹配结果。

## 交接

部署 agent 先读 [部署手册](docs/deployment.md)。维护人员先读 [AGENTS.md](AGENTS.md)。生产环境需要独立授权。

| 文件 | 用途 |
|---|---|
| [开发路线](docs/roadmap.md) | 两轮实施顺序、任务、退出条件、范围外事项 |
| [业务合同](docs/contract.md) | 输入与拒绝条件、七种状态、冲突优先级、分母、CSV 防护 |
| [16 项验收表](docs/acceptance.md) | 发布前逐项复核，记录未通过项 |
| [基线与性能](docs/baseline.md) | 已验证的基础能力和限制 |
| [发布与实验](docs/release.md) | Cloudflare Pages、预览和生产隔离、SEO、7/28 天观察 |
| [合成基准](fixtures/synthetic/) | 两个变体、三条评论及预期 JSON |

## 本地运行

使用 .nvmrc 中的 Node 24 与 npm。Next.js App Router 静态导出，React、TypeScript 严格模式、Tailwind CSS。依赖按 package-lock.json 安装，无需环境密钥或后端。

```sh
npm ci
npm run dev
```

打开 [本地预览](http://localhost:3000/)。单独执行 npm run build 生成 out/，请用静态服务器预览。浏览器测试自带本地服务器，使用 127.0.0.1 的 4173 端口。

## 验证

需要 Python 3、curl、xmllint（Ubuntu 安装 libxml2-utils）和浏览器。首次校验从 [Google 官方 2.5 XSD](https://www.google.com/shopping/reviews/schema/product/2.5/product_reviews.xsd) 获取固定 SHA-256 的 schema，仅对合成评论 XML 离线执行 xmllint。后续复用 .cache/，哈希不同则失败。拉取发生在开发或 CI，不进入前端。

```sh
npx playwright install chromium
npm run check
```

本机已有 Chrome 时可跳过下载，运行 `PW_CHANNEL=chrome npm run check`。检查依次跑 ESLint、Next 类型生成和 tsc、Vitest、合成 XSD、静态构建、Playwright。单独跑 npm run test:e2e 前先构建。CI 不负责部署。

## 架构边界

- app/ 只预渲染英文页面，构建时读取合成样例。components/upload/ 管理浏览器交互。
- workers/audit.worker.ts 在浏览器内接收 Blob，取消时终止。lib/feed/ 为可单测的纯逻辑和数据类型。真实输入不进入构建、网络、持久化或日志。
- 每份最多 20 MB，商品 10,000 条、关联 20,000 条。高密度候选及异常 URL 的限制见业务合同。普通评论 CSV 与平台 API 不在首版。
- 默认构建禁止索引。生产模式需要两个环境变量。仅提交合成数据，禁止提交真实文件、报告和凭据。
