# PB-026 验收记录

M0–M9 的 52 项核心验收均已通过。正式 Chrome、本地 Android API 35、隔离 HTTPS Hub 和 PostgreSQL 的最终补测见 [余项追加验收](#余项追加验收)。

## 基线和范围

- 2026-11-19 从远程 `main` 拉取 `0c7ae4ad1518d54d6b16e3920ce33934f1136a82`。在已有 `tmp/pb026-main` 检出目录上创建 `codex/pb-026-sync-conflicts`，并保留已有调查文档。以下结果基于该基线上的工作树改动。
- [Issue #26](https://github.com/cicikurt/paperbridge/issues/26) 开放、无评论，交付物与本目录方案一致。通过真实 Git 历史确认 PB-023／024／025 的合并提交 `42e10ce`、`572441f`、`0c7ae4a` 均为基线祖先。
- 查过共享生成器和 Kotlin 解码、Hub 001–003／鉴权／同步／管理 CLI、Chrome 后台／IndexedDB／原生侧栏代码以及 Android Room／协调器／Compose。基线冲突入口只显示候选，本机清空只改端内状态。
- Memory 是版本和决定的单位。A／B 用合成同步笔记，L 用合成未批准本机笔记。仅本次资料和原件沿用设备端边界。设备、浏览器和 Hub 分开记录结果。

## 共享合同、Hub 与 PostgreSQL

| 验收项 | 运行与结果 |
| --- | --- |
| L01 | `pnpm contracts:generate` 成功。TS 和 Kotlin 读取 `sync-resolution.json` 与原 `sync.json`，校验活镜像、无值墓碑、恢复固定基线、Unicode 和前导零、错误字段和版本限制。TS 额外检查查询重复参数、畸形编码和非法 epoch。大游标继续按字符串处理。 |
| L02–L05 | 使用 PostgreSQL 17.11 的实时事务和路由。普通 push 在墓碑上返回 CONFLICT；并发 restore 只前进一版并产生一个事件。精确重放相同回执。跨路由同 ID、改变请求、无效基线、活记录、缺失记录与失效凭证被拒。 |
| L06–L07 | 合成失败触发器在真实 PostgreSQL 上阻断恢复回执写入。镜像、事件、计数及回执整体回滚，原请求重试成功。单条读取在并发恢复时保留同一只读快照；缺失、旧代际和空墓碑响应逐项核对。 |
| L08–L11 | 验证运行角色被拒、错误期望代际被拒、清理中段故障完整回滚。用数据库锁控制交接时序，先提交的恢复被随后清库删除，清库持锁期间到达的旧 push／restore 返回 STALE。清库后旧 note／pull 和已成功请求的旧回执重放同样返回 STALE。空库拉取保留 highWatermark，旧命令重试保留新一代写入。 |
| 网关与 CLI | `docker build -f services/memory-hub/Dockerfile -t paperbridge/memory-hub:pb026-acceptance .`；镜像 ID `sha256:b21b84b4c87691feb4473631dde0ce3386777d514ac9cebe2a78843fb566c2a7`。独立 Compose 项目 `pb026-sync-browser`，端口 28443，迁移 001–003。正式 Caddy TLS、主机名、撤销／过期凭证、新路由及管理员命令通过，测试确认日志没有虚构值或凭证。 |
| Hub 回归 | Windows Docker Desktop 29.9.2、Node 24.21.0、pnpm 11.25.0。 `pnpm --filter @paperbridge/memory-hub test` 20 项通过。Windows 用 Git 的 MinGW OpenSSL 执行证书测试，Git 的 MSYS 可执行文件在该环境启动失败。 |

测试命令为 `python services/memory-hub/test/compose-sync-check.py`，设 `PB_SYNC_IMAGE=paperbridge/memory-hub:pb026-acceptance`、`PB_SYNC_PROJECT=pb026-sync-browser`、`PB_SYNC_PORT=28443`。实测结果位于忽略目录 `tmp/pb026-sync-browser/RESULTS.txt`。Compose 仅使用合成数据，并由测试清理本项目的容器、卷、网络、密码和测试 CA。

## Chrome

- `pnpm typecheck`、`pnpm test`、`pnpm build` 均通过。最终 Vitest 33 个文件、446 项。覆盖旧 v3 资料库的三种队列状态与冻结载荷原样重开、审阅后本机或 Hub 变化、决定保存后继续编辑、删除后拒绝重新缓存正文、代际更换后的旧租约拒绝和仅本机资料保留。
- 在同一 Compose 测试中使用 `PB_SYNC_BROWSER_EXECUTABLE` 指向 Chrome for Testing 153.0.8010.12。Playwright 1.65.1 加载正式构建的业务代码，运行真实侧栏页面、worker、IndexedDB 和 HTTPS。一次性测试副本只预授予 localhost；浏览器固定由测试 CA 严格验证获得的该实例叶证书公钥。第二端为受控 HTTPS API 客户端。自动化在页签打开侧栏页面。
- 实测完成配对与下载、同版本两端修改、审阅后 Hub 再改时拒绝旧确认、采用 Hub、发布本机、人工合并、继续删除和显式恢复。双端都只剩空墓碑时，重新录入并确认后，同一 ID 恢复为新版本。管理员清库后收到新代际，显式确认后关联副本移除，L 保留，接收仍关闭。
- `pb026-sync-chrome-late` 在真实 worker 的测试副本暂扣已收齐的 GET-note 和 restore 响应，清理本机后交回原始状态及响应字节，等对应处理结束再核对本机。普通资料、队列和冲突保持清空，只有显式重新启用才恢复下载。证据位于 `tmp/pb026-sync-chrome-late/RESULTS.txt`。
- 原生工具栏授权、仅本次 T 的本轮 Chrome 真实网络证据、两端交换提交顺序，以及故障注入下的 worker 进程恢复为 `not run`。现有 PB-024 记录不计入本轮。

## Android

- JDK 17.0.14+7、Gradle 8.10.2、compileSdk／targetSdk 35。`:app:testDebugUnitTest :app:assembleDebug :app:assembleDebugAndroidTest` 通过，JVM 16 项，已导出 Room v3 schema。Windows 用已有 D 盘 Maven 缓存和 Kotlin/Gradle 单进程编译选项完成，仓库依赖版本按锁定配置。
- API 35 AOSP `emulator-5586`，只读启动。用普通 APK 通过 `adb shell am instrument` 运行 `SyncRepositoryTest` 与 `MemoryScreenTest`，最终 13 项通过。覆盖 v2→v3、v1→v2→v3 文件库重开、冻结载荷不变、决定后编辑、回执落盘、空墓碑重新录入、本机代际清理和仅本次资料边界。记录位于 `tmp/pb026-emulator/room-compose-final.txt`。
- `SyncLiveResponseTest#realComposeReviewRestoresAHubTombstone` 使用实际 Compose、Room、Keystore 和 HTTPS。Compose 配对、拉到初始镜像、和受控 API 客户端制造冲突、打开对比、确认恢复并手动同步均通过。Chrome 下载到 Android 恢复的同一条记忆。证据位于 `tmp/pb026-sync-final/android-live.txt` 和同目录 `RESULTS.txt`。当前覆盖 Android→Chrome，完整双向决策矩阵仍待运行。
- 同一设备用例在 `pb026-sync-late` 重跑，在测试 transport 完整解码真实 HTTPS 200 响应后暂扣 GET-note 和 restore。完成本机清理后释放响应，重开 Room 校验空记忆、空队列与空候选、游标 `0` 和接收禁用。记录位于 `tmp/pb026-sync-late/android-live.txt`。
- 真正的联调用 `PB_SYNC_ANDROID_SERIAL=emulator-5586`，配合 `PB_SYNC_BROWSER_EXECUTABLE`。ADB reverse 指向隔离 Hub 和短期码通道，测试 CA 只注入本轮 Debug 构建。夹具移除 reverse、清理测试 CA，并重建普通 Debug APK。用 `aapt2 dump xmltree` 核对普通 APK 的网络信任仅含系统证书。真机 LAN 与真实端侧模型为 `not run`。

## 首轮验收边界

| 场景 | 本轮证据与剩余项 |
| --- | --- |
| L12–L13 | Android Room 两条升级路线和文件库重开通过。Chrome v2 与含三种队列状态的 v3 资料库升级通过，原冻结载荷、冲突和墓碑仍在。Chrome 双侧版本变化拒绝旧决定，Android 已在前一次刷新会话结束后成功确认。 |
| L14–L16 | 确认写入后继续编辑、固定恢复版本、Room 回执落盘失败回滚和重开已测。原冻结操作复核期间的真实 worker 回收、各本地写入点的故障矩阵为 `not run`。 |
| L17–L20 | 待复核记录继续隔离，Chrome 已测本机删除后收到远端活镜像不会写回候选。Chrome 与 Android 已用真实 GET-note／restore 验证本机清理后的隔离。服务器换代通知后的四入口组合、连续更高代际、历史连接和候选使用故障组合仍需补测。 |
| E01–E04 | PostgreSQL 清库、旧代际请求拒绝、Chrome 真实代际通知与清理、Android Room 代际事务已测。两端同时离线编辑、清库后重启旧确认页及两端清理事务故障尚待完整联测。 |
| E05–E06 | 本机清理与 Hub 新代际确认是两个入口。完整的服务器换代后旧请求交付、新库 N 两端复接及进程重启矩阵为 `not run`。 |
| E07–E08 | 实际管理员命令用旧期望代际重试被拒，后写资料仍可查询。延迟旧快照到尚未获知新代际的客户端仅记录规则，真实时序演示为 `not run`。 |

只有已执行且有证据的条目在 [MILESTONE](MILESTONE.md) 勾选。设备在获知新代际前可能仍持有旧快照。导出与尚未联网的设备副本没有远程擦除保证。

## 回归工具

- 最终 Web 类型检查与 `pnpm test --maxWorkers=2` 通过，446 项。源码 lint 使用 `pnpm exec eslint . --ignore-pattern '**/build/**'`，排除 Gradle 生成的 HTML 报告脚本。 `pnpm check:deps` 与 `git diff --check` 均通过。
- `pnpm test:e2e` 20 项通过，日志为 `tmp/pb026-e2e-final.log`。本机缺少 Playwright 默认的 Chromium 下载，用临时目录映射到现有 Chrome for Testing 153.0.8010.12。测试结束后移除该映射。没有改动生产包或锁文件。
- 已核对并移除本轮专用 Compose 容器、卷、网络、测试镜像和临时证书。专用模拟器已关闭。普通 APK 保留系统证书信任。忽略目录仅保留脱敏测试记录和复现实验所需的参数。

## 同日追加验收

沿用 `codex/pb-026-sync-conflicts` 当前检出和原有实现。在本地 API 35 AOSP `emulator-5586` 上安装 Room v3 Debug APK，通过 `adb reverse tcp:28446 tcp:28446` 接入隔离的 HTTPS 网关。Chrome 联动使用 Chrome for Testing 153.0.8010.12 的独立配置、正式扩展业务代码与仅预授权回环地址的清单副本。Android Debug 资源加入一次性 CA，主机名仍校验为 `localhost`。Chrome 测试配置只固定该次网关的叶证书公钥。网关用 Caddy CA 校验上游证书和主机名，扣留故障发生在收齐真实上游响应之后。

`docker build -f services/memory-hub/Dockerfile -t paperbridge/memory-hub:pb026-followup .` 重建镜像，ID 为 `sha256:34bf433581745d177f230027d310025d02ca63a649073f03b697140279b76894`。Compose 项目为 `pb026-sync-followup`，应用迁移 001–003，PostgreSQL 17.11，Caddy 2.11.9。两端使用真实配对和同步 API，第三个合成设备用于准备新代际资料。所有值均为合成资料。

| 验收 | 实测结果 |
| --- | --- |
| Chrome 原生侧栏 | 正式 Chrome 157.0.8103.79 用 `Extensions.loadUnpacked` 加载原始扩展构建产物。对演示页调用 `Extensions.triggerAction`，Chrome 创建原生侧栏，侧栏上的 `Scan current page` 实际识别 6 个字段。在同一原生侧栏录入 T，仅本次值可见，IndexedDB 的 notes／projections／outbox 均为 0。实测入口是浏览器的默认扩展动作，实体工具栏鼠标点击、原生权限提示和该配置上的 T 联网验收为 `not run`。 [Chrome DevTools 协议](https://chromedevtools.github.io/devtools-protocol/tot/Extensions/) |
| Chrome／Android 双向冲突 | Chrome 逐条批准 A、B，两端下载相同的两条记忆，Chrome 与 Android 各自的 L 仅留本机。Chrome 先提交时从 revision 1 到 2，Android 旧写收到 409 CONFLICT，保留本机草稿后在 Compose 采用 Hub 版本。Android 先提交时从 revision 2 到 3，Chrome 在对比页保留旧草稿并发布人工合并，产生 revision 4。Android 拉到同一版本，B 仍为 revision 1。 |
| Chrome 删除、Android 恢复 | Chrome 删除 A 后，Hub revision 5 为空墓碑。Android 的旧编辑收到 409 CONFLICT，普通 push 未恢复 A。Android 在 Compose 明确确认预览，使用原 ID 的 restore 在 revision 6 恢复，Chrome 拉到同一版本。 |
| Android 进程恢复 | 决定保存为 PENDING 后 force-stop，重开实际 Room 保留原决定且未自动发请求。首次 restore 成功后网关暂扣回执，force-stop 后保持 FROZEN。第二次成功回执通过 Room 触发器制造删除队列失败，应用记录 STORAGE 并保留冻结操作。再次 force-stop 重开、移除触发器后通过手动同步收尾。三次请求均为同一 opId、restore、epoch 0、base 5 和相同请求体 SHA-256，Hub 只有 revision 6 的一条事件，本机 outbox 清空。 |
| Android 离开前台 | 实际 restore 在 Hub 提交后暂扣 HTTP 200。按 Home、等 App 离开前台后释放，再打开 App，Room 仍保留 FROZEN，恢复请求未自动重放。点击手动同步后同 opId、epoch、base 和 SHA-256 共请求两次，Hub 仅增加一条 revision 3 事件，最终 Chrome 下载恢复值。 |
| Chrome worker 恢复 | Android 更新到 revision 7 后，Chrome 在对比页明确发布本机版本。网关在收到 HTTP 200 后扣留回执，IndexedDB 先核对 FROZEN，再通过 `ServiceWorker.stopWorker` 停止扩展 worker 并重载侧栏。共三次同一 opId、push、epoch 0、base 7、相同请求体 SHA-256 的请求。Hub 只有 revision 8 的一条事件，Chrome 清除该队列，Android 下载到相同值。 |
| Android 删除、Chrome 恢复与本地回执回滚 | Android 删除一条只有一个事实的已同步记忆，Hub revision 4 为空墓碑。Chrome 收到墓碑后将旧草稿留在复核状态，使用原 ID 显式 restore。注入 IndexedDB outbox 删除事务中止，冻结记录原样保留。重启浏览器后原样重试，两个 HTTP 200 的 opId、epoch 2、base 4 和 SHA-256 一致，Hub revision 5 只产生一条事件。Chrome 队列清空，Android 手动同步后得到恢复值。 |
| E01–E03 清库、阻断与重启 | 清库前 Android 有待发送旧编辑，Chrome 保持旧版本对比。管理员以 expected epoch 0 清库，推进到 1。notes／change_log／receipts／conflicts 由 2／10／12／2 条变为 0，设备身份仍为 3 条。Chrome 点击旧对比决定时 GET-note 得到 409 STALE，Android 旧 push 同样被拒。两端收到通知时旧 cursor 均为 10。重启浏览器进程和 Android 应用后，两端仍保留 observed epoch 1。请求记录未出现旧操作自动改成 epoch 1 发出。 |
| E04 两端确认清理 | Chrome 在删除 notes 时中止 IndexedDB 事务，Android 用 SQLite 触发器阻断 note_sync 删除。失败后两端保留代际通知，Room 相关表行数一致，Chrome 相关表逐行一致。重试真实确认，双方各留 1 条本机 L，旧 outbox、冲突与映射归零，cursor 均为 0，接收关闭。 |
| E06–E07 显式复接与重试屏障 | 第三个合成设备向 epoch 1 写入 N。Chrome 和 Android 分别显式启用，完成下载后各保留 N 与各自的 L，旧资料和待发队列未回传。旧 expected epoch 0 的管理员命令被拒，旧代际 push 返回 409 STALE，N 仍为 revision 1。 |
| E08 尚未知新代际的旧快照 | 收齐 epoch 1 的 Chrome pull HTTP 200 后暂扣，在 Hub 清至 epoch 2 后释放。Chrome 尚未收到通知时实际显示了旧值，旧 cursor 进至 13。下一次请求得到 409 STALE，记录 observed epoch 2 并保留 cursor 13。显式确认清理后旧值消失，L 保留。 |

仍待完成的本期组合包括 E05 在 **已经获知 Hub 新代际** 后释放旧 GET-note／pull／push／restore 的完整双端矩阵、Chrome 和 Android 分别走遍各项对比决定的完整矩阵、真实客户端对所有新增请求逐项验证 TLS／撤权／429／断网，以及填表、模型、规则、PDF 候选入口逐项验收。前一轮在本机清理后释放 GET-note／restore 的结果仍单独有效。真机 LAN 与真实模型保持 `not run`。

证据位于当前检出的忽略目录 `tmp/pb026-followup/`，原生动作见 `native-evidence.json` 和 `native-task-only.json`，跨端结果见 `cross-evidence.jsonl`，网络状态、版本和请求体摘要见 `requests.jsonl`。驱动入口为 `node tmp/pb026-followup/native.mjs`、`python tmp/pb026-followup/cross.py rounds`、`android-restart`（从已保存决定续验时用 `resume-android`）、`chrome-restart`、`clear`、`finish-rejoin`、`old-snapshot`、`home`、`reverse-restore` 与 `verify-reverse-android`。浏览器和模拟器从真实 UI 作出决定，网关及数据库夹具用于控制时序和校验状态。

联调结束后关闭专用浏览器配置和模拟器、移除端口转发，并核对隔离 Compose 项目的容器、卷、网络和镜像已清理。测试证书、一次性配对资料与临时浏览器配置已移除。用 Gradle Wrapper `:app:assembleDebug` 重建普通 APK，`aapt2 dump xmltree` 显示仅信任系统 CA，并核对 APK 不含测试 CA 资源。

## 余项追加验收

沿用当前分支和检出目录。新隔离 Hub 为 Compose 项目 `pb026-sync-remaining`，正式 Dockerfile 镜像 ID `sha256:f8831c52ad3964c6dbaeb2830fe24308e6db9e63c2cf54026cbbb5fccba769b5`。Chrome 使用 Chrome for Testing 153.0.8010.12，Android 使用本地 AOSP API 35 `emulator-5586`，经 `adb reverse` 连接测试 HTTPS 网关。使用合成资料、一次性 CA 和独立浏览器配置。

### E05 双端迟到响应

| 客户端 | 收到通知后、确认清理前释放 | 确认清理后释放 | 结果 |
| --- | --- | --- | --- |
| Android Room 和生产同步协调器 | GET-note、push | pull、restore | 四个请求都收到并解码真实 HTTPS 200，随后通过旧代际 pull 的 409 得到换代通知。释放后读取不能形成旧对比，游标保持原值。确认清理后真实 Room 文件重开，游标 0、接收禁用，旧笔记、投影、映射、冲突和队列均为空。重复矩阵后执行 force-stop，新的 instrumentation 进程重开最后一份 Room 文件，再次核对清理状态及新 epoch 12。 |
| Chrome MV3 worker 和侧栏 | pull、restore | GET-note、push | 四个请求先收齐真实 HTTPS 200 的响应字节。另一扩展测试页使用生产 transport 和 IndexedDB 实现处理实际 409。原 worker 在指定位点收到并解析完整旧响应，通知阶段相关表逐行保持原状。侧栏确认清理，重启浏览器后旧数据和队列未回填，L 仍在，游标 0，接收禁用。 |

记录位于检出下的忽略目录 `tmp/pb026-remaining/`。Android 的两次矩阵及新进程核对见 `android-epoch.txt`、`android-epoch-reopen.txt`、`android-epoch-fresh-process.txt` 和 `android-epoch-logcat.txt`，Chrome 的四条响应摘要及投递时点见 `chrome-epoch.txt`。各路径对应的实际 200 和新请求的 409 见 `requests.jsonl`。

### 原生工具栏和真实应用决定

| 验收 | 结果 |
| --- | --- |
| 正式 Chrome 原生工具栏与权限 | Chrome 157.0.8103.79 加载未修改的扩展产物。用户点击独立浏览器窗口的拼图工具栏和 PaperBridge，原生侧栏出现并扫描到 6 个字段。用户在 Chrome 原生权限提示允许 localhost，实际 HTTPS 配对返回 201。确认启用后从原生侧栏逐条批准 A 和 B，各产生一条 Hub 记录。该设备在 PostgreSQL 的 notes 只有这两条。L 仍在本机 IndexedDB，T 显示「仅本次」且未写入 notes，L 和 T 均未进入 Hub。Chrome 测试配置仅固定本轮 HTTPS 叶证书公钥。 |
| Android Compose 逐条批准 | 本地模拟器从真实设置配对，使用手动同步。在 Firebase 未配置时实际批准 A、B 两条，Chrome 下载同 ID 的两条 revision 1 记忆。L 留在 Room，T 从手动任务界面保存为仅本次且未写入 Room，两者均未进入 Hub。 |
| Chrome 采用及继续删除，Android 发布本机 | Chrome 保留本机草稿，采用 Android 的 revision 2，Hub 没有追加草稿事件。交换提交顺序后，Android 审阅 Chrome 的 revision 3，明确发布本机决定，生成 revision 4，Chrome 下载到该值。另一轮 Android 先写到 revision 5，Chrome 在对比中继续删除，Hub 只产生 revision 6 的一次删除事件。 |
| Android 手动合并及继续删除 | Android 在 Compose 打开人工选择和编辑，发布新合并值，Hub 只生成 revision 3 的一次事件，Chrome 下载相同值。随后同一记忆再次产生冲突，Android 继续删除，Hub 只生成 revision 5 的一次事件，Chrome 原活值消失。 |

原生权限、扫描和本机计数分别见 `toolbar-user-permission.json`、`toolbar-user-scan.json`、`toolbar-native-evidence.json`。两端决定、实际版本和 PostgreSQL 核对结果见 `decisions.txt`、`android-choices.txt` 和 `cross-evidence.jsonl`。撤下测试资源配置后重建普通 APK，`ordinary-apk-trust.txt` 仅列系统 CA，普通 APK 中无测试 CA。

Chrome 在对比打开后收到 Hub 新版本，点击旧确认会提示重新对比。另在第二个真实侧栏保存本机新值，旧侧栏的确认被拒并恢复刷新对比入口。此时显示通用的「Operation unavailable or stale」提示。新本机草稿仍在，Hub 保持 revision 3，没有新的事件。刷新后可采用当前 Hub 版本。该轮远端提交由隔离 HTTPS 合成设备发出，结果见 `chrome-cas-results.txt`。Android Compose 也在远端递增到 revision 3 后拒绝旧的发布决定，提示版本变更并保留草稿，见 `android-cas.txt`。

双事实合并在真实 Chrome 和 Android App 上补测。Android 更新院校字段和独立记忆 B，Chrome 在同条记忆的状态字段保存草稿。Chrome 合并时选择 Hub 的院校值及来源、编辑状态，Hub 的 revision 3 保留两条事实，院校仍为已确认，修改的状态保持未确认，B 的 revision 2 正常到达。暂扣合并成功回执期间从第二侧栏再次编辑，IndexedDB 同时保留原 FROZEN 和后续 PENDING。释放后只确认原决定，后续草稿与队列仍在，Hub 仅有一次合并事件，Android 下载相同值。见 `multifact-resume.txt`。

定向 Web 回归 `pnpm exec vitest run tests/chrome-sync.test.ts tests/memory.test.ts --maxWorkers=2` 通过 36 项，见 `web-targeted.txt`。

### 服务故障和重新配对

- 网关分别在实际客户端 GET-note 请求返回 503 和 429，Chrome 和 Android 均保留待复核项。两端显式 restore 后再注入 429、503，之后按各自退避及同步入口重试。每端实际请求序列均为 429、503、200，opId、base、epoch 和请求体 SHA-256 完全相同。每条记忆在 Hub 仅有 revision 3 的一条恢复事件，本机冻结操作清除。503 证据是隔离网关返回的服务不可用，真实 TLS 错误和撤权另行验收。见 `chrome-network.txt`、`chrome-network-retry.txt`、`android-network.txt`。
- L20 Chrome 已收到旧连接成功 push 的 200 字节，重新配对到新身份后才释放并解析。新连接仍处于关闭且未初始化状态，旧 FROZEN 保持绑定原连接。启用新连接、完成拉取后，旧 opId 只在最初的成功请求出现一次。Android 在旧连接产生 PENDING 后重新配对并拉取完整基线，旧条目原样保留，未观察到重发。见 `repair.txt` 与网关请求记录。

Android E05 在验收脚本中可通过 `PB_SYNC_ANDROID_SERIAL` 指定 API 35 模拟器，并设置 `PB_SYNC_ANDROID_EPOCH_MATRIX=1`，在同一次隔离 Compose 验收末尾运行矩阵与新进程核对。

### 冻结复核、TLS 和候选隔离

- Chrome 定向验证 37 项通过。复核在结果未知时只请求旧 push，保留 FROZEN 和后续 PENDING。IndexedDB 重开后重新发送完全相同的旧请求，得到回执后才发 GET-note，后续草稿仍在。另在决定回执更新映射、删除队列、更新冲突三个写入点中断事务，全部回滚。接收更高代际时旧范围确认被拒。见 `web-transaction-final.txt`。Android 的 Room 文件关闭重开验证同样的 push、push、GET-note 顺序，且本机再编辑后的旧决定被拒，冻结操作不变。API 35 两项定向实测见 `android-l14-l15-final.txt`。
- Chrome 与 Android 在 GET-note 和 FROZEN restore 重试时均遇到真实错误证书。夹具以独立网关进程切换证书，客户端实际进行新 TLS 握手。错误证书时请求未进入 Hub 的 HTTP 处理，待复核项及冻结操作保留。换回正确证书后，同一 restore 请求成功，Hub 每条仅有一次恢复事件。见 `tls-chrome-final.txt`、`tls-android-final.txt` 的 GET-note 项、`tls-android-restore.txt` 和 `tls-fault-trace.txt`。
- Chrome 同一条合成资料进入冲突前可用于填表建议、模型输入、规则比对和 PDF 候选。冲突后四处均排除该资料，另一条独立资料仍可用，旧模型计划被后台拒绝。模型入口实测到输入与授权检查。执行本机遗忘后再拉到 Hub 更高活版本，IndexedDB 无该笔记的活正文、投影和私人 candidate，独立复核入口保留。记录见 `candidates-final.txt`。
- 正式 Chrome 的隔离原生侧栏副本补验同 ID 碰撞。预授予回环主机权限，使用浏览器扩展动作打开实际原生侧栏。未经批准的本机笔记与 Hub 镜像碰撞后，发布按钮保持禁用。勾选该笔记的同步批准后，发布才可执行。PostgreSQL 只新增 revision 2 的一次事件。见 `toolbar-collision-evidence.json` 和 `cross-evidence.jsonl`。

### 真实 Hub 凭证失效

Chrome 的 GET-note 和 restore 均实际遇到凭证过期和撤销，四项由 Hub 返回 HTTP 401。过期用隔离库的凭证有效期制造，撤销通过 Hub 管理命令执行。读取失败保留待复核项，恢复失效前后的请求 opId 和请求体 SHA-256 相同，本机保留 FROZEN，Hub 未写入恢复版本。实际 HTTP 状态和持久状态核对见 `requests.jsonl`、`cross-evidence.jsonl` 中的 `real-hub-chrome-*` 条目。

Android 仪器测试在同一模拟器运行生产 `HttpsHubTransport`、同步协调器和实际 Room 文件。每个场景在前一轮同步完整结束后才使凭证失效。GET-note 和 restore 各收到两次由真实 Hub 返回的 401，分别对应过期和撤销。Room 状态为 AUTH，本机草稿、待复核项和原有队列保持原样。两次 restore 发出原 FROZEN 的 opId、epoch 12、base 2 和原载荷，Hub 保持 revision 2 的墓碑。`android-auth-verified.jsonl` 把四次 Room 断言和实际网关响应对应起来。早先 UI 驱动在同步轮仍在进行时触发撤权，401 落在 pull 上，未计入四项。

本轮 Web 全量 `pnpm test --maxWorkers=2` 通过 33 个文件、447 项，`pnpm typecheck` 和 `pnpm exec eslint tests/chrome-sync.test.ts` 通过。见 `web-full-final.txt`、`typecheck-final.txt` 和 `web-lint-final.txt`。

### Android 独立复核入口

使用实际 API 35 Compose 界面和正式 HTTPS Hub。restore 的真实 revision 3 回执与随后 GET-note 的真实 revision 4 镜像分别在解码后扣留。两次清除本机记忆再释放，晚到结果均未写回，Room 文件重开后仍清空。随后从记忆界面删除 revision 5 的本机笔记，拉到隔离设备写入的活 revision 6。Room 保留本机墓碑，投影和 `candidate` 中没有被删除笔记的正文。设置中仍有独立复核入口，主动刷新后才显示新值和更新设备。记录见 `android-live-final.txt`、`android-live-final-logcat.txt` 和 `requests.jsonl`。

### 最终复验与清理

- `:app:assembleDebug :app:assembleDebugAndroidTest` 通过。API 35 的 `SyncLiveResponseTest` 两项通过，分别覆盖真实 Compose 复核和四种真实 Hub 401。`SyncRepositoryTest,MemoryScreenTest` 共 14 项通过。测试命令通过 `adb -s emulator-5586 shell am instrument -w -r -e class … com.paperbridge.android.test/androidx.test.runner.AndroidJUnitRunner` 运行，实际 Hub 用例另传入 `pb026Port=28446`、`pb026Epoch=12` 和对应的 `pb026Live` 或 `pb026Auth` 开关。见 `gradle-auth-live.txt`、`android-live-final.txt` 和 `android-focused-final.txt`。
- 真实 Room 文件分别在更新映射、删除 outbox 和写冲突时触发回执事务失败，重开后仍能用原操作收尾。定向测试还验证了旧代际确认遇到更高通知后的拒绝、重配对隔离、来源和仅本次事实、每轮 12 个请求上限及 35 秒取消。请求预算试验使用受控 transport；E05 和恢复重放的 HTTPS 证据见对应小节。
- E05 矩阵与新进程核对已用独立夹具实跑。加入 `PB_SYNC_ANDROID_EPOCH_MATRIX` 的整套 Compose 编排通过 Python 语法检查，本轮未再从头运行该编排。真机 LAN 和真实模型推理为 `not run`。
- 已退出本轮专用 Chrome 和模拟器，移除本轮 ADB 转发，关闭 HTTPS 网关与配对控制器，清理独立 Compose 容器、卷、网络和测试镜像。测试证书、一次性代码、专用浏览器配置与测试信任 APK 已清理。重建的普通 APK 仅信任系统 CA，`ordinary-apk-trust.txt` 保留检查结果。
