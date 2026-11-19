# PB-026 同步与删除规则

本文记录基于 `0c7ae4a` 的 PB-026 同步规则。已有 push／pull 合同继续有效。新增路径的实测范围见 [验收记录](VALIDATION-2026-11-19.md)。

## 1. 版本与决定

| 标识 | 用途 | 禁止混用 |
| --- | --- | --- |
| Hub vaultEpoch | 标识一次同步库的代际。 | 不能直接取本机清库计数；旧请求不能改成新 epoch 后重发。 |
| Hub revision／baseRevision | 当前镜像版本／用户这次决定的服务端基线。 | 不能由本机 revision 推算；冲突后不得自动重定基线。 |
| 本机 revision／expectedRevision | 防止旧编辑页、旧确认页覆盖本机新保存。 | Hub 成功回执只确认冻结快照，不能顺便覆盖后续本机编辑。 |
| cursor | 十进制字符串，按原始事件推进。 | 不转 JS Number；单条镜像刷新不改变增量 cursor。 |
| generation／fence／connectionId | 隔离清除、暂停、重配对与旧会话响应。 | HTTP 请求取消不能代替落盘时的再次校验。 |
| opId／kind／冻结载荷 | 标识一次固定决定及其 push／restore 入口。 | 结果未知时不换 opId，不改载荷，不切换入口。 |

对比页快照包含连接 ID、本机 generation、noteId、本机 revision、Hub epoch／revision／deleted 状态与完整审阅内容。每次网络动作另外取得当前会话 lease／fence；不要把已经结束的刷新会话 fence 保存为下一次点击的凭据。Android begin／end 会推进 fence，照搬旧 fence 会让有效确认也必然失败。审阅版本与活动会话分别校验，不把任意本机计数发送成服务端授权凭据。

## 2. 最小协议增量

### 2.1 刷新一条当前镜像

使用 `GET /v1/sync/note?vaultEpoch=E&noteId=<编码后的 ID>`。沿用现有设备 Bearer 认证、HTTPS、限速与 `Cache-Control: no-store`。参数禁止未知／重复字段，ID、epoch 的限制复用共享合同。

成功响应为 `{vaultEpoch, noteId, updatedBy, memory}`，其中 memory.revision 为 Hub 版本。新增严格的 TS／JSON Schema／Kotlin 响应校验。读取使用与 pull 一致的短 `REPEATABLE READ READ ONLY` 快照；只返回当前镜像，墓碑只有空 markdown 和 facts，不支持查询历史值。

- epoch 不符：409 STALE，附当前 vaultEpoch，停止旧库操作。
- 同一 epoch 内记录不存在：404 STALE，附 noteId、currentRevision=0；客户端保留复核，不把旧笔记自动当作新建上传。正常删除仍留墓碑，因此这个分支不是「允许恢复」。
- 认证、撤权、TLS、限速、数据库失败沿用已有 transport 分类；新 endpoint 的 404 需单独映射，不改变 push／pull 现有处理。

此读取只服务最新对比和采用 Hub；不推进或重置 pull cursor。之后仍正常增量拉取。读取失败不退回缓存版本直接确认。

### 2.2 本机版本／手动合并／继续删除

使用原 `POST /v1/sync/push`。从已经结算的冲突开始，以新 opId 和固定的审阅基线提交；memory.revision 仍是本机冻结版本，写成功后的 Hub revision 由服务端分配。

普通 push 的规则保持：活记录且版本匹配才更新；墓碑始终返回 CONFLICT，包括对墓碑再提交 delete。已删除且用户选择维持删除时采用 Hub 墓碑即可，无需再制造版本。

手动合并只是一种在设备端编辑完整 Memory 的方式；服务端仍执行普通 CAS。字段、Markdown 与事实集合校验、字节预算和来源字段原样保真都复用当前合同。

### 2.3 显式恢复

`POST /v1/sync/restore` 复用 SyncOperation 结构与 SyncPushResult／SyncFailure，并检查以下条件。

1. 用户看过当前墓碑版本并明确确认重新发布的内容。`memory.deleted=false`，baseRevision 至少为 1。
2. 与 push 相同，先锁 `hub_state`，核对 epoch，再锁身份行并重查凭证有效性，然后查回执。不能绕过过期、撤销或设备 ID 检查。
3. 对新操作，仅当当前记录是墓碑且其 revision 等于 baseRevision 时接受。记录缺失、已被别人恢复、版本变化均不允许静默创建或覆盖。
4. 接受时写下一 revision 的活镜像，产生原有 `upsert` 事件及成功回执，事务原子提交；pull 格式与 change_type 枚举无需增加 restore。
5. 回执的请求摘要必须区分入口：现有 push 摘要算法不变，restore 使用独立的规范化 kind 前缀／包装计算摘要。同一 opId 在两个入口间不能得到同一条成功回执；不匹配返回 REJECTED。
6. 先校验当前 epoch，再查询旧回执。完全相同的 restore 重试返回原决定，即便记录此后又变化；客户端仍需要拉取最新镜像，不能把旧回执当作「当前无人再修改」。

普通 push 不添加 force 参数；新客户端遇到旧 Hub 的 restore 404 时显示需升级 Hub，不尝试普通 upsert、新 ID 复制或自动换 epoch。

恢复发布的是用户当前重新提供／仍保留并审阅的完整内容。服务器墓碑不含已删正文，不能从服务器恢复历史值；已被本机删除清理的正文也不承诺找回。

## 3. 冲突解决流程

```mermaid
flowchart TD
  A[发现冲突并隔离使用] --> B[结算已有结果未知的冻结操作]
  B --> C[读取 Hub 当前镜像并展示对比]
  C --> D{用户选择}
  D -->|采用 Hub| E[再次读取并校验审阅版本]
  E --> F[本机 CAS 原子采用与清理]
  D -->|本机 / 合并 / 删除| G[本机 CAS 保存固定基线的新决定]
  D -->|墓碑上显式恢复| G
  G --> H[冻结并发送 push 或 restore]
  H --> I{Hub 检查与回执}
  I -->|版本又变化| C
  I -->|结果未知| H
  I -->|成功| J[本机 CAS 确认并继续拉取]
```

### 3.1 先结算旧冻结操作

现有冲突可能来自 pull，也可能来自 push 409。若还存在结果未知的 FROZEN，不能直接删掉它，再提交一个新决定：旧请求可能仍在 Hub 执行。

由显式复核操作在同一同步会话中，按原 kind、opId 和载荷重试旧 FROZEN，拿到可确认的成功或终结业务回执，再刷新对比。已有成功或冲突回执可直接用于结算。认证失败、断线、存储失败或会话取消时仍为未决，不能提前宣布解决；请求预算用尽后等待用户继续。

只清理精确匹配且已终结的操作；晚于它保存的 PENDING／本机新版本必须保留。全库 epoch 变化是例外：旧操作已被服务端代际屏障永久拒绝，可在用户确认清理时直接丢弃。

### 3.2 采用 Hub

用户点击确认后，再读取当前镜像。epoch、revision 或删除状态与审阅快照不符，就更新对比并要求重新确认。版本匹配时，在一个本地事务中再次校验本机 revision、连接、冲突状态和 generation／fence，写镜像、投影、版本映射并清理这次明确放弃的旧意图／候选，失效旧任务授权和提案。

本机 revision 递增，noteSync 分别记下 Hub revision 和新的本机 revision。采用墓碑会清正文、facts、来源派生映射及相关候选。不能通过把本机 revision 直接设为 Hub revision 来标记同步。

服务端新鲜检查的时点是该读取快照；它不持锁等待用户或跨越网络事务。检查之后产生的远端新修改由后续 pull 接收。该选择不写服务端，所以不覆盖别人新值。本地 CAS 仍阻止采用操作覆盖此期间的本机编辑。

### 3.3 发布本机／合并／继续删除／恢复

保存决定的本地事务校验审阅快照，递增必要的本机版本，持久化新 opId、kind、固定 baseRevision 与快照，设置 resolutionOpId。现有已批准的 Memory 可继续使用原同步范围；从未批准的碰撞条目必须展示完整发送预览并单独批准，不能因为看过冲突就自动获准上传。

普通冲突门禁只放行此 resolutionOpId。网络阶段不持有 IndexedDB／Room 事务。冻结后不再更改 payload；用户后续编辑另存 PENDING，本次操作仍只代表已审阅内容。

成功回执在同一本地事务中确认：校验活动 lease、精确 FROZEN、opId、epoch 和 `serverRevision=baseRevision+1`；更新映射、删除该冻结项。仅当本机仍是这次快照且没有更高版本的远端候选时，清除对应冲突。若已有新本机编辑或更高远端候选，保留并重新复核，不误清整条笔记的队列。

CONFLICT／STALE 回执为该次操作的终结结果，清理对应不可再成功的冻结尝试，保留最新本机值和冲突；刷新单条当前镜像，由用户作新决定并分配新 opId。INVALID_INPUT 要纠正当前输入，不能盲重试；无关笔记继续同步。

进程重启、worker 回收、前后台切换和成功回执丢失均从持久状态恢复。已知是旧决定的回执不得降低已见 Hub 版本；先与最新候选／单条读取核对，再决定是否撤除隔离。

## 4. 删除与隐私收尾

| 场景 | 处理规则 |
| --- | --- |
| 未批准笔记删除 | 本机清正文、事实、投影及未发送旧快照，不新增 Hub 发布权限。 |
| 已批准笔记删除 | 本机先变为空墓碑；排队 delete。旧 FROZEN 不改写，结算后再以正确 Hub 基线发送删除。界面区分本机已删除与 Hub 已确认删除。 |
| 干净副本收到远端 tombstone | 原子采用墓碑，清派生数据、映射到新版本、推进页 cursor；旧填表授权失效。 |
| 脏副本收到远端 tombstone | 保留本机待审阅值并隔离，不自动复活；可采用删除，或明确审阅并恢复。 |
| 本机已删、远端仍活 | 不自动保存远端正文到 candidate；仅保留版本／状态。采用远端活内容等同撤销本机删除，须明确预览确认。 |
| 删除又遇版本变化 | 用户可采用远端，或审核后以新基线继续删除；不自动把 delete 反复重定到最新版本。 |
| 用户确认维持墓碑 | 清理已终结操作、候选中的私人值和本机派生状态，仅保留同步所需的无值版本标记。 |

本地 tasks／模型提案／表单规则／PDF 预览／Android 编辑器和来源详情中的相关值不得继续被使用；取消旧任务，清理受影响的可重建缓存并在所有使用入口复查版本。删除无法收回已写入网页的值或已导出的文件，文案不能承诺这种效果。

可靠重试所需、结果仍未知的 FROZEN 可能暂存删除前的载荷；不能将其改写成空值后沿用原 opId。它是待结算操作，不是永久私人值审计记录：结束后必须删除，清库时必须清除，默认日志不得输出该载荷。Hub receipt／conflicts／change_log 继续只保留必要版本元数据，不增加旧正文快照。

逻辑删除不等于存储介质安全擦除。PostgreSQL MVCC／WAL、SQLite WAL、系统备份和导出副本属于另一层保留边界；不以 VACUUM 或 secure_delete 宣称远端设备和所有磁盘副本已擦除。[官方依据](RESEARCH.md)

## 5. Hub 整库清空

### 5.1 权限与事务

本机管理 CLI 提供 `vault-status`（epoch／游标／计数）与 `clear-vault --expected-epoch <E> --confirm-clear-vault`。管理员先核对目标环境及 epoch，再执行明确确认。清库要求 `paperbridge_migrate` 数据库角色。

事务按以下顺序执行：

1. 校验参数及管理角色；`BEGIN`，按现有超时设置锁住同一 `hub_state FOR UPDATE`。
2. 当前 epoch 必须等于 expected-epoch，且 E+1 未超过共享安全整数范围。不符即回滚，输出安全元数据，不自动再次清空。
3. 按 FK 顺序删除 `hub.conflicts`、`hub.change_log`、`hub.receipts`、`hub.notes` 的同步数据；保留 devices／device_credentials／pairing_codes 的认证状态。
4. 同事务把 epoch 改为 E+1，保留单调递增的 last_change_seq，不归零。新代际首个空 pull 可返回原 highWatermark，之后的新写入继续递增。
5. COMMIT 后仅输出新 epoch／计数，不输出私人值。任何一步失败则全部回滚。不要对业务表使用无目标约束的 TRUNCATE CASCADE。

先前 push／restore 若先取得状态锁，先提交再被清库删除；清库若先取得锁，旧写入等待后看到新 epoch，返回 STALE。即使旧成功回执已经存在，也先过 epoch 检查。保持原配对与撤销状态，不通过重新签发身份模拟清库。

命令结果不明时，先用 vault-status 核对。再次提交相同 expected-epoch 不得清掉新库后来写入的数据；这由期望代际比较保证，不新增保存私人值的管理回执。

### 5.2 两端收到 epoch 失效

已建立过基线的连接收到带新 epoch 的 STALE 时：

1. 持久记录 observedEpoch；推进 fence，停止旧 push／restore／pull，隔离当前连接所关联的记忆，取消旧任务和候选使用。仍保留原 epoch 与 cursor 以说明待处理状态。
2. 提示「Hub 已清空或更换代际；旧同步副本不会自动上传」。不把该情况归为第一次连接时的 epoch 探测。重配对不能跳过确认。
3. 用户选择「接受新代际并清理旧同步副本」后，在一个事务中删除当前连接的旧映射关联 Memory、事实投影、候选和 outbox，清相关任务／UI 草稿；generation／fence 增加，epoch 改为 observedEpoch，cursor=`"0"`，初始化为未完成，接收仍禁用。
4. 从未关联当前 Hub 的纯本机笔记保留，不能自动批准或入队；历史连接的遗留队列仍不自动迁移。用户可另用已有「清空本机记忆」删除全部本机资料。
5. 用户重新启用同步后，先拉取新库完整基线，再允许逐条新批准。不得把被清理的旧操作换 epoch 或 opId 后批量重发。

若确认前又获知更高代际，旧确认失效并重新提示。不同连接、旧确认页、旧 worker 或旧进程结果在本地事务处都要失败；事务失败时旧 epoch／cursor／资料状态一起保留，并显示未完成。

### 5.3 能保证到什么时点

Hub 清空不会即时通知所有离线客户端。旧客户端可能停留在旧值；已在清库前建立快照的旧 pull 也可能在清库后到达。客户端尚未获知新 epoch 时，无法凭该旧响应判断远端已经清空。

因此验收分别证明：服务端清空提交后旧 epoch 的新请求不能写入；客户端获知新 epoch 或执行本机确认清理后，旧响应不能再落盘或参与使用。后者沿用 generation／fence 并覆盖新增读取与 restore 响应。不能把离线副本、手工导出或旧版本 App 描述成远程擦除成功。

## 6. 必须成组处理的竞态

| 竞态 | 结果 |
| --- | --- |
| 打开对比后本机再次保存 | 旧确认的本机 CAS 失败，保留新值和用户草稿。 |
| 打开对比后 Hub 再修改 | push／restore CAS 失败；采用 Hub 的新鲜读取发现差异，要求重新审阅。 |
| 两个设备同时恢复同一墓碑 | 一个创建下一版本，另一个 CONFLICT；不能把第二次恢复当普通覆盖。 |
| 原 upsert 回执丢失后删除 | 原 opId 重放结算，随后发送独立删除；Hub 最终为空墓碑且不重复创建事件。 |
| 解决请求成功后，本机确认事务失败 | 原请求重试得到原回执；不能新造第二条版本。 |
| 解决期间再次收到新镜像 | 不覆盖本机；更新冲突候选或仅元数据，旧回执不能清除新冲突。 |
| 清库与 push／restore 并发 | 同状态锁决定顺序，清库提交后旧 epoch 写入失败。 |
| 清库确认／本机清除后释放旧响应 | 本地 generation／fence 校验失败，所有表与 cursor 保持清理后的状态。 |

上述规则对应 [验收场景](ACCEPTANCE.md)，不能只通过 UI 显示文案来证明。
