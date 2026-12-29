# P0 发布验收表

仅整项通过才勾选。M0 的证据只覆盖局部条件，详见 [基线记录](baseline.md)。下一位开发者在本表补测试文件、命令、提交或证据链接。只允许合成数据进入仓库和 CI。

| 通过 | 编号 | 必测行为与断言 | 首个负责阶段 |
|---|---|---|---|
| [x] | QA-01 | 基准 RSS + 2.5 XML 解析后逐条断言预期 JSON，直接、父组歧义、Brand+MPN 分别 1 条 | M1/M2 |
| [x] | QA-02 | CSV、TSV 与 RSS 等价，另测 BOM、CRLF、嵌入逗号/换行、双引号、001 和大于 2^53 的 ID | M1 |
| [x] | QA-03 | 大小写变化只告警，原文完全相等可直接，空格折叠碰撞歧义 | M1/M2 |
| [x] | QA-04 | 同一 review 两个 product，其中一个引用 A、B，另一引用 C，计数 1/2/3。替换 B 为缺失值，第一关联歧义且仍保留 A | M2 |
| [x] | QA-05 | 合法 8/12/13/14 位 GTIN 校验和等价键、坏校验位、重复 GTIN 不选第一项 | M1/M2 |
| [x] | QA-06 | Offer 指 A 且有效 GTIN 指 B 优先冲突，无冲突唯一 Brand+MPN 仅候选 | M2 |
| [x] | QA-07 | 未知来源 SKU 与 id 同名不绑定，缺品牌或 MPN 不强配，同源显式 SKU 仅弱提示 | M2 |
| [x] | QA-08 | 两变体共父组不扩散，URL 的 query、variant 或 locale 不同不误合并 | M2 |
| [x] | QA-09 | 2.4 只读告警，未知版本、坏 XML、命名空间或层级错误、两侧互换均不给正常结论 | M1 |
| [x] | QA-10 | 重复 review_id 或商品 id、空记录、范围冲突明确阻断，零分母无百分比 | M1/M2 |
| [x] | QA-11 | 大小、行数、编码、DTD、外部实体、解析中取消、迟到结果、清空重选全覆盖，无外联 | M1/M3 |
| [x] | QA-12 | 真下载后重新解析 CSV，按 record_type 核对计数、状态、低星保留、公式字符和长 ID 文本保护，姓名和正文哨兵串消失 | M2/M3 |
| [x] | QA-13 | 示例/测试隔离。审查浏览器请求、Worker、存储和日志，文件路径及内容不外传，URL 不访问 | M3 |
| [x] | QA-14 | 375px、1280px 键盘/焦点、进度、对比度、错误/空状态、筛选、下载、返回、重置及重复选同文件 | M3 |
| [x] | QA-15 | 合成 10k 商品、20k 关联，普通桌面目标 ≤3 秒，记录设备、浏览器、冷热运行、输入大小和耗时。移动端操作可响应，未达标则降低上限并重测 | M4 |
| [ ] | QA-16 | 预览 noindex、无生产埋点。生产逐页 canonical、robots、sitemap、404、响应码、主流程和监控经实测，记录部署 SHA | M4/生产 |

## 证据提交

每次验收保留测试命令、环境、输出摘要、失败和未执行项。将合成失败输入及实际导出放到 fixtures/synthetic/ 下的独立用例目录，明确输入和输出用途。真实文件、报告及其 trace 禁止提交。生产记录包含日期、准确 host、部署提交和复核结果。性能目标在实测前不能写进营销文案。

### M1 阶段证据（输入解析、规范化与索引）

M1 完成后，下列 QA 项的 M1 部分已有单元测试覆盖（`npm test` 4 个文件、70 项通过；待 M2 匹配/报告与 M3 Worker/UI 完成后整项勾选 `[x]`）：

- **QA-01**（M1 解析部分）：`tests/unit/parse-product.test.ts` 与 `tests/unit/parse-review.test.ts` 验证 `fixtures/synthetic/products.xml`、`products.csv`、`products.tsv` 与 `reviews.xml` 投影为 2 个商品、3 条评论、3 个关联（含 1 星 `R-002`）、1 个 Offer 引用，且零 reviewer/content 泄漏。M2 匹配部分待实现。
- **QA-02**（M1 解析等价部分）：`tests/unit/parse-product.test.ts` 与 `tests/unit/preflight.test.ts` 验证 RSS/CSV/TSV 投影完全一致，以及 UTF-8 BOM、CRLF、嵌入逗号/换行、双引号转义、`001`、超过 `2^53` 的整数 ID（`9007199254740993`）、原始空格保留与多列忽略。M2 匹配等价待复核。
- **QA-03**（M1 空格与大小写索引部分）：`tests/unit/normalize-index.test.ts` 验证 `foldSpaces`、`byOfferId`（精确原串）、`byOfferIdFolded`（空格折叠）、`byOfferIdLower`（仅小写折叠）。M2 匹配判定待实现。
- **QA-05**（M1 GTIN 校验与索引部分）：`tests/unit/normalize-index.test.ts` 验证 8/12/13/14 位 GTIN Mod-10 校验、`036000291452` 与 `00036000291452` 等价键、坏校验位 `036000291453`（`INVALID_GTIN_CHECK_DIGIT`）、非 ASCII/非法长度（`INVALID_GTIN_FORMAT`）及多值 `byGTIN` 保留重复项。M2 冲突/候选判定待实现。
- **QA-09**（M1 格式/版本/层级负例）：`tests/unit/parse-product.test.ts`、`tests/unit/parse-review.test.ts` 与 `fixtures/synthetic/m1-negatives/` 验证 2.4 只读警告（`LEGACY_2_4_READ_ONLY`）、未知版本（`UNSUPPORTED_VERSION`）、坏 XML（`INVALID_XML` 带行列号）、错误层级（`reviews-wrong-hierarchy.xml`）、错放槽位（`WRONG_FILE_SLOT`）与非 RSS/非 XML 格式（`UNSUPPORTED_FORMAT`）。M2/M3 阻断流程待接通。
- **QA-10**（M1 重复键与空记录）：`tests/unit/parse-product.test.ts`、`tests/unit/parse-review.test.ts` 验证重复 `id`（`DUPLICATE_PRODUCT_ID`）、重复 `review_id`（`DUPLICATE_REVIEW_ID`）、缺失必需字段（`MISSING_REQUIRED_FIELD`）、重复 CSV 目标列（`DUPLICATE_COLUMN`）、行列数不匹配（`ROW_COLUMN_MISMATCH`）与空记录（`ZERO_RECORDS`）。M2 零分母与范围阻断待实现。
- **QA-11**（M1 单次解码与资源/安全上限）：`tests/unit/preflight.test.ts`、`tests/unit/parse-product.test.ts`、`tests/unit/parse-review.test.ts` 验证 `readAndDecodeUtf8` 单次读取、20 MB 上限、10,000 商品上限（`PRODUCT_LIMIT_EXCEEDED`）、20,000 关联上限（`RELATION_LIMIT_EXCEEDED`）、32 层 XML 深度上限（`NESTING_LIMIT_EXCEEDED`）、100,000 字符节点上限（`NODE_SIZE_LIMIT_EXCEEDED`）、ISO-8859-1 声明冲突（`ENCODING`）及内联 `DOCTYPE`/`ENTITY` 拒绝（`UNSAFE_XML`）。M3 Worker 取消/迟到消息/重选同文件待升级。

### M2 阶段证据（匹配引擎、统计与诊断 CSV 报告）

M2 完成后，`PW_CHANNEL=chrome npm run check` 全项通过（`eslint` 0 warnings、`tsc --noEmit` 通过、`vitest` 6 个文件 96 项单元测试通过、`test:schema` 通过、`next build` 通过、`playwright test` 6 项 E2E 通过）：

- **QA-01**（M1+M2 完整引擎对齐）：`tests/unit/match.test.ts` 通过真实解析 `fixtures/synthetic/products.xml`、`products.csv`、`products.tsv` 与 `reviews.xml` 后调用 `buildProductIndex` + `auditFeeds`，逐条断言与 `fixtures/synthetic/expected.json` 一致（`products: 2`, `reviews: 3`, `relations: 3`, `offerReferences: 1`, `R-001` 为 `EXACT_OFFER_ID`、1 星 `R-002` 为 `AMBIGUOUS` 保留 `["MUG-001", "MUG-002"]`、`R-003` 为 `BRAND_MPN_CANDIDATE` `["MUG-002"]`、`directOfferIds: ["MUG-001"]`、`uncoveredOfferIds: ["MUG-002"]`、覆盖率 `0.5`）。M3 浏览器端到端流程待接入。
- **QA-02**（M1+M2 三格式等价）：`tests/unit/match.test.ts` 验证 `products.xml`、`products.csv`、`products.tsv` 经同一匹配引擎后产生完全一致的 `summary`、`findings`、`uncoveredProducts`、`candidateProducts` 与状态守恒。
- **QA-03**（M2 Offer ID 大小写与空格折叠）：`tests/unit/match.test.ts` 验证原文精确命中为 `EXACT_OFFER_ID`、仅大小写差异为 `AMBIGUOUS` + `CASE_MISMATCH_WARNING`（`transform: "case-warning"`）、非碰撞空格折叠为 `AMBIGUOUS` + `SPACE_FOLD_MATCH`（`transform: "space-fold"`）；当更强合法 GTIN 命中时升为 `EXACT_GTIN_CANDIDATE` 且保留 `OFFER_ID_NOT_FOUND` 与 `CASE_MISMATCH_WARNING` / `SPACE_FOLD_MATCH`；空格折叠碰撞强制升为 Rank 3 `AMBIGUOUS` + `SPACE_FOLD_COLLISION`（覆盖 `EXACT_GTIN_CANDIDATE`）。
- **QA-04**（M2 多商品关联与多 Offer 引用）：`tests/unit/match.test.ts` 验证单条 review 含 2 个 `<product>`、合计 3 个 Offer 引用时计为 `reviews: 1, relations: 2, offerReferences: 3`；`["A", "B"]` 双精确命中为 `EXACT_OFFER_ID`；`["A", "MISSING"]` 为 `AMBIGUOUS` + `PARTIAL_OFFER_ID_MISMATCH` 且保留 `["A"]`；全部 Offer 引用缺失时保留 `OFFER_ID_NOT_FOUND` 并回落到 `BRAND_MPN_CANDIDATE`。
- **QA-05**（M2 GTIN 等价键与重复冲突）：`tests/unit/match.test.ts` 验证 12 位 `036000291452` 与 14 位 `00036000291452` 通过 `gtin-14` 等价命中 `EXACT_GTIN_CANDIDATE`；坏校验位 `036000291453` 归 `UNMATCHED` + `INVALID_GTIN_CHECK_DIGIT`；重复 GTIN 归 `AMBIGUOUS` + `DUPLICATE_GTIN` 且保留全部候选而不选第一项。
- **QA-06**（M2 强证据冲突优先级与兼容父组）：`tests/unit/match.test.ts` 验证 Offer ID 指 `A` 与唯一合法 GTIN 指 `B` 时优先判定 `CONFLICT`（`["A", "B"]`）；唯一 `Brand+MPN` 无冲突时为 `BRAND_MPN_CANDIDATE`；兼容 `itemGroupId` 不降级 `EXACT_OFFER_ID`。
- **QA-07**（M2 显式 SKU 与 Brand+MPN 配对）：`tests/unit/match.test.ts` 验证 `offerId` 或 `mpn` 不被推断为 `sku`；缺品牌或缺 MPN 为 `UNMATCHED` + `INCOMPLETE_BRAND_MPN`；多品牌/多 MPN 不做笛卡尔积并记 `UNPAIRED_BRAND_MPN`；仅显式 `bySku` 命中记为 `AMBIGUOUS` + `WEAK_ONLY`。
- **QA-08**（M2 变体与保留参数 URL 隔离）：`tests/unit/match.test.ts` 验证同源精确 URL（含 `?variant=001`）单独命中记为 `AMBIGUOUS` + `WEAK_ONLY`；无 query 的父路径 URL 匹配同路径下变体归 `AMBIGUOUS`（`["MUG-V1", "MUG-V2"]`）且不跨 locale（`/en-us/`）；不同 query（`?variant=999`）归 `UNMATCHED`。
- **QA-09**（M2 阻断态覆盖率抑制）：`lib/feed/match.ts` 中 `calculateCoverageRate` 在存在 `LEGACY_2_4_READ_ONLY` 或 `severity === "error"` 时返回 `null`；M3 UI 阻断待接通，故 `QA-09` 保持 `[ ]`。
- **QA-10**（M2 `INPUT_ERROR`、范围检查与零分母）：`tests/unit/match.test.ts` 与 `tests/unit/report.test.ts` 验证可定位 `rowErrors` 转为 `INPUT_ERROR` Finding，未确认/混合范围产生 `SCOPE_NOT_CONFIRMED` / `SCOPE_MISMATCH`，零商品或存在阻塞错误时 `calculateCoverageRate` 返回 `null` 且 `buildTextSummary` 不输出百分比；M3 UI 交互阻断待接通，故 `QA-10` 保持 `[ ]`。
- **QA-12**（M2 CSV 导出与摘要单元测试）：`tests/unit/report.test.ts` 验证 `protectCsvCell` 对 `= + - @ \t \r \n`、前置空白加公式字符、前导零（`00123`）和 `>= 12` 位长数字（`9007199254740993`、`123456789012`）加 `'` 保护；`buildCsvReport` 经 `Papa.parse` 往返校验冻结的 11 列头、`relation`（含 0-based `product_index` 与 1 星 `R-002`）、`uncovered_product`、`input_error` 三类记录、敏感 URL 参数（`token`/`email`）脱敏，且不包含任何 reviewer 姓名/正文哨兵串；`buildTextSummary` 包含计数、动作与 `'` 文本保护提示。M3 浏览器真下载与再解析待接入，故 `QA-12` 保持 `[ ]`。


### M3 阶段证据（分阶段 Worker、作用域确认与结果诊断 UI）

M3 完成后，`PW_CHANNEL=chrome npm run check` 全项通过（`eslint` 0 warnings、`tsc --noEmit` 通过、`vitest` 7 个文件 100 项单元测试通过、`test:schema` 通过、`next build` 通过、`playwright test` 在 `chromium-375` 与 `chromium-1280` 两个视口共 16 项 E2E 全通过）：

- **QA-09**（2.4 只读与阻断闭环）：`tests/unit/worker-protocol.test.ts` 验证 `prepareSlot` 对 2.4 XML 标记 `readOnlyWarning: true` 与 `LEGACY_2_4_READ_ONLY` 且 `runAuditSession` 返回 `ok: false, readOnly24: true`；`tests/e2e/audit-flow.spec.ts` 验证 UI 选择 `reviews-2.4.xml` 后提示 2.4 只读并禁用 `"Run comparison"`，同时保留另一侧已准备的商品快照。
- **QA-10**（范围冲突与零分母阻断）：`tests/unit/worker-protocol.test.ts` 验证未确认范围（`SCOPE_NOT_CONFIRMED`）与混合范围（`SCOPE_MISMATCH`）在 `runAuditSession` 阻断；`tests/e2e/audit-flow.spec.ts` 验证勾选 `Mixed markets or languages` 后显示拆分警告并禁用 `"Run comparison"`；`components/results/summary-cards.tsx` 在 `calculateCoverageRate` 返回 `null` 时隐藏百分比。
- **QA-11**（单次读、取消、迟到消息与重选）：`tests/unit/worker-protocol.test.ts` 通过 `vi.spyOn(blob, "arrayBuffer")` 断言每个 `Blob` 只读一次且 `UNSAFE_XML` 不泄漏文件正文；`tests/e2e/preview.spec.ts` 验证 `DOCTYPE` 拒绝、Worker 加载中 `Cancel` 恢复输入框并可立即重选同文件；`tests/e2e/audit-flow.spec.ts` 验证单槽清除不影响另一槽位，以及清空后连续两次重选同一本地文件均可重新准备。`components/upload/file-pair.tsx` 维持独立槽位 Worker（`workers.current.product`、`workers.current.reviews`）与独立审计 Worker（`workers.current.audit`），以单调递增 `requestId` 丢弃迟到消息。
- **QA-12**（浏览器真下载再解析与防泄漏）：`tests/e2e/audit-flow.spec.ts` 在 `375px` 与 `1280px` 下执行真实点击 `"Download CSV"`（`review-feed-audit.csv`，立即调用 `URL.revokeObjectURL`），使用 `Papa.parse` 再解析下载文件验证 `relation`（3 条，含 1 星 `R-002`）与 `uncovered_product`（`MUG-002`），且零 reviewer 姓名、正文或文件名泄露；`tests/unit/worker-protocol.test.ts` 验证在 UI 筛选激活状态下 `downloadAuditCsv` 仍导出全量未筛选结果。
- **QA-13**（示例隔离、零外联与零存储）：`tests/e2e/preview.spec.ts` 与 `tests/e2e/audit-flow.spec.ts` 验证 `"Try sample files"` 经同一 Worker 引擎跑通，退出示例时两侧同步清空；Playwright 网络拦截确认零外联及零文件路径/内容传输；`localStorage`、`sessionStorage`、`indexedDB` 均为 `0`。
- **QA-14**（双视口交互、无障碍与焦点）：`tests/e2e/preview.spec.ts` 与 `tests/e2e/audit-flow.spec.ts` 在 `chromium-375` 与 `chromium-1280` 验证：主页无 `"Development preview"` 徽标且精确文案一致、结果页 `scrollWidth <= innerWidth`（仅表格容器横滑）、默认仅展开首行详情且切换时自动收起前一行、分组 Tab（`All` / `Direct` / `Single Candidate` / `Ambiguous & Conflicts` / `Unmatched` / `Input Errors` / `Product Coverage`）、搜索框、`Copy summary`、`Back to files`（保留已准备输入并恢复焦点）与 `Reset all`。

### M4 阶段证据（规模基准、指南内容与预览/生产构建隔离）

M4 完成后，`PW_CHANNEL=chrome npm run check` 全项通过（`eslint` 0 warnings、`tsc --noEmit` 通过、`vitest` 8 个文件 105 项单元测试通过、`test:schema` 通过、`next build` + `postbuild` 通过、`playwright test` 在 `chromium-375` 与 `chromium-1280` 两个视口共 24 项 E2E 全通过）：

- **QA-15**（10k 商品 / 20k 关联规模基准与移动端分页响应）：
  - **测试环境**：macOS `darwin arm64`（Apple M4 Pro，14 核）、Node `v24.4.0`、Chrome `157.0.8103.79`。
  - **输入规模**（内存确定性生成，未提交到仓库）：`10,000` 商品（`products.xml` 2,522,572 B、`products.csv` 1,152,490 B）与 `10,000` 评论 / `20,000` 关联（`reviews.xml` 2,980,272 B；覆盖 `EXACT_OFFER_ID` 10,000、`EXACT_GTIN_CANDIDATE` 3,000、`BRAND_MPN_CANDIDATE` 3,000、`AMBIGUOUS` 2,000、`CONFLICT` 1,000、`UNMATCHED` 1,000），生成 CSV `4,921,807` B。
  - **实测耗时**（`node scripts/benchmark.mjs`）：
    - 冷运行（RSS XML + 2.5 XML）：`392.49 ms`（prepareProduct `105.03 ms`、prepareReviews `144.29 ms`、runAudit `98.14 ms`、downloadCsv `45.03 ms`）
    - 热运行（RSS XML + 2.5 XML）：`374.02 ms`（prepareProduct `97.15 ms`、prepareReviews `130.10 ms`、runAudit `103.63 ms`、downloadCsv `43.13 ms`）
    - 热运行（CSV + 2.5 XML）：`267.28 ms`（prepareProduct `7.67 ms`、prepareReviews `132.97 ms`、runAudit `83.00 ms`、downloadCsv `43.64 ms`）
    - 进程峰值内存：`rss` 521,502,720 B、`heapTotal` 341,573,632 B、`heapUsed` 213,361,504 B。
  - **移动端分页与无溢出验证**：`tests/e2e/guides-seo.spec.ts` 在 `chromium-375` 与 `chromium-1280` 下运行 250 条合成匹配，验证 50 行/页分页（`tbody tr <= 51`）、翻页响应与 `scrollWidth <= innerWidth`。
- **QA-16**（预览 `noindex` 与生产导出开关已本地验证；线上部署保持未勾选 `[ ]`）：
  - **单元测试与预览站**：`tests/unit/seo-config.test.ts` 验证默认空 env、非 HTTPS、`pages.dev`、`localhost`、`127.0.0.1` 均禁用索引，仅 `NEXT_PUBLIC_SITE_MODE=production` + 合法公开 HTTPS origin 启用索引与尾斜杠 `canonicalUrl`，并校验 `buildHeadersContent` 格式化输出。`tests/e2e/guides-seo.spec.ts` 验证 `/`、`/privacy/`、`/guides/product-review-id-mismatch/`、`/guides/google-product-review-feed-2-5/`（含官方 schema 更新日期 `Last updated 2026-12-17 UTC`）、`/guides/missing-product-id/` 在双视口均返回 200、唯一 title、description、单 H1、`noindex, nofollow`、零横向溢出、内链可达、`robots.txt` `Disallow: /` 与不存在路径 404，且 `/privacy/` 详述浏览器处理、`'` CSV 公式保护、`URL.revokeObjectURL`、零存储/零分析与独立性声明。
  - **生产模式导出检查（本地 `out/`，未部署）**：以 `NEXT_PUBLIC_SITE_MODE=production NEXT_PUBLIC_SITE_ORIGIN=https://inspector.example.com npm run build` 验证 `out/robots.txt` 输出 `Allow: /` 与 `Sitemap: https://inspector.example.com/sitemap.xml`、`out/sitemap.xml` 列出全部 5 个尾斜杠 URL、`out/_headers` 省略 `X-Robots-Tag` 且保留 CSP/security headers、5 个 HTML 页面均带 `index, follow` 与尾斜杠 `<link rel="canonical">`，同时 tracked `public/_headers` 保持不变。
  - **线上生产主机、Cloudflare Pages、监控与 GSC**：**Pending authorization**（未执行任何 Cloudflare Pages 部署、域名绑定、DNS 或 GSC 操作）。

### 回归修复复核（Adversarial Regressions）

针对边界挑战发现的 3 项解析与索引回归问题（`tests/unit/adversarial-regressions.test.ts`，3 项用例），已修复 `lib/feed/parse-product.ts` 与 `lib/feed/index.ts`：
- `parseProductFeed`（XML 与 CSV/TSV）在解析阶段统一调用 `scrubSensitiveUrl`，消除凭据/敏感参数跨 Worker 边界风险并与 `parseReviewFeed` 的 `byUrl` 保持对称匹配；
- CSV/TSV 表头探测改用遵循 RFC-4180 双引号转义状态的 `firstNonBlankHeaderRecord`，支持含嵌入换行的带引号表头；
- `buildProductIndex` 对同一 `Product` 对象引用在 `byGTIN` 中按引用去重，避免单商品列等价 12/14 位 GTIN 被误判为 `DUPLICATE_GTIN`（不同商品共享 GTIN 仍保留多候选）。
- 复核命令：`PW_CHANNEL=chrome npm run check`（9 个单元测试文件 108 项全通过、24 项双视口 E2E 全通过、`eslint` 0 warnings、`tsc --noEmit` 与 `test:schema` 通过）及 `node scripts/benchmark.mjs`（冷/热运行 403.78 ms / 374.02 ms / 254.59 ms）。

### 项目负责人复核

以 492b846 为初审起点。新增 11 个单元用例，并将复制摘要的浏览器断言改为验证数量且排除 ID。macOS arm64、Node 24.4.0、本机 Chrome 下最终 npm run check 通过，119 项单测和 24 项浏览器测试通过，合成 2.5 XSD 通过。10k/20k Node 基准冷 XML 422.52 ms、热 XML 388.12 ms、热 CSV 272.43 ms。浏览器仅验证双视口和分页，不能据此承诺手机端耗时。

生产模式使用保留域名离线验证 5 页、索引配置与 404 产物及 10 项主流程。另模拟 CF_PAGES_BRANCH=feat/test 误带生产变量，仍禁索引。CI 对最终提交重复检查生产和预览。线上 QA-16 未执行，按 [部署手册](deployment.md) 补证。

### Optional BGM behavior metrics (feature PR only)
Scope is metadata-only exception pending owner approval; no production or QA-16 completion claimed. Test `tests/unit/metrics.test.ts` validates strict endpoint/consent/source separation and failures; browser fixture `tests/e2e/audit-flow.spec.ts` uses intercepted production-shaped URLs backed by local assets, exercises real sample audit/download and proves default-off/withdrawal/no raw metadata. Existing default-off zero-network and persistence assertions remain unchanged. Production binding and exact deployed version require separate authorization and live validation; no CSP relaxation.
