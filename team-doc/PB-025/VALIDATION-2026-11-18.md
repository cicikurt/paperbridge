# PB-025 实测记录

## 基线与环境

2026-11-18，复用 `D:/projects/paperbridge/tmp/pb025-main-572441f`，从 `git fetch origin main` 核对的 `572441f32ea588d32463219dbe09185d3f9d7eba` 建本地分支 `codex/pb-025-android-sync`。开工时仅 PB-025 方案目录未跟踪。Issue #24 开放、无评论。依赖 PR #60、#66、#68、#69、#72 均确认合入。[Issue #24](https://github.com/cicikurt/paperbridge/issues/24)

| 项目 | 本轮环境 |
| --- | --- |
| Android 构建 | JDK 17.0.14+7、Gradle 8.10.2、AGP 8.8.2、Kotlin 2.4.0、KSP 2.3.4、Room 2.8.5、compile/target SDK 35、min SDK 26 |
| 专用模拟器 | `PaperBridge_PB025_API_35`，`emulator-5560`，Android 15 API 35 AOSP，build 12368160，模拟器 37.2.13 |
| Web | Node 24.21.0、pnpm 11.25.0、WXT 0.21.5、Vite 8.3.8、Chrome for Testing 153.0.8010.12 |
| 隔离 Hub | Compose 5.6.1、Engine 29.9.2、Caddy 2.11.9、PostgreSQL 17.11。项目 `paperbridge-pb025`，宿主入口 `127.0.0.1:19447`，Hub 与数据库无宿主绑定。测试镜像 ID `sha256:66bd1adf2c5fd18af11ec719fc78760c3d345f16b6bd561da056754754060554`。 |

## JVM、Room 和 Compose

从 Git 检出根目录执行，使用本机工作区 Android SDK、Gradle 缓存、已经存在的 OCR/KSP/Lint/UTP 离线依赖 init scripts。Kotlin 使用 `-Pkotlin.compiler.execution.strategy=in-process`。连接测试使用 `ANDROID_SERIAL=emulator-5560`。

| 实际入口 | 结果 |
| --- | --- |
| `:app:testDebugUnitTest` | 15 项通过。其中 6 项记忆合同测试，覆盖 `sync.json`、`android-memory.json`、Unicode、前导零、来源、超安全整数版本、64 位字符串游标、失败响应与 HTTPS 地址。 |
| `:app:assembleDebug`、`:app:connectedDebugAndroidTest` | 首次跑通 18 项，最终目标 AVD Gradle UTP 19 项通过，0 失败、0 错误、0 跳过。最早一次运行由模拟器应用启动 ANR 中断，复跑原 Gradle 入口通过。 |
| Room v1 → v2 | 从提交的 v1 schema 建实际 SQLite 文件，验证笔记、墓碑、事实投影、来源映射和本机代号。旧操作转成 UNBOUND，关闭重开保持一致。导出的 `2.json` 随实现交付。 |
| 事务与版本 | 强制 outbox、回执删除和游标写入阶段失败，核对整个事务回滚。冻结本机 revision 7 后另存 revision 8，重开重试同一 opId／载荷。只确认原操作，后续编辑用独立 Hub base 1，删除以独立墓碑排队。 |
| Pull 与清库 | 高于 JS 安全整数的游标保持字符串。旧版本不回退，同 ID 碰撞保留本机值与候选。暂停、重配对、清库后的旧 lease 提交由真实 Room 拒绝，重开连接保持禁用和 cursor `0`。此处是本地事务证据。 |
| Keystore | API 35 文件库重开可解密，随机 IV 不重复。篡改 origin、deviceId、connectionId 或密文，以及删除密钥后，均要求重新配对。Room token 字段核对未保存 canary 明文。 |
| 受控 transport | 确认配对阶段不发送记忆，初次 `STALE` 只允许从 0 探测一次实际 epoch。收到 `Retry-After` 后，文件库重开也不能在期限前手动发请求。认证过期后状态更新为 AUTH 并保留冻结操作。 |
| `pnpm install --frozen-lockfile --offline` 与 `pnpm build:extension` | 构建基线中已合入的 Chrome 代码成功，供本轮跨端联调。 |

## 正式 HTTPS Hub

服务端从现有正式 Dockerfile 构建。迁移日志为 `Migrations applied: 001, 002, 003`。Caddy 公开根 SHA-256 为 `aa7537a245056b86fb2a8aaee7a00e03ff491c4a4a5c0da4350ffcf60ac5b5cd`。正式 Chrome 扩展代码在独立 Chrome for Testing profile 中运行，测试副本只添加 localhost 的预授权，CA 信任仅写入该 profile。扩展通过实际 HTTPS 验证 `/health` 200。普通 Android Debug 从主应用设置尝试对同一 localhost origin 配对，界面提示证书校验失败。

通过 `adb -s emulator-5560 reverse tcp:19447 tcp:19447` 把测试端口连接到宿主机。注入公开根后，Android 仍拒绝错误主机 `127.0.0.1`，通过正确的 `https://localhost:19447` 完成配对。Chrome 的信任只限本轮 profile 和 localhost，核对了浏览器正常校验通过的 HTTP 200。[Chromium profile 证书存储](https://chromium.googlesource.com/chromium/src/+/refs/tags/143.0.7491.0/components/server_certificate_database)

Android 首次配对后显示「仅配对，接收已暂停」。批准 A 后界面显示待同步，B 仅保存本机，C 通过当前任务的「仅本次」入口加入。明确启用接收并手动同步后，数据库只有 A（Hub revision 1）。Chrome 侧栏收到 A，未显示 B 或 C。在 Chrome 编辑 A 并同步后，Android 收到新值，强停重开后仍保留原配对和新值。在专用数据库把事件计数初始化到安全整数边界后，实际记录依次为 revision 1／cursor `1`、revision 2／cursor `9007199254740993`。

PB-025 原生 Chrome 权限弹窗没有复测。跨端验证使用实际扩展的侧栏页面、后台 worker、浏览器 IndexedDB 和 HTTPS 请求。

| 场景 | 实测结果 |
| --- | --- |
| Hub 停机和恢复 | 停止专用 Hub。Android 离线连续保存两个版本，重开仍显示最终值。手动同步显示「Hub 暂不可用」。Hub 恢复后手动继续，最终值成为 Hub revision 3，A 总共三条变更事件。 |
| 双向删除和来源 | Chrome 先发布两条虚构资料。Android 拉取后显示「来源设备未知」。Android 删除第一条，Chrome 拉取后该条消失。Chrome 删除第二条，Android 拉取并搜索后找不到该条。数据库两条 tombstone 均无正文和事实。 |
| 冲突 | Android 和 Chrome 从 A 的 Hub revision 3 各自编辑，Chrome 先提交。Android 同步后界面保留本机值，且可以在「同步待复核」查看远端候选。Hub 有一条冲突记录。 |
| 丢失成功回执 | 专用 Caddy 仅在正式 Hub 返回 push 200 后中断客户端连接。App 提示 Hub 暂不可用，服务端已有一条成功回执。App 又保存一次编辑并重开，经 Room 核对冻结的 opId 和 UTF-8 载荷哈希完全一致。恢复网关后手动继续，服务端最终 revision 2，只有两条变更和两条成功回执。另一条仍有冲突的笔记未阻塞这条笔记。 [Caddy 响应拦截](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#intercepting-responses) |
| 撤销 | 在独占 Hub 用管理 CLI 撤销 Android 设备。用户手动续同步后，网关记录 `POST /v1/sync/push 401`，App 提示设备凭证不可用并停止同步。随后暂停接收，为备份验收保留本机资料，Room 读出字符串 cursor `9007199254741001`。 |

## APK 与变体

`:app:lintDebug :app:assembleDebug :app:lintRelease :app:packageRelease :app:processPb008MainManifest :app:mergePb008Resources` 退出 0。Debug 与 Release lint 均为 0 错误、5 警告。通过 `aapt2 dump xmltree` 核对普通 Debug、测试 CA Debug、未签名 Release 实际 APK 的 Manifest 及两个备份 XML。旧规则覆盖 9 个域，新规则云备份和设备迁移各覆盖 9 个域。普通 Debug 和 Release 均禁用明文，采用系统信任；额外根证书只出现在测试 CA Debug。普通 Debug 和 Release 的 Manifest 均无 `HubDiagnosticActivity`；PB-008 合并结果保留独立诊断网络配置及两个备份规则。

首次实测 APK SHA-256：

| 变体 | SHA-256 |
| --- | --- |
| 普通 Debug | `c98e06de54defd6b77bfa9a8b2f78b14fe7cf3fc098fb6ae1301164482b70e1b` |
| CA Debug | `84447e914bac5f65397d037fcf68ce3e89a9e925a64a7bd2cec2584ac1d21ce3` |
| 未签名 Release | `bcf6ae0f8be753e0fe59fdeba36825e51563411b6ba86a60488e0751c072c10d` |

最后增加了到期凭证状态的同步入口回归。用普通资源集执行下列构建和设备测试，退出 0。

```powershell
apps/android/gradlew.bat -p apps/android :app:testDebugUnitTest :app:assembleDebug :app:connectedDebugAndroidTest :app:lintDebug :app:lintRelease :app:packageRelease --offline
```

最终交付普通 Debug 的 SHA-256 为 `b7fe09901069e6bd94573d62a45aa3db6d7d538af31f08ee346a38d7f92a2e6f`，未签名 Release 为 `80604e160a2f33463dfb971fb6bdcd885cba76428291e6e5c13e5c04e558b3b6`。两份最终产物重新核对 `allowBackup=false`、两个实际打包规则、禁止明文、系统信任及无测试 CA。Android 源码和 PB-025 文档通过凭证模式扫描，Git 差异和新增文件通过空白检查。

## API 35 系统备份

在专用 API 35 AOSP AVD 中，`bmgr enabled` 起初为 disabled，选定通道为 `com.android.localtransport/.LocalTransport`，D2D 测试开关原值为 null。确认同步暂停后，备份前保留 6 条笔记行、4 条投影、2 条 outbox、1 条候选、5 条版本映射与 1 条配对身份。应用私有 files 和 shared_prefs 各有一个非秘密标记。

`bmgr backupnow com.paperbridge.android` 返回包级 `Backup is not allowed`。LocalTransport 仍列出全局镜像集 `1 : Local disk image`。卸载并安装相同测试 Debug 后，未配对或同步时六张应用表均为空，两个标记均未恢复。显式运行 `bmgr restore 1 com.paperbridge.android` 返回 `restoreStarting: 0 packages` 和 `restoreFinished: -1000`，复核表和标记仍为空。备份开关已恢复为 disabled，通道和 D2D 设置未改。[Android 备份与恢复测试](https://developer.android.com/identity/data/testingbackup)

## 待验证与交接

- API 35 AOSP 只提供 LocalTransport。当前主机安装的 Android 35 映像均为该 AOSP 变体，在线设备没有 GMS D2D transport。需具备 `com.google.android.gms/.backup.migrate.service.D2dTransport` 的专用 API 31+ 测试系统补验。真实 Google Drive、旧版 Android 和厂商跨机迁移也未运行。[Android D2D 测试条件](https://developer.android.com/identity/data/testingbackup#prepare-your-device-for-d2d-testing)
- Android 真机和 LAN 未运行。现有实测使用专用模拟器与 adb reverse。
- 清库失效边界已通过真实 Room 测试。正式 Hub 已完整返回后由测试侧暂缓交付、用户清库再释放旧 pull／push 的两项仍待验证。回到 Home 中断慢请求、真实错误矩阵的 403、两种 STALE、429、413、503 和畸形响应也保留待验。
- PB-026 接手候选解决、明确恢复和远端清空。使用 note_sync 中已确认的 Hub 基线，把候选版本、Hub epoch、本机 generation／fence 分开处理。旧冻结请求不得改绑或用原 opId 发送新载荷。

专用 Compose 项目、测试镜像标签、容器／卷／网络已移除，宿主 `19447` 已关闭。删除本轮短期码、数据库密码文件、Chrome 测试 profile、测试 CA 和临时 APK。专用 AVD 已恢复备份开关和屏幕尺寸，删除 adb reverse 后关闭并移除，仅余本轮开始前已存在的 `emulator-5556`。源码、正式包和脱敏实测记录保留。
