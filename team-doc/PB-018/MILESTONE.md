# PB-018 Android 原生任务与端侧推理实施清单

[GitHub Issue #12](https://github.com/cicikurt/paperbridge/issues/12) · [技术方案](README.md) · [Android 构建入口](../../apps/android/README.md) · [PB-006 验收记录](../PB-006/MILESTONE.md)

2026-11-17 确认当前没有支持端侧模型的手机。PB-018 以第 5 节的普通 APK 和模拟适配器验收为准，现已通过。日常测试与最终视频中的 Android 展示使用 API 35 AOSP 模拟器。第 6 节为可选补验，当前记录为 `not run`。

## 1. 核对基线并接通 Compose 三入口

- [x] 记录实际提交和工作树，核对 Issue #12、PB-002 共享错误语义及 PB-006 的 `DiagnosticActivity`。从 `apps/android` 确认普通 APK 的启动入口、Firebase 配置分支和 PB-008 专用变体。先执行 `:app:assembleDebug`，记录基线结果。
- [x] 在现有 Android 工程中接入 Compose，以单个 `ComponentActivity` 承载「当前任务 / 记忆 / 设置」。Compose 编译器插件与工程的 Kotlin 版本一致。通过 `:app:checkDebugAarMetadata` 和 `:app:assembleDebug` 后安装 APK，从系统桌面打开并验证三个入口都可访问。
- [x] 让用户在「当前任务」输入短文本，在「记忆」查看和编辑带临时标记的草稿，在「设置」查看当前能力。用 `ViewModel` 和生命周期感知的 `StateFlow` 订阅承载界面状态。用无 Firebase 配置的 APK 验证能力提示、禁用的 AI 操作、可用的手动入口，以及切换入口时草稿保留。

## 2. 复用 PB-006 接通真实端侧模型

- [x] 把 PB-006 已接入的 Firebase 检查、显式下载和短文本推理收进一个适配器。用「设置」展示未配置、检查中、不可用、可下载、下载中、已就绪和检查失败，保留实际 SDK 给出的状态。诊断入口作为对照。验证出错后仍能回到手动入口。
- [x] 接通「当前任务」的主动发起流程。输入做非空与长度校验，前台且模型就绪时执行一次有界的 `ONLY_ON_DEVICE` 请求。仅将来源为 `ON_DEVICE`、符合格式且可从输入核对的单值显示为待核对建议，草稿由用户编辑。用可控适配器验证普通界面收到正确建议。真实模型有条件时按第 6 节补验。
- [x] 沿用 `success / needs_user / unavailable / rejected` 和已有共享错误码。用定向测试验证空或过长输入可修正，缺配置、未就绪、SDK 失败或超时可手动继续，来源缺失或非端侧会拒绝建议。检查文本请求从按钮一路到端侧适配器的调用链，确认只有 `ONLY_ON_DEVICE` 一条推理路径。用虚构资料收集诊断证据，日志只保留状态、错误分类、来源、耗时和可读模型版本。

## 3. 实现显式取消和离开前台中断

- [x] 让状态从空闲进入运行，并限制同一时间只有一个任务。为每次启动分配 `runId`。点击「取消」时使该次运行失效并取消协程等待，立即显示「已取消」。若 SDK 仍在收尾，提示稍后重试。只有当前 `runId`、协程仍有效且应用在前台时才采用结果。
- [x] 离开前台时将运行中的任务置为「已中断」，沿用同一套结果失效逻辑。回到前台只刷新能力。用可控的慢响应覆盖重复点击、取消、超时、切后台及重新开始，确认只在显式启动时调用适配器，旧结果无法覆盖新任务或草稿。

## 4. 实现旋转与进程恢复

- [x] 保留同一进程中的选中入口和临时草稿。用 `SavedStateHandle` 仅保存所需的界面位置和中断提示元数据。任务正文、候选和草稿留在内存。旋转导致前台任务中断时，重新显示中断状态，等待用户再次发起。
- [x] 系统重建进程后，把仍可恢复的运行标记显示为「已中断」，没有可恢复状态时显示空闲。用定向测试验证这两条路径均只恢复界面，下一次推理由用户显式发起。随后用第 5 节的 PID 检查验证实际进程重建。

## 5. Android 模拟器验收

- [x] **启动与手动降级。** 使用 API 35 AOSP 模拟器和无 Firebase 配置的普通 Debug APK。用 `adb devices -l` 选出模拟器序列号，以 `adb -s <serial> install -r apps/android/app/build/outputs/apk/debug/app-debug.apk` 安装。从系统桌面打开，逐项操作三个入口，确认设备能力提示、AI 操作可用性和手动查看／编辑符合预期。
- [x] **旋转与前后台。** 输入虚构草稿，切换入口、旋转、按 Home 后返回，检查同一进程中草稿仍可编辑。若需要复现任务进行中，用仅测试环境注入的慢响应，从真实界面分别执行取消和切后台，观察「已取消／已中断」，再验证晚到结果丢弃和显式重试。该用例记录为模拟适配器证据。
- [x] **进程重建。** 先记录 `adb -s <serial> shell pidof com.paperbridge.android` 的 PID，按 Home 后执行 `adb -s <serial> shell am kill com.paperbridge.android`。确认旧 PID 已退出，再从最近任务返回并确认新 PID。核对恢复的入口与中断提示，或在系统未保留状态时看到空闲。等待期间没有新任务，手动入口可编辑，进程内草稿按设计重新开始。若无法从最近任务恢复状态，单独记录冷启动结果，并保留恢复用例为待验。

## 6. 真实端侧推理可选补验

- [ ] **准备并验证模型能力。** 选用支持设备，记录型号、Android 和 Firebase SDK 版本。按 Android README 配置开发用 Firebase 和 App Check，安装真实 Debug APK。从「设置」检查模型。若可下载，显式触发并观察进度，再确认就绪。依赖配置缺失时记录 `not run`，保留模拟器结果。
- [ ] **验证真实端侧短任务。** 从普通 APK 的「当前任务」发起 `The meeting is in Paris.` 的地点提取，确认界面返回可核对的 `Paris` 建议且 SDK 来源为 `ON_DEVICE`。记录来源、耗时、可读模型版本和虚构样例输出。真实端侧通过以此产品入口的请求及响应为准。
- [ ] **验证中断后的行为。** 分别在任务运行中点击取消和按 Home，记录终态及返回后是否仍需显式重试。重试须产生新任务，旧建议不会出现。若真机请求过快而无法触发运行中中断，记录实际可观测结果，并保留模拟器慢响应证据和真机未覆盖项。

## 7. 回归与交接

- [x] 开发中先跑受影响的定向测试和 lint，稳定后从仓库根目录运行 Android Wrapper 回归。若改动 Manifest 或调试入口，复验 PB-006 诊断入口和 PB-008 专用变体。检查 `git diff` 与 `git diff --check`。

  ```powershell
  apps\android\gradlew.bat -p apps/android :app:checkDebugAarMetadata :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
  ```

- [x] 在任务验收记录填写实际命令、构建变体、设备及工具版本、预期与实际结果。模拟适配器、模拟器普通 APK 和真机 `ON_DEVICE` 各填对应证据，标清待补项。

## 实测记录

2026-11-17，Windows 11，Temurin JDK 17.0.14+7，Gradle 8.10.2，AGP 8.8.2，Kotlin 与 Compose 编译插件 2.4.0，Compose BoM 2025.02.00，Firebase AI 18.2.0、端侧 SDK 与 interop 16.0.0-beta08。远程 `main` 基线为 `1c22cc5`，任务分支为 `codex/pb-018-android-task`。开工时检出中已有两份未跟踪的 PB-018 方案文档。开工时 GitHub Issue #12 为开放状态。

| 环境与命令 | 预期与实际 |
| --- | --- |
| 基线 `apps\android\gradlew.bat -p apps/android --offline :app:assembleDebug` | 原版 Debug APK 构建成功。Compose 接入后默认 512 MiB 堆触发 DEX 合并内存不足，项目 Gradle 堆增加至 2 GiB 后通过 DEX 合并。 |
| Wrapper 回归 `:app:checkDebugAarMetadata :app:testDebugUnitTest :app:lintDebug :app:assembleDebug :app:assembleDebugAndroidTest` | 成功。Debug lint 为 0 错误、6 警告，涉及备份属性、应用图标和诊断页字符串。因 Google Maven 大文件直连下载缓慢，本机分段下载并核对官方 SHA-1，经临时 `--init-script` 离线解析相同的 lint 编译器。构建使用 `-Pkotlin.compiler.execution.strategy=in-process`。 |
| JVM `:app:testDebugUnitTest`，模拟适配器 | 7 项通过。覆盖输入和来源校验、模型检查与显式下载、SDK 失败和超时、重复点击、取消和切后台的晚到结果、草稿不被覆盖、恢复时只还原页面与中断元数据。 |
| AOSP 模拟器 `emulator-5556`，Android 15 / API 35 / x86_64，Emulator 37.2.13.0，ADB 37.0.1。安装普通 Debug APK 后从系统桌面启动，用 ADB 输入和 UI 层级核对。 | 三入口可切换，能输入虚构文本。显示「Firebase 尚未配置」，点击提取后任务保持空闲，手动草稿可编辑。设置可打开 PB-006 诊断页，无配置时诊断按钮禁用，手动编辑正常。 |
| 普通 Debug APK，旋转、按 Home、从最近任务返回，再按 Home 执行 `adb -s emulator-5556 shell am kill com.paperbridge.android`。 | 在 PID 3068 中旋转及返回后均保留草稿。确认 PID 3068 退出后，从最近任务恢复到「记忆」页，PID 3470。草稿和任务正文为空，可编辑新草稿，任务为空闲，无推理记录。 |
| 同一 AOSP 模拟器，安装 Debug 与 AndroidTest APK，运行 `adb -s emulator-5556 shell am instrument -w -r -e class com.paperbridge.android.TaskScreenTest com.paperbridge.android.test/androidx.test.runner.AndroidJUnitRunner`。 | 1 项通过。测试 APK 注入慢适配器。点击取消后显示「已取消」，系统 Home 键导致「已中断」。两次晚到的结果均丢弃。显式第三次开始后，普通界面显示模拟来源 `ON_DEVICE` 的 `Paris` 建议，手动草稿仍可查看。 |
| Wrapper `-Ppb008 :app:assemblePb008 :app:packageRelease`，用 `adb` 启动 Hub 诊断页，用 `aapt dump` 和 DEX 检查普通 Release。 | PB-008 无测试根 APK 使用独立包名，Hub 诊断页可打开。普通未签名 Release APK 打包成功，未发现 Hub Activity、PB-008 网络配置、测试 CA 或调试 App Check Provider。此次 PB-008 回归范围为构建和启动。 |
| 实体手机 PJD110，Android 16 / API 36。使用开发用 `google-services.json` 运行 `:app:processDebugGoogleServices :app:assembleDebug`，通过 `adb -s <serial> install -r` 安装并打开普通 Debug APK。 | 构建和安装成功，应用已读取 Firebase 配置。「设置」返回 `UNAVAILABLE`，ADB 未找到 `com.google.android.aicore`。Google 的端侧模型支持列表未列出一加 12。 |
| 支持端侧模型的目标真机，App Check 调试令牌、真实 `ON_DEVICE` 和运行中中断 | `not run`。换到[支持的设备](https://developers.google.com/ml-kit/genai#custom-generation-and-agent-device-support)后，登记该设备的 App Check 调试令牌，再按第 6 节验证模型准备、`Paris` 建议和运行中中断。 |
