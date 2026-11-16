# PB-007 Milestone 与 Coding Agent 待办

本阶段验收 [Issue #7](https://github.com/cicikurt/paperbridge/issues/7) 中的免费档范围。真实 Chrome MV3 扩展已验证无配置、App Check 和固定公开查询。真实 Google Search Grounding 等待比赛额度，复验清单见第 4 节。生产 App Check 由发布验收 [PB-035](../../issues/PB-035.md) 跟进。技术设计见 [README](README.md)。

## 你需要做的 Firebase 控制台配置

操作路径与字段对照见 [Firebase 配置手册](FIREBASE-SETUP.md)。需要复现时，在各自的测试项目和 Chrome profile 中逐项执行。

- [x] **选择开发项目并注册 Web App**。在「项目设置 → 常规 → 您的应用」选择现有开发 Web App，或通过「添加应用 → Web」注册一个。
- [x] **启用 AI Logic 和 App Check**。开发项目选择 **Gemini Developer API**。控制台「App Check → API → Firebase AI Logic」显示「基本 - 已强制执行」。
- [x] **准备三项 Web 配置**。从「您的应用 → Web App → SDK setup and configuration → Config」取得 `projectId`、`apiKey`、`appId`，按手册放入实施 checkout 的 `apps/extension/.env.local`。使用该 Web App 的客户端 `apiKey`。
- [x] **登记测试 profile 的 debug token**。等实际扩展调试页生成 token 后，在「Security → App Check → Apps → 此 Web App 的三点菜单 → Manage debug tokens」登记。只登记预定的实验 profile，留一个未登记 profile 做对照。token 通过私密渠道处理，复现结束后撤销临时登记。
- [x] **核对本次开发项目套餐**。控制台显示 Spark 免费档，项目与实测配置一致。`gemini-3.5-flash-lite` 的 Google Search Grounding 待比赛额度确认。 [Gemini 模型价格](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite)

## 1. 打通实际扩展入口与固定请求

- [x] **核对基线**。查看 `git status --short`、当前 Issue、锁文件、`PublicQuery` 合同、现有 `local-ai.ts` 和 WXT manifest。沿用实际入口及依赖版本，工作集中在公开诊断页和适配器。缓存、Chrome 测试 profile 和临时证据优先放 D 盘。
- [x] **跑通无配置版本**。从真实侧栏打开独立公开诊断页。复用 `validatePublicQuery`、一个目录项和固定模板，在发送前展示实际文字与 provider。分别加载发布包和无配置调试包，确认缺配置时有提示，公开操作不发请求，手动流程仍可用。校验失败、未知目录项和用户取消都停在网络调用之前。

## 2. 验证 App Check 调试

- [x] **接独立初始化**。仅在 `pb007-debug` 构建的公开诊断页启用 Firebase debug mode，再导入并初始化 App Check。按技术方案使用独立命名的 Firebase App 和无远程脚本的 provider 初始化，保留 MV3 CSP。正式构建不启用 debug，私人推理继续走 `ONLY_ON_DEVICE`。
- [x] **验证未登记与已登记两种结果**。用配好 Web App 的打包扩展，从未登记 profile 取得浏览器生成的 token，并记录实际交换失败。由管理员登记其中一个 profile，再从该 profile 复测 token 交换，另一未登记 profile 留作对照。运行结果和控制台状态见下表。日志及截图省略 token、请求认证头与完整配置。

**通过条件**为同一开发项目下，实际扩展中的未登记 profile 被拒绝，已登记 profile 能取得 App Check token。第 3 步再确认该 token 对应的受保护 AI Logic 调用成功。

## 3. 验证公开云调用与数据边界

- [x] **跑通单次公开云请求**。从已登记 profile 显式发送一条固定公开问题。使用 Gemini Developer API 和 `ONLY_IN_CLOUD`，先以项目可用的模型验证基础连通，再按第 4 步开启搜索。记录脱敏端点、模型 ID、实际响应和可读的 `IN_CLOUD` 来源。确认未登记 profile 路径无法取得结果，记录拒绝发生的阶段。
- [x] **核对真实出站内容**。在虚构私人笔记和演示 DOM 中分别放置 canary。从实际侧栏路径触发同一公开请求，在浏览器中检查 URL、请求体和相关字段，确认只有批准的模板及 SDK 所需字段，两个 canary 均未出现。对附加自由文本、URL 或未知目录项输入，验收结果为本地拒绝且无出站。避免保存含认证信息的原始 HAR。
- [x] **复现超时与配额提示**。在实际扩展验证网络超时，界面须结束等待并忽略迟到响应。用测试替身验证 429 的提示与手动重试行为。需要真实配额证据时，在受控开发项目使用已批准的低限额复现，记录实际 provider 回应。按实际来源标明模拟和真实结果，避免自动反复请求。

## 4. 额度获批后的 Grounding 复验

比赛的 Google Quota Account 申请已提交，等待审核。获批后在额度账号下新建临时测试项目。主参赛项目使用 Spark。 [活动额度说明](https://firebasehybridaihackathon.devpost.com/resources)

- [ ] 确认临时账号可用期内包含 `gemini-3.5-flash-lite` 的 Google Search Grounding。按 [配置手册](FIREBASE-SETUP.md) 注册 Web App、启用 Gemini Developer API，并为独立 Chrome profile 登记 App Check 调试令牌。运行 `pnpm build:extension:pb007`，加载调试包。
- [ ] 从侧栏打开 **Public lookup**。先发一次不带搜索的固定公开查询，确认 `IN_CLOUD`。再勾选 **Enable Google Search Grounding**，发送同一个问题。遇到 429 时记录脱敏状态与错误码，核对账号、模型和额度后再手动重试。
- [ ] 在实际响应中确认 `groundingMetadata` 和至少一条可点击来源，记录模型、UTC 时间、来源以及 `searchEntryPoint` 是否存在。核对来源对应的引用片段与页面展示。普通云回答、空元数据或无来源的响应留作失败或待验证记录。
- [ ] 如果返回 Google Search Suggestions，核对完整样式和链接打开行为，并确认容器不执行提供方脚本。展示不符合提供方要求时维持诊断提示。重新打开诊断页后确认上一次结果未恢复，核对结果未进入 Wiki、记忆或可复用规则。供 [PB-028](../../issues/PB-028.md) 使用。 [官方展示要求](https://firebase.google.com/docs/ai-logic/grounding-google-search)
- [ ] 将脱敏结果补到此页，撤销临时调试令牌。若比赛额度未覆盖 Grounding，继续保留待验，另由项目所有者决定是否使用独立计费测试项目。

## 5. 复查和交接

- [x] **检查实际包及回归**。核对公开诊断页到校验、App Check、云出站、渲染和错误提示的完整路径。核对最终 manifest、公开与私人入口的依赖边界和发布包中的 debug 开关。运行受影响测试、`pnpm typecheck`、`pnpm build:extension` 与 `git diff --check`，记录实际结果。
- [x] **交付免费档复现步骤**。本页记录 Chrome、OS、SDK、provider、模型、App Check 对照和数据边界。评委可按配置手册在独立 profile 生成令牌，由测试项目管理员登记并在复验后撤销。真实 Grounding 证据按第 4 节补充。

## 实测记录

2026-11-16：基于远程 `main` `2b6c3e4`，分支 `codex/pb-007-public-cloud`。Windows `10.0.26100`、Google Chrome `157.0.8103.78`、Node `24.21.0`、pnpm `11.25.0`、WXT `0.21.5`、Firebase JS `13.3.0`。Chrome 测试使用 D 盘独立 profile 和实际 MV3 包；验收证据不含原始 HAR 或认证信息。

| 实测记录 | 实际结果与证据 |
| --- | --- |
| 无配置和非法输入 | Chrome 实际包从 `sidepanel.html` 点击 **Public lookup**。无配置调试包提示缺配置，发布包提示未开放；均禁用发送与 App Check，关闭诊断页前外发请求为零。3 项适配器测试验证附加自由文本、URL、未知目录项在初始化 Firebase 前拒绝。 |
| App Check 未登记拒绝与已登记通过 | Chrome 两个 profile 对照。未登记的 `exchangeDebugToken` 返回 `HTTP 403 / appCheck/fetch-status-error`，没有访问 AI Logic。已登记 profile 能取得 token 并继续访问 AI Logic。配置对应的 Spark 项目控制台显示「基本 - 已强制执行」。 |
| 基础云调用与实际请求 canary 检查 | Firebase AI Logic / Gemini Developer API，`gemini-3.5-flash-lite`。开发项目启用 AI Logic 后，同一已登记 profile 在 `POST firebasevertexai.googleapis.com` 得到 **HTTP 200 / `IN_CLOUD`**；回答说明全日制与非全日制等常见在读状态，页面明确标为未查证。实际请求的 `contents` 只包含预览文本；URL、请求头和请求体均未发现虚构私人笔记及原始 demo DOM 中的 canary。普通请求的 SDK 字段为 `generationConfig` 和 `safetySettings`，Grounding 请求另外包含 `tools.googleSearch`。 |
| 超时及 429（注明真实或模拟） | 真实 Chrome 扩展包 + 模拟 SDK 网络：返回 `HTTP 429` 后允许手动重试，无自动重试；延迟第二次响应后 20 秒结束等待，迟到结果未更新页面。真实 Grounding 请求也观察到 `HTTP 429 / RESOURCE_EXHAUSTED`；未压测项目。 |
| 真实 Grounding、来源和 Search Suggestions 展示 | 真实 Chrome 扩展包 + 合成响应：显示来源、引用片段、接收时间，隔离容器的样式和链接跳转通过，含脚本的组件会停在诊断提示。真实请求从 API 启用前的 `SERVICE_DISABLED` 进到 `HTTP 429 / RESOURCE_EXHAUSTED`，仍未取得 `groundingMetadata`。待项目计费档位和可用配额确认后复测真实组件。结果仅由诊断页临时持有。 |
| 评委复现与生产 App Check 状态 | [复现、登记和撤销步骤](FIREBASE-SETUP.md#3-在实际扩展里登记-app-check-debug-token)。生产证明路径未验证，发布包未启用 debug，未申请 Firebase host 权限，公开云查证保持不可用。 |

运行 `pnpm install --frozen-lockfile --store-dir ../cache/pnpm-store`、`pnpm contracts:generate`（生成文件无差异）、`pnpm typecheck`、`pnpm test --pool=threads`（42 项）、`pnpm build`（扩展和 demo）、`pnpm build:extension:pb007`、`pnpm lint`、`pnpm check:deps` 和 `git diff --check`。在 Windows 用 threads 运行 Vitest。现有 Playwright 断言在独立 demo 端口和本机 Chrome 上复跑通过 6 项，临时配置只替换浏览器加载方式和端口。Spark 实测复跑得到未登记 403、已登记 200，以及发布包发送控件关闭且无外发。网络替身仅用于标为模拟的用例。
