# PB-035 隐私出口与发布配置验收记录

2026-11-21 · [Issue #34](https://github.com/cicikurt/paperbridge/issues/34) · 远程 `main` `7dbc2f6040b6b6165f9d6d89973a384b6198102e`（PR #85）。在独立检出 `tmp/pb035-main-7dbc2f6` 验收，使用虚构资料、独立浏览器测试 profile、专用 API 35 模拟器和独立 Compose 卷。已有开发 Hub 未参与测试。

首轮结论为部分通过。测试范围内未观察到虚构私人标记进入公开云请求。同日后续复测记录在文末。

## 验收结果

| 路径 | 状态 | 观察结果 |
| --- | --- | --- |
| Chrome 发布和离线分发 | 通过 | Chrome for Testing 153 上的隐私／对抗／公开目录三项 E2E 通过，离线分发包另有一项 E2E 通过。PDF 隐私用例核对虚构标记的持久化、授权前不向页面填值、捕获到的网络与日志，以及无自动导出。离线包经实际入口运行，未观察到外部请求。 |
| Chrome 实际本机模型 | 部分通过 | 正式 Chrome `157.0.8103.79` 的独立页面在离线模拟和出站代理阻断下，使用已安装本机模型处理虚构文本，得到预期地点。当前源码的本机适配器在独立诊断页面成功准备模型并开始推理，两次均在应用的 20 秒上限内未返回映射。只观察到 App Check，HTTP 200，未观察到私人标记或云端回退。 |
| Firebase 公开云调用 | 部分通过 | 取当前 `main` 的 `sendPublicQuery` 和实际 Web App Check SDK。额外私人字段在任何请求前被拒绝。App Check HTTP 200，合法请求携带 App Check，发出前核对内容与目录预览逐字一致，URL、请求体和请求头均无私人标记。Gemini Developer API 随后返回 HTTP 403 `SERVICE_DISABLED`，本轮成功响应未取得。 |
| Android 持久化和本机备份政策 | 通过，限 API 35 模拟器 | 16 项 JVM 测试、17 项 Android 定向测试通过，覆盖 Room、队列、Keystore、墓碑、迟到响应和选择性 PDF 输出。LocalTransport 对普通 Debug 包返回 `Backup is not allowed`。在重置本轮合成样例后，实际恢复请求报告 0 个包，files、shared_prefs 与 databases 的标记均未出现。 |
| Hub HTTPS 与数据出口 | 通过，限隔离 Compose 服务 | 19 项检查通过。覆盖真实 TLS、配对、凭证撤销／过期、墓碑、旧代际隔离、服务重建和日志。日志样本未包含虚构事实正文、token、配对码、密码或注入的数据库错误正文。 |
| Android 连真实 Hub | 通过，限 API 35 模拟器与回环 HTTPS | 6 项用例通过，覆盖真实 pull／已提交 push 晚到、进程重开、Compose 恢复墓碑后的迟到响应隔离、凭证撤销和过期、跨代际清库及重开。被限流的用例在窗口结束后重跑。 |
| 真实 Android 模型及目标手机 | 未执行 | ADB 仅发现 AOSP 模拟器，专用模拟器没有 AICore。目标手机、厂商双机迁移和 Google Drive 未在本轮复验。 |

## 实际命令与产物

- Web 使用 Node `24.21.0`、pnpm `11.25.0`、WXT `0.21.5`。按锁文件离线安装，`pnpm typecheck`、`pnpm build:extension`、`pnpm package:offline`、`pnpm lint --ignore-pattern 'apps/android/**/build/**'`、`pnpm check:deps` 通过。用 `pnpm test --pool=threads --maxWorkers=2` 得到 554 项通过。浏览器执行 `pnpm exec playwright test tests/e2e/privacy-exits.spec.ts tests/e2e/adversarial.spec.ts tests/e2e/public-query.spec.ts`。离线分发用新生成的发布目录作为 `PB_PACKAGE_DIR`，运行 `pnpm test:offline-package` 得到通过。
- 解读实际 Chrome 生产 manifest。权限为 `sidePanel`、`activeTab`、`scripting` 和 `alarms`，无永久 host 授权，Hub 使用需要用户授予的可选 HTTPS host 权限。离线分发包另行通过打包清单和浏览器检查。配置齐全的生产公开入口仍在初始化前拒绝云调用。
- 本机模型分别执行独立浏览器探针和应用适配器探针。独立页面实际推理约 28.9 秒。适配器探针在同一独立 profile 中打包当前 `local-ai.ts` 初始化及推理入口，使用 `pb005-debug` 模式和真实 App Check；备妥模型后重试仍超时。探针记录页面请求前的 URL、头和正文是否包含虚构标记，仅允许一次 App Check 出站。该证据覆盖本机模型可用和应用超时路径，发布扩展的成功模型调用待补。
- Firebase 以 Node 探针调用当前源码，使用事先登记的 App Check debug token，固定发送一次目录公开问题，Search 未开启。主线选择 `GoogleAIBackend`，测试项目的 `generativelanguage.googleapis.com` 未启用。需要给当前后端提供就绪测试项目，或在后端变更合入后使用对应环境补验。本轮保留计数和错误状态，调试 token 与请求凭证仅用于运行时。
- Android 使用 JDK 17、Gradle `8.10.2`、Build Tools `35.0.0`。执行 `:app:assembleDebug :app:assembleDebugAndroidTest :app:testDebugUnitTest :app:packageRelease`，使用本机依赖缓存。通过 ADB 在 `PaperBridge_PB035`（`emulator-5576`、API 35、x86_64）执行 `MemoryRepositoryTest`、`SyncRepositoryTest`、`PdfProductTest`。用 `bmgr backupnow com.paperbridge.android` 和针对本地镜像及测试包的 `bmgr restore` 查核备份排除。
- 用 `aapt2` 检查未签名 Release APK。实际包设置 `allowBackup=false` 和 `usesCleartextTraffic=false`，旧备份、cloud-backup 和 device-transfer 各有 9 项目录排除。Release 网络信任配置只引用系统根证书。Hub 联调另用仅 Debug 注入独立 Caddy CA 的包。
- 以 `PB_SYNC_PROJECT=pb035-sync-privacy` 执行 `python services/memory-hub/test/compose-sync-check.py`。Caddy `2.11.9`，PostgreSQL `17.11`，镜像 SHA-256 前缀 `6d972f65c96b`。复用已构建镜像前比对 Hub、部署配置与合同，相关 Git 树与原镜像基线相同。测试服务仅监听回环，数据库与 Hub 内部服务没有宿主机端口。
- 通过 ADB reverse 将专用模拟器接至 `pb035-device-privacy` 的隔离 Caddy。修正既有测试写死的设备端端口映射后启动真实 HTTPS 回归。批量配对首轮触发 HTTP 429，保留原结果并等限流窗口过去，只复验剩下的跨代际和进程重开两项。最终 Hub 代际为 7。真机 LAN、Google Drive、厂商设备迁移及最终 Chrome 与 Android 同轮真实环境仍待另验。

## 本机资料和证据边界

Chrome 记忆保存在 IndexedDB，Android 记忆保存在 Room，启用 Hub 后已批准的结构化记忆可进入 PostgreSQL。Android Keystore 的已验证范围是 Hub token。静态加密及旧备份彻底清除归 [PB-042 #40](https://github.com/cicikurt/paperbridge/issues/40)。在应用源码中未找到对 `chrome.storage.sync` 的调用或 Sentry／Crashlytics 接入。本轮应用日志和已观测网络检查的范围限于指定流程。操作系统、浏览器内部的崩溃报告、交换文件、系统遥测与用户自行导出的副本未纳入。

本机证据目录为 `D:/projects/paperbridge/tmp/pb035-evidence`，包括 `firebase-debug-main.jsonl`、`chrome-model/chrome-events.jsonl`、`chrome-product/result.json`、`android-privacy-instrument.txt`、`android-backup.txt`、`android-release-manifest.txt`、`android-release-backup-resources.txt` 与 `hub-device/results.json`。实际 Hub 协议回归摘要为验收检出的 `tmp/pb035-sync-privacy/RESULTS.txt`。正式交付范围核对后，再决定需补的目标设备和云环境验收。

## 同日复测

基于 `7dbc2f6`，在 `codex/pb-035-privacy-acceptance` 实现两项修复。公开调试包可显式选择 `AgentPlatformBackend("global")`，页面与错误提示使用同一后端名称。Chrome 端侧生成等待上限改为 60 秒，沿用取消、迟到结果丢弃、映射校验及 `ON_DEVICE` 门槛。

- **回归通过。** `pnpm test --pool=threads --maxWorkers=2` 共 556 项通过。类型检查、Lint、依赖边界和生产／PB-005／PB-007 构建通过。用 Chrome for Testing 153 执行 `privacy-exits`、`public-query`、`grounding-render` 和 `grounding-security` 四项浏览器回归，均通过。
- **实际公开扩展通过。** Chrome for Testing `153.0.8010.12` 在独立 profile 加载 `pb007-debug`。在扩展记忆与本地页面放入两处虚构标记，确认目录外选项禁用发送，再选择中文目录问题并提交一次。App Check 和 Agent Platform `global` 分别返回 HTTP 200，页面报告 `IN_CLOUD`。实际请求的 `contents` 与页面预览逐字一致，URL、请求头、正文及观测日志均未出现虚构标记。Google Search 在这次普通调用中未开启。
- **实际端侧扩展通过。** 正式 Chrome `157.0.8103.79` 在独立 D 盘模型 profile 加载 `pb005-debug`。按既有浏览器测试做法，仅在测试副本的 manifest 增加回环测试页授权。从扩展侧栏保存虚构姓名并扫描含歧义标签的本地表单，规则匹配为 0 条。点击本机推理后约 46.5 秒出现 1 条建议，值与虚构事实一致，表单仍为空。应用只在验证 `ON_DEVICE` 并成功校验映射后显示建议。侧栏期间观测到一次 App Check 请求（HTTP 200），模型云请求和其他出站请求均为 0，请求与日志均无私人标记。
- **收尾范围。** 本轮通过的两项实际扩展复测覆盖之前的云后端和 20 秒超时卡点。Android 仍沿用首轮 API 35 模拟器、备份和真实 Hub 的实测证据。Android 真机按本轮约定暂缓，证据与真实资料内测放行分别记录。

复测的脱敏证据位于 `D:/projects/paperbridge/tmp/pb035-fix-evidence`，公开查证记录在 `public-extension-result.json`，端侧记录在 `local-installed-chrome-result.json`。App Check 调试 token 由测试进程从剪贴板读入。
