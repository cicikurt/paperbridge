# PB-025：Android 同步与备份排除技术方案

2026-11-18。基线为远程默认分支 `main` 的 [`572441f`](https://github.com/cicikurt/paperbridge/commit/572441f32ea588d32463219dbe09185d3f9d7eba)，关联 [PB-025 #24](https://github.com/cicikurt/paperbridge/issues/24)。第 1 节记录开工时的前提和缺口。

[实施清单](MILESTONE.md) · [调查依据](RESEARCH.md) · [备份与凭证边界](BACKUP.md) · [验收方案](ACCEPTANCE.md)

## 1. 当前前提与缺口

正式依赖 PB-020／PB-022／PB-023 均已合入。PB-024 PR #72 也已进入 main，可用实际 Chrome 客户端做跨端验收，但 Android 不导入或照搬其浏览器生命周期代码。

| 实际入口 | 已有行为 | 本期需要补齐 |
| --- | --- | --- |
| [MemoryDatabase.kt](../../apps/android/app/src/main/java/com/paperbridge/android/MemoryDatabase.kt) | Room v1，文件 `paperbridge-memory.db`；notes、投影、outbox、vault_meta；schema 已导出。outbox 主键是 noteId。 | 显式 v1→v2 迁移、连接／Hub 版本／游标／候选；队列允许同笔记一份冻结操作和一份后续意图。 |
| [MemoryRepository.kt](../../apps/android/app/src/main/java/com/paperbridge/android/MemoryRepository.kt) | `save/forget(enqueue=false)`；文档、投影、队列同事务；写入时删除旧同笔记队列；payload 使用 `deviceId="local"` 和本机基线。 | 批准范围、冻结／回执／pull 专用事务；独立 Hub 版本与本机 generation。 |
| [MemoryContract.kt](../../apps/android/app/src/main/java/com/paperbridge/android/MemoryContract.kt) | 已有操作、成功回执、pull DTO 和结构校验；操作校验规范 Markdown／facts。 | 业务失败 DTO／解析；pull 的跨字段、游标及规范内容语义校验。 |
| [MemoryViewModel.kt](../../apps/android/app/src/main/java/com/paperbridge/android/MemoryViewModel.kt)、[MemoryScreen.kt](../../apps/android/app/src/main/java/com/paperbridge/android/MemoryScreen.kt) | 普通保存／图片导入只写本机，编辑用 expectedRevision，草稿遇旧版本要求显式重载。来源设备元数据已与 Memory 分开。 | 逐笔同步批准、待发／冲突状态、远端变化后的编辑冲突提示。 |
| [MainActivity.kt](../../apps/android/app/src/main/java/com/paperbridge/android/MainActivity.kt) | 当前任务／记忆／设置三个入口；模型和图片任务各有前后台生命周期。 | Settings 的 Hub 区域和独立同步状态；同步不能受模型可用性开关控制。 |
| [Manifest](../../apps/android/app/src/main/AndroidManifest.xml)、[Gradle](../../apps/android/app/build.gradle.kts) | `minSdk 26`、`targetSdk/compileSdk 35`、INTERNET、`allowBackup=false`；没有新旧备份规则。 | 备份 XML、正式网络策略及仅 Debug 的测试 CA 注入；保持 SDK 范围。 |
| PB-008 `HubDiagnosticActivity` | 独立构建变体访问 `/v1/connection-check`，使用临时 token。 | 本期调用正式配对与同步接口，从主应用设置进入；旧探针不算 SyncClient。 |

## 2. 本期最小交付

本期选择**前台手动同步、Room 持久恢复**：用户点击“立即同步／继续同步”开启一个同步会话，有限轮次推拉；暂时失败保存重试状态并提示再次操作，后台或进程退出不丢失冻结操作。返回应用恢复状态，由用户继续。保存已批准笔记仍先完成本地事务，显示“已保存到本机，待同步”，不等网络。

当前工程没有 WorkManager。本期的前台手动范围不要求新增持久后台调度；将来确需应用退出后调度时再复用这些 Room 状态接入 WorkManager。它是本项目的范围选择，不是 Android 禁止后台同步，也不承诺任务随时运行。[WorkManager 官方定位](https://developer.android.com/topic/libraries/architecture/workmanager)

同步与 `TaskViewModel` 的推理／图片任务分开。不能复用模型 runId、取消按钮、下载状态或 Firebase 配置门禁；没有 `google-services.json` 或模型时，仍能本地编辑和连接 Hub。

默认不开启同步。配对、接收 Hub 资料和批准上传是三个不同动作：

1. 配对只取得设备身份。
2. 用户启用接收时，说明会下载此 Hub 中的全部记忆；v1 没有按笔记的服务端权限隔离。接收的记忆后续编辑／删除也会同步。
3. 本机现有笔记逐条预览并加入；保存或 `Fact.confirmed` 不等于批准上传。预览覆盖事实、规范 Markdown 和来源摘要（可能包含文件名、摘录、摘要值）。

仅本次资料、未确认图片候选、完整任务状态、模型输入／结果和原始文件不进入同步队列。合并／强制覆盖／显式恢复和 Hub 整库清空仍由 PB-026 接手。

## 3. 配对、TLS 与 token

### 用户流程

Settings 增加 Hub 地址、设备名称、一次性码、连接状态和手动同步按钮。只接受规范化 HTTPS origin，拒绝 userinfo、query、fragment 和非根路径，程序固定四条路径：

| 路径 | 用途 |
| --- | --- |
| `POST /v1/pair` | `{code,displayName}`，1 KiB；成功 201，返回 deviceId／token／tokenExpiresAt，没有 epoch。 |
| `GET /v1/device` | Bearer 认证身份，不能代替管理设备列表。 |
| `POST /v1/sync/push` | 一个完整冻结操作，UTF-8 请求不超过 1 MiB。 |
| `GET /v1/sync/pull` | epoch、字符串 after 和 limit；沿用 1–50、默认 20 的协议范围。 |

管理员按 [PB-022](../PB-022/README.md) 从 Hub 本机签发短期码。Android 不持有数据库密码或管理角色。码仅保留在非持久 UI 输入中，使用后清空；配对结果不能通过 Intent、SavedStateHandle、日志或截图传递。配对响应丢失／本机保存失败时提示核对设备并重新签发，不能自动重复消费同一码。

### 网络与证书

沿用平台 `HttpsURLConnection`，另建结构化的 `HubTransport.kt`，不复用诊断页 UI。网络放 IO 调度器且在 Room 事务外；关闭重定向与缓存，使用明确的连接／读取／整轮期限，可取消适配层在取消时断开连接。取消不保证服务端未提交，落盘仍须检查失效状态。失败仅返回安全分类，不把异常正文、URL 参数或 Bearer 记入日志。

正式包只使用平台认可的证书链和默认主机名校验，显式禁用明文。API 35 的应用默认不信任用户 CA，用户在系统设置装了根也不代表本应用已信任。[Network Security Config](https://developer.android.com/privacy-and-security/security-config)

本机 Caddy 内部 CA 通过**仅 Debug** 的本地资源和 `debug-overrides` 注入。可沿用现有 Gradle 属性接入外部资源的方式，为普通 Debug 主应用提供单独的、默认关闭的 Hub 测试信任参数；不开启时仍可正常构建。测试 CA 不进入 main／release 资源、仓库或公开 APK；不能把“Release 忽略 debug-overrides”误当作 CA 文件已自动从包里删除。Release 使用系统信任链的服务；本期不新增正式包任意导入私有 CA 的界面。

模拟器回环优先用 `adb reverse` 映射同一端口，Android 与 Chrome 都访问 `https://localhost:8443`，便于共用同一正确身份的证书。它是开发通道，不证明 LAN 可达。[ADB 反向端口映射](https://developer.android.com/develop/ui/views/layout/webapps/access-local-server#set-up-reverse-port-forwarding-with-adb)

### 凭证保存

用 Android Keystore 生成不可导出的 AES 密钥；token 使用 AES-256-GCM、每次新 IV，并将 connectionId／origin／deviceId 绑定为附加认证数据。加解密在事务外，Room 连接行保存 alias、IV 和密文，与配对元数据一次事务落盘；没有明文 token 列。传输时才解密，状态 DTO 只含身份、期限和计数。[Keystore](https://developer.android.com/privacy-and-security/keystore) · [GCM 示例](https://developer.android.com/reference/android/security/keystore/KeyGenParameterSpec#example:-aes-key-for-encryptiondecryption-in-gcm-mode)

密钥失效、缺失或密文验证失败时停止联网并要求重新配对，不降级明文、不生成新密钥后假称旧密文可恢复。模拟器未实测前不宣称硬件保护；本期也不把 token 加密描述为 Room 全库加密。备份排除与密钥独立不可恢复的边界见 [BACKUP.md](BACKUP.md)。

## 4. Room v2 与迁移

保留 notes 的本机版本、规范 Markdown、投影与来源元数据，追加同步表及显式 Migration(1,2)。旧 outbox 以 noteId 为主键，必须迁成以 opId 为主键并索引 noteId／连接／阶段；否则无法容纳在途和后续意图。迁移导出 v2 schema，保留 v1，并验证真实旧库升级；禁止破坏性重建代替迁移。[Room 迁移](https://developer.android.com/training/data-storage/room/migrating-db-versions)

| 数据 | 角色 |
| --- | --- |
| `hub_connection` | 本地 connectionId、origin、配对 deviceId、token 密文和期限、接收启用／暂停状态、Hub epoch（初始未知）、初始对账完成标记、TEXT cursor、重试次数和时间。 |
| `note_sync` | 连接＋noteId、批准范围、已确认 Hub revision、对应本机 revision、updatedBy；远端候选版本不作为发送基线。 |
| outbox | UNBOUND／PENDING 保存本机 Memory 意图；FROZEN 保存完整 SyncOperation。联合阶段约束保证只保留一份有效载荷，不双写两份 Memory。 |
| `sync_conflicts` | 原因、涉及操作、远端候选、候选 Hub 版本和编辑设备；与原始本机内容分开，候选不自动上传。 |
| 本地失效元数据 | 延续本机清库 generation，增加同步会话 fence；均不是 Hub epoch。每个异步结果携带原 connectionId／generation／fence 及游标或冻结记录标识。 |

旧队列只是本机快照，其 deviceId、epoch 和基线不能直接发送；迁成未绑定意图，用户批准且完成初次对账后再创建新网络操作。升级失败整体回滚并保留源库。

所有本机保存、投影和批准后的意图仍在 `withTransaction` 中提交；失败不显示保存成功。远端应用不能调用现有 `save()` 冒充本机编辑，以免重新生成时间／outbox 或混淆版本，应提供专用的事务入口。

## 5. 版本、冻结与回执

| 值 | 正确含义 |
| --- | --- |
| `notes.revision` | 本机乐观锁；本机编辑或真正应用远端替换时递增，编辑草稿据此拒绝旧保存。 |
| `memory.revision` | 冻结请求时的本机快照版本。 |
| `baseRevision` | 已确认的 Hub 因果基线；首次确认远端不存在时为 0。 |
| Hub epoch | 绑定当前连接的服务端代际，不等于本机清库次数。 |
| seq／cursor | 十进制字符串；Kotlin 可用严格解析 Long 比较，禁止转 Double。合法最大值为 PostgreSQL bigint，版本／epoch 仍受共享安全整数限制。 |

首次启用接收，先以 epoch 0、after 0 做只读探测；只有尚未绑定／未发送的初始化阶段，才能根据 STALE 返回的实际 epoch 重新从 0 对账，限制探测次数。完整分页对账落盘之前不释放待发意图。同 ID 的本机未同步内容与远端发生碰撞时保留候选，不能覆盖或抢写。

```mermaid
flowchart TD
  L[本机保存事务] --> P[合并未发送意图]
  P --> F[事务冻结完整操作]
  F --> N[事务外 HTTPS]
  N -->|响应未知| R[保留原操作与重试时间]
  R -->|用户继续| N
  N -->|成功| A[事务确认该操作与Hub基线]
  A --> Q[后续编辑使用新操作和已确认基线]
  Q --> F
  N -->|冲突或失效| B[保存候选或阻断，等待处理]
```

同笔记最多一份 FROZEN 和一份后续 PENDING。未发送多次编辑可合并为最新意图；首次 fetch 前冻结身份、epoch、基线、opId 和完整快照并持久化。冻结以后即使结果未知也不改载荷；新编辑另排队。当前 `removePending(noteId)` 无条件删除旧请求的行为要改为只替换未发意图。

例如本机 revision 7 首次发布用 Hub base 0；在途编辑为 8，回执返回 serverRevision 1，只确认 revision 7 的操作并更新基线，保留本机 8。随后以新 opId、base 1 发送 8。回执本地提交失败仍用原请求重试，不能按 noteId 清空整个队列。

成功回执核对 opId／noteId／epoch／版本后，仅确认当前对应冻结项。push 的 changeSeq 不推进 pull cursor，否则可能漏掉此前其他设备的变更。

## 6. Pull、冲突与来源

`decodePullResult()` 当前主要检查 Schema 结构。需在 MemoryContract 补充可复用的规范记忆语义检查：noteId 一致、事实 ID 唯一、Markdown 与 facts 逐值一致、删除空值、数据库不可接受字符、游标范围／上界／分页推进；同时补业务失败解析。保留数组顺序、Unicode、前导零、来源及事实属性，不归一化私人值。

每页先在事务外完成网络和校验，再在**同一个 Room 事务**提交镜像、投影、note_sync、来源／冲突候选和 nextCursor。最后一页的初始化完成标记也同事务；投影或游标写失败时整页回滚。事务内重新检查连接／generation／fence／请求起始 cursor，不能把检查与写入分开。

应用顺序先比较已确认 Hub revision，再处理脏编辑：

| 本地状态 | 应用规则 |
| --- | --- |
| 新远端笔记或干净的更高版本 | 保留传入规范内容与来源，分配新的本机 revision，记录独立 Hub 版本。 |
| 重复或低版本 | 不回退、不再递增本机版本、不生成 outbox；有效页仍原子消费 cursor。 |
| 更高版本遇到本机未确认编辑／冻结请求／未绑定同 ID | 保留本机笔记，存远端候选并阻断这条笔记，候选与 cursor 一起提交；不把候选版本当基线强写。 |
| tombstone | 干净镜像清掉正文／事实／投影并留墓碑；脏编辑隔离候选，不自动复活或覆盖。 |

pull 返回当前镜像，版本可能新于 seq 对应事件；seq 只决定消费位置。冲突不阻止其他笔记，但 UI 必须显示待处理；不把候选填入“仅本次”或触发推理。远端变更不覆盖用户尚未保存的编辑草稿，保存时仍使用旧 expectedRevision 并要求显式重载。

当前 `StoredMemory.sourceDevices` 已能表示来源设备未知。首次接收远端 source ID 时保留其身份并明确记录未知设备，避免缺 key 被误解成本机来源；有本地确切映射时才沿用。updatedBy 仅是最后编辑设备，v1 没有原材料导入设备／设备名称查询 API，不能拿它伪造来源。`source.available` 不等于原图已下载，原图仍只在导入时预览。

## 7. 会话、清库与错误状态

用应用进程内一个 SyncCoordinator 和独立 SyncViewModel 管理手动同步，会话持有一个可取消 Job；配置变化、退出前台和进程恢复均从持久状态重建，避免多个 UI 各自启动循环。Room 的冻结选择和确认仍检查当前行，不能仅靠内存 Mutex 保证不重复。

每次手动会话推进 fence，捕获 connectionId／generation／fence。短批次限制请求数／总预算；临时失败写入退避次数和下次可重试时间，回到可操作状态。前台返回只恢复状态，用户点“继续”后重试原操作；不增加后台常驻、前台服务、通知或模型调度。

| 情况 | 行为 |
| --- | --- |
| 网络／TLS／超时／5xx | 分类显示，保留原操作；有限退避后可手动继续，不回退 HTTP、不自动换证书。 |
| 429 | 尊重有效 Retry-After；无该头时沿用本机退避。 |
| 401／到期／密钥不可用 | 停止发送，提示重新认证；配对新身份不能改绑旧冻结操作。 |
| 403、非法响应或 400／413／415 | 阻断问题请求，不改 opId 绕过拒绝。 |
| CONFLICT／单笔 STALE | 保留本机与候选或阻断元数据，其他笔记可继续；解决由 PB-026 接手。 |
| 已绑定连接的 epoch STALE | 停止该连接，原队列保留旧 epoch；不自动换代际重放。 |
| 删除未发笔记 | 同事务清掉旧未发正文／投影／候选值，替换为无正文墓碑。 |
| 已冻结后删除 | 冻结请求不变，后排删除；旧成功回执不能回填本机已删正文。 |
| 暂停／退出前台 | 停止新请求并取消网络，持久操作留待手动继续；旧会话结果须通过当前 fence 才能提交。 |
| 清本机记忆 | 在原 erase 事务中禁用同步、推进 generation／fence、清资料／候选／队列／映射、cursor 重置为 0，保留连接为禁用；Hub epoch 不增加。清库后不自动拉回，用户明确重新获取才从 0 对账。 |

本地 clear／暂停和网络提交使用同一 Room 中的状态判断，提交事务内校验旧 lease 已失效；不能只靠 cancel／disconnect。手动任务的“仅本次”仍由既有 TaskViewModel 管理，整库清除沿用结束该任务的现有回调。

状态至少区分未配对／未启用、待手动同步、同步中、等待网络／退避、需认证、需复核、已暂停和追上本轮上界。同步成功不等于所有设备都已接收；清本机不等于清 Hub，取消也不撤回服务器已提交的写入。

## 8. 建议实施顺序

| 顺序 | 改动 | 验证出口 |
| --- | --- | --- |
| 1 | Room v2、显式迁移和阶段化队列 | 真实旧库升级；本地保存／投影／outbox 故障回滚。 |
| 2 | 新 HubTransport／TokenStore／Hub 设置，Debug 信任配置 | 真配对、Keystore 重开、错 CA／主机拒绝、默认不传资料。 |
| 3 | 版本映射、初始化和冻结／回执方法 | 7→1 样例、响应丢失重试、在途后续编辑。 |
| 4 | pull 事务、候选和 Room Flow 展示 | 页回滚、去重、游标、来源设备和草稿冲突。 |
| 5 | 前台手动会话、暂停／清库代号检查 | 进程重启恢复、退出前台、迟到页与回执不回填。 |
| 6 | 新旧备份规则和独立目标系统验证 | [备份方案](BACKUP.md)中的产物／系统／迁移证据。 |
| 7 | API 35 模拟器＋正式 Hub＋已实现 Chrome | [验收方案](ACCEPTANCE.md)分层执行，真机／LAN 单列。 |

保留 Room、KSP、Kotlin、AGP 和现有 SDK 版本。PB-025 沿用共享 v1 协议，Android 端校验失败形态和分页语义。

普通 Debug 默认信任系统证书。需要测试本机 Caddy 时，可用 `-Ppb025TrustRes=<绝对路径>` 传入仅 Debug 的资源目录，其中包含 `xml/pb_hub_network_security.xml` 与相应的公开根证书 `raw/<根证书>`。XML 的 `base-config` 保持禁用明文并信任系统证书，测试根仅加入 `debug-overrides`。选用测试 APK 前记录根证书指纹。本地资源目录由操作者管理，Release 构建会从主资源集读取生产配置。
