# Review Feed Inspector

在浏览器里对比同一商户的 Google Shopping 商品 Feed 和 Product Reviews XML，定位标识及变体冲突，输出人工修复清单。面向拿得到两份真实文件的商家与代理。首版免费，无账户、上传、自动修改或平台提交。

**当前为 M0 开发预览。** 可以选择、拖放或载入两份合成样例，运行本地 Worker 预检并清除。当前只查单文件 20 MB 上限、空输入、UTF-8 解码和危险 XML 声明。尚未实现 Feed 结构解析、跨文件匹配、报告下载或生产部署。预检通过不表明文件有效。

## 下一步

交给开发 agent 时从 [AGENTS.md](AGENTS.md) 开始。按 M1 → M2 → M3 → M4 实施，每一步用相同合成样例验证。所有关键业务约定均在本库，开发者无需访问外部规划文档。

| 文件 | 用途 |
|---|---|
| [开发路线](docs/roadmap.md) | 两轮实施顺序、任务、退出条件、范围外事项 |
| [业务合同](docs/contract.md) | 输入与拒绝条件、七种状态、冲突优先级、分母、CSV 防护 |
| [16 项验收表](docs/acceptance.md) | 发布前逐项复核，记录未通过项 |
| [M0 实测](docs/baseline.md) | 已验证的基础能力和限制 |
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
- P0 计划支持商品 RSS 2.0、UTF-8 CSV/TSV 与评论 XML 2.5，2.4 只读。初始上限 10,000 商品和 20,000 关联待性能实测。普通平台评论 CSV 与 API 不在首版。
- 当前所有构建均禁索引，无生产域名或行为统计。未经授权不绑定域名、配置生产或提交 GSC。公开仓库只提交合成数据。
