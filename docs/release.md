# 预览、上线与实验

部署步骤与命令以 [部署手册](deployment.md) 为准。

## 现在

仓库只配置静态导出与 GitHub Actions 检查。预览强制 noindex，robots 禁抓，未写死域名、canonical 或 sitemap。postbuild 生成 out/_headers，给 Pages 静态资源设置安全头、禁止嵌入和第三方连接。Playwright 本地服务器读取全局响应头做预检，真实 Pages 行为仍需线上确认。当前没有应用埋点。Git push 不代表已经配置 Pages 或已上线。

## 获得部署授权后

1. 只使用 [Next.js 静态导出](https://nextjs.org/docs/app/guides/static-exports) 与 [Cloudflare Pages Git 集成](https://developers.cloudflare.com/pages/framework-guides/nextjs/deploy-a-static-nextjs-site/)。连接 bichenxi/review-feed-inspector，根目录仓库根，生产分支 main，Node 版本与 .nvmrc 一致，按 package-lock.json 装依赖，构建 npm run build，输出 out。预览用其他分支。无 SSR、Functions、数据库或并行部署脚本。先确认自动构建和预览行为，不能把独立的 Actions 通过当作 Pages 部署门禁。
2. 生产主机需单独确认。使用显式生产开关与经确认的 HTTPS origin，缺失、PR、预览和测试始终禁止索引。同步处理 layout 元数据、robots.ts 和 _headers，不能只移除其中一项。canonical 与 sitemap 仅含确认的主机和实际最终路径（统一尾斜杠）。检查 pages.dev 及分支别名不会被当作生产站。不要把预览 URL 提交给搜索引擎。
3. 在 Pages 实际响应中核验 CSP、Worker 加载、超限拒绝和隐私声明。若已有 Cloudflare 自动统计，核查实际注入与 CSP 的兼容性、来源和隐私，未经批准不放宽策略或改根域。没有真实主机监控证据不可声称已统计。
4. 对下表每页核验 200、title、description、唯一 H1、canonical、内链，robots.txt 和 sitemap.xml 为 200，随机不存在路径为 404。跑 QA-16 及线上合成主流程并记录 SHA。若回归，在获准的部署范围内回退上一正常版本，复测。GSC 需要单独授权，仅操作本子域 URL prefix。

| 路径 | 内容要求 |
|---|---|
| / | Google Shopping Product Review Feed Matcher，双文件、范围确认、原始证据、修复报告 |
| /guides/product-review-id-mismatch/ | 用合成变体逐步定位两份 Feed 的 ID 差异 |
| /guides/google-product-review-feed-2-5/ | [官方规范](https://developers.google.com/product-review-feeds/schema/) 更新日期经核实后标注，说明 Offer IDs 与 GTIN 各自场景 |
| /guides/missing-product-id/ | missing/invalid product_id 与 STRONG_IDS_NOT_PRESENT，指向 [原生诊断](https://support.google.com/merchants/answer/14620978) 和聚合商支持 |
| /privacy/ | 浏览器处理、清除与下载、实际启用的统计及独立性声明 |

## 零新增支出的观察计划

优先复用现有 Cloudflare Web Analytics 按精确主机查看访问、来源、PV、LCP/CLS。禁止重复注入，不把请求数当访客。每周查看 GSC 索引、查询、曝光和点击。无数据时记录未知。

行为统计为后续可选项，需另行确认额度与配置。默认关闭，仅自愿启用匿名聚合。若使用 Analytics Engine，独立 dataset，仅允许固定事件 tool_open、input_ready、audit_start、audit_complete、audit_rejected、report_download、repeat_audit 和 real/test/demo 模式，拒绝原因仅固定枚举。会话内去重，无稳定 ID、文件名、字段、摘要、链接或原始错误。预览不写生产，样例不计真实使用。未接入时不能用 PV 推算完成或下载。

第 7、28 天复盘。28 天实验阈值为 100 次合格打开、10 次完成、5 次下载，观察复用。样本不足或未采集即未验证，延长观察或冻结。打开足够而完成少优先查文件取得和交互，完成多却下载少再查报告价值。无广告、外联、付费、增购或新账户。

## Pending approval: narrowly scoped anonymous metrics exception

This feature branch proposes one metadata-only Pages Function `/api/metrics`, with `public/_routes.json` invoking it only on that path. Existing AGENTS/deployment restrictions against APIs and production changes remain in force until the owner explicitly approves this exact exception. No server parsing, file transfer or new database. Existing CSP is unchanged; production BGM_METRICS service binding to the private bgm-ingest Worker is required and must be separately approved/created in Pages Production only after central RFI allowlist is deployed. Preview receives no binding; exact HTTPS production host is enforced at client and endpoint. Without binding the endpoint fails closed, and the audit works unchanged. Do not merge this branch or deploy without approval.

Opt-in checkbox is off by default, in page memory only and disabled by GPC. Browser sends just source (real/demo/test) and one fixed event. Server adds project=rfi and environment=production only; central computes UTC day and counts. No file details, names, error codes, IDs, cookies, persisted identifiers, retries, or new D1. QA uses ?metrics_qa=1 only; not transmitted. Output semantics: tool_open is first opted-in input/run per source, not page view; input_ready is both local inputs ready; audit_start is actual attempted compare; audit_complete/rejected are mutually exclusive worker outcomes; report_download is first local download requested after successful audit, not disk save; repeat_audit is another actual start for same source in consenting page. No interpretation as people or paid orders.
