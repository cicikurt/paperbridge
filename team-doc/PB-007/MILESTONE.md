# PB-007 Milestone 与 Coding Agent 待办

按 [Issue #7](https://github.com/cicikurt/paperbridge/issues/7) 和 [技术方案](README.md) 执行。先在真实 Chrome MV3 包跑通无配置入口，再验证 App Check，随后执行固定公开查询，最后验证 Google Search Grounding。每项达到通过条件后勾选。缺项目配置、配额或真实响应时，记录阻塞并保留对应待办。

## 你需要做的 Firebase 控制台配置

操作路径与字段对照见 [Firebase 配置手册](FIREBASE-SETUP.md)。第 1 至 3 项可以现在准备，第 4 项等 coding agent 跑出调试页，第 5 项在验证 Grounding 前确认。

- [x] **选择开发项目并注册 Web App**。在「项目设置 → 常规 → 您的应用」选择现有开发 Web App，或通过「添加应用 → Web」注册一个。
- [ ] **启用 AI Logic 和 App Check**。在「AI Services → AI Logic」选择 **Gemini Developer API**。到「Security → App Check → APIs」确认 **Firebase AI Logic** 为 `Enforced`。若现有开发项目尚未强制，先核对该设置对同项目应用的影响，再由项目管理员操作。
- [x] **准备三项 Web 配置**。从「您的应用 → Web App → SDK setup and configuration → Config」取得 `projectId`、`apiKey`、`appId`，按手册放入实施 checkout 的 `apps/extension/.env.local`。使用该 Web App 的客户端 `apiKey`。
- [x] **登记测试 profile 的 debug token**。等实际扩展调试页生成 token 后，在「Security → App Check → Apps → 此 Web App 的三点菜单 → Manage debug tokens」登记。只登记预定的实验 profile，留一个未登记 profile 做对照。token 通过私密渠道处理，复现结束后撤销临时登记。
- [ ] **确认 Grounding 的计费与限额**。查开发项目账单和模型配额。技术方案的候选是 `gemini-3.5-flash-lite`，其 Google Search Grounding 需要 API 付费档。是否升级 Blaze 由项目所有者决定。未获准时可先完成基础云调用，Grounding 保留待验收。 [Gemini 模型价格](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite)

## 1. 打通实际扩展入口与固定请求

- [x] **核对基线**。查看 `git status --short`、当前 Issue、锁文件、`PublicQuery` 合同、现有 `local-ai.ts` 和 WXT manifest。沿用实际入口及依赖版本，工作集中在公开诊断页和适配器。缓存、Chrome 测试 profile 和临时证据优先放 D 盘。
- [x] **跑通无配置版本**。从真实侧栏打开独立公开诊断页。复用 `validatePublicQuery`、一个目录项和固定模板，在发送前展示实际文字与 provider。分别加载发布包和无配置调试包，确认缺配置时有提示，公开操作不发请求，手动流程仍可用。校验失败、未知目录项和用户取消都停在网络调用之前。

## 2. 验证 App Check 调试

- [x] **接独立初始化**。仅在 `pb007-debug` 构建的公开诊断页启用 Firebase debug mode，再导入并初始化 App Check。按技术方案使用独立命名的 Firebase App 和无远程脚本的 provider 初始化，保留 MV3 CSP。正式构建不启用 debug，私人推理继续走 `ONLY_ON_DEVICE`。
- [x] **验证未登记与已登记两种结果**。用配好 Web App 的打包扩展，从未登记 profile 取得浏览器生成的 token，并记录实际交换失败或受保护调用被拒绝。由管理员登记其中一个 profile，再从该 profile 复测 token 交换，另一未登记 profile 留作对照。运行结果见下表；控制台 `Enforced` 标签另行核对。日志及截图省略 token、请求认证头与完整配置。

**通过条件**为同一开发项目下，实际扩展中的未登记 profile 被拒绝，已登记 profile 能取得 App Check token。第 3 步再确认该 token 对应的受保护 AI Logic 调用成功。

## 3. 验证公开云调用与数据边界

- [x] **跑通单次公开云请求**。从已登记 profile 显式发送一条固定公开问题。使用 Gemini Developer API 和 `ONLY_IN_CLOUD`，先以项目可用的模型验证基础连通，再按第 4 步开启搜索。记录脱敏端点、模型 ID、实际响应和可读的 `IN_CLOUD` 来源。确认未登记 profile 路径无法取得结果，记录拒绝发生的阶段。
- [x] **核对真实出站内容**。在虚构私人笔记和演示 DOM 中分别放置 canary。从实际侧栏路径触发同一公开请求，在浏览器中检查 URL、请求体和相关字段，确认只有批准的模板及 SDK 所需字段，两个 canary 均未出现。对附加自由文本、URL 或未知目录项输入，验收结果为本地拒绝且无出站。避免保存含认证信息的原始 HAR。
- [x] **复现超时与配额提示**。在实际扩展验证网络超时，界面须结束等待并忽略迟到响应。用测试替身验证 429 的提示与手动重试行为。需要真实配额证据时，在受控开发项目使用已批准的低限额复现，记录实际 provider 回应。按实际来源标明模拟和真实结果，避免自动反复请求。

## 4. 验证真实 Grounding 与展示

- [ ] **取得真实 Grounding 响应**。在计费与配额确认后，用支持搜索的模型为同一条批准的公开模板开启 `googleSearch`。记录实际模型、检索时间、`groundingMetadata`、来源和 `searchEntryPoint` 是否存在。普通云回答、缺来源或无实际 Grounding 元数据的场景留待补验。
- [ ] **在扩展内验证展示与保留边界**。核对回答、来源、检索时间，以及存在时的 Google Search Suggestions，检查样式、可点击链接和隔离。外部 HTML/CSS 在脚本禁用的隔离容器中展示。缺来源时显示未查证状态，隔离或 provider 要求无法满足时暂停公开展示。结果只用于当前查询，检查其未进入 Wiki、记忆或可复用规则。

## 5. 复查和交接

- [x] **检查实际包及回归**。核对公开诊断页到校验、App Check、云出站、渲染和错误提示的完整路径。核对最终 manifest、公开与私人入口的依赖边界和发布包中的 debug 开关。运行受影响测试、`pnpm typecheck`、`pnpm build:extension` 与 `git diff --check`，记录实际结果。
- [ ] **交付可复现证据**。记录提交、Chrome／OS／SDK、构建或安装步骤、provider／模型、App Check 对照、canary 检查、超时／429 和 Grounding 展示。写清评委如何用独立 profile 生成 token、谁负责登记和撤销。分别记录开发调试、Grounding 和生产 App Check 验收状态。生产路径待验证时，公开构建保持云查证不可用。

## 实测记录

2026-11-16：基于远程 `main` `2b6c3e4`，分支 `codex/pb-007-public-cloud`。Windows `10.0.26100`、Google Chrome `157.0.8103.78`、Node `24.21.0`、pnpm `11.25.0`、WXT `0.21.5`、Firebase JS `13.3.0`。Chrome 测试使用 D 盘独立 profile 和实际 MV3 包；验收证据不含原始 HAR 或认证信息。

| 实测记录 | 实际结果与证据 |
| --- | --- |
| 无配置和非法输入 | Chrome 实际包从 `sidepanel.html` 点击 **Public lookup**。无配置调试包提示缺配置，发布包提示未开放；均禁用发送与 App Check，关闭诊断页前外发请求为零。3 项适配器测试验证附加自由文本、URL、未知目录项在初始化 Firebase 前拒绝。 |
| App Check 未登记拒绝与已登记通过 | Chrome 两个 profile 的真实 SDK 请求均访问 `POST content-firebaseappcheck.googleapis.com` 的 `exchangeDebugToken`，未登记时返回 `HTTP 403 / appCheck/fetch-status-error`，没有访问 AI Logic。同一测试 profile 登记后交换通过，可继续访问 AI Logic；控制台 `Enforced` 状态待确认。 |
| 基础云调用与实际请求 canary 检查 | Firebase AI Logic / Gemini Developer API，`gemini-3.5-flash-lite`。开发项目启用 AI Logic 后，同一已登记 profile 在 `POST firebasevertexai.googleapis.com` 得到 **HTTP 200 / `IN_CLOUD`**；回答说明全日制与非全日制等常见在读状态，页面明确标为未查证。实际请求的 `contents` 只包含预览文本；URL、请求头和请求体均未发现虚构私人笔记及原始 demo DOM 中的 canary。普通请求的 SDK 字段为 `generationConfig` 和 `safetySettings`，Grounding 请求另外包含 `tools.googleSearch`。 |
| 超时及 429（注明真实或模拟） | 真实 Chrome 扩展包 + 模拟 SDK 网络：返回 `HTTP 429` 后允许手动重试，无自动重试；延迟第二次响应后 20 秒结束等待，迟到结果未更新页面。真实 Grounding 请求也观察到 `HTTP 429 / RESOURCE_EXHAUSTED`；未压测项目。 |
| 真实 Grounding、来源和 Search Suggestions 展示 | 真实 Chrome 扩展包 + 合成响应：显示来源、引用片段、接收时间，隔离容器的样式和链接跳转通过，含脚本的组件会停在诊断提示。真实请求从 API 启用前的 `SERVICE_DISABLED` 进到 `HTTP 429 / RESOURCE_EXHAUSTED`，仍未取得 `groundingMetadata`。待项目计费档位和可用配额确认后复测真实组件。结果仅由诊断页临时持有。 |
| 评委复现与生产 App Check 状态 | [复现、登记和撤销步骤](FIREBASE-SETUP.md#3-在实际扩展里登记-app-check-debug-token)。生产证明路径未验证，发布包未启用 debug，未申请 Firebase host 权限，公开云查证保持不可用。 |

运行：`pnpm install --frozen-lockfile --store-dir ../cache/pnpm-store`、`pnpm typecheck`、`pnpm test --pool=threads`（42 项）、`pnpm build:extension`、`pnpm build:extension:pb007`、`pnpm lint`、`pnpm check:deps`、`git diff --check`。Windows 当前执行环境不允许 Vitest 默认 fork worker，使用 threads。现有 Playwright 断言在本地独立 demo 端口和已安装 Chrome 上通过 6 项；临时运行配置替换了默认浏览器加载方式和端口。实测诊断使用正式及调试包直接生成的 manifest，网络替身仅用于明确标注的模拟用例。
