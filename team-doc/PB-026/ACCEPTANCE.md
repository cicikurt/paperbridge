# PB-026 验收方案

状态：待实施、待运行。本文列出后续 coding agent 的检查方法，不是本轮通过记录。基线、范围及前提见 [README](README.md)，预期行为见 [SYNC-RULES](SYNC-RULES.md)。

## 1. 环境与证据

只用虚构资料和独立测试库。准备两条可同步 Memory A／B、一条未批准的本机 Memory L、一条「仅本次」资料 T，包含前导零、Unicode 和明确的来源 ID／revision，避免只验证纯字符串值。

| 层级 | 必须记录 | 能证明什么 |
| --- | --- | --- |
| 本地定向测试 | 提交、命令、测试名称、结果；冻结载荷哈希而非正文 | 合同、状态机及本机事务；fake IndexedDB／mock transport 不证明真实跨端。 |
| 实际 PostgreSQL／正式 Docker 镜像 | 镜像 ID、迁移、Compose 项目、PostgreSQL／Caddy 版本、接口状态码、行数与版本 | 服务端事务、权限、HTTPS、并发和真实回执。 |
| 实际 Chrome | Chrome 版本、扩展产物提交、原生侧栏入口、权限与数据库观察 | 正式浏览器的 worker、消息、IndexedDB 和 UI 行为。 |
| Android API 35 AOSP 模拟器 | serial、系统／SDK／APK 版本、Room 文件重开、instrumentation 结果 | 实际 Room、生命周期、Compose UI、联网和进程恢复。 |
| 可选真机补验 | 型号／API、LAN 地址与信任方式、复测场景 | 真机网络和生命周期；模拟器结果不能替代。 |

客户端仅信任正确主机的有效证书，不用 trust-all。复用 PB-008／PB-025 的隔离证书方案时，测试信任不能流入普通 APK 或扩展发布产物。临时目录、下载、Gradle／pnpm 缓存及产物优先放 D 盘；测试端口、Compose 项目、AVD 与 Chrome profile 独立命名，不能清除他人资源。

每个场景记录 UI、网络和持久状态三个观察面。正文只在隔离测试夹具中存在，分享证据使用 canary／哈希、版本、数量、状态码，不分享 token／配对码或用户资料。

## 2. 本地合同与数据库验证

### 2.1 共享合同和 Hub

| 编号 | 操作 | 通过条件 |
| --- | --- | --- |
| L01 | 新读取响应、恢复操作在 TS 和 Kotlin 往返；输入未知字段、错误类型、重复查询参数、无效墓碑、NUL／孤立代理、超安全整数和大游标。 | 两端接受／拒绝一致；游标保留字符串，来源和前导零不变；原 sync.json 样例仍通过。 |
| L02 | 建 A revision 1；普通 push 改到 2、删除到 3。用旧基线及精确墓碑基线提交普通 upsert。 | 都不能复活；普通 push 对墓碑继续返回 CONFLICT，notes 中没有正文／facts。 |
| L03 | 以墓碑 3 为基线并发两个不同 opId 的 restore，再分别重放；再用同 opId 跨 push／restore 重放。 | 仅一次恢复创建 revision 4；另一决定冲突。同请求回执固定，不多出事件；入口混用被 REJECTED。 |
| L04 | restore 的 epoch、身份、凭证、baseRevision 或当前删除状态不符。 | 不创建／覆盖记录；撤销和过期不能因曾有成功回执而绕过。 |
| L05 | 固定基线的本机／合并／delete 决定在服务端另一修改后提交。 | CONFLICT，版本与内容不回退；新决定必须经用户重审后换 opId。 |
| L06 | 在镜像、事件计数或回执写入处制造真实数据库错误；重试原操作。 | 整个事务回滚，恢复后最多一次有效版本／事件。 |
| L07 | 只读新镜像：活记录、墓碑、缺失、旧 epoch；并发另一个提交。 | 一个响应内 epoch／镜像一致；墓碑无历史值；刷新不推进客户端 cursor。 |
| L08 | 实际运行角色访问管理清库能力；管理角色用错误 expected-epoch 清库。 | 普通 token／运行角色不能清库；错误代际无副作用。 |
| L09 | 带冲突、事件、回执、墓碑执行管理清库，并在删除中段故障。 | FK 顺序正确；失败全部回滚。成功 epoch+1，四张同步数据表为空，身份／撤销状态保留，计数器不回退。 |
| L10 | 清库分别与旧 push／restore 争夺状态锁；成功后重放旧成功请求、旧 pull、旧 restore。 | 写入先提交则随后被清掉；清库先提交则旧写失败。全部旧 epoch 请求 STALE。 |
| L11 | 清库命令响应丢失；新库有新记录后，以旧 expected-epoch 再执行。 | 第二次拒绝，不能清掉新库后来写入的数据。 |

L02–L11 的事务结论必须在真实 PostgreSQL 上验证。沿用 [Hub 测试](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/services/memory-hub/test/sync.test.mjs)、[PostgreSQL 验证入口](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/services/memory-hub/test/sync-postgres-check.mjs) 和 [隔离 Compose 验收框架](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/services/memory-hub/test/compose-sync-check.py)，为新增路径补定向用例。现有框架固定端口和临时目录，运行前检查资源占用；不能把原 PB-023 脚本通过直接计入新增路径。

### 2.2 Chrome IndexedDB 与 Android Room

下表两端分别执行；Android 用真实文件库、关闭重开，Chrome 至少增加浏览器 IndexedDB 重开用例。

| 编号 | 操作 | 通过条件 |
| --- | --- | --- |
| L12 | 从现有 Chrome v3／Room v2 升级；Android 另从 v1 经现有迁移升级。含墓碑、来源、冲突、UNBOUND、PENDING 和 FROZEN。 | 数据不丢；新字段默认旧操作为 push，旧 opId、载荷和 epoch 不变；无 destructive migration。 |
| L13 | 刷新会话结束后正常确认；另打开对比后本机再保存，再点击旧确认。 | 前者使用新会话 lease 可以完成；后者本机 CAS 拒绝，后保存的值和编辑草稿都保留。 |
| L14 | 有结果未知的原 FROZEN，先触发解决，再重启／worker 回收。 | 先结算原操作再刷新；不提前删除或修改旧载荷；未决仍显示待确认，后续 PENDING 不被误删。 |
| L15 | 保存解决决定，未发送前刷新 noteSync；冻结后再次编辑。 | baseRevision 仍是审阅基线，不能被映射的新值替换；后保存内容另排队。 |
| L16 | 解决回执落盘、删除旧 outbox、写映射、清候选各阶段分别失败。 | 本地事务整体回滚；重开可用相同操作收尾，无假成功。 |
| L17 | 冲突／解决中取表单、模型、规则、PDF候选。 | 笔记仍被隔离；无关笔记可用。成功后需要新任务授权，不沿用旧提案。 |
| L18 | 删除本机笔记后拉取更高的活版本；清库后释放旧 GET-note／push／restore／pull 响应。 | 前者不自动重存私人 candidate；后者所有新旧入口都被 generation／fence 阻断，cursor 不变化。 |
| L19 | 收到新 epoch，重启，在旧确认页选择接受；再模拟更高 epoch。 | observedEpoch 和阻断持久化；旧确认失效。接受时清理与 epoch／cursor 更新原子完成，仍需显式启用。 |
| L20 | 连接 A 的确认到达连接 B；历史连接遗留 outbox 存在。 | 旧结果不写入新连接；遗留队列不自动迁移或发送。 |

直接复用 [Chrome 同步测试](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/tests/chrome-sync.test.ts)、[记忆测试](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/tests/memory.test.ts)、[Android Room 测试](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/android/app/src/androidTest/java/com/paperbridge/android/SyncRepositoryTest.kt) 的实际入口。新增种类要覆盖生产 transport／协调器，不只直接调用 DAO。Room 迁移必须更新并校验导出的 schema。

## 3. 真实 Chrome＋Hub 验收

1. 从正式构建产物加载扩展，在原生工具栏打开侧栏。走既有 Hub 主机权限、证书验证和配对入口；A／B 明确批准，L 不批准，T 仅本次。确认只有 A／B 进入 Hub。
2. 用第二个真实客户端修改同一 A：优先配对后续章节的 API 35 App。两端从同一 Hub revision 出发，停止测试 Hub 后分别编辑，恢复 Hub，让 Chrome 先同步。确认另一端保留本机值和 Hub 候选，且冲突笔记不会参与填表；交换先后端再做一轮。
3. 在 Chrome 分别执行采用 Hub、发布本机、手动合并。每种选择都检查正文、facts、来源、Hub revision、事件数、noteSync 和 outbox；合并没有丢掉另一条事实，且 B 不受影响。
4. 对比页保持打开时，在 App 再更新 Hub；点击旧决定，必须提示版本变化并重审，Hub 新值不被覆盖。另让本机第二侧栏或编辑入口保存新值，确认旧页面的本机 CAS 失败。
5. 删除 A 后，让 App 的旧离线编辑上线，确认普通 upsert 不能复活。App 明确恢复后再让 Chrome 拉取；随后交换端执行一次恢复。墓碑没有可供自动找回的历史正文，恢复内容来自明确预览。
6. 同时恢复同一墓碑，只允许一个决定成功。另一端刷新后由用户再决定，不通过普通 push 偷换为强制覆盖。
7. 丢弃已提交操作的响应，再重载扩展 worker／关闭并打开侧栏。确认原 opId／kind／载荷哈希不变，Hub 只生成一次版本；本机确认写入失败也按原操作恢复。
8. 在删除后让当前远端活版本到达 Chrome，检查 candidate 不含旧正文、任务／提案／规则／PDF入口不可再用该值。删除待处理项仍可从独立列表进入，不能因为 notes 列表为空而失去入口。
9. 证书失败、凭证过期／撤销、429、Hub 掉线分别覆盖新增读取和恢复路径。界面保留待决定状态；掉线重连后按原操作重试；TLS／认证失败不走跳过校验或新的普通上传。

检查实际网络与数据库，截图中的「成功」不能替代一次版本、一次事件及本地队列收尾证据。测试时允许用受控网关扣留真实响应，但需标注故障注入方式。

## 4. Android API 35 模拟器＋真实 Hub 验收

1. 按 [Android README](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/android/README.md) 使用 JDK 17、Gradle Wrapper 和 API 35 AOSP。指定唯一 serial，安装普通测试构建；需要信任测试 CA 时使用隔离资源，最终恢复普通 APK 并复查不含测试根。
2. 通过 `adb -s <serial> reverse tcp:<测试端口> tcp:<测试端口>` 连接宿主机 HTTPS Hub，使用证书中的主机名。`10.0.2.2`／IP 并不自动匹配 localhost 证书，禁止把主机名错误当网络失败绕过。
3. 从 Compose 设置配对、批准并手动同步 A／B，保留 L／T。使用真实 Chrome 执行上一节的离线冲突与交换先后顺序，在 Android 对比页完成采用 Hub、本机版本、合并、继续删除和显式恢复。
4. 对比页打开后让 Chrome 再更新，再提交；以及保持编辑草稿时拉入新版本。检查重新提示、草稿保留、Hub 不被旧决定覆盖，最近更新设备和原来源设备分别显示。
5. 分别在保存决定后、发送后回执丢失、本机回执事务失败时 `am force-stop` 并重开。用实际 Room 文件确认 opId／kind／载荷和审阅基线保留，用户点击继续后只确认一次。不要仅重建 ViewModel 当作进程重启。
6. 等待 GET-note／restore 时按 Home，恢复前台不得自动发请求；用户手动继续才恢复。原会话晚到结果不落盘，取消不修改已冻结请求。
7. 对本机墓碑拉取远端活版本，检查正文不会重新进入 sync_conflicts；独立复核列表仍能处理条目。任务、编辑器、来源详情和 Compose 暂存预览在清除后不再显示旧值。
8. 复用 [真实晚到响应测试入口](https://github.com/cicikurt/paperbridge/blob/0c7ae4ad1518d54d6b16e3920ce33934f1136a82/apps/android/app/src/androidTest/java/com/paperbridge/android/SyncLiveResponseTest.kt) 的 gate，扩展到新增读取与 restore。网络真实响应到齐后扣留，执行本机清除／新代际确认，再释放；重开实际 Room，全部相关表／cursor／禁用状态保持一致。
9. 补未认证、撤权、错误证书、断线恢复与请求预算用例。模型无需运行即可验证同步；使用可控模型时单独标明，不声称真实端侧推理通过。

## 5. 整库清空的跨端验收

| 编号 | 步骤 | 必须同时观察到 |
| --- | --- | --- |
| E01 | A／B 在两端同步，Android 离线编辑 A；Chrome 开着对比。管理员查看 epoch E，明确清空独立 Hub。 | Hub 同步数据为空、epoch E+1，设备身份保留；认证角色没有被提权。 |
| E02 | 恢复 Android 网络并同步；Chrome 再同步。 | 旧 epoch push／restore／pull 都被拒绝；本地记录新代际通知，旧关联资料隔离，不能自动填表。 |
| E03 | 关闭并重启两端，点击清空前的旧确认。 | 阻断仍存在，旧确认不能发布或采用旧内容；没有自动换 epoch 上传。 |
| E04 | 两端分别确认清理旧同步副本；在事务中注入一次失败，再成功。 | 失败完整保留旧状态并提示；成功清除关联资料／队列／候选，L 保留、T 不同步，cursor 0，接收禁用。 |
| E05 | 释放在 E 取得的旧读取／pull 和已提交 push／restore 响应。 | 获知新代际或完成清理后，旧响应均不回填，重启后依旧为空。 |
| E06 | 新库由另一设备新增 N，两端显式启用并完整拉取。 | 只接收 N；不重新批准或发送旧 A／B／历史连接队列，初始化完成后才允许新批准。 |
| E07 | 用旧 expected-epoch 重试管理员命令，随后用旧客户端重放历史请求。 | N 不被第二次清库；旧写仍 STALE。 |
| E08 | 另做边界演示：在客户端尚不知新 epoch 前，释放清库前建立快照的旧 pull。 | 记录可能暂时显示旧值的窗口，下一次新请求发现 EPOCH 后隔离。不得把该过程描述为离线资料已远程擦除。 |

E01 只能针对本轮隔离库执行，不操作用户实际 Hub。保留 L 的验收仅指未关联当前 Hub 的资料；历史导出／离线旧 App 不在擦除保证内。

## 6. 命令入口与完成记录

以下是后续实施时使用的现有入口，本轮未运行。新的定向用例先在所属文件增补，源码稳定后再集中执行相关完整验证。

```powershell
# 仓库根目录；安装仅在确有需要时进行
pnpm install --frozen-lockfile
# 共享合同源有变化时先生成，再跑依赖它的定向测试
pnpm contracts:generate
pnpm exec vitest run tests/chrome-sync.test.ts tests/memory.test.ts tests/fixtures.test.ts
pnpm --filter @paperbridge/memory-hub test

# 源码稳定后核对生成 diff，集中执行构建与相关回归
pnpm typecheck
pnpm lint
pnpm check:deps
pnpm build

# Android：先设置本机 JDK／SDK 和 D 盘缓存，再指定目标 serial
apps/android/gradlew.bat -p apps/android :app:testDebugUnitTest
apps/android/gradlew.bat -p apps/android :app:assembleDebug :app:assembleDebugAndroidTest
apps/android/gradlew.bat -p apps/android :app:connectedDebugAndroidTest
```

合同发生变更时，先完成一次生成再跑依赖它的测试；表中的生成命令不表示可用旧 schema 测新代码。运行 PostgreSQL／Compose 验收前按正式 Dockerfile 重建新镜像，记录实际 ID；用旧镜像跑过不能验证 restore 和清库的新实现。

提交前运行 `git diff --check`，检查实际 diff 和 Android schema。编写 `VALIDATION-YYYY-MM-DD.md`，逐项记录已通过、失败及 not run；模型／可选真机补验单列。PB-025 的通过项不能替代新路由、解决流程和代际确认的新证据。

## 7. 可选真机补验

优先在模拟器与 Chrome＋Hub 闭环后进行。真机用实际 LAN，核对正确域名、证书信任与防火墙；复测配对、双向冲突决定、显式恢复、Home／进程终止、断线和新代际确认。记录型号／API与证书配置；不把 ADB reverse 的成功计为 LAN 成功。

PB-026 不修改 PB-025 的备份边界。如果实现扩大了持久私人值的位置或修改备份规则，复用其备份排除定向验证；否则保留原有证据范围，不仅因新任务编号重复整套系统备份实验。
