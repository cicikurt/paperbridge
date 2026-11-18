# PB-024：Chrome 记忆同步技术方案

2026-11-18。调查基线为远程默认分支 `main`，提交 [`42e10ce`](https://github.com/cicikurt/paperbridge/commit/42e10ceebbbbad2c4b93c57b321080f1537dd9fe)。任务为 [PB-024 #23](https://github.com/cicikurt/paperbridge/issues/23)。以下保留实施前方案；当前交付见 [实测与交接](VALIDATION-2026-11-18.md)。源码核对和历史验收边界见 [调查记录](RESEARCH.md)，执行顺序与勾选清单见 [MILESTONE.md](MILESTONE.md)，后续实测方法见 [验收方案](ACCEPTANCE.md)。

## 1. 结论与范围

PB-024 的代码前提已具备。PB-010／PB-016 的本地存储来自 PR #45，PB-022 的配对与修正来自 PR #66／#68，PB-023 的同步 API 来自 PR #69，均已进入此基线。现有 Chrome outbox 是未发送的本机意图，不能直接作为网络队列使用。

本期接通一份 Chrome 扩展与一个可信 Hub：配对、逐笔加入同步、本地成功后出队、幂等重试、增量拉取、冲突提示、断线恢复。默认保持本机使用；配对本身不授权上传。启用接收时说明会下载该 Hub 资料库中的记忆，这些远端记忆的后续编辑／删除也会同步；服务端 v1 没有按笔记授权或多用户隔离。

### 核对到的实际入口

| 入口 | 当前实现 | PB-024 要接上的行为 |
| --- | --- | --- |
| [memory.ts](../../apps/extension/lib/memory.ts) | Dexie v2；`save(input, expectedRevision, sync=false)` 原子写 notes／projections／outbox／tasks；同笔记旧 outbox 被删除；`deviceId="local"`、基线为本机版本。 | v3 同步元数据、已批准意图、冻结操作、回执和 pull 事务；保留本机版本校验。 |
| [controller.ts](../../apps/extension/lib/controller.ts) | 普通 `save` 不传同步开关；「仅本次」在内存；本机更新使任务失效。 | 明确的加入同步操作；持久记忆后续编辑继承已批准范围；同步状态与任务失效。 |
| [background.ts](../../apps/extension/entrypoints/background.ts) | 仅接受本扩展 sidepanel 消息；用 Promise 队列串行处理可信操作。 | 注册调度事件；网络在队列外，所有会影响记忆／授权的提交回到同一队列。 |
| [App.tsx](../../apps/extension/entrypoints/sidepanel/App.tsx) | Memory／Settings；显示同步未连接；没有发布批准或同步状态。 | Hub 设置、资料范围预览、逐笔加入、暂停／重试、冲突标记。 |
| [wxt.config.ts](../../apps/extension/wxt.config.ts) | WXT 0.21.5、MV3；生产版无联网 host 权限；PB-008 模式只有独立诊断 host。 | 可选 HTTPS host 权限及 `alarms`；运行时只授权用户选定的 Hub 主机。 |
| [contracts](../../packages/contracts/CONTRACT.md)／[sync.ts](../../packages/contracts/src/sync.ts) | v1 操作、响应、字符串游标和预编译校验器已就绪。 | 使用现有合同；本地队列包装类型留在扩展内。 |
| [Hub sync.ts](../../services/memory-hub/src/sync.ts) | 实际 `/v1/sync/push`、`pull`，幂等回执、版本冲突、代际和一致快照。 | 通过网络调用；不从扩展导入服务端实现。 |

已有 `HubDiagnostic.tsx` 调的是 PB-008 的 `/v1/connection-check`，不能充当正式配对或同步客户端。

## 2. 本期设计决定

1. **同步按整条记忆批准。** 本机保存和 `Fact.confirmed` 都不等于上传授权。用户预览一条 Memory 的事实、Markdown 和来源摘要后，明确加入当前 Hub；此后该条记忆的编辑和删除也会同步。既有记忆不因连接成功批量入队。来源摘要可能含文件名、摘录和摘要值，预览须覆盖它们。
2. **沿用现有 Dexie。** 凭证、连接及同步状态放在扩展自身 IndexedDB 的专用表；token 只在后台读取，状态响应不返回 token。无需另加存储框架或 `storage` 权限。此方案不是系统密钥库或静态加密保证，当前验收用虚构资料；真数据门槛仍属 PB-042。
3. **本地版本与 Hub 版本分别保存。** `notes.revision` 继续用于本机编辑及表单提案失效；`baseRevision` 来自独立 Hub 基线。远端候选版本不能自动成为本机脏编辑的发送基线。
4. **未发送合并，已尝试发送冻结。** 同笔记最多一份冻结操作和一份后续最新意图。冻结发生在首次 fetch 之前并持久化，超时或 worker 退出后按同一操作重试。
5. **单 worker 调度。** 使用现有 MV3 worker、短任务和一个 alarm；不引入 offscreen、常驻连接或跨进程锁框架。
6. **冲突保留并阻断该笔记发送。** 本期展示本机内容、远端候选及原因，禁止冲突笔记自动填表。合并、强制覆盖、显式恢复及远端整库清空由 PB-026 接手。

## 3. 连接、配对与权限

### 3.1 用户入口

在 Settings 增加 Hub 区域，依次输入 HTTPS 地址、设备名称和一次性配对码。管理员按 [PB-022](../PB-022/README.md) 在 Hub 本机运行 `pairing-admin issue-code`，从新私有文件取得短期码；客户端不持有数据库密码或管理权限。

地址只接受规范化的 HTTPS origin，例如 `https://localhost:8443`；拒绝用户名／密码、查询、fragment 和非根路径。显示规范化地址，保存完整 origin（含端口），请求路径由程序固定。只支持一个活动连接；更换地址或设备身份视为新连接。

连接流程为：确认地址 → 在用户点击时申请指定 host 权限 → 后台 `POST /v1/pair` → 验证响应 → 事务保存配对身份 → 用户另行选择同步资料。若配对响应丢失，不重试消费同一码；提示从管理员取得新码，旧设备记录由管理员核对并撤销。

Bearer token 为 PB-022 的 43 字符 base64url 值；验证 `deviceId/token/tokenExpiresAt`，凭证到期或 401 时停止自动发送。配对结果只向 UI 返回设备身份、到期时间和状态，立即清空配对码输入。

### 3.2 网络出口

- 在 manifest 声明 `optional_host_permissions: ["https://*/*"]`，它是可申请范围；不自动获得全站权限。实际 `permissions.request` 只请求规范化 Hub 主机的 `https://<hostname>/*`，必须直接发生在按钮的用户手势中。先做同步 URL 校验，不能先 await 后再请求权限。[Chrome permissions](https://developer.chrome.com/docs/extensions/reference/api/permissions)
- host 权限不是端口隔离，也不是路由隔离。后台 transport 只能访问已保存的完整 origin 和固定四条路径，拒绝重定向；使用 `credentials:"omit"`、`cache:"no-store"`、请求超时。页面和 content script 不能提供任意 URL、header 或请求体。[跨域请求](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests) · [匹配模式](https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns)
- Hub host 授权也可能赋予该主机的脚本注入权限。MVP 将已申请的 Hub HTTPS 主机保留为同步专用：`scan/continue/apply` 拒绝在该 scheme＋hostname 上执行，包含其他端口；检查范围涵盖尚未配对成功和已暂停的已授权 Hub 配置。移除旧配置时移除它独占的 host 授权。这样不会把同步授权当作表单读取授权。其余网站继续走 `activeTab` 和现有执行门禁；同主机演示表单需改用独立主机名。
- 保留 background 对 sender ID、sidepanel URL、channel 的检查；新增动作逐项验证字段。公共查证页、网页及 content script 不能触发配对、出队或读取凭证。同步服务不向网页暴露 token，也不接收网页指令。
- `fetch` 只发生在 worker；不使用 Firebase 公开查证适配器。同步仅序列化合同字段，不序列化整个数据库／Task／DOM／附件。

### 3.3 TLS 与环境

使用 PB-021＋PB-022 正式 Compose。先以 `localhost:8443` 验收，Chrome 必须信任经核对的 CA，证书身份与地址匹配。`fetch` 不能自行加载 CA 或跳过证书校验；浏览器通常只返回网络错误，UI 应提示核对证书、网络和本地网络权限，不能仅凭异常断言具体证书原因。

回环通过后再按 PB-008 手册设置 LAN 绑定、正确证书身份和限源防火墙。PB-008 旧探针及 PB-023 的 Python HTTPS 通过都不替代本期实际 Chrome。Chrome 版本／策略对 Local Network Access 的影响须在目标浏览器验证，现有资料不足以宣称扩展一定豁免。

## 4. 本地数据与升级

在 `MemoryStore` 增加 v3，保持 `notes/projections/tasks/meta` 的既有职责；下列名称是拟议本地类型，不进入共享 v1 JSON。

| 数据 | 必需内容／约束 |
| --- | --- |
| `hubConnections` | 本地 `connectionId`、origin、配对 `deviceId/token/tokenExpiresAt`、启用状态、Hub epoch（初始未知）、pull cursor（字符串）、重试时间／次数；界面仅读取脱敏状态。 |
| `noteSync` | `[connectionId+noteId]`、加入同步批准、已确认 `hubRevision`、所对应本机 revision、最高已见远端 revision、`updatedBy`、阻断原因。 |
| `outbox` 包装记录 | 保留主键 `opId` 及 noteId 索引；附 connectionId、本机快照 revision 和阶段。未发阶段保存最新 Memory 意图；冻结阶段只保存一份完整 `SyncOperation`，再附重试信息。两种载荷用联合类型区分，避免两份 Memory 漂移。 |
| `syncConflicts` | 连接／note 身份、原因、涉及 opId、本机快照标识、远端候选镜像及其 Hub revision；仅本地保存，不能当成新同步内容。 |
| 本机清库 generation | 继续使用已有本机 epoch 作本地失效标记；与 Hub epoch 独立。网络提交前后核对连接身份和该 generation。 |

升级只搬运已有数据：旧 outbox 的 `deviceId="local"`、旧 epoch、`baseRevision` 都不能推断为有效网络身份或 Hub 基线。将旧记录标为未绑定、待确认的本机意图，保留 notes／投影／删除标记；用户批准并完成 Hub 初始化后才能冻结新操作。不能直接发送旧记录或给它们批量替换 epoch。

所有 local save、投影更新、批准后的意图更新和任务失效在一个 Dexie 事务中完成。迁移或后续表写失败须整体回滚，UI 不报告保存成功。普通本机保存不依赖联网、配对或 Hub 可用。

## 5. 版本与 outbox 状态机

| 值 | 来源及使用 |
| --- | --- |
| `notes.revision` | 本机乐观锁；本机编辑和实际远端替换均递增，用于拒绝旧提案。 |
| 冻结 `memory.revision` | 首次发送时的本机快照版本，重试不变。 |
| `noteSync.hubRevision` | 本机内容实际建立在其上的 Hub 基线；成功回执或无冲突应用远端镜像后更新。首次确认 Hub 无该笔记才为 0。 |
| 远端候选 revision | 已看到但尚未应用的版本，只用于冲突与去重，不能自动重定发送基线。 |
| Hub epoch | 从实际协议响应建立并固定绑定此连接；不从本机清库数推断。 |
| `seq/nextCursor/highWatermark` | 规范十进制字符串；比较使用 BigInt，不能转成 Number。seq 是消费位置，不是笔记版本。 |

```mermaid
flowchart TD
  L[本地保存事务] --> P[未发送意图：同笔记保留最新]
  P --> F[事务冻结身份、Hub基线、opId和快照]
  F --> H[事务外 HTTPS push]
  H -->|网络失败或响应未知| R[持久化退避；原操作重试]
  R --> H
  H -->|成功回执| A[事务确认对应操作并更新Hub基线]
  A --> N[有后续编辑：冻结新操作]
  N --> H
  H -->|冲突或失效| B[保留内容并阻断；等待处理]
```

### 5.1 保存与冻结

未发出的连续编辑可替换旧未发意图。入队快照只来自用户批准的持久记忆；「仅本次」、未确认导入候选、TaskHistory 和原始文件不入队。对已加入同步的记忆，后续编辑沿用明确告知的逐笔授权。

首次 fetch 前，用短事务检查连接／generation、批准、笔记是否阻断及同笔记是否已有冻结操作，再构造完整 `SyncOperation` 并校验。`deviceId` 取配对结果；基线取独立 Hub 记录。序列化后的 UTF-8 超过 Hub 1 MiB 限制则提示修订，不反复重传。

一旦进入冻结阶段，即使尚不确定网络是否发出，也不能更改 `opId/deviceId/vaultEpoch/baseRevision/memory`。其后保存只更新后续未发意图。当前 `save()` 删除同笔记全部 outbox 的行为必须改成只清理未发送意图。

例如，本机先编辑到 revision 7，Hub 确认不存在：以 base 0 发 O7。发送中又编辑到 revision 8，保存后续意图。O7 回执分配 Hub revision 1，只确认 O7，并记录基线 1；保留本机 revision 8。随后以新 opId、base 1 发送 revision 8，不能拿本机 7／8 当 Hub 基线。

### 5.2 回执提交

先按 HTTP 状态区分认证错误和业务结果，再用共享校验器验证成功／业务失败体。成功体必须匹配冻结的 opId、noteId、epoch，版本／游标须合法。

在一个事务中更新该笔记的 Hub 基线、确认快照及 outbox；只删除匹配的冻结记录。不能按 noteId 清空后续编辑，不能把旧快照写回 notes。回执事务失败时保留原冻结操作，下次按同一请求取得幂等回执。

push 的 `changeSeq` 只能作为该次回执的证据，**不能直接推进 pull cursor**，否则可能漏掉它之前其他设备的变更。

## 6. 初始化与增量 pull

### 6.1 初次连接

配对 API 不返回 Hub epoch。先用安全整数 0、`after="0"` 发起只读 pull 探测；若收到携带不同 `vaultEpoch` 的 STALE，仅在这个从未绑定／从未发送的初始化阶段记录实际 epoch 并重新从 0 读。完成初始对账后再发送本机意图。若 epoch 持续变化则暂停，避免循环。

同 ID 的本机记忆没有同步基线时，不把远端内容覆盖本机，也不直接以 base 0 抢写；记录碰撞候选。初始拉取完成且确认 Hub 没有此 ID，才以基线 0 发布。本期只连接一个资料库，单库已有配对设备可以读到其中全部记忆。

### 6.2 每页原子应用

网络请求在事务外完成；使用 `validateSyncPullResult` 并补充语义检查：epoch 正确、noteId 等于 memory.id、事实 ID 唯一、非删除 Markdown 与事实一致、删除为空、游标非倒退且不越上界、事件 seq 位于本页消费范围、`hasMore` 时游标确有推进。不能仅凭字段类型通过就落盘。

Dexie 事务内只做数据库工作；不要在事务中等待 fetch／定时器，也不要用长时间 `Dexie.waitFor()` 保活网络事务。[Dexie 事务](https://dexie.org/docs/Dexie/Dexie.transaction()) · [PrematureCommitError](https://dexie.org/docs/DexieErrors/Dexie.PrematureCommitError)

| 本地情况 | 应用规则 |
| --- | --- |
| 未存在且没有本机意图 | 保存远端镜像、投影及来源信息，生成本机 revision，建立 Hub 基线。 |
| 干净且远端 Hub revision 更高 | 替换规范内容，递增本机 revision，使旧授权和提案失效。 |
| 远端 revision 等于／低于已保存版本 | 幂等忽略内容，不回退版本；仍按有效页结果消费游标。 |
| 有未确认本机编辑／冻结操作或同 ID 本机未同步笔记 | 保留本机内容，将新远端镜像作为冲突候选；候选与游标也必须同事务保存。不能直接改变编辑的因果基线。 |
| 远端 tombstone | 干净镜像清空 Markdown／facts／投影并保留墓碑；有本机脏编辑时隔离为冲突候选，禁止自动填写或自动恢复。 |

镜像、投影、noteSync、候选、任务失效以及 `nextCursor` 在同一事务提交；任何后半段失败都回滚游标。返回的是当前镜像，可能比 seq 对应事件更新；按 Hub revision 去重，按 `nextCursor` 消费，不能用返回条数推断游标。重复页不再次递增本机版本或再生成 outbox。

所有真正替换记忆的提交复用可信写队列，避免在表单执行门禁检查后、DOM 写入前插入远端替换。worker 网络等待不占用该队列；事务提交后更新当前临时任务状态并通知侧栏刷新、撤销同意状态。

新增只供扩展内部使用的可填写视图：先对全部本机笔记做现有事实冲突检测，再排除同步阻断的笔记。`state` 保留原始 notes 供 Memory 编辑／冲突展示，另返回 `usableNotes`；`plan/model-input/model-plan/getNote` 的候选与执行门禁都使用该视图。`App.tsx` 将其传给 `FillablePdf`／`FormKnowledge`，PDF 导出前重新读取状态时也核对该视图。不能只让 UI 标红却继续自动填写，也不能把派生阻断写回规范 facts 或同步到其他设备。

### 6.3 来源与可用性

保留 source ID、label、revision、available 及事实属性，不自动把 other／example／未确认／敏感事实变成可填写事实。`source.available` 不能解释成“原始文件已下载到本机”；当前导入代码本来只保存来源摘要。

`updatedBy` 是最后编辑设备，不是材料导入设备。v1 没有原材料来源设备及可供客户端调用的设备名称列表：显示“其他设备（名称未知）”并保留 ID，材料来源显示“来源设备未知”。不伪造“本机来源”，也不为显示名称扩大管理 API。

## 7. 删除、暂停、清库和身份变化

| 情况 | 本期处理 |
| --- | --- |
| 删除尚未发送的记忆 | 同事务移除旧未发正文／投影与候选值，替换为无正文 tombstone 意图；保留明确的删除语义。Hub 支持基线 0 的首版 tombstone。 |
| 删除时已有冻结操作 | 冻结请求不变，清除后续未发正文，排队 tombstone。先确认旧请求结果，再基于所得 Hub 版本发删除。网络未知期间不能假称远端已删除。 |
| 冲突笔记的本机删除 | 清除本机正文和候选中的私人值，保留阻断元数据与删除意图；不能以未应用的远端版本自动重定基线强删，交 PB-026 处理。 |
| 暂停同步 | 立刻停止新请求／取消本轮等待，保留凭证及已冻结操作。晚到结果按连接与 generation 检查；恢复后先核对未确认操作。 |
| 清除全部本机记忆 | 在原 `erase()` 事务中增加停止同步、递增本机 generation，清理本机映射／候选／队列／任务，pull cursor 重置为字符串 0；保留连接配置为禁用，Hub epoch 不增加。晚到响应不能回写，不能自动 pull 填回。用户明确重新获取时从 0 对账，不能沿用清库前的消费位置。 |
| Hub epoch STALE | 只读初始化以外，一律停止旧代际发送，保留旧 epoch；不能换 epoch／opId 后自动重放。PB-026 决定显式重建。 |
| 401／重新配对／切换 Hub | 暂停原连接；新配对产生新 connectionId。旧冻结操作属于旧设备，不能挪给新 token／新 deviceId；保留本机资料并显示待处理，重新对账后由用户重新批准新意图。 |

清除本机不等于远端整库清空。暂停／abort 也不撤回服务端已经提交的操作。冻结快照在收到确定回执前属于重试所需的本地副本，不能承诺删除按钮瞬间擦除所有已发送副本。

## 8. 调度、失败与界面

worker 在模块初始化同步注册消息、`alarms.onAlarm`、`runtime.onStartup`、权限撤销监听；启动时异步打开数据库并检查／重建 alarm。内存 single-flight 只防止当前实例重复启动，可靠状态仍在 Dexie。MV3 worker 可随时退出，不能依赖侧栏存活或长定时器。[生命周期](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle) · [alarms](https://developer.chrome.com/docs/extensions/reference/api/alarms)

触发来自已批准的本机事务完成、用户“立即同步”、启动和 alarm。每轮先恢复未确认的冻结请求，再继续 pull／处理未发意图；每轮限请求数和约 20 秒预算，后续进度交给下一次唤醒。单请求建议 10 秒超时。无待发时仍以约 1 分钟周期检查远端变化；这是产品调度值，不宣称浏览器准时唤醒。兼容当前工程 API，不依赖 Chrome 150 才提供的 alarm 持久性选项。

| 结果 | 行为 |
| --- | --- |
| 网络／TLS失败、超时、5xx／STORAGE_FAILED | 保留原操作，按持久化次数退避，例如 30s、60s、120s，上限 5min，附少量随机抖动。UI 可主动重试。 |
| 429 | 进入退避；有合法 Retry-After 时尊重它；当前 Hub 不保证提供该头。 |
| 401 或本机到期 | 显示需重新认证，停止自动发送。 |
| 403／REJECTED | 显示权限／身份异常并阻断，不能通过更换 opId 绕过。 |
| 409 CONFLICT | 隔离本机／远端候选并标记需处理；其他笔记可继续。 |
| 409 STALE | 区分 epoch 不符与单笔非零基线丢失；前者停连接，后者停该笔记；都不自动强写。 |
| 400／413／415 或成功体不符合合同 | 显示输入／协议异常，保留本地数据并阻断问题操作，避免无限重试。 |
| 本地事务失败 | 不确认出队、不推进游标；显示本地保存失败，允许恢复后原样重试。 |
| host 权限撤销 | 立即停止请求，显示需要重新授权；保留本地资料。 |

UI 至少显示：未连接／未启用、同步中、等待网络或退避、需重新认证、需要处理冲突、已追上本次拉取上界、已暂停。同步成功不等于其他设备已下载；还有 outbox 或 `hasMore` 时不能显示“全部完成”。同步动作不抢焦点，不把安全错误详情、事实值或凭证写入日志。

`state` 返回连接的脱敏状态、待发／冲突计数和记忆展示信息，不返回 outbox 完整载荷。现有统一错误包装可保留，UI 通过专用的安全同步状态取得可操作原因。

## 9. 建议实施顺序与改动面

| 顺序 | 文件／模块 | 验证出口 |
| --- | --- | --- |
| 1 | `memory.ts` v3、本地队列包装和事务方法 | 旧库升级、local save 回滚、未发合并、冻结期间后续编辑。 |
| 2 | 新 `hub-transport.ts`、连接设置、`wxt.config.ts` | 配对、指定 host 授权、固定 origin／路径、认证失败、Hub host 的 DOM 拒绝。 |
| 3 | 新 `sync-client.ts`，后台短提交队列与 alarm | 冻结→网络→回执；worker 退出后同 ID 恢复；本地保存不被网络阻塞。 |
| 4 | pull 事务、来源展示与冲突隔离 | 版本去重、镜像／投影／游标回滚、旧授权失效、删除和 epoch 阻断。 |
| 5 | 侧栏 Hub 设置／记忆逐笔批准／状态；`erase()` 联动 | 默认不发送、范围预览、暂停、清库晚到响应、重启恢复。 |
| 6 | 定向测试后集中生成、构建与真实 Chrome／Hub 验收 | [验收方案](ACCEPTANCE.md)中的分层证据。 |

共享校验器和样例优先复用；新增本地包装类型不需要改 v1 合同。若修改共享合同，必须同时更新 Schema、TS、生成产物和 Kotlin／fixtures。新私密同步模块加入现有 `.dependency-cruiser.mjs` 的公共查询隔离规则，不能让 public lookup 间接读取连接或记忆。

现有 `tests/privacy-release.test.ts` 明确断言没有 optional host 权限和仅三项基础权限。本期须将它更新为新的、具体的安全断言：仅新增 alarm 和可申请 HTTPS 范围、安装后无自动 host 授权、没有批准的连接／记忆就无请求；保留生产版无网页 action 授权时的拒绝回归，增加 Hub host 授权不能作为 DOM 授权的反例。不能只删掉原断言。

本次没有未查明而必须由用户裁决的协议前提。上面列出的默认行为属于可审查的实施方案；后续编码须以最新代码与 Issue 为准，不能将本文件当成已经完成的验收结果。
