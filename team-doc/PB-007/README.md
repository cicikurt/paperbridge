# PB-007 公开云查证与 App Check 技术方案

基线为 2026-11-16 拉取的 [`main`（`2b6c3e4`）](https://github.com/cicikurt/paperbridge/commit/2b6c3e408f209f13a9d9b0f79b51171718352213)。PB-007 要在拟交付的 Chrome MV3 扩展中验证一条独立的 Firebase 公开查询，取得 App Check、请求边界、模型和 Grounding 展示的证据。PB-027 扩充公开目录与 broker，PB-028 完善结果和错误展示，PB-029 维护独立的可复用规则。 [Issue #7](https://github.com/cicikurt/paperbridge/issues/7) · [控制台配置手册](FIREBASE-SETUP.md)

## 基线代码

- 扩展锁定 Firebase JS SDK `13.3.0` 和 WXT `0.21.5`。`apps/extension/lib/local-ai.ts` 使用 `ONLY_ON_DEVICE`，成功时要求 `ON_DEVICE`。它从表单快照和本地事实组装私人请求，继续由 PB-005 验收。公开适配器使用独立初始化和入口。 [本地推理入口](https://github.com/cicikurt/paperbridge/blob/2b6c3e408f209f13a9d9b0f79b51171718352213/apps/extension/lib/local-ai.ts)
- `@paperbridge/contracts` 已提供 `PublicQuery` 和 `validatePublicQuery`。可用组合为 `schemaVersion: 1`、`formRef: "demo-admissions"`、`questionRef: "status-definition"`，`language` 为 `zh` 或 `en`。未知字段、自由文本和 URL 由现有校验器拒绝。当前扩展尚无实际公开请求入口。 [共享合同](https://github.com/cicikurt/paperbridge/blob/2b6c3e408f209f13a9d9b0f79b51171718352213/packages/contracts/CONTRACT.md)
- 实测通过 D 盘缓存冻结安装、`pnpm build:extension`，以及 `pnpm exec vitest run tests/core.test.ts tests/fixtures.test.ts --pool=threads`（21 项通过）。无配置构建的 manifest 为 MV3，权限为 `sidePanel`、`activeTab`、`scripting`，无 `host_permissions` 或 `content_security_policy` 自定义项。App Check、付费配额、联网与 Grounding 均待实测。

## 1. 最小公开请求链路

从真实侧栏提供一个明确的「公开查证」入口，打开同一扩展包内独立的公开诊断页。该页具有独立 JS 上下文，只接收固定目录引用，无需共享侧栏的内存状态。先用该页证明云链路，再将已验证的边界交给 PB-027／028。

1. 用 `validatePublicQuery` 校验输入，再按目录 ID 和语言查出版本固定的公开模板。首个问题只解释公开表单用语，例如要求查询高校对「当前在读学生身份」的一般说明并引用公开来源。城市、机构、网址等内容只有通过已审查的模板进入请求。在点击发送前显示**实际将发送的文字**与云提供方。
2. 独立适配器接收 `PublicQuery`，从已验证的目录项新建请求。保持与 `local-ai.ts`、MemoryStore、DOM、表单快照、用户输入和附件模块分离。用户拒绝发送、校验失败或无目录项时停在本地。校验时拒绝附加字段，发送时只用固定模板，避免把完整对象直接序列化给模型。
3. 使用独立命名的 Firebase App，先完成 App Check 初始化，再使用 `getAI(app, { backend: new GoogleAIBackend() })`。首选候选模型 `gemini-3.5-flash-lite`。Firebase 当前的 Grounding 列表包含它，实际项目的模型可用性和配额以控制台及请求结果为准。采用 Firebase JS SDK `13.3.0` 的显式云模式 `InferenceMode.ONLY_IN_CLOUD`，把 `model` 和 `tools: [{ googleSearch: {} }]` 放进 `inCloudParams`。记录实际发送的模型 ID、端点和可用的 `IN_CLOUD` 来源。 [Firebase Grounding API](https://firebase.google.com/docs/ai-logic/grounding-google-search) · [Web 推理模式](https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options)
4. 给调用设置有限等待时间。SDK `getGenerativeModel` 的第三个参数支持 `RequestOptions.timeout`。页面等待 App Check 及请求结果也要有截止时间，同一时刻只允许一次请求，过期响应不更新 UI。401／403 优先区分配置和 App Check，429 区分配额、计费资格与过载，其他网络错误保留可理解的重试入口。超时只说明客户端未等到结果，云侧可能已经执行。 [Firebase 错误码](https://firebase.google.com/docs/ai-logic/error-codes)

出站网络从打包的扩展页发起。`pb007-debug` 的 manifest 只增加锁定 SDK 使用的 `content-firebaseappcheck.googleapis.com` 和 `firebasevertexai.googleapis.com` 两个 HTTPS host 权限。发布包不申请这些权限，仍保留 `activeTab` 的页面访问边界。 [Chrome 扩展跨域请求](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests)

## 2. App Check：本地证明与发布条件

在锁定的 SDK 中，`ReCaptchaEnterpriseProvider` 初始化会加载远程 `enterprise.js`。普通 MV3 扩展页的脚本 CSP 禁止此路径，单独取得 site key 或扩展 ID 都不能解决执行限制。保留 MV3 的脚本限制。 [Chrome MV3 CSP](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy) · [Firebase reCAPTCHA Enterprise provider](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider)

| 环境 | 方案与通过证据 |
| --- | --- |
| 本地诊断 | 在**仅用于调试的公开诊断页**启用 Firebase 官方 debug mode。先设置 `globalThis.FIREBASE_APPCHECK_DEBUG_TOKEN = true` 再动态导入并初始化 App Check。锁定 SDK 的初始化也会调用传入 provider 的 `initialize`。因此该页可用不加载脚本的 `CustomProvider` 占位，其自身取 token 时直接失败，实际 debug token 由 Firebase SDK 生成并向官方服务交换。验证该路径是否可在实际 `chrome-extension://` 页面工作。 |
| 评委复现 | 用相同扩展入口和独立 Chrome 测试配置。在受控、限额的开发项目里由评委本机生成 token，项目管理员登记其 token。用无授权的新 profile 作为对照。复现说明可分发，实际 token 走团队约定的私密渠道并在验证后撤销。 |
| 公开发布 | 需要单独验证生产 attestation。若要保留扩展直连，可评估 Firebase 官方 `CustomProvider` 与可信服务端签发，实际证明和签发策略需评审。独立 HTTPS 页面可评估标准 reCAPTCHA Enterprise，单独跑通 HTTPS 页仅用于定位和验证 Web provider。未验证发布路径时，公开构建保持该云功能不可用。 |

真实 debug 验收至少记录 **Enforced** 状态、已登记 profile 的请求成功，以及未登记 profile 的拒绝。Debug 模式是本地 App Check 验证，发布构建不启用该开关。另开页面也避免 debug 全局变量影响私人推理的 Firebase 初始化。Firebase 项目、Web App、配置值与 token 操作见 [设置手册](FIREBASE-SETUP.md)。 [Web Debug provider](https://firebase.google.com/docs/app-check/web/debug-provider) · [自定义 App Check provider](https://firebase.google.com/docs/app-check/custom-provider)

## 3. Grounding 展示、保留与费用

- 读取 `response.candidates?.[0]?.groundingMetadata`。使用 `groundingChunks` 展示来源，`groundingSupports` 用于对应回答中的引用位置。若提供 `searchEntryPoint.renderedContent`，同一次展示中保留 Google Search Suggestions 的提供方内容、外观和链接行为，并展示检索时间。无真实来源时显示「未取得可核对来源」。 [Firebase Grounding 展示](https://firebase.google.com/docs/ai-logic/grounding-google-search)
- 回答和来源文本按文本节点处理。Search Suggestions 的 HTML/CSS 在独立、脚本禁用的渲染容器验证，无法访问扩展 API、私人页面 DOM 或本地存储。验证真实组件的 CSP、样式及链接是否均符合 provider 要求。若隔离展示未通过，保留调用诊断并暂停面向用户的 grounded 答案展示。 [Chrome 沙箱页](https://developer.chrome.com/docs/extensions/reference/manifest/sandbox) · [Gemini Developer API Grounding 条款](https://ai.google.dev/gemini-api/terms)
- 本任务让结果仅用于当前查询的临时展示，不写进 Wiki、记忆、复用规则、自动索引或训练数据。PB-029 使用团队自建或独立获许可的规则文件。Google 对 Grounding 的服务端处理另有条款，包括为提供功能保留部分输入和输出 30 天，所以固定公开模板是数据边界。 [Gemini API Grounding 数据处理](https://ai.google.dev/gemini-api/docs/zdr)
- 无接地文本的云连通检查与 Grounding 计费分开。开通完整 Grounding 前，由项目所有者在模型价目表和项目账单中确认可用档位。记录 Firebase AI Logic 的每用户 RPM 与 Gemini API 的项目／模型配额，避免自动重试和压测。预算提醒用于通知，项目配额用于限流。 [官方费用](https://firebase.google.com/docs/ai-logic/pricing) · [模型价格](https://ai.google.dev/gemini-api/docs/pricing) · [Firebase 配额](https://firebase.google.com/docs/ai-logic/quotas)

## 4. 实施与验收顺序

`pnpm build:extension` 生成发布包 `apps/extension/.output/chrome-mv3`，诊断页中云操作关闭。`pnpm build:extension:pb007` 生成独立调试包 `apps/extension/.output/chrome-mv3-pb007-debug`，仅在三项 Web 配置齐全时可发起 App Check 和公开请求。通过 Chrome 的「加载已解压的扩展程序」装入对应包，从侧栏点击 **Public lookup**。使用 D 盘独立浏览器 profile、缓存和临时证据目录。先验无配置和固定请求，再验 App Check、普通云请求与真实 Grounding。实际结果见 [Milestone](MILESTONE.md#实测记录)。

| 顺序 | 场景与判据 |
| --- | --- |
| 1. 无配置 | 按无本地配置构建并打开扩展。公开查证显示配置缺失，无外发请求。私人流程可继续手动操作。 |
| 2. 有配置及 App Check | 开启开发项目 enforcement，已授权 profile 发送固定公开查询。记录成功响应、运行环境、App Check 状态、模型 ID。用未登记 profile 重跑并观察拒绝。 |
| 3. 检查真实请求 | 给虚构私人笔记和演示 DOM 放不同 canary，再触发合法公开查询。在 DevTools 核对该操作实际外发的 URL、请求体和相关字段，只允许公开模板数据及 SDK 所需协议字段。两个 canary 均未出现。另测带附加字段及未知目录项的输入，确认在网络前被拒绝。 |
| 4. Grounding | 用支持的模型实际获得元数据，核对 `searchEntryPoint`、来源、显示效果、链接和隔离。只有云答复或无来源时，将 Grounding 证据保留为待补。 |
| 5. 超时和配额 | 对真实扩展请求用网络节流或临时较短超时，确认界面结束等待且迟到响应不会覆盖状态。用测试替身可复现 429 错误映射。若要实测 provider 429，使用独立开发项目的已批准低配额做少量请求，并记录实际响应。分别注明模拟和真实证据。 |

交接记录包括 Chrome／OS／SDK、commit 和扩展路径、provider 与模型 ID、项目计费档位和实际限额、App Check 拒绝／成功结果、脱敏请求比较、Grounding 展示截图、失败用例与未覆盖项。日志和截图省略 App Check token、请求认证头及项目配置值。云连通、Grounding 和公开发布资格分别判定。
