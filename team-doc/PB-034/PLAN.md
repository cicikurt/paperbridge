# PB-034 演示与评委交付技术方案

2026-11-21 核对 [PB-034 #41](https://github.com/cicikurt/paperbridge/issues/41)、[PB-033 #36](https://github.com/cicikurt/paperbridge/issues/36) 与远程默认分支 [`main` 的 `cad3c4c`](https://github.com/cicikurt/paperbridge/commit/cad3c4c50c48073311d04442e7f72a2940d30851)。本页记录代码现状、录制设计和提交前验收。执行顺序见 [MILESTONE.md](MILESTONE.md)。

**采用 Chrome 主线。** 可以用现有产物写稿和试录。正式录制前，PB-033 要提供一套独立人员可以按英文说明复现的候选交付，其中明确说明如何看见端侧和云端两条真实调用。当前离线包和两个调试构建分别覆盖不同能力。已有实测可供重跑时定位环境。

现行拍摄顺序见[英文分镜](DEMO-SCRIPT.md)。校园付款样表在本机服务器根路径展示 Chrome 填写和公开查证。W-9 第 3a 行的通用释义已进固定目录，正式换用这段前需拍到真实 `IN_CLOUD`。完整版为 Android PDF 预览、同记录同步和 iPad Web App 增查改删各留了镜头。证书样表继续用于复验旧成片。三个设备的展示范围和提交前待验项统一见[拍摄验收状态](MILESTONE.md#拍摄验收状态)。

## 1. 前置 PR 与实际入口

| 前置 | 在 `main` 核到的实现与既有证据 | 对 PB-034 的影响 |
| --- | --- | --- |
| PB-033 #36，开放 | PR #70 的 `scripts/package-offline.mjs` 从指定 Git 提交导出干净源码、按锁安装并以 WXT `offline` 构建。成品含扩展、静态样表、虚构规则、英文安装说明及 SHA-256 文件清单。#71、#73、#76、#82 补充依赖声明与证据。#82 报告实测包 53 文件校验通过，未分发原生二进制。原生归属完整性和独立人工安装仍待核对。 | 离线包可在准备期间证明手动和规则辅助流程。结案前由独立人员验证候选包，记录实际分发资产、许可和评委访问。 [打包 PR](https://github.com/cicikurt/paperbridge/pull/70) · [原生声明补充](https://github.com/cicikurt/paperbridge/pull/82) · [离线说明](https://github.com/cicikurt/paperbridge/blob/cad3c4c50c48073311d04442e7f72a2940d30851/docs/OFFLINE-QUICKSTART.md) |
| PB-029 #30，关闭 | PR #57 在 Memory 加入本地规则比较，独立规则带来源、版本和有效期。比较读取已加载事实，结果作只读展示。公开查证在另一个页面和适配器内运行。 | 画面可展示一条规则和对应事实来源。涉及未知项时保留原状态。规则比较与公开搜索各自说明其用途。 [规则 PR](https://github.com/cicikurt/paperbridge/pull/57) |
| PB-035 #34，关闭 | `668985a` 保留端侧 `ONLY_ON_DEVICE` 与 `ON_DEVICE` 回包检查，将生成等待提高到 60 秒。公开云端在 `pb007-debug` 通过 `WXT_FIREBASE_AI_BACKEND=agent-platform` 选择 Agent Platform `global`。历史实测分别是正式 Chrome 157 端侧约 46.5 秒，记录一次 App Check、零云生成请求，以及 Chrome for Testing 153 普通公开查询 HTTP 200 / `IN_CLOUD`，请求与预览逐字一致。 | 两项都有实际扩展证据，证据来自不同构建和浏览器。端侧历史测试使用了仅面向回环测试页的权限副本。候选复验需走工具栏正常授权。普通云实测当时未开启 Search。 [后续修正](https://github.com/cicikurt/paperbridge/commit/668985a) · [实测记录](../PB-035/VALIDATION-2026-11-21.md) |
| PB-032 #33，按模拟器范围关闭 | PR #83 记录 API 35 AOSP 从离线 OCR、确认和逐条批准，到 HTTPS Hub、Chrome 两页写入与读回；原图留在模拟器。独立探针 APK 以 LiteRT-LM CPU 加载 Qwen3-0.6B 运行两次。该轮主应用云端 App Check 为 403，真机 Wi-Fi 与主应用设备模型接入没有该轮通过证据。 | Android＋Hub 只有在 PB-033 将同一候选 APK、Compose 和测试说明实际纳入，并补齐对外声称的链路后，才列入平台范围。模拟器 Qwen 探针作为内部技术证据。 [验收 PR](https://github.com/cicikurt/paperbridge/pull/83) · [Issue 验收记录](https://github.com/cicikurt/paperbridge/issues/33#issuecomment-7037677255) |
| PB-036 #35，开放 | 固定虚构样表已有 PB-036 测量，`FORM-COVERAGE.md` 保留首次的 3/3 正确／尝试、3/5 正确／有资料，以及后续同一夹具别名适配 4/5。覆盖边界可由 `coverage.html` 和浏览器回归查到。 | 视频可直接演示一个实际结果。若引用指标，给出该轮分子、分母和样本范围，同样例适配复测注明用途。 [覆盖记录](https://github.com/cicikurt/paperbridge/blob/cad3c4c50c48073311d04442e7f72a2940d30851/team-doc/M4/FORM-COVERAGE.md) |
| 当前候选的 PB-042 影响 | PR #86 在 Chrome 新增独立 `pb042` 构建和保护存储入口，并改动部分共享代码。 | 仅当候选启用或演示这一入口时，单独核对解锁及显示。所有演示沿用虚构资料。 [保护存储 PR](https://github.com/cicikurt/paperbridge/pull/86) |

## 2. 候选交付与复现路径

| 构建或产物 | 用法 | 复验要求 |
| --- | --- | --- |
| `pnpm package:offline` | 以 Node.js 24、pnpm 11.25.0、Git 和 tar 在干净已提交源码上构建。输出 `tmp/releases/<完整 commit>`。安装者在成品根目录执行 `node verify-package.mjs .`、`node serve-demo.mjs`，再加载 `extension/`。样站仅监听 `127.0.0.1:5173`。英文 OCR 资产随包提供。 | 新 Chrome profile 点工具栏图标授权当前页。核对确定性建议、来源、填写回读及条件撤销。发布前核对版本、内含文件、SHA-256 和声明。已有自动化入口 `pnpm test:offline-package` 读取 `PB_PACKAGE_DIR`。 |
| `pnpm build:extension:pb005` | 加载 `apps/extension/.output/chrome-mv3-pb005-debug`。Settings 先点 **Check M1 App Check**，再点 **Prepare local model**。加载虚构事实，扫一张确实需要本机匹配的样表，点 **Resolve ambiguous fields with local AI**。 | `local-app.ts` 配置 App Check，`local-ai.ts` 走 Firebase AI Logic SDK、初始化 Chrome Prompt API 模型并验证 `ON_DEVICE` 和字段映射。按 [Chrome 赛道模型答疑](VALIDATION-2026-11-22.md#参赛口径)核对口径，记录 Chrome 版本、设备和实际模型。推理建议出现时页面仍为空，授权后才填。单独计数 App Check，云模型请求为零。模型无法运行时可继续手动。 |
| `pnpm build:extension:pb007` | 加载 `apps/extension/.output/chrome-mv3-pb007-debug`。已启用 Agent Platform 的专用项目显式设 `WXT_FIREBASE_AI_BACKEND=agent-platform`。在 **Public lookup** 选择英语目录项 **General student enrollment status**（`demo-admissions:status-definition`），核对预览后点 **Send public question**。 | `public-query.ts` 根据固定目录生成文本，`public-cloud.ts` 经 App Check 后以 `ONLY_IN_CLOUD` 调用 `gemini-3.5-flash-lite` 并要求 `IN_CLOUD`。确认仅一次生成请求，内容与预览逐字一致，私人虚构标记未出现在公网请求或日志。普通响应为主线。项目具备额度且现场复验通过时，可加入 Google Search 来源与建议。 |

两条调试路径共享 `apps/extension/.env.example` 的 Firebase Web 客户端配置字段。正式构建的公开云入口在 `public-cloud.ts` 受模式限制而关闭。端侧非调试路径要求 reCAPTCHA Enterprise 站点配置，正式 MV3 认证仍待验证。调试模式按浏览器 profile 处理 App Check，切换构建、扩展目录或 profile 后，应从实际入口复验。现有 M1 配置文档里的 20 秒生成等待以当前代码的 60 秒为准。 [Chrome 端侧官方设置](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started) · [App Check 调试说明](https://firebase.google.com/docs/app-check/web/debug-provider)

**评委交付决策放在 PB-033 的候选冻结前。** 先试用现有构建命令和一个评委入口页组织复现，分别标明离线成品、端侧测试构建、公开查询测试构建及其加载顺序。用无开发者 profile、无已有缓存假设的独立试装核对两条真实调用都可用。如果需要切换构建，成片也应标注切换。若这种交付无法稳定复现视频，或赛事方要求两条路径在同一包运行，再评审独立的参赛测试模式。该模式应沿用两个适配器的请求边界和 App Check，只配置所需 Firebase 主机权限，单独出包和验收。是否实施交给 PB-033 负责人确定。

短期赛事额度账号有效期四天，可用于试录和核对部署。交付需另有能覆盖评审期的服务和 App Check 方案。若使用受控调试复现，事先走通管理员登记评委 profile 的流程并提供英文说明。官方赛事允许使用 App Check 调试令牌，Firebase 要求私下管理调试构建和令牌。提交前安排免费、可访问的测试入口，复验未登记 profile 被拒绝、登记后可运行、服务覆盖到评审结束。公开包、仓库及说明中只放适合公开的配置。 [比赛测试条款](https://firebasehybridaihackathon.devpost.com/rules) · [Firebase 调试令牌管理](https://firebase.google.com/docs/app-check/web/debug-provider)

## 3. 三分钟演示设计

所有片段使用虚构资料、本机样表与同一候选源码。先用 `index.html` 做离线流程试装。端侧镜头可复用 PB-035 的 **Name to print on the certificate** 虚构字段，试扫时确认它保持无建议，推理后才出现匹配。为在一次撤销里同时拍到恢复和保留，样表再放一个有已确认虚构事实的确定性字段，例如 **Email address**。填完两项后只手改其中一项，再对照回读和撤销结果。把实际样表随英文步骤提供。首次准备和下载在试录前完成，等待画面可剪短并用字幕标记。

| 时间 | 操作 | 画面要能核查 |
| --- | --- | --- |
| 0:00–0:15 | 说明重复填表场景 | 观众理解虚构个人事实保存在设备上，公开查证有独立入口。 |
| 0:15–1:10 | Memory 保存虚构事实，Task 扫描并点本机推理 | 对应字段从没有规则建议到出现本机建议，来源可展开，表单仍为空。 |
| 1:10–1:50 | 审阅、勾选披露许可、写入和回读。手改一个值后撤销 | 回读与建议一致。撤销只恢复满足条件的值，保留人工改动。网站提交仍由用户操作。 |
| 1:50–2:30 | 打开 Public lookup，选择英文目录，展示精确预览并确认发送 | 实际返回云端结果。Search 版本仅使用当前确实返回且验证成功的来源和建议。 |
| 2:30–2:50 | 展示说明、实际平台范围、测试入口 | 视频、英文材料和评委入口指向同一版本。 |
| 2:50–3:00 | 时长余量 | 完整导出文件不超过 180 秒。 |

英文稿可从 “PaperBridge helps people review and reuse facts they have confirmed when filling out forms. Private suggestions run on the device. A separate lookup sends a reviewed public question after approval.” 起草。描述以成片及评委候选的实测功能为准。Devpost 另写清 Firebase AI Logic 的实际两个入口、团队贡献、比赛期间新增工作、既有资料和代码复用，以及安装与支持边界。若将 Android＋Hub 纳入，录制同一条经批准的结构化记忆从模拟器到 Chrome，并注明平台和模型范围。 [Devpost 要求](https://firebasehybridaihackathon.devpost.com/rules)

## 4. 提交门槛与证据

- **候选可复验。** 两条真实调用和授权写入各有实际可用入口。记录源提交、包与样表 SHA-256、版本、环境、时间、预期和结果。保留脱敏的本机／云端验证摘要，含云请求次数、内容比对和来源标签。
- **证据与声明相符。** 英文成片或英文字幕、英文说明和测试步骤互相校对。公开视频采用 YouTube 公开链接。待公开的源码入口应包含必要源码、资产、说明和可识别的开源许可证。核对时 GitHub 仓库为私有，已识别 Apache-2.0。访问范围、依赖说明、参与人及贡献声明由团队负责人确认。 [Devpost 规则](https://firebasehybridaihackathon.devpost.com/rules)
- **评委能访问。** 至少一名独立试装人员按最终说明重现。提交截止为 2026-11-30 14:00 PST（北京时间 **12 月 1 日 06:00**）。测试保持可用至 2026-12-16 14:00 PST（北京时间 **12 月 17 日 06:00**）。由团队授权代表提交，并留回执。 [官方日程与规则](https://firebasehybridaihackathon.devpost.com/rules)

远程提交、前置 PR 代码和官方规则用于选择候选。候选重建、实际试装、AI 复验、录制和提交分别以[验收记录](VALIDATION-2026-11-21.md)为准。
