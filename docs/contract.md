# 双 Feed 诊断合同 v1

本页是开发、测试和 UI 共用的判定依据。实现进度见 [验收表](acceptance.md)。本地快照结论不能推断 Google 是否接纳、星级是否出现或聚合商实际提交了什么。

## 输入边界

- 同一商户、market、language 和 feed label，两份同范围快照。用户明确确认，默认不猜国家，不用评论语言推断商品市场。已知混合范围或不一致时要求拆分，阻止对账。文件更换后重新确认。
- 每份最多 20,000,000 字节，商品最多 10,000 条，review-product 关联最多 20,000 条。按字节预拒绝，解析中及早停止。禁止截断后给全量结论。UTF-8 严格解码，可含 BOM，拒绝声明冲突、二进制和非 UTF-8。空文件或零有效记录无比例。
- 以根、命名空间及列识别文件，不能只看后缀。RSS 2.0 读取 rss/channel/item 下 URI 为 http://base.google.com/ns/1.0 的字段，前缀可变。商品 CSV/TSV 精确识别表头 id（必需）、gtin、brand、mpn、item_group_id、link、sku（显式才用）。其他列忽略，重复目标列拒绝。支持引号、转义双引号、逗号、换行和 CRLF。CSV 只作为工具输入。
- [Google Product Reviews XML](https://developers.google.com/product-review-feeds/schema/) 2.5 读取 feed/version，按 feed/reviews/review/products/product 顺序，读取 product_ids 下各容器的全部值及同级 product_url。2.4 单独只读且醒目标旧。未知版本、错误层级、错放文件、缺必需字段或重复商品 id/review_id 均报告 INPUT_ERROR。重复商品主键与多个关联合法复用商品应区分。reviewer 和 content 可检查存在性，立即丢弃值。
- 当前 M1 解析引擎已接入，禁止把 XML 作为 HTML 渲染。仅 CI 对合成样例做官方 XSD 验证，前端继续标注 “Structural checks only. Full XSD validation is not included.”。
- 依赖与安全策略（精确锁版本）：
  - XML 解析：`saxes@6.0.0`（许可证 `ISC`，解包体积 `163,774` 字节，唯一运行时依赖 `xmlchars@^2.2.0`，内置 TS 类型）。使用 `new SaxesParser({ xmlns: true, position: true, fragment: false })`。共享读取函数 `readAndDecodeUtf8` 先于解析检查文件大小（`<= 20,000,000` 字节）、UTF-8 严格解码、空文件、NUL 字节与 `<!DOCTYPE`/`<!ENTITY`（`UNSAFE_XML`），并剥离单个前导 UTF-8 BOM；解析器内再监听 `doctype` 立即中止（`UNSAFE_XML`），监听 `xmldecl` 拒绝非 UTF-8 声明（`ENCODING`），监听 `error` 并调用 `parser.close()` 报告带行列号的 `INVALID_XML`。`saxes` 不加载外部实体、不展开自定义实体（仅保留 XML 标准预定义与数字字符转义）。流式强制限制嵌套深度 `MAX_XML_DEPTH = 32`（`NESTING_LIMIT_EXCEEDED`）、单节点文本长度 `MAX_NODE_CHARS = 100,000`（`NODE_SIZE_LIMIT_EXCEEDED`）、商品上限 `10,000`（`PRODUCT_LIMIT_EXCEEDED`）与关联上限 `20,000`（`RELATION_LIMIT_EXCEEDED`），触发即中止。
  - CSV/TSV 解析：`papaparse@5.7.2`（许可证 `MIT`，解包体积 `555,700` 字节，0 运行时依赖）+ `@types/papaparse@5.5.3`（开发依赖）。仅基于首个非空物理表头行检测 `\t` 或 `,` 分隔符；配置 `header: false, dynamicTyping: false, skipEmptyLines: false, worker: false`，使用 `step(results, parser)` 流式解析并基于游标统计精确 1-based 物理行号（跨空行与嵌入换行不偏移）；遇到引号错误（`INVALID_CSV`）、列数不匹配（`ROW_COLUMN_MISMATCH`）或超过 `10,000` 数据行（`PRODUCT_LIMIT_EXCEEDED`）立即 `parser.abort()`。
- 文件级失败和重复主键阻止完整结果，仅给固定错误码、位置与建议。可定位且有唯一关联键的行级错误归 INPUT_ERROR。不可定位的错误单独列出，不能捏造关联。缺少匹配证据与缺少必需结构字段分开处理。

## 单位与证据

[types.ts](../lib/feed/types.ts) 为最小模型。标识符全程字符串，不转数字、不丢前导零、不改大小写。不同 ID 的语义不得互换。review_id 与 productIndex（从 0 开始，界面显示 +1）共同标识关联，避免简单拼接引起碰撞。

1. 商品侧建立 byOfferId、byGTIN、byBrandMpn、bySku、byGroup、byUrl 多值 Map。保留商品源顺序及重复键，不能后写覆盖。复合键用嵌套 Map 或无碰撞序列化。预期复杂度 O(商品及标识数 + 关联及引用数 + 返回候选数)。UI 限制每页展示数量并显示总数，报告不丢候选。
2. 按字段收集候选集合并保留来源、原文、变换、命中对象和未命中项。Offer ID 只按原文完全一致直接判定。[空格规则](https://support.google.com/merchants/answer/6324405) 仅作旁证，记录前后和连续空格变换。空格折叠碰撞必须告警并归歧义。仅大小写差异告警，不自动命中。禁止截断、去前缀、子串或标题模糊匹配。
3. GTIN 仅 ASCII 数字，长度 8/12/13/14。去掉末位后自右向左分别乘 3、1 交替求和，校验位为 (10 - sum % 10) % 10。合法后左补零至 14 位比较，原串保留。例 036000291452 与 00036000291452 同键，036000291453 无效。无效值单列原因，不作强证据。
4. Brand 和 MPN 必须成对精确匹配。多个未明配对的值不做笛卡尔积强配。SKU 要求两侧显式且同来源，不能由 id 或 MPN 推得。URL 只解析不访问，保留 query、variant、locale 和路径，不加载图片。父组 ID 和父路径不能代表变体。标题不参与绑定。

## 单关联决策顺序

先收集所有证据，再依下表自上而下取一个主状态。每个独立原因保留，禁止短路后忽略冲突。严重程度、原因码和用户建议分别维护。

| 命中条件 | 主状态 | 下一步 |
|---|---|---|
| 关联本身结构非法 | INPUT_ERROR | 修源文件，阻断不可信总计 |
| 有效强证据互斥，例如直接 ID 指向 A，唯一合法 GTIN 指向 B | CONFLICT | 对照两侧原值，不自动修复 |
| 部分 Offer 引用失配、空格碰撞、重复 GTIN、多候选不能消歧、只有父组或父路径 | AMBIGUOUS | 展开候选与未命中引用，手动核实 |
| 所有引用的原文 Offer ID 各自唯一且无冲突 | EXACT_OFFER_ID | 逐一显示全部直接关系 |
| 无直接命中，合法唯一 GTIN 且无冲突 | EXACT_GTIN_CANDIDATE | 确认商品与变体 |
| 无以上命中，Brand+MPN 唯一且无冲突 | BRAND_MPN_CANDIDATE | 人工确认字段和来源 |
| 仅显式同源 SKU 或保留变体的 URL 给出可能对象 | AMBIGUOUS，原因 WEAK_ONLY | 标注弱证据，显示候选数，即使只有一个也不自动确认 |
| 没有可用对象 | UNMATCHED | 检查快照范围及标识来源 |

七枚举未单列弱候选，WEAK_ONLY 为本项目保守约定。父组旁证与确定变体兼容时，不单因其存在而否决精确 ID。单个 product 明示 A、B 两个不同合法 Offer 引用时，不能因候选数为二就判冲突。逐个校验并保留源顺序，强证据落在引用集合外才构成冲突。一个命中一个缺失时归歧义，全部未命中但其他证据可用时保留缺失原因再按候选等级处理。

## 统计和导出

- 商品数、去重有效评论数、关联数、原始 Offer 引用数分别报告。每个可处理关联只有一个 Finding，七状态数量之和等于关联数，不能按候选数翻倍。直接覆盖按去重直接命中的商品 ID 单列。未直接覆盖列表包含只有候选的商品，另标是否存在候选。无有效分母或全局错误时显示原因，不显示百分比。
- 基准输入 [expected.json](../fixtures/synthetic/expected.json) 的两个商品、三条评论对应三个关联、一个引用，直接覆盖 MUG-001。R-002 为一星，必须保留两个变体候选。R-003 只能给人工候选。
- CSV 为诊断报告。建议列 record_type、review_id、product_index、status、severity、reason_codes、source_fields、raw_ids、transforms、candidate_offer_ids、next_step。一个 relation 一行，列表用 JSON 数组并正确 CSV 转义。未覆盖商品和输入错误用独立 record_type，按类型分别核对。全量导出不受筛选影响。摘要仅含数量、原因和动作。
- 全字段按文本安全转义，双引号加倍、含换行正确包裹。首字符 = + - @ Tab CR LF 及前置空白后的危险前缀加单引号保护，前导零与超长数字亦保护。明确提示导出有文本保护，单纯 CSV 引号不能防公式。不得输出姓名、邮箱、正文、文件名或含敏感参数的 URL。仅用户点击时保存，回收 Blob URL。文件和分析结果不得进入网络、日志、URL、缓存、localStorage、IndexedDB 或遥测。

## 发布审查补充

- 直接命中仍检查空格折叠碰撞。多个有效 GTIN 各自落在明确列举的多个 Offer ID 内时可兼容，越界则冲突。ASIN 允许出现但不参与判断。重复主键字段、错误命名空间、空 Offer 引用不能静默通过。
- 每次对账最多 250,000 条证据到商品的链接（每个字段单独计），单商品 URL 最多 64 个非空路径段。超限中止整次对比并提示拆分，防止大组重复展开耗尽内存。详情展示前 50 个候选，完整 ID 见 CSV。
- 范围确认包含相同 feed label。复制摘要排除自由文本标签与 ID。CSV 对邮箱形态标识脱敏，原始输入不改写。
