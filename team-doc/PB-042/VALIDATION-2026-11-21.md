# PB-042 虚构资料验收记录

2026-11-21 · [Issue #40](https://github.com/cicikurt/paperbridge/issues/40) · 远程 `main` 基线 `668985ae785c076debd07a2a47bc300d1be49da5`。分支 `codex/pb-042-protected-memory` 使用已有 PB-035 工作树。实测在 Windows 11 `10.0.26100.0`、Chrome for Testing `153.0.8010.12`、`PaperBridge_PB042` Android API 35 x86_64 模拟器及隔离 Compose 上运行。全部使用虚构标记。候选范围、命令入口和保管规则见 [保护与恢复手册](PROTECTION.md)。

## 前提与候选配置

- GitHub 已核对 PB-016、PB-030、PB-035 关闭。复用 `tests/memory.test.ts`、`tests/chrome-sync.test.ts`、`tests/privacy-release.test.ts` 与对抗回归。双端沿用 PB-025 和 PB-026 的批准、冲突、冻结操作、墓碑和晚到结果规则。 [PB-025 验收](../PB-025/VALIDATION-2026-11-19.md) · [PB-026 验收](../PB-026/VALIDATION-2026-11-19.md)
- PB-035 正式 Chrome 的 `pb005-debug` 本机推理成功证据和 `pb007-debug` 公开查证返回 HTTP 200 的证据限于原构建和入口。PB-042 候选没有据此宣称正式候选具备相同云端能力。本次改动验证持久化、恢复、授权路径与测试实际网络。 [PB-035 验收](../PB-035/VALIDATION-2026-11-21.md)
- Android APK 保护以 `-Ppb042` 打开，在 Android 15 模拟器上验收。Debug 真 HTTPS 测试只给测试包追加隔离 Caddy 根证书。Release 的系统信任配置和备份排除需以实际构建包核对。现有开发 Hub 和其他模拟器数据不参与测试。

## 已核对

| 路径 | 状态 | 证据 |
| --- | --- | --- |
| Web 回归 | pass | Node `24.21.0`、pnpm `11.25.0`、WXT `0.21.5`。`pnpm test --pool=threads --maxWorkers=2` 共 38 个测试文件、558 项通过。`pnpm typecheck`、`pnpm lint --ignore-pattern 'apps/android/**/build/**'` 及普通和 PB-042 扩展构建通过；构建有大包体提示。 |
| Chrome 升级、锁定与重新解锁 | pass | 用同一扩展 ID 读取上一版本写入的 IndexedDB 副本，从候选 UI 设置口令、读回选中 PDF 的事实与来源、编辑、检索、锁定、重启、拒绝错误口令、用恢复码解锁并忘记。迁移中断测试重试后保留正文、索引、版本和待同步意图。隐私、对抗 E2E 的基线用例各通过一次。 |
| Chrome 文件备份与恢复 | pass | 使用 UI 导出删除前、删除后的档案。新 profile 上用当前来源校验码拒绝旧档案、残缺密文和错误恢复码，失败后库仍为空。正确恢复时只显示保留内容，已删条目仍不可检索。网络、日志没有虚构标记、口令或恢复码。下载记录仅有两次明确点击。证据 `tmp/pb042-chrome-7Bh22B`。 |
| Chrome 磁盘范围 | partial | 实际 IndexedDB 行的正文、来源及新编辑值进入密文。物理 LevelDB 中，迁移前的标记仍在旧日志 `000003.log`。仅由加密档案恢复的新 profile 未检出四个标记。已删除本轮旧 profile、迁移 profile、旧档案和损坏档案，见 `tmp/pb042-chrome-7Bh22B/cleanup-result.txt`。宿主环境记录：用户在管理员会话运行 `manage-bde -status D:`，报告「仅加密了已用空间」「保护关闭」。BitLocker 为可选的宿主保护。 |
| Android 构建与存储 | pass，限模拟器 | JDK 17、Gradle `8.10.2`、Build Tools `35.0.0`，`-Ppb042 :app:assembleDebug :app:packageRelease :app:testDebugUnitTest :app:assembleDebugAndroidTest` 完成，JVM 16 项。ADB 在 `emulator-5578` 执行 18 项，含保护库迁移、记忆生命周期、同步状态和 PDF。读回来源、索引和队列，数据库文件未检出新标记。移除试验封装后拒绝无恢复码和错误恢复码，正确恢复后删除并重开核对墓碑。 |
| Android Release 权限与系统备份 | pass，限模拟器 | `aapt2 dump xmltree` 和 `aapt2 dump resources` 核对实际未签名 Release APK。`allowBackup=false`、`usesCleartextTraffic=false`；旧版规则 9 项排除，云备份和设备迁移各 9 项；TLS 只信任系统根证书。普通 Debug 候选冷启动显示恢复码提示并进入「记忆」。`bmgr backupnow com.paperbridge.android` 在 LocalTransport 返回 `Backup is not allowed`。 |
| Hub 回归 | pass | `pnpm --filter @paperbridge/memory-hub test` 20 项通过。一次标准镜像构建遇到网络超时，故复用已有测试镜像的运行依赖，覆盖本次编译结果和 SQL 迁移重新打包。隔离 Compose PostgreSQL 17.11 和 Caddy 2.11.9 已通过真实 TLS、凭证撤销、并发回执、旧版本拒绝和清库回归。 |
| Hub 备份和删除 | pass，限隔离 PostgreSQL | 当前新标记未出现在实际 WAL。Hub 缺少密钥或持有错误密钥时拒绝启动。`pg_dump -Fc` 后使用 OpenSSL `3.5.7` CMS AES-GCM 封装，缺私钥或档案损坏时在导入前失败，合法解密逐字节回读。`pg_restore --single-transaction` 后仅允许当前源指纹、代际和水位一致的隔离库激活。删除后的副本保留墓碑、清掉旧授权并推进代际。旧备份示例和隔离库执行清理。 |
| Chrome ↔ Hub | pass | `PB_SYNC_PROTECTED=1` 的独立 HTTPS 端到端运行通过 Chrome 配对、接受、发布、合并、删除、恢复、撤回和旧代际回执。测试对环回 HTTPS 注入专用主机权限并固定隔离证书，正式分发权限由原始 manifest 单独检查。 |
| Chrome ↔ Hub ↔ Android | pass | `PB_SYNC_PROTECTED=1`、`PB_SYNC_ANDROID_SERIAL=emulator-5578`、`PB_SYNC_BROWSER_EXECUTABLE` 和 `PB_SYNC_OPENSSL` 下执行 `python services/memory-hub/test/compose-sync-check.py`。同一 Hub 上，Chrome 读到由 Android 加密 Room 批准并发布的记忆。Android 新会话读到由 Chrome 明确批准的记忆。两端留在本机的未批准标记均未跨端出现。Hub 旧设备凭证返回 `401`，实际清库之后旧代际请求返回 `409`。首轮三端 Chrome 定位用错了 Android 继续演练后已替换的样例，改为 Android 独立发布后复跑通过。共 30 条通过记录，见 `tmp/pb042-sync-acceptance/RESULTS.txt`。 |

## 补充验收

| 路径 | 状态 | 实际结果 |
| --- | --- | --- |
| Chrome 迁移及恢复中断 | pass | 在独立 Chrome for Testing `153.0.8010.12` profile 中运行实际候选扩展。首次密文重写成功且事务待提交时，用 `taskkill /T /F` 终止测试进程树。重开仍为未完成设置，原记录数和投影数完整，重试后比对正文、来源、版本和墓碑。恢复时在第一条加密投影写入成功、事务待提交时再次终止，重开检查记录和投影均为零，合法重试成功。证据 `tmp/pb042-remaining/chrome-process-siDmPw/RESULTS.txt`。 |
| Android 迁移中断 | pass | 专用 `PaperBridge_PB042` API 35 模拟器。在实际 SQLCipher 临时库已写入、正式库还未切换时，用 `adb -s emulator-5578 shell am force-stop com.paperbridge.android` 终止进程，并核实旧 PID 消失。重启测试进程仍读到旧库，重试核对正文、来源、版本、投影、墓碑和恰好一条原待发记录。证据 `tmp/pb042-remaining/android-result.txt`。 |
| Hub 迁移中断 | pass | 独立 PostgreSQL 17.11 数据卷。在迁移事务已重写记忆、等待更新回执时，用 `docker kill` 终止迁移容器，退出码为 137。核对正文、版本、墓碑、原回执和保护标记全部回滚。重试正常加密，并用实际 Hub 读取代码验证解密正文。证据 `tmp/pb042-remaining/hub-result.txt`。 |
| 正式 Chrome 157 | pass，限候选包与回环表单 | 正式安装的 Chrome `157.0.8103.79` 中原样加载 PB-042 候选发布包。实际保存虚构记忆，锁定后隐藏，解锁后读回。「仅本次」资料没有增加 IndexedDB 记忆记录，锁定并重开后已消失。回环表单在工具栏动作前不可扫描，动作后可扫描且字段未自动填入。manifest 无永久 host 权限。显式选择公开目录问题后，「发送公开问题」仍禁用，未观察到外发请求。候选环境缺少 App Check 站点配置，本机模型按钮禁用。证据 `tmp/pb042-remaining/stable-chrome-complete-result.txt`。 [扩展调试协议](https://chromedevtools.github.io/devtools-protocol/tot/Extensions/) |
| Android 设备回归 | pass，限模拟器 | `adb -s emulator-5578 shell am instrument` 在同一个候选 Debug 设备测试 APK 中跑过保护库、记忆、同步、PDF、记忆界面和图像审核 6 组共 24 项。包含「仅本次」不写 Room，结束、取消、替换和退到后台后清除。结果 `tmp/pb042-remaining/android-targeted-result.txt`。 |
| Android Gradle 设备入口 | fail，本机 Gradle 设备选择 | `:app:connectedDebugAndroidTest --serial emulator-5578` 补齐离线测试依赖后，AGP 8.8.2 在 `getFilteredDevices` 试图从不可变设备列表移除设备，抛出 `UnsupportedOperationException`。通过独立 ADB 端口复试，Gradle 同样在筛选阶段失败。目标设备测试已通过上行 ADB 命令单独执行。其他 AVD 保持原状。证据 `tmp/pb042-remaining/gradle-device-stack.log` 和 `gradle-device-isolated.log`。 |
| Android Release 冷启动与备份 | pass，限模拟器 | `apksigner` 用本地测试证书签名并校验 Release APK。Android 15 API 35 模拟器安装后冷启动进入「记忆」。实际安装配置未设置 `DEBUGGABLE` 或 `ALLOW_BACKUP`，`bmgr backupnow com.paperbridge.android` 返回 `Backup is not allowed`。检查后恢复 Debug 包。证据 `tmp/pb042-remaining/android-release-result.txt`。 |
| Hub 遗失设备和替换配对 | pass，限隔离 HTTPS Hub | 遗失设备先通过 HTTPS 读到批准同步的样例，再通过 `pairing-admin.js revoke` 撤销。用新配对码建立独立设备身份，新设备读回原来批准的样例和无正文墓碑，遗失设备的旧凭证继续返回 `401`。测试日志无新旧凭证，专用卷已清理。证据 `tmp/pb042-sync-replacement/RESULTS.txt`。 |
| Android 收到清库前的旧响应 | pass，限模拟器和隔离 HTTPS Hub | 打开 `PB_SYNC_ANDROID_EPOCH_MATRIX=1`，分别暂缓交付单条读取、拉取、推送和恢复这四种真实 HTTPS 响应，期间让 Hub 清库并切换代际。Android 丢弃延迟结果，强停后由新进程再次核对清理状态，旧资料没有回来。证据 `tmp/pb042-sync-epoch/android-epoch.txt` 和 `android-epoch-fresh-process.txt`。 |

## 仍需核对

- 已验证三端迁移的实际进程强停及 Chrome 档案恢复的实际进程强停。物理断电不在本次演练范围。设备清单只有模拟器，真实手机及厂商双机迁移按拟开放范围另验。
- 可控旧测试备份已演练清理。应用删除不提供对历史 LevelDB、旧 WAL、闪存和宿主快照的取证擦除。此前已被批准且冻结的在途同步操作仍按 PB-025 的幂等规则收尾。需要远端删除时由后续墓碑或管理员清库完成。可疑旧副本留在隔离环境，直到核对当前来源状态。
- 正式分发签名、实际部署域名及拟开放的模型能力仍需核验。生产渠道的 App Check 配置未验证。候选产物及评审条件已整理到 [安全评审材料](REVIEW.md)。安全评审和负责人批准完成后才开放真实身份资料。

测试文件在本分支，临时证据位于工作树下 `tmp/pb042-evidence`、`tmp/pb042-chrome-*`、`tmp/pb042-sync-*` 和 `tmp/pb042-remaining`。保护手册和本记录供后续评审。完整用户环境和真实身份资料尚待 M6 审批。测试密钥、私钥、恢复码与副本只保留在各隔离测试路径。
