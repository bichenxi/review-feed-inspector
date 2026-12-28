# M0 基线记录

2026-12-28 在 macOS arm64、Node 24.4.0、npm 10.9.7、Chrome 157.0.8103.79 执行。本页记录脚手架结果，不代表完整 P0 验收。

| 命令/检查 | 实测结果 |
|---|---|
| PW_CHANNEL=chrome npm run check | lint、类型生成、tsc、单测、合成 XSD、静态导出、浏览器测试全部通过 |
| Vitest | 1 个文件，8 项通过。UTF-8 BOM、空白、错误字节、NUL、DTD、实体声明、超限先拒绝、读取失败脱敏 |
| npm run test:schema | fixtures/synthetic/reviews.xml validates，Google 2.5 XSD 的 SHA-256 固定在 scripts/check-schema.mjs |
| next build | out/ 含首页、隐私、图标、robots.txt、404 和 _headers |
| Playwright | 375×900、1280×900，各 3 个用例，共 6 项通过。检查键盘激活示例、Worker 返回、noindex、重置、隐私导航、DTD 拒绝、替换、请求限制、Worker 加载时取消和重选同文件 |
| npm audit | 本次报告 0 条已知漏洞。ESLint 9 已停止支持，因当前 Next 配置的多个插件 peer 版本上限为 9，暂锁 9.39.5，升级时一起验证 |

## 发现并修复

- 重复构建时 TypeScript 将 out/ 内生成的 Worker 资源再次纳入类型检查。已排除生成目录，重复执行通过。
- 双视口并发时 Python 默认服务器重置多个静态 JS 请求，键盘示例操作失败。已增大本地服务请求队列，加载全局预览响应头，React 就绪前禁用控件。前两个浏览器用例在两个视口重复四轮全部通过，随后增加取消用例并重跑完整检查。

## 仍未验证

合成 XSD 通过只说明样例结构。尚无真实匹配引擎、实际导出的诊断 CSV、浏览器完整结构校验、性能实测或生产环境结果。浏览器网络断言仅覆盖现有预检路径。移动视口使用桌面 Chrome 模拟。详见 [QA 清单](acceptance.md)。
