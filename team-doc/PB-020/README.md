# PB-020 Android 本地记忆仓库与管理

调研基线为远程 `main` 的 `86fb102`。截至 2026-11-17，[PB-020 Issue #16](https://github.com/cicikurt/paperbridge/issues/16) 开放，[PB-002 #3](https://github.com/cicikurt/paperbridge/issues/3) 和 [PB-018 #12](https://github.com/cicikurt/paperbridge/issues/12) 已关闭。PB-018 的 Compose 界面已合入，并在 API 35 AOSP 模拟器完成验收。它的「记忆」入口目前仍是 `TaskViewModel` 里的临时草稿。PB-020 从这个入口接入持久库。读写与查找只需要 Android 本地数据库，无 Firebase 配置的普通 APK 即可做验收。[基线提交](https://github.com/cicikurt/paperbridge/commit/86fb102191e1613f83f5479741a6ea245625b96a) · [PB-018 合并记录](https://github.com/cicikurt/paperbridge/pull/59)

## 1. 复用现有合同和界面

| 现有位置 | PB-020 的取舍 |
| --- | --- |
| `packages/contracts/schemas.json`、`CONTRACT.md` | Kotlin 的 `Memory`、`Fact`、`Source` 和待发 `SyncOperation` 沿用 v1 结构和错误名。Kotlin 数据类及序列化只放在 Android 模块。 |
| `apps/extension/lib/memory.ts` | 以 Web 的规范 Markdown、可重建投影、期望版本、删除标记和可选待发队列作为行为参照。 |
| `apps/extension/lib/controller.ts`、`packages/core/src/policy.ts` | 沿用 Web 的仅本次作用域和跨来源冲突判定。已保存信息仍可手动查看，使用资格单独计算。 |
| `apps/android/.../MainActivity.kt`、`TaskViewModel.kt` | 保留既有 Compose 三入口和任务生命周期。用一个 `MemoryViewModel` 承接「记忆」页的列表、查询与保存状态，经 `MemoryRepository` 访问 Room。保留原有临时草稿；它与明确确认后保存的结构化事实有不同的生命周期。 |

首条可交付路径是打开「记忆」→ 手动录入并确认一条结构化事实 → 查找和查看来源 → 编辑 → 删除。UI 使用共享键、主体、确认状态和来源。用户明确选择「保存到本机」后写入 Room。有当前任务时可选「仅本次」。图片选择和来源文件绑定、Hub 协议及 Android 联网同步各有后续任务。[PB-019 #20](https://github.com/cicikurt/paperbridge/issues/20) · [PB-023 #21](https://github.com/cicikurt/paperbridge/issues/21) · [PB-025 #24](https://github.com/cicikurt/paperbridge/issues/24)

## 2. Room 与共享数据表示

建议先在现有独立 `apps/android` 工程验证 **Room 2.8.5 + KSP2 2.3.11**。基线是 JDK 17、Gradle 8.10.2、AGP 8.8.2、Kotlin 2.4.0、`compileSdk 35`、`minSdk 26`。Room 2.8 的最低 Android API 是 23。已读取 Google Maven 发布包 `room-runtime-android:2.8.5` 的 AAR 元数据，最低 `compileSdk` 为 34，最低 AGP 为 8.1.1。KSP 2.3.10 已修复 Kotlin 2.4.0 的默认模块名问题，2.3.12 把最低 AGP 提高到 8.12.0，因此 2.3.11 是当前工具链的候选版本。开工先用单个实体、DAO 和 `@Database` 跑过代码生成、`checkDebugAarMetadata` 与 `assembleDebug`，同时验证 schema 导出。发布元数据只证明这些最低要求，完整依赖组合有待构建验证。[Room 2.x 发布说明](https://developer.android.com/jetpack/androidx/releases/room) · [官方 AAR](https://dl.google.com/dl/android/maven2/androidx/room/room-runtime-android/2.8.5/room-runtime-android-2.8.5.aar) · [KSP 版本记录](https://github.com/google/ksp/releases)

| 表 | 内容与用途 |
| --- | --- |
| `notes` | 每个 `noteId` 一行，保存规范 Markdown、`revision`、`deleted`、`updatedAt`。从 Markdown 的 JSON 块解出 `facts`，组装共享 `Memory`。 |
| `fact_projections` | 以 `(noteId, factId)` 唯一标识，从规范 Markdown 重建，保留顺序以及查找、显示和判定所需的事实与来源字段。写入时与笔记同事务替换。 |
| `outbox` | 保存待发操作及其 `opId`、`noteId`、本机 `vaultEpoch`、基线版本和经过校验的 `Memory` 快照。按 `noteId` 查找并替换尚未发送的操作。 |
| `vault_meta` | 保存本机 `vaultEpoch`，初始为 0。清空本机记忆时与其他表同一事务更新。 |

Room 建在应用私有目录，首版导出 schema 并提交，后续 schema 版本变更走显式迁移及保留数据的测试。现有 PB-018 草稿只在内存，没有历史 Android 记忆库可迁移。先沿用现有 Manifest 的备份关闭设置，平台备份排除和目标系统验证由 PB-025 完成。[Android 应用私有存储](https://developer.android.com/training/data-storage/app-specific) · [Room 迁移指南](https://developer.android.com/training/data-storage/room/migrating-db-versions)

**规范化与双端样例。** Web 写入生成 `# Memory`、一个 JSON 围栏事实块与尾随换行。以同一份有确定字段顺序的固定样例验证格式，并比较解析后的完整结构和值。已有的 `demoMemory.markdown` 是演示原文，需通过 Web 保存逻辑生成规范结果后再用作对照。建议把必要的输入、预期规范 Markdown 和负样例放在 `packages/test-fixtures/` 的共享 JSON 中，TS 与 Kotlin 测试读取同一文件。覆盖 `00123`、Unicode 与 JSON 转义、错误类型、未知键、重复 fact ID、非法 enum 及被截断的 JSON 块。验证器以共享 Schema 为准。重复 fact ID、保存后生成的 Markdown 上限及删除标记一致性在仓库边界再校验。日历日期的有效性由使用资格判定处理，保留 Schema 对日期字符串的结构检查。[Web 持久化基准](https://github.com/cicikurt/paperbridge/blob/86fb102191e1613f83f5479741a6ea245625b96a/apps/extension/lib/memory.ts) · [共享 fixtures](https://github.com/cicikurt/paperbridge/tree/86fb102191e1613f83f5479741a6ea245625b96a/packages/test-fixtures)

## 3. 保存、删除与待发队列

1. **保存以版本为条件。** 校验输入并生成规范内容。通过一个 `withTransaction` 读当前版本，新增以期望版本 `0` 起步，保存为 `1`。后续保存、删除都要求 UI 提交它读取的版本，成功后加一。两个编辑器同时提交同一旧版本，只允许一个成功。版本不符返回 `CONFLICT`，界面保留用户未提交的编辑，让用户重新加载并核对。输入不合法用 `INVALID_INPUT`，删除不存在的笔记用 `STALE`，数据库错误用 `STORAGE_FAILED`。
2. **在同一事务替换笔记、投影和待发内容。** 保存时替换该笔记的投影。参照 Web，普通「保存到本机」默认不新建待发项。有明确排队请求或该笔记已有待发项时，在本事务中替换成一条最新待发快照。PB-020 用测试显式走排队分支，等 PB-025 接入是否启用同步的用户选择。让事务内的异常向外传播后再映射错误，确保中途失败时三部分一起回滚。[Room `withTransaction` 参考](https://developer.android.com/reference/androidx/room/RoomDatabaseKt)
3. **删除产生不带正文的标记。** 递增版本并设 `deleted=true`，清空 Markdown 和事实，移除投影及旧待发快照。有排队需要时留下新版本的删除快照。列表与查找立即移除该笔记，旧编辑提交仍触发 `CONFLICT`，普通编辑不得复活已删除笔记。清空本机记忆沿用 Web 的 `erase` 语义，同时清空笔记、投影、待发项与任务临时资料，并推进本机 `vaultEpoch`。单条删除和清空的验收检查可查询的数据及待发快照。离线其他设备副本的处理由同步任务负责。

待发记录只在本机生成，`baseRevision` 依照当前 Web 本地写入所用的 `expectedRevision`。例如排队的新增生成 `baseRevision=0`、`memory.revision=1`，再次编辑会替换为 `baseRevision=1`、`memory.revision=2`。这是队列在本机的形状和提交语义。服务端已确认版本、连续离线变更的推送基线、配对设备身份、收据及重试规则需要 PB-023／PB-025 联合确定。后续接入发送前须检查这层转换，尤其是服务端还没有收到首次新增时的连续编辑场景。

## 4. 查找、来源、冲突与仅本次

| 行为 | 推荐实现与边界 |
| --- | --- |
| 查找与编辑 | 从 Room 观察活动笔记，按事实键、值和来源标签进行大小写不敏感的文本匹配。小数据量先用现有库查询与 Kotlin 过滤。编辑保留原事实 ID 和来源，提交时核对笔记版本。来源变更用单独的明确操作，旧候选按笔记及来源版本重新核对。 |
| 来源 | 手动录入显示「由用户确认」。导入来源保留共享 `Source` 四字段，PB-019 接入本机原件时按 `sourceId` 查找。共享标签用可展示的名称，文件路径、`content://` URI 和附件留在导入设备。远端记忆使用同步提供的来源设备元数据，缺省显示「来源设备未知」，仅在本机有可用原件时提供打开入口。最近编辑设备与原始来源设备各有含义。PB-020 用虚构来源设备验证展示，保持共享负载形状。 |
| 两种冲突 | 版本冲突表示当前编辑已过期，拒绝覆盖。事实冲突按 `packages/core/src/policy.ts` 从现有事实派生，同键且满足资格条件的本人事实有不同值时提示复核。明确标记的冲突也按该规则处理。用共享用例覆盖其他主体、过期、来源不可用和同值样例。派生标记只供显示与使用资格判断，用户确认的原始事实保持原状。 |
| 仅本次 | PB-018 的推理 `runId` 只在模型可用时产生，无法代表手动任务。建议由「当前任务」的手动入口显式开始一轮任务，用 `TaskViewModel` 的进程内状态持有临时事实，用户可以在本轮查阅和手动使用。结束、取消、切到新任务或进程退出时清理，任务因后台而中断时按结束处理。没有活动任务时显示开始入口。作用域与 Room、待发队列、`SavedStateHandle` 和日志隔离，模型仍只处理用户主动提交的句子。 |

## 5. 实施与验收顺序

| 顺序 | 入口与通过条件 |
| --- | --- |
| 1. 构建与合同 | 验证 Room/KSP 与现有 Android 工具链组合。先对共享 JSON 跑 TS 和 Kotlin 定向测试，检查字段、规范 Markdown、拒绝条件和投影重建。 |
| 2. 真实 SQLite 事务 | 在 Android instrumentation 测试使用 Room。用内存库验证并发旧版本的拒绝、投影可重建、删除清退旧值。通过测试侧让最后一次 outbox 写入失败，验证笔记、投影与既有队列一并回滚。另用文件库关闭并重开，核对事实、版本及可选待发项仍存在。 |
| 3. 真实普通 APK | 先在 API 35 AOSP 模拟器用无 Firebase 配置的 APK，从「记忆」完成保存→查找→编辑→来源→删除。退出应用进程再打开，验证普通记忆持久、仅本次资料消失、删除记录不重新出现。用两个版本快照模拟编辑冲突，检查提示与旧值保留。用虚构远端来源验证界面显示来源设备。 |
| 4. 后续集成 | PB-019 使用相同保存入口确认图片候选事实。PB-025 使用相同存储合同检查两端序列化、真实远端来源元数据及备份边界。设备型号、系统版本、命令与实际结果分别记录。 |

实施后从仓库根目录运行 `apps\android\gradlew.bat -p apps/android :app:checkDebugAarMetadata :app:testDebugUnitTest :app:lintDebug :app:assembleDebug`，再连接目标模拟器执行 `:app:connectedDebugAndroidTest`。若共享样例有调整，先跑 `pnpm exec vitest run tests/fixtures.test.ts tests/memory.test.ts tests/import-conflicts.test.ts`。Room 的事务和磁盘持久性以 Android 上的测试为准。[Android 官方 Room 测试指南](https://developer.android.com/training/data-storage/room/testing-db)

调研阶段用 `86fb102` 的预编译 JS 校验器通过 6 条合成数据断言，覆盖正常记忆与待发项、删除标记、前导零、非法值类型和额外来源字段。实施使用 Room 2.8.5 与 KSP 2.3.4。双端套件、完整构建和设备验收见 [里程碑实测记录](MILESTONE.md#实测记录)。
