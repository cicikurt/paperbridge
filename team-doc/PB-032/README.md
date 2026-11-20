# PB-032 Android 到 Chrome 连续旅程技术方案

2026-11-20 调查。远程默认分支为 `main`，基线为 `d9c7a0b139e9dd0b005ba3467217d005b4926474`。PB-032 对应 [Issue #33](https://github.com/cicikurt/paperbridge/issues/33)，开放、无评论。以下是源码核对和后续验收设计。

[实测操作手册](RUNBOOK.md) · [验收与证据模板](ACCEPTANCE.md) · [Android 模拟器离线模型备选](ANDROID-EMULATOR.md)

## 1. 验收目标与当前状态

用同一条虚构记忆跑完 **真机选图 → 本机 OCR → 确认并保存 → 逐条批准 → HTTPS 局域网 Hub → Chrome 拉取 → 本地规则对照和同站点跨页填表 → 独立公开查证 → 用户改值 → 重扫与进度摘要**。随后验证单独断 Hub、单独断云及应用进程重启，每次恢复都核对数据与授权状态。

**五个前提的实现均已合入。PB-028 仍有实测缺口。** 现有代码可以准备和试跑这条旅程，完整验收需要目标 Android 真机，以及明确可用的 Google Search Grounding 项目和实际返回。开始调查时 ADB 未列出设备。前提任务中的模拟器、单端 LAN、Chrome 组件和合成 Grounding 证据各自有效，完整连贯旅程仍待实测。

| 前提 | 远端状态及合入提交 | 在 `main` 核对的实际行为 |
| --- | --- | --- |
| PB-017 [#28](https://github.com/cicikurt/paperbridge/issues/28) | 已关闭。[PR #54](https://github.com/cicikurt/paperbridge/pull/54) `e4c9b13` | `controller.ts` 的 `continue` 先失效前一页授权，再检查同一 tab／origin 并重扫。`apply` 再查页身份、字段期望值和事实版本。`finish` 检查当前页的实际值，侧栏展示当前检查与历史计数。 |
| PB-019 [#20](https://github.com/cicikurt/paperbridge/issues/20) | 已关闭。[PR #61](https://github.com/cicikurt/paperbridge/pull/61) `2cdc454`，实现 `98eb74c` | `ImageImport.kt` 解码 PNG/JPEG、处理 EXIF、用打包的 ML Kit 识别文字。`ImageImportViewModel.kt` 从受支持的有标签行提取候选，保存用户选中的事实和来源摘要。现有证据覆盖 API 35 模拟器。 |
| PB-026 [#26](https://github.com/cicikurt/paperbridge/issues/26) | 已关闭。[PR #75](https://github.com/cicikurt/paperbridge/pull/75) `0e29f44`，实现 `6249b49` | `SyncRepository.kt`、Chrome `memory.ts`／`sync-client.ts` 和服务端 `sync.ts` 共用带版本的同步合同。分别处理正常推拉、冲突复核、墓碑、显式恢复及新代际；已冲突笔记不参加实际填表。#75 已合并，Issue 的旧评论仍写「待审阅」。 |
| PB-028 [#29](https://github.com/cicikurt/paperbridge/issues/29) | 开放。[PR #56](https://github.com/cicikurt/paperbridge/pull/56) `99c4db6` 已合入 | `public-cloud.ts` 调用 Firebase，`public-result.ts` 校验来源和引用，`public-suggestions.ts` 与 `grounding.tsx` 隔离展示。现有普通云调用曾成功，真实 Grounding 历史返回 429。来源、Suggestions 及隔离用合成响应测过。 |
| PB-029 [#30](https://github.com/cicikurt/paperbridge/issues/30) | 已关闭。[PR #57](https://github.com/cicikurt/paperbridge/pull/57) `3d85d56` | `FormKnowledge.tsx` 只读比较打包的 `synthetic-admissions.json` 和当前可用记忆，显示证据、未知项、版本和适用期。它不需要公开查证的输出。 |

以上合入提交均用 `git merge-base --is-ancestor` 在当前 HEAD 验证。PB-019、PB-026 另外检查了 merge 的第一父提交到合并提交的实际文件差异。既有测试与硬件证据见各 PR；例如 [PB-025 的 OnePlus LAN 记录](https://github.com/cicikurt/paperbridge/blob/d9c7a0b139e9dd0b005ba3467217d005b4926474/team-doc/PB-025/VALIDATION-2026-11-19.md#oneplus-lan) 已验证真机 HTTPS 配对和记忆推送，PB-026 的完整冲突矩阵使用真实 Chrome、模拟器与隔离 Hub。

## 2. 可直接用的路径与需要补验的边界

### 手机上的本地 OCR

这条旅程可以使用不支持 Gemini Nano 的手机。图片入口依赖 `com.google.mlkit:text-recognition:16.0.1`，从内存中的 Bitmap 提取文字。`LocalModelAdapter`、AICore 和 Firebase Android 配置属于另一条生成推理路径。选用英文带标签的 PNG/JPEG 夹具，保证与当前识别器和候选解析匹配。真机仍需实际选图、断网 OCR、核对候选并保存。 [ML Kit 打包版说明](https://developers.google.com/ml-kit/vision/text-recognition/v2/android)

在手机确认的是用户主体、选中事实和保存范围。首先保存到本机，随后另行预览整条 Memory 并批准同步。Hub 可见的是规范 Markdown 与 facts，来源标签附原摘录、图像格式、尺寸、区域和修正标识；`image.id` 用于标识来源。修正显示值时，来源摘录可能仍含原识别值，因此同步批准要检查摘录。Chrome 可展示来源摘要，`Source.available` 不能作为 Chrome 已取得原图的证据。原图、URI、图片预览、未勾选行和「仅本次」资料不进入同步内容。

API 35 模拟器可以先用现有 OCR 验证图片流程。若需要补验「当前任务」的真实本地文本推理，可在开发环境尝试 LiteRT-LM 加 Qwen3 小模型，实际跑通后再经 `LocalModelAdapter` 接入。真机旅程仍按 Issue #33 验收。 [模拟器模型候选与实施步骤](ANDROID-EMULATOR.md)

### 同一 Chrome 配置走完全程

选用官方安装的 Chrome，在独立 D 盘 profile 中加载现有 `pb007-debug` 构建。`wxt.config.ts` 为该模式保留非离线构建的 Hub 可选 HTTPS 权限，同时声明 App Check 和 AI Logic 服务权限。`public-cloud.ts` 仅在此模式且有 Firebase 配置时开放发送。这样私有记忆拉取、表单和公开查证可以发生在同一扩展实例。另用生产或离线包核对云入口关闭的预期表现时，要另记构建身份。

表单基本匹配、预览、逐页授权和读回可以在 Chrome 本地规则路径完成。Chrome 原生 Prompt API 的独立成功记录不覆盖 PaperBridge Firebase 私有适配器；本旅程的私有数据复用不以该适配器为前置。原生工具栏点击取得当前页面的临时访问，Hub 主机权限需另行在设置批准；跨页保持同 tab、同 origin，使用 **Continue on current page**，避免 **Scan** 开新任务。 [Chrome `activeTab` 指南](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)

### 公开查证与 Grounding

从同一扩展侧栏打开 Public lookup。发送内容始终来自 PB-027 的审阅目录项 `demo-admissions:status-definition` 和所选语言。开启 Google Search 才加 `tools.googleSearch`。实际响应需有 `IN_CLOUD`，打开 Search 后还要证明有可校验的 `groundingMetadata` 和可见来源。供应商返回 Search Suggestions 时，按真实 HTML/CSS 和链接验收窄屏、键盘以及隔离边界。HTTP 200 但无来源、未开 Search 的普通回答、配额失败各自有实际状态，不计入完整公开查证门槛。 [Firebase Grounding 指南](https://firebase.google.com/docs/ai-logic/grounding-google-search)

当前模型固定 `gemini-3.5-flash-lite`。2026-11-20 查官方定价，该模型 Gemini Developer API 的 Search Grounding 在 Free Tier 不可用，AI Studio 允许测试的例外不适用于本扩展链路。历史 Spark 项目返回 `429 / RESOURCE_EXHAUSTED`，单凭 429 无法确定当前失败的额度类型。完整复验需要已有授权、功能及额度已经确认的测试项目，以及本轮独立 profile 注册的 App Check 调试令牌。开发者可先做普通公开请求和错误展示。测试项目和实际额度以执行时核对为准。 [模型定价](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite) · [Firebase 429 说明](https://firebase.google.com/docs/ai-logic/error-codes)

Grounding 是独立临时展示。用户改值回到原表单亲自完成，公开回答不会写入 Task、记忆或 FormKnowledge。团队自建规则以 `synthetic-admissions` 的版本、日期和证据作本地比较。优先保留脱敏状态与计数作为验收记录，避免归档服务方结果、链接或跟踪具体点击。Google 说明供应商可按条款保留 Grounding 相关数据 30 天。 [Gemini API 附加条款](https://aistudio.google.com/docs/terms#grounding-with-google-search)

## 3. 实施顺序

| 阶段 | 内容 | 退出依据 |
| --- | --- | --- |
| 准备 | 隔离 Compose、Chrome profile、Android 测试数据、受限 LAN、测试证书、同源 demo。并行核对真机可用性、Chrome 构建和 Grounding 项目。 | 真实 HTTPS 探活及双方配对；真机识别与 Chrome 页访问分别通过。 |
| 正向链路 | 手机选图、确认、批准和手动同步；Chrome 从 Hub 收到同一条 Memory 并用它跨两页填写。 | 手机、Hub 和 Chrome 的 Memory ID、版本、来源可串联；实际 DOM 和侧栏读回一致。 |
| 公开、纠正与摘要 | 确认固定公开查询并实测来源展示，回原表单更正一项，再重扫并看摘要。 | 公开查询与私人数据流分隔；修改保留，状态包含缺资料及未检查项。 |
| 故障与复验 | 分别中断 Hub、云端和进程，恢复验证。 | 各自有明确用户状态，缓存/队列和任务授权表现符合预期。 |
| 交付 | 收集并核对 [证据矩阵](ACCEPTANCE.md)，确定完整通过或 D 路线延期。 | 每项均可定位到实际设备、同一提交的产物、步骤、日志及失败记录。 |

当前目的是验收已有能力。先走真实入口，遇到可复现的实现缺口再在所属模块做窄修复并重验受影响部分。真机、受限 LAN、Grounding 成功和故障测试四类证据均到位后才更新完整状态。本轮仅调查、同步和编写技术文档。
