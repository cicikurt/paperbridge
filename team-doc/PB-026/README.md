# PB-026：同步冲突、删除与显式恢复技术方案

状态：本地分支已接通 Hub、Chrome 和 Android 的冲突决定、显式恢复及清库入口。实际通过与待验的场景见 [验收记录](VALIDATION-2026-11-19.md)。2026-11-19 核对 [Issue #26](https://github.com/cicikurt/paperbridge/issues/26)，开放、无评论。

## 1. 基线与阅读入口

远程默认分支为 `main`，本次调查基线为 `0c7ae4ad1518d54d6b16e3920ce33934f1136a82`。源码与前提验收链接固定到该提交，避免根目录文档副本没有源码而无法打开。三个直接前提均已合入，合并提交均为该基线的祖先：

| 前提 | 已合并 PR／合并提交 | 实际交付与本期接手处 |
| --- | --- | --- |
| PB-023 #21 | [PR #69](https://github.com/cicikurt/paperbridge/pull/69)，`42e10ce` | Hub 带版本 push、幂等回执、当前镜像 pull、无正文墓碑、epoch 拒绝。普通 push 遇到墓碑一律冲突；没有恢复或清库业务入口。 |
| PB-024 #23 | [PR #72](https://github.com/cicikurt/paperbridge/pull/72)，`572441f` | Chrome 配对、逐条批准、版本映射、冻结重试、冲突隔离、本机清除和迟到响应保护。冲突 UI 只能查看。 |
| PB-025 #24 | [PR #74](https://github.com/cicikurt/paperbridge/pull/74)，`0c7ae4a` | Android 前台手动同步、Room v2、Keystore、冲突候选、删除和本机清除；已有真实 Chrome＋Android＋HTTPS Hub 联调记录。冲突尚不能解决。 |

继续阅读：[实施清单](MILESTONE.md) · [同步与删除规则](SYNC-RULES.md) · [验收方案](ACCEPTANCE.md) · [调查依据](RESEARCH.md)。

## 2. 本期要交付什么

1. 两端都能按一条 Memory 比较本机内容与 Hub 当前内容，选择采用 Hub、发布本机版本、手动合并或继续删除。远端已删除时，重新发布必须走明确的恢复确认。
2. 点击解决时，同时检查用户审阅的 Hub 版本和本机版本。检查失败保留草稿、刷新对比并重新确认；禁止自动把新基线填进旧决定。
3. 单条删除清除可用正文和事实，传播空墓碑，收尾清理冲突候选、排队快照和派生状态；旧设备的普通 push 继续不能复活墓碑。
4. 提供 Hub 本机管理员的整库清空操作，原子推进 Hub epoch。Chrome 和 Android 收到代际失效后停止旧操作，明确处理旧同步副本，再加入新库。

同步的版本单位是完整 Memory，不是单个 Fact。Android 当前「删除一条事实」在 Memory 还有其他事实时是一次普通编辑；删除最后一条事实才生成整条 Memory 的墓碑。对比 UI 可按事实展示差异，提交必须是用户审核过的完整事实集合，不能把字段级自动合并当成已授权。

本期沿用一个活动 Hub、整库设备凭证、Chrome 原生侧栏及 Android 前台手动会话。无需引入 CRDT、后台 Android 调度、历史值审计库或公开管理 API。原始文件仍留在导入设备；仅本次资料、图片候选与模型任务不进入 Hub。

## 3. 已核对的代码与具体缺口

| 所属边界／当前入口 | 当前代码事实 | PB-026 的最小补充 |
| --- | --- | --- |
| [Hub sync.ts](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/services/memory-hub/src/sync.ts) | 写事务先锁 `hub_state`，校验 epoch、设备与回执，然后比较 `baseRevision`；事务内更新镜像、事件、游标、回执。`current.deleted` 会拒绝一切普通写入。 | 复用事务和认证规则，增加单条当前镜像读取与独立恢复路由。普通 push 的墓碑保护保持原语义。 |
| [001 初始表](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/services/memory-hub/migrations/001_init.sql)、[003 权限](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/services/memory-hub/migrations/003_sync_permissions.sql) | `change_log` 和 `conflicts` 引用 notes；conflicts 又引用 receipts。日志／回执仅存元数据。运行角色没有批量删表权限。 | 管理清库按 FK 顺序删除，沿用管理角色。仅在实现确有新增 SQL 权限时增加下一条迁移；不改已发布迁移。 |
| [管理 CLI](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/services/memory-hub/src/pairing-admin.ts) | 只有 issue-code／list／revoke，要求 `paperbridge_migrate`；源码明确禁止远程端点取得该角色。 | 加入只输出元数据的库状态查看与带期望 epoch 的清库命令。 |
| [共享合同生成源](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/packages/contracts/generate.mjs)、[TS 类型](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/packages/contracts/src/index.ts)、[Kotlin 合同](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/android/app/src/main/java/com/paperbridge/android/MemoryContract.kt) | 共享对象严格拒绝未知字段。SyncOperation 没有 force／restore 标记；两端区分本机 revision、Hub revision、epoch 和字符串 cursor。 | 添加新读取响应校验与恢复入口语义；复用 SyncOperation 载荷，类型／schema／运行校验／Kotlin／往返样例一起更新。 |
| [Chrome MemoryStore](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/extension/lib/memory.ts)、[同步会话](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/extension/lib/sync-client.ts) | outbox 分 unbound／pending／frozen；noteSync 独立记录两个版本；冲突笔记被排除。`save(deleted)` 清掉已有 candidate，但 `applyPull` 的脏数据分支随后仍可能重新存入非空远端 candidate。 | 补齐「本机已删除时不自动缓存远端正文」；增加带本机 CAS 的解决事务、恢复请求类型和代际处理。此项是代码路径审查发现，尚未运行复现。 |
| [Chrome Hub UI](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/extension/entrypoints/sidepanel/HubSettings.tsx)、[侧栏 App](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/extension/entrypoints/sidepanel/App.tsx)、[后台入口](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/extension/entrypoints/background.ts) | HubConflict 仅显示候选；侧栏把原始 notes 与 usableNotes 分开。孤立冲突可以独立显示。 | 加入对比、确认、草稿与提交状态。浏览器消息在后台重新校验，不能只相信侧栏按钮状态。 |
| [Android SyncRepository](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/android/app/src/main/java/com/paperbridge/android/SyncRepository.kt) | 冲突及未决操作保留本机值；本机已删除时，拉取不保存远端正文 candidate。FROZEN 精确匹配载荷才可确认。 | 增加刷新单条镜像、解决事务、原操作结算和已解决操作收尾；继续使用 Room 原子事务。 |
| [Room v2](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/android/app/src/main/java/com/paperbridge/android/MemoryDatabase.kt)、[本机仓库](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/android/app/src/main/java/com/paperbridge/android/MemoryRepository.kt) | notes／projections／outbox／note_sync／sync_conflicts／hub_connection／vault_meta；删除会清候选，本机 erase 增加 generation 与 fence 并禁用接收。 | 在 v2 上做增量迁移，保存解决操作种类、期望基线、解决中 opId 和获知的新 epoch；禁止 destructive fallback。 |
| [Android 协调器](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/android/app/src/main/java/com/paperbridge/android/SyncCoordinator.kt)、[ViewModel](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/android/app/src/main/java/com/paperbridge/android/SyncViewModel.kt)、[Hub 设置](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/android/app/src/main/java/com/paperbridge/android/HubSettings.kt) | 每次同步有有限请求／时间预算；离开前台取消，重回前台不自动开新会话；已配对连接遇到 EPOCH 会阻断。 | 同一会话互斥下增加显式刷新／解决；恢复与清库不得绕过取消、请求预算或旧 lease 保护。 |

已有本机清除不是 Hub 清空。Chrome `erase()` 与 Android `MemoryRepository.erase()` 都没有向服务端发送整库删除；重配对也不代表已处理旧 epoch。

## 4. 推荐实现方式

### 4.1 先复用已有协议

- 本机覆盖／合并／继续删除：审核最新对比后，使用原 `POST /v1/sync/push`，新 opId，`baseRevision` 固定为本次审阅的 Hub revision。
- 采用 Hub：按 ID 刷新当前镜像，确认仍是审阅版本后，以本机 CAS 事务采用；服务端无需生成空写入事件。
- 显式恢复：新增 `POST /v1/sync/restore`，仅接受当前为墓碑且版本匹配的非删除 Memory；不能在普通 push 上加默认强制覆盖。
- Hub 清库：增加本机管理 CLI，锁同一个 `hub_state` 后推进 epoch、清理同步数据；设备端只接收代际变化与确认清理。

具体请求、竞态、幂等和错误分支见 [SYNC-RULES.md](SYNC-RULES.md)。实施分支添加单条读取与独立恢复接口，原 push／pull 继续沿用。

### 4.2 解决状态放在现有仓库

建议在现有 outbox 条目外层增加 `kind: push | restore`，默认旧记录为 push；解决产生的 pending 条目另外保存用户审阅的 `baseRevision`。普通 pending 仍在冻结时从 noteSync 取基线，解决操作必须冻结审阅时的版本，不能在发送前改成更新的映射值。

sync_conflicts 增加可空 `resolutionOpId`，指出本条冲突正在提交的决定。普通操作仍被冲突门禁阻断，只有匹配此 ID 的解决操作可发送。解决中的笔记仍不可填表或用于模型／PDF候选；只有回执、本机版本和当前候选一起校验通过，才撤除隔离。

Hub 代际变化另存 `observedEpoch`，不要立即覆盖连接已确认的 epoch。这样重启后仍能说明「旧库 E 已失效，Hub 现为 E+1」，并阻止继续出队。

Android 采用 Room v2→v3 增量迁移，外层字段有明确默认值；导出新 schema 并验证 v1→v2→v3 与 v2→v3。Chrome 对应升级现有 Dexie 数据版本以初始化旧条目的外层 kind；不更改旧 FROZEN 的 SyncOperation 内容、opId、epoch 或摘要。两端均不另建一套通用任务队列。

### 4.3 UI 要说明结果到了哪一步

对比页至少显示本机与 Hub 的版本、内容／删除状态、实际发送预览与最近更新设备。`updatedBy` 是最近修改设备，不是原文件来源设备；未知来源继续显示未知。针对当前事实集合保留 source ID、source revision 和确认状态，不能在合并时凭空确认来源。

状态文案区分：待复核、决定已保存但待发送、结果未知待重试、Hub 已确认、版本又变更需复核。没有网络时可保留本机编辑草稿；不能显示「冲突已解决」。HTTP 成功但本机事务失败时，继续重试原请求确认，而不是生成第二个决定。

本机已删除的条目仍需出现在独立的冲突／删除待同步列表，否则正常 notes 列表过滤 tombstone 后将失去处理入口。刷新这类条目默认只持久化版本与删除状态；如需查看远端正文，用户明确打开预览，正文只用于当次审阅，不在后台重新填回 candidate。

## 5. 实施顺序与并行边界

| 顺序 | 工作 | 该步的验证出口 |
| --- | --- | --- |
| 1 | 固定共享新读取合同、恢复语义、解决操作外层字段和错误分支。 | TS／Kotlin 对同一虚构样例一致；原 SyncOperation 样例与旧冻结请求仍有效。 |
| 2A | Hub 单条读取、restore、管理清库及同锁事务。 | 真实 PostgreSQL 上版本变化、重复请求、回滚、清库竞态和旧 epoch 拒绝成立。 |
| 2B | Chrome 解决事务、删除清理和数据升级。 | IndexedDB 定向验证本机 CAS、冻结不改写、重启恢复和清库 fencing。 |
| 2C | Android Room 迁移、解决事务及前台协调。 | JVM 合同、真实 Room 文件迁移／回滚／重开通过。 |
| 3 | 两端对比与确认入口接通真实 transport。 | 真实 Chrome 与 API 35 模拟器在同一 HTTPS Hub 上交叉解决、恢复、清空。 |
| 4 | 完整构建及相关回归，整理证据。 | 构建、自动化、真实入口结果分开记录；剩余真机项明确列出。 |

第 1 步冻结后，2A／2B／2C 可以并行，使用同一合同与样例，不分别发明 force 字段或错误码。真实跨端验收依赖三条实现汇合。开发中先跑定向测试和 lint，源码稳定后集中生成合同、构建和回归；按 [program-quality-guardrails](D:/CodexData/.codex/skills/program-quality-guardrails/SKILL.md) 保持改动集中在上述边界。

## 6. 本轮调查结论与证据边界

调查与实施沿用本机检出目录 `D:/projects/paperbridge/tmp/pb026-main`。实施分支为 `codex/pb-026-sync-conflicts`。前提任务的实测是回归依据。本期的通过项引用 [本轮验收记录](VALIDATION-2026-11-19.md)。
