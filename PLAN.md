# PaperBridge 开发计划

2026-11-15。先让用户在 Chrome 上完成一份小表格：读懂字段、使用有来源的个人事实、预览并授权填写、检查结果、列出缺项。Android 与同步保留为独立增量。

## 技术方案

| 模块 | 默认选型 | 边界 |
|---|---|---|
| 仓库 | pnpm workspace；Android 独立 Gradle | 一套协议与模拟数据，不强行共用语言 |
| Chrome | WXT + React + TypeScript，Manifest V3 | 侧栏管任务，content script 管字段，worker 管短调度 |
| 本地存储 | Chrome IndexedDB + Dexie；Android Room | 保存 Markdown、事实投影、版本；Hub 路线增加 outbox |
| AI | Firebase AI Logic | 私人请求 ONLY_ON_DEVICE；公开请求独立适配器 |
| Android | Kotlin + Jetpack Compose | 文件导入、事实确认、记忆管理，不操作 Chrome DOM |
| Hub | Fastify + TypeScript + PostgreSQL + Docker Compose | 可选，只同步结构化记忆，不传原始文件 |
| 协议 | JSON Schema + Ajv；共享 fixtures | 扩展校验器构建时生成；模型输出运行时校验 |
| 文件与测试 | PDF.js；Vitest、Playwright、JUnit | 先支持文本 PDF / 单张图片；复杂 PDF 后移 |

这是实施默认方案。SDK 和依赖版本由 PB-005–008 实测后锁定，不提前声称组合兼容。WXT 与 Firebase 的官方入口见 [技术依据](docs/SOURCES.md)。

## 第一条闭环

使用虚构资料，表格只含姓名、邮箱、学校、专业、入学日期、当前身份六项。至少留一个无法确定的字段。

1. 用户主动启动并授权读取当前页。
2. 本地模型给出有限字段匹配建议，程序检查来源和事实版本。
3. 展示待填内容、来源、目标网站；用户授权后才写入。
4. 写入前复核页面、当前字段值和任务版本；写入后回读。
5. 保留用户修改；支持暂停与撤销；不猜测缺失信息。
6. 用户选择公开问题时，通过独立 Firebase 云请求解释公开规则，展示来源与实际请求内容。

云端不能接收私人事实、原文件、完整 DOM 或聊天历史。私人模型不可用时停止该推理，保留手工编辑。公开查询可独立展示云能力，不能给私人调用配置自动云回退。

## 可以认领的模块

| 模块 | 任务 | 交付边界 | 认领 |
|---|---|---|---|
| 工程基础与协议 | PB-001–004 | 仓库、接口、模拟表格、CI | 待认领 |
| Chrome 与任务执行 | PB-005、009、011–014、017 | 扫描、预览、授权、填写、回读、恢复 | 待认领 |
| 本地记忆与文件 | PB-010、015–016 | 保存、来源、抽取、编辑、删除 | 待认领 |
| Firebase 公开查询 | PB-007、027–029 | App Check、查询边界、结果与失败展示 | 待认领 |
| Android | PB-006、018–020、025 | 模拟器验证、导入、记忆、同步客户端 | 待认领 |
| Hub 与同步 | PB-008、021–024、026 | TLS、配对、版本、冲突、删除 | 待认领 |
| 测试与参赛交付 | PB-030–036 | 回归、独立表格、安装、英文视频 | 待认领 |

PB-037–042 是后续任务：PDF 填写、Dreaming、更多站点、远程同步和真数据内测。具体依赖和验收在 [认领表](ISSUES.md)。不把 QA 全留给某个人，每项实现都带自己的测试。

## 开工顺序

| 时间（美东） | 重点 | 退出条件 |
|---|---|---|
| 11 月 15–17 日 | PB-001–007；Hub 路线同时做 PB-008 | 扩展真实本地调用、公开云调用/App Check 有证据；协议与 fixtures 可用 |
| 11 月 18–21 日 | Chrome 单页、记忆、授权执行 | 六字段闭环；不覆盖用户输入；暂停和撤销可复现 |
| 11 月 22–25 日 | 文件、公开查证；有余力接 Android/Hub | 本机来源可查；云请求无私人内容；双端需通过故障测试 |
| 11 月 26–27 日 | 独立样例、隐私回归、安装验证 | 支持范围与结果一致；严重故障清零 |
| 11 月 28–29 日 | 冻结功能、英文 README、视频和提交 | 干净环境可复现，视频不超过 3 分钟 |
| 11 月 30 日 | 提前完成提交 | 官方截止 17:00 EST（14:00 PST） |

先做 PB-001/003 和 PB-005/006/007 的独立 spike；PB-002 在 PB-001 后冻结接口；PB-004 随骨架接入。mock 可用于并行开发，真实验收必须接回实际组件。

11 月 17 日检查扩展接入；若不通，修复或另记 ADR 选择 Chrome Web 路线，不能拿 localhost 成功冒充扩展成功。11 月 21 日分别检查 Android 模拟器上的产品流程和 Hub 的 TLS 连接，未通过的路线暂缓展示。不要删掉本地 AI、授权与来源来赶进度。

Android 日常验收和最终视频中的 Android 段落使用 API 35 AOSP 模拟器。普通 APK 展示原生入口、手动编辑和恢复。视频若展示模拟推理建议，在画面标注「模拟模型结果」。真实 `ON_DEVICE` 推理和中断作为可选补验，有支持的手机时再记录实测证据。

## 最小 base 与接口

拟建目录：apps/extension、apps/android、apps/demo-forms、packages/contracts、packages/core、packages/test-fixtures、services/memory-hub、infra。当前这些是 PB-001 的交付目标，尚未创建应用骨架。

| 接口 | 输入与输出约定 |
|---|---|
| MemoryRepository | Fact 含主体、值、来源、确认状态、revision；未知主体/冲突不得自动填 |
| FormAdapter | FieldDescriptor 含字段 ID、类型、约束、页面身份、当前值指纹；selector 由程序管理 |
| LocalInference | 少量字段与事实 → Proposal；模型只建议，不执行代码 |
| PolicyGate / Executor | 检查授权、epoch、页面、值、事实版本 → 写入并回读；拒绝旧结果 |
| PublicLookup | 只收已审核的公开表格/问题引用和语言；拒绝未知键与自由私人文本 |
| SyncClient | op_id、device_id、vault_epoch、base_revision；重试幂等、冲突显式、删除 tombstone |

统一结果 success / needs_user / unavailable / rejected。SDK 类型不进入共享合同。同步写镜像、receipt、游标必须在同一事务；本机记忆与 outbox 也同事务。

## 验收与提交

每项任务完成时附实际命令、结果、支持设备/版本及未覆盖项。重点回归：用户改值、晚到结果、暂停恢复、来源更新、提示注入、断网、重复同步、离线冲突、删除不复活。

不自动最终提交、付款、签名或上传原件。写入网页后网站可能立即读到值；撤销只恢复字段，不能撤回已披露数据。Hub 持有可读副本，不能宣传端到端不可见。

比赛要求与提交清单见 [官方规则](https://firebasehybridaihackathon.devpost.com/rules)：至少一个指定平台实际运行 Firebase AI Logic，配置 App Check；公开源码和开源许可证；可测试构建、英文材料、公开视频。建议 Apache-2.0，许可证落地由 PB-033 处理。评委测试环境应覆盖评审期至 12 月 16 日。

相对原始方案：Hub 不再是首次使用前置条件；初始资料允许跳过；事实保存增加主体确认；多步骤和复杂 PDF 晚于单页闭环；Grounding 结果展示与可复用规则分开；Dreaming 后移。
