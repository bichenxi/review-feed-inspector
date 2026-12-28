# Review Feed Inspector 部署手册

交给已获用户授权的部署 agent。目标为现有 GitHub 仓库到 Cloudflare Pages 的静态站。代码审查已完成，实际部署和 QA-16 仍待执行。只处理用户指定的站点与主机，不改根域配置，不购买服务，不上传真实 Feed。

## 1. 确认版本与域名

1. 使用 [GitHub 仓库](https://github.com/bichenxi/review-feed-inspector) 的 main。记录 git rev-parse origin/main，核对 [Actions](https://github.com/bichenxi/review-feed-inspector/actions) 同一 SHA 的 CI 已成功。Pages 与 CI 独立运行，推送触发不代表检查已通过。
2. 从用户确认的 HTTPS 自定义主机取得 origin。历史候选子域没有绑定授权。检查 DNS 是否已有服务或记录冲突，不能覆盖已有站点。先记录原配置、现有部署 ID 和可用的回滚版本。
3. 查看是否已存在关联项目，优先复用。只使用 [Pages Git 集成](https://developers.cloudflare.com/pages/framework-guides/nextjs/deploy-a-static-nextjs-site/)，只授权目标仓库。无 Workers、OpenNext、服务器、数据库、API 密钥或第二套部署流程。

## 2. 构建设置

| 设置 | 值 |
|---|---|
| 生产分支 | main |
| 根目录 | 仓库根，留空 |
| 框架 | 静态站，可选 None 后手填以下值 |
| Node | NODE_VERSION=24.4.0，与 .nvmrc 对齐，生产和预览均设置 |
| 安装 | npm，保留 package-lock.json，复核构建日志 |
| 构建命令 | npm run build |
| 输出目录 | out |
| 生产变量 | NEXT_PUBLIC_SITE_MODE=production，NEXT_PUBLIC_SITE_ORIGIN 为确认的 HTTPS origin，不含路径、尾斜杠、账号、查询或片段 |
| 预览变量 | NEXT_PUBLIC_SITE_MODE=preview，删除预览环境的 NEXT_PUBLIC_SITE_ORIGIN |

必须使用 npm run build，使 postbuild 生成 out/_headers。直接运行 next build 会漏掉这一步。以上变量均为构建时公开配置，变更后需要重新构建。保留 [Pages 内置变量](https://developers.cloudflare.com/pages/configuration/build-configuration/) CF_PAGES_BRANCH，非 main 分支强制禁索引。缺配置默认禁索引，构建成功仍需检查实际页面。

## 3. 发布顺序

1. 新项目首次在禁索引模式构建，核对 Pages 预览。预览页面 meta 与 X-Robots-Tag 含 noindex，robots.txt 禁抓，sitemap 无 URL，无 canonical、无生产统计。已在线的项目使用独立预览分支验证，勿将现有生产切成预览。
2. 仅在获准的主机上使用 Pages Custom domains 配置域名，核对 DNS、证书和 HTTPS。先验证主机可用。生产 pages.dev 别名与自定义域可能共用同一产物，构建时分支判断无法区分两个请求主机。确认生产别名重定向到主站并保留路径，或有等效防索引措施。不要误伤分支预览。涉及域级规则须在授权范围内。
3. 只在 Production 填生产变量。重新构建同一已审查 SHA，核对构建日志、最终部署 ID、时间和自定义域。确保后续 main 推送走同一 Pages Git 集成。
4. 严格 CSP 默认禁止外部脚本和外联。应用未接入事件统计。核实现有 Cloudflare Web Analytics 是否实际运行及隐私说明是否一致。若自动注入被 CSP 阻止，记录为待处理，不擅自放宽策略、重复插码或改根域。GSC 仅在单独获准后验证本子域 URL prefix 并提交生产 sitemap。

## 4. 验证命令

下列离线构建用保留示例域名，不会部署。使用 Node 24、Python 3、curl、xmllint 和 Playwright Chromium。已有 Chrome 可设置 PW_CHANNEL=chrome。

```sh
npm ci
npx playwright install chromium
npm run check
node scripts/verify-site.mjs --preview
CF_PAGES_BRANCH=main NEXT_PUBLIC_SITE_MODE=production NEXT_PUBLIC_SITE_ORIGIN=https://inspector.example.com npm run build
node scripts/verify-site.mjs --production https://inspector.example.com
npm run test:e2e -- tests/e2e/audit-flow.spec.ts
```

生产部署后，在本地终端将 SITE_ORIGIN 设置为用户授权的实际 origin，再执行以下只读检查。脚本请求五个页面、robots、sitemap 和一个不存在的路径。检查最终 200/404、响应头、唯一标题、描述、H1、canonical 和 sitemap 集合。脚本不会发送 Feed。失败时先记录具体响应，不通过关闭校验消除错误。

```sh
node scripts/verify-site.mjs --live "${SITE_ORIGIN:?Set the approved HTTPS origin first}"
```

## 5. QA-16 与回滚

- 桌面和窄屏分别打开主站，用 Try sample files，确认范围，运行比较。应得到 2 商品、3 评论、3 关联、1 个 Offer 引用。直接命中、父组歧义、Brand+MPN 候选各 1。检查筛选、详情、复制摘要、CSV 真下载、返回、重置。再用 fixtures/synthetic/ 中的 CSV 和 XML 走选文件路径，核对结果。尽可能补真机。
- 检查 Worker 能加载，无 CSP 和脚本错误，文件内容、文件名和标识没有进入请求、浏览器存储或遥测。禁止使用真实商户文件。复核主站与别名、预览、监控及 GSC 授权状态。未做的检查保持待验。
- 遇到白屏、外传、错配、错误索引或下载失败，停止发布。在已授权范围内恢复上一个成功的 Pages 部署及其环境配置，重新检查。首发无历史版本时暂停公开入口并报告，不删除项目或改动无关 DNS。
- 回传主机、Git SHA、CI 链接、部署 ID、时间、检查命令输出、合成结果和未决项。仅在完整证据齐全时勾选 [QA-16](acceptance.md)。后续观察按 [实验计划](release.md) 执行。
