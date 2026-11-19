# PB-025 Android 同步与备份排除实施清单

[Issue #24](https://github.com/cicikurt/paperbridge/issues/24) · [技术方案](README.md) · [备份方案](BACKUP.md) · [详细验收](ACCEPTANCE.md) · [调查依据](RESEARCH.md) · [2026-11-18 实测记录](VALIDATION-2026-11-18.md) · [2026-11-19 补测](VALIDATION-2026-11-19.md)

2026-11-18。实现分支 `codex/pb-025-android-sync` 从拉取并核对的远程 `main`（`572441f`）创建，复用 PB-025 已有检出。独立记录实现和实测结果，验收项按实际结果勾选。

## 执行规则与阶段顺序

按 `program-quality-guardrails` 执行「改动 → 定向验证」。复用现有 Room、KSP、Kotlin 合同、Compose 入口与 ViewModel 工厂；把变更放在负责该行为的模块，不顺带升级 SDK／工具链或引入同步框架。每阶段记录实际结果，只有实施及对应验证完成才勾选；未执行写 `not run`、原因和补验条件。

| 阶段 | 内容 | 退出条件 |
| --- | --- | --- |
| M0 | 核对基线、入口与范围 | Issue／前提与实际调用链一致。 |
| M1 | Room v2 与本地事务 | 旧库无损升级，本机写入和队列原子提交。 |
| M2 | 配对、TLS 与 Keystore | 主应用能安全保存身份；默认不传记忆。 |
| M3 | 版本映射与冻结重试 | 本机／Hub 版本独立，在途载荷不可变。 |
| M4 | 原子 pull、前台会话与清库 | 候选／镜像／游标同事务，旧会话结果失效。 |
| M5 | 新旧备份规则与产物配置 | Debug／Release 实际配置及资源符合方案。 |
| M6 | 本地测试与集中构建 | JVM、Room／Compose、迁移与相关回归有证据。 |
| M7 | API 35＋正式 Hub＋Chrome | 双向同步、故障与晚到响应经过真实入口。 |
| M8 | 目标系统备份／恢复 | 系统通道的实际结果可核对，不以 XML 代替。 |
| M9 | 交付与补验边界 | 证据、清理、待验项和后续交接清楚。 |

M1 一次定义本期 v2 schema，再逐步接入方法。M3 可先用受控 transport 测试；实际出队须等 M4 的初始对账完整落盘。开发先跑受影响的定向测试和 lint，源码稳定后集中生成、构建及回归；不并行堆叠多个重构建／连接测试／Docker 验收，未受改动影响的通过结果可以复用。

## M0：对齐当前代码与任务范围

- [x] 查看 `git status`、分支、HEAD 与 Issue #24，记录实际基线和前提合入提交。读取本目录四份方案及 PB-020／PB-022／PB-023 的源码与验收，核对可用 Chrome 实现；保留用户及其他 agent 的改动，不覆盖工作分支。
- [x] 追踪 `MemoryDatabase/MemoryRepository`、编辑／图片导入保存、`MemoryContract`、三入口 UI 和已有测试。确认旧 outbox 的 noteId 主键、`deviceId="local"`、本机 baseRevision 和无条件移除旧队列均需调整；不要把 PB-008 诊断页当正式 SyncClient。
- [x] 固定本期为前台手动同步、持久状态可恢复、逐笔批准和系统备份排除。模型／图片任务独立；不新增 WorkManager、常驻服务、原文件上传或自定义云备份。冲突解决、强制恢复和远端清库交 PB-026。

阶段退出：改动面和验证入口可审查；设计与当前代码有出入时先修订对应方案，不靠扩大授权或缩小验收口径过关。

## M1：Room v2，先保住本地资料与事务

- [x] 在现有数据库增加连接、note_sync、冲突和失效元数据；outbox 改用 opId 主键并按连接／noteId／阶段索引，能容纳一份冻结操作及一份后续意图。连接预留 token 密文／alias／IV，cursor 用 TEXT，generation／fence 与 Hub epoch 分开。
- [x] 实现显式 v1→v2 迁移并注册，保留 v1、导出 v2 schema。使用真实旧库验证 notes、投影、来源映射及墓碑保留；旧 payload 只迁为 UNBOUND 本机意图，不替换设备身份／epoch 后直接发送。升级失败回滚，不用破坏性重建清库。
- [x] 延续 `save/forget` 的本机乐观锁和规范 Markdown。已批准的文档、版本、投影、意图与同步元数据同一 `withTransaction` 写入；最后阶段失败时原资料和旧队列不变。默认本机保存、图片候选和“仅本次”不自动入网络队列。
- [x] 将待发与冻结记录区分，普通保存只合并未发送意图，不再按 noteId 删除全部 outbox。给确认回执／应用远端页提供专用事务方法，不通过普通 `save()` 生成重复上传或错误本机时间／版本。

阶段退出：旧库可重开且资料无损；真实 Room 故障注入证明本机写入与队列整体回滚，网络不可用不影响本机保存。

## M2：主应用配对、TLS 与凭证

- [x] 新增平台 `HttpsURLConnection` transport，只接受规范化 HTTPS origin 和固定四条路由，拒绝 userinfo／query／fragment／非根路径、任意请求头和重定向。IO、加密及网络等待放 Room 事务外；设置并测试连接／读取／整轮期限，取消时主动断开连接。
- [x] 从主应用 Settings 接通一次性码配对并验证身份／token／到期时间。输入用后清空，配对响应丢失或本机保存失败时给出核对设备与重新签发的提示，不盲目重复消费同一码。管理员角色与数据库密码不进入 App。
- [x] 用 Android Keystore AES-256-GCM 保存 token，每次新 IV，按方案绑定 connectionId／origin／deviceId；密文和身份元数据一次事务落盘。状态 DTO、Intent、SavedStateHandle、日志和错误中无明文 token。验证重开可解密，密钥缺失／失效或完整性失败时需重新配对，不回退明文。
- [x] 主包使用默认 TLS／主机名校验并禁用明文；为普通 Debug 提供默认关闭的本地测试 CA 注入方式。不开启时仍可正常构建，Release 不带测试 CA；核对 pb008 变体的 Manifest／资源合并，不把旧诊断入口带入普通包。
- [x] 分开配对、启用接收和逐笔批准。预览整条 Memory 的事实、Markdown 与来源摘要，并告知接收范围和后续编辑／删除同步规则。仅配对时无记忆推拉，未批准本机笔记不上传；无 Firebase 配置／模型也能操作 Hub 设置。

阶段退出：安全连接和凭证可持久恢复，拒绝证书／身份错误；本地确认与上传批准没有混为一谈。

## M3：版本映射、冻结与回执

- [x] 分别记录本机 revision、冻结快照 revision、已确认 Hub revision、候选版本、Hub epoch 和字符串 cursor。基线来自本机内容所依据的 Hub 版本；不能取本机 revision 或未应用的候选版本。用共享样例验证本机 7、Hub 1 和 `9007199254740993` 游标，禁止转 Double。
- [x] 实现初始只读探测和对账完成门禁。只有尚未绑定的初始化阶段，才可根据 STALE 返回的实际 epoch 从 0 重试；次数有界。同 ID 的本机未同步笔记与远端碰撞时保留双方，不覆盖或抢写；M4 最后一页事务完成后才允许真实发送。
- [x] 首次网络请求前用短事务冻结完整 SyncOperation：opId、配对身份、连接、原 Hub epoch、独立基线及本机快照；校验规范内容和 UTF-8 大小。冻结后任何重试逐值不变，后续编辑／删除另排队，不能换载荷沿用旧 ID。
- [x] 先分 HTTP 状态再解析响应，补齐 Kotlin 的业务失败 DTO／严格解码，保留认证 `{error}` 与同步业务结果的区别。成功回执匹配当前冻结记录后，同事务更新 Hub 基线并仅确认该项；回执本地写失败不出队，push changeSeq 不推进 pull cursor。
- [x] 临时网络／超时／5xx 和 429 持久化重试次数、时间和安全原因；有效 Retry-After 不被手动按钮绕过。401／到期、403、两类 STALE、CONFLICT、400／413／415 和非法成功体按方案暂停或阻断，不无限重试或自动重定基线。
- [x] 验证 O7 冻结后保存 revision 8：原操作不变，O7 的回执只确认 7，随后以新 opId、Hub base 1 发送 8。补响应丢失、本地回执提交失败与重开后的同请求恢复；旧回执不删除新意图或回写旧正文。

阶段退出：队列状态及版本含义明确；受控客户端测试能证明不丢后续编辑，正式 Hub 幂等性留 M7 同时核对。

## M4：原子 pull、前台会话与晚到响应

- [x] 在 MemoryContract 补齐可复用的规范内容与 pull 语义检查：noteId、唯一事实 ID、Markdown／facts、删除空值、非法字符、epoch、事件范围、cursor／上界／分页推进。保留数组、Unicode、前导零及来源属性；非法页不消费游标。
- [x] 网络完成后，在同一 Room 事务检查 connectionId／generation／fence／请求起始 cursor，并提交镜像、投影、note_sync、来源／候选及 nextCursor；末页初始化完成标记也同事务。投影、候选或 cursor 后段失败整页回滚，不能事务外先检查再写。
- [x] 先按已确认 Hub revision 去重，再判断更高版本是否与脏编辑冲突。干净镜像更新递增本机 revision；重复／低版本不回退、不再入队。脏编辑、冻结请求或同 ID 本机资料遇到更高版本时保留候选并阻断该笔记，候选与 cursor 一起保存，其他笔记仍可继续。
- [x] Room Flow 展示冲突／来源和手动同步状态。updatedBy 不能冒充材料导入设备，远端 source 的名称未知须明确显示。远端更新不覆盖未保存草稿，旧 expectedRevision 保存时要求显式重载；候选不进入“仅本次”或触发模型。
- [x] 独立 SyncCoordinator／SyncViewModel 管理一个前台手动会话，按实际生命周期取消网络并推进会话 fence；限制每轮请求数／耗时。返回前台／进程重启恢复状态，由用户继续；不自动重跑模型、发起未批准请求或创建常驻任务。
- [x] 扩充 `erase()` 的一个事务：禁用同步、推进本机 generation／fence、清 notes／投影／队列／候选／映射、cursor 重置为字符串 0，Hub epoch 不增加；保留连接为禁用，沿用结束手动任务的回调。成功才报告本机清除；失败不留半清理状态。
- [x] 暂停、换连接、重配对和清库后，旧网络结果必须在提交事务内再次核对当前身份／失效标记／对应记录。删除未发正文与候选值，冻结后删除另排墓碑；旧页或回执不能重建资料／映射／队列、推进 cursor 或自动恢复联网。取消网络不替代该检查。

阶段退出：页与游标原子提交、冲突可恢复审查；慢网络不阻塞本地保存／清库，旧会话结果不能越过持久化失效边界。

## M5：备份排除与 APK 配置

- [x] 按 [BACKUP.md](BACKUP.md)保留 allowBackup=false，新增 fullBackupContent 及 dataExtractionRules，后者分别包含 cloud-backup、device-transfer。按实际目录覆盖全部九个 domain，含数据库整体、文件／偏好、应用 external files 及 device-protected 区域，避免遗漏 WAL／SHM、连接密文与候选。
- [x] 检查 Debug／Release 合并 Manifest、实际打包 XML 和资源；配置未因变体覆盖丢失。测试 CA、私钥、配对码、token 与本机秘密不在 Release 包；不把 debug-overrides 被忽略等同于 CA 文件已从包中移除。
- [x] 核对当前资料落点：原图仍为导入预览，不为本期增加附件云备份；系统相册不受本应用规则管辖。token 密钥／密文的失效处理与“数据库不被复制”分别验证，不宣称 Keystore 加密等于 Room 全库加密。

阶段退出：交付产物确实携带本期策略，供 M8 在目标系统验证；XML 或 Manifest 检查本身不算备份／迁移通过。

## M6：本地测试、迁移与集中构建

- [x] 扩充 JVM 合同测试：共享 sync.json／android-memory.json 往返、Unicode／前导零／来源、大小与安全整数、非法失败／成功响应、规范内容和墓碑；测试校验不默默改值。共享协议变更时同步 Schema／TS／Kotlin／生成物与两端样例，否则保持 v1。
- [x] 在 API 35 用真实 Room 跑 v1→v2 迁移、文件重开、本地写入回滚、冻结后编辑／删除、回执确认失败、pull 各表失败回滚、重复页／低版本和初始对账门禁。必要的 room-testing 与现有 Room 2.8.5 对齐，不升级整条依赖链。
- [x] 用可控 transport 验证超时／退避／取消、前后台、进程重建和换身份。清库后让请求忽略取消继续交付旧 pull 及旧 push 成功回执，核对资料表仍空、cursor 为 0、连接禁用、generation／fence 增加且无新请求；重开仍保持。
- [x] 补 Compose 入口回归：未配置模型仍能本机操作／设置 Hub、仅配对不传记忆、逐笔批准预览、错误可操作、冲突可见且不覆盖草稿、来源设备未知、仅本次不入持久队列；同步不会触发推理或图片任务。
- [x] 在设备测试中验证 Keystore 重开、密钥缺失／密文损坏、连接绑定和无明文回退。用虚构 canary 核对 Room／日志／UI／Intent／SavedStateHandle 没有明文 token，状态展示不泄漏网络错误正文或私人值。
- [x] 定向测试稳定后集中执行单测、lint、Debug 构建、原 `connectedDebugAndroidTest` 及 Release lint／打包；检查 KSP schema、产物和相关 pb008 变体。连接测试 runner 失败先看 setup／UTP 日志，不能用手动 ADB 运行替代指定 Gradle 入口；失败或未运行分别记载。

阶段内按受影响类选择定向测试；集中命令从仓库根目录执行，设备连接前先确认目标 serial，缓存尽量放 D 盘：

```powershell
$env:JAVA_HOME = 'C:/Program Files/Java/jdk-17.0.14+7' # 以实际 JDK 17 路径为准
$env:ANDROID_HOME = 'D:/projects/paperbridge/tmp/android-sdk'
$env:ANDROID_USER_HOME = 'D:/projects/paperbridge/tmp/android-user'
$env:GRADLE_USER_HOME = 'D:/projects/paperbridge/tmp/cache/gradle'
apps/android/gradlew.bat -p apps/android :app:testDebugUnitTest
apps/android/gradlew.bat -p apps/android :app:lintDebug :app:assembleDebug
apps/android/gradlew.bat -p apps/android :app:connectedDebugAndroidTest
apps/android/gradlew.bat -p apps/android :app:lintRelease :app:packageRelease
git diff --check
```

未签名 Release 产物只证明打包／资源配置，不能记作已安装后的系统验证。当前网络可用受控适配器，但不能据此勾选真实 TLS、正式 Hub 或系统备份；不重复构建未受影响的模型／Web 模块。

## M7：API 35 模拟器＋正式 Hub＋Chrome

按 [ACCEPTANCE.md](ACCEPTANCE.md)使用虚构资料、独立 Compose 项目／卷、主应用 Debug APK 和专用 API 35 AVD；优先无 Firebase 配置完成闭环。下列各项保留 App 可见操作及服务端证据，不能用 Node／Python 客户端或旧验收代替。

- [x] 构建并记录正式 Hub 镜像、源码和 001／002／003，Caddy 仅绑定回环，Hub／DB 无宿主端口。用独立密码文件和短期码；安装本次 APK，从主应用 Settings 进入正式流程。
- [x] 用选定 serial 做 adb reverse，App 与 Chrome 使用同一正确身份的 localhost HTTPS origin。无测试 CA 时失败；注入已核对的 Debug 公有根后正确主机成功，错误主机仍拒绝，未关闭证书校验。记录证书指纹和实际构建／端口。
- [x] 配对后尚未启用时无记忆接口请求。创建 A、B 和仅本次 C，只批准 A；预览与真实请求一致，Hub 不包含 B／C、任务／模型输入或原图。未批准、断网时本地保存与重开正常。
- [x] Android→Hub→实际 Chrome，再 Chrome→Hub→Android；独立设备身份，核对共享样例值、版本映射、大字符串 cursor、来源未知。重启 App 后凭证与已确认状态可恢复，用户手动继续。
- [x] 停 Hub／断网期间连续编辑后重启 App，显示待同步且本机新值仍在；服务恢复后按原策略合并未发意图并发布。前台会话中返回 Home／切换应用停止请求，返回后不自动启动模型或网络，手动继续正确。
- [x] 让正式 Hub 已提交 push 后丢弃一次客户端回执，继续时核对原 opId／原载荷，服务端只新增一次版本／事件／回执；等待中另存的编辑保留并按正确 Hub 基线发送，重开后同样成立。
- [x] Chrome 与 Android 从同一基线离线编辑，再先后同步；一端成功，另一端保留本机值及远端候选、显示待复核，其他笔记可继续。App 草稿不被 pull 静默覆盖；冲突解决不假称本期已提供。
- [x] 双向删除已同步笔记，另一端消费无正文 tombstone；覆盖冻结 upsert 后删除、重启不复活和旧客户端拒绝。墓碑传播与“清本机”分开验证。
- [x] 在测试侧延迟正式 Hub 已完整返回的 pull 页，App 界面清库后再释放；核对资料／候选／映射仍空、cursor 为 0、连接禁用、generation／fence 增加。再对真实已提交 push 的成功回执重复该流程；旧回执不能重建记录或触发回拉，重启仍保持。2026-11-19 使用 OnePlus API 36 验证两种响应及进程重启。
- [x] 管理 CLI 撤销后 App 的真实请求 401 并停止发送；补到期／错误凭证、403、两类 STALE、429／413／503 及非法响应。安全提示、退避和恢复符合方案，不能改绑身份／换 epoch／换载荷绕过拒绝；过滤 Logcat／Hub 日志确认无秘密与私人正文。

晚到时序夹具放测试侧，保留实际 HTTP 状态与字节，记录延迟点、界面清库和事务结果。只证明 abort／timeout 成功或使用伪响应时，写对应测试层级，不勾选真实晚到响应通过。

## M8：目标系统备份／恢复独立验收

完整步骤及命令见 [BACKUP.md](BACKUP.md)。只在专用测试 AVD／测试设备上做卸载、恢复或通道初始化，不能清理用户资料或其他任务的数据集。

- [x] 记录目标系统／API、安装 APK／签名／包配置及备份 transport。先读取并保存 enabled、已选通道和 secure settings 原值；确认实际可用通道，不假定 AOSP 必有 GMS／D2D。核对安装包对应 M5 的实际 XML 与 allowBackup 标志。
- [x] 在测试 App 里建立已确认存在的虚构记忆、未发意图和配对身份，并在覆盖目录放非秘密 canary；暂停同步，排除恢复时从 Hub 下载造成的干扰。通过实际 bmgr 通道触发备份，保存过滤日志和返回，不能为拿到 Success 改成 allowBackup=true。
- [x] 按实际可用数据集执行恢复／卸载重装，未重新配对或同步前检查 Room、outbox／候选／cursor、连接及私有目录无旧 canary。若系统拒绝备份且无可恢复集，如实记录该结果，不虚构成功 restore；单凭退出码、Success 或旧 adb backup 的小／空文件不能通过。
- [x] 单独测试旧密文但密钥不可用时需重新配对、无自动发送／明文回退；与系统实际恢复证据分开。Release 的资源检查与已安装 Debug 的运行结论也分开，不宣称所有 ROM／版本均通过。
- [x] 在具备 D2D transport 的 API 31+ 专用系统补单机迁移通道测试，核对应用资料未转移。2026-11-19 在 OnePlus API 36 的独立测试包运行。D2D 通道拒绝了该包，包级恢复为 0 个包。本轮未初始化整条通道，真实 Google Drive／厂商两机迁移未执行。
- [x] 恢复本轮修改的备份通道、enabled 与测试参数，清理独占数据集／凭证，保留脱敏证据。未验的关键通道保持未勾选；备份排除验收不从同步或 Keystore 成功自动推导。

## M9：真机补验、证据与交接

- [x] 有选定测试手机时，在同一演示网络补实际 LAN origin、证书身份、限源防火墙、断线恢复和前后台流程，并单列该 ROM 的备份／迁移结果。2026-11-19 使用 OnePlus API 36 验证，厂商两机迁移仍待验。
- [x] 审查实际 `git diff`、`git diff --check`、KSP schema、包与秘密扫描。新建实测记录，填写实际提交／镜像／APK、命令与退出结果、JDK／Gradle／AGP／Kotlin／Room／SDK／模拟器／Chrome 版本、故障夹具、脱敏截图／日志及未运行项；计划、实现和各层验收不能混写。
- [x] 清理本轮独占容器／卷／网络、明文凭证、故障夹具的临时 APK／profile／CA，恢复 AVD 的临时改动；保留交付 APK、源码及脱敏证据，不影响其他任务。交接 PB-026 的候选、基线、删除和代际边界；只有实际完成项勾选，有关键同步或备份缺口时不宣称 Issue 整体验收完成。
