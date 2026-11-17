# PB-006 Milestone 与 Coding Agent 待办

按 [Issue #6](https://github.com/cicikurt/paperbridge/issues/6) 和 [技术方案](README.md) 构建 Debug APK，在 Android 模拟器验证启动和降级。最终视频中的 Android 段落按 [PB-018](../PB-018/MILESTONE.md) 使用模拟器。有支持设备时可补验 Firebase 端侧文本与单图推理。

上次调查已验证独立 Gradle 骨架能通过 `projects`。下列事项在对应环境实测后勾选。遇到缺设备、缺配置或环境限制时，保留对应事项为待验收并记录原因。

## 1. 开工前核对

- [x] **核对工作区和入口**。已核对 Issue #6、技术方案与 [Android 工程说明](../../apps/android/README.md)。从远端 `main` 的 `4bfe527` 创建独立工作树，初始 `git status --short` 无改动。原目录中的 PB-006 文档已带入工作树。SDK、AVD 和构建缓存位于 D 盘。
- [ ] **准备真机与测试配置**。本轮按用户决定先验收模拟器。目标演示手机和开发用 Firebase Android 配置暂缺。包名为 `com.paperbridge.android`，真机取得后核对型号、系统、AICore、USB 调试和 App Check。

## 2. 实现并构建 APK

- [x] **先做最小可运行入口**。独立 Gradle 工程已新增 Kotlin `:app` 和诊断 Activity，包含手动输入、模型状态和最近请求结果。`:app:assembleDebug` 产出 APK。Compose 任务壳交给 [PB-018](../../issues/PB-018.md)，正式图片导入交给 [PB-019](../../issues/PB-019.md)。
- [x] **验证依赖组合**。`:app:dependencies --configuration debugRuntimeClasspath`、`:app:checkDebugAarMetadata` 和 `:app:assembleDebug` 已通过。初次编译发现 ML Kit 的 Kotlin 元数据是 2.4.0，已将插件升级至 2.4.0 并复测。实际版本见下方。
- [ ] **接通模型状态和下载**。已实现 `FirebaseAIOnDevice.checkStatus()`、手动触发下载、进度显示和下载后复查。缺 Firebase 配置时可构建和使用手动输入。SDK 返回状态与下载待带开发配置实测。调试配置、token 和构建产物留在本机。
- [ ] **接通两条真实推理入口**。APK 含文本和单张 `Bitmap` 加文字两条 `ONLY_ON_DEVICE` 调用。诊断页检查输出和 `inferenceSource == ON_DEVICE`，离开前台时取消当前等待。真实响应、模型不可用与请求期间取消留待带配置实测。

## 3. 模拟器验收

- [x] **安装并实际启动**。Android 15 AVD 上通过 ADB 安装无 Firebase 配置的 Debug APK。诊断页显示「Firebase 尚未配置」，四个模型按钮禁用，手动输入可编辑。
- [ ] **验证 SDK 状态与降级**。待有开发配置后重新构建和安装 APK，记录实际 SDK 状态及该 APK 哈希供真机复用。若返回 `UNAVAILABLE`，核对提示、按钮和手动输入。
- [ ] **验证前后台切换**。缺配置分支已实测保留输入和继续编辑。带配置返回前台时重新检查模型状态的行为待实测。

**通过条件**为 APK 能安装并打开诊断页，实际执行的配置与降级场景有可复现证据。模拟器结果计入 APK 和界面验证。

## 4. 目标真机可选补验

- [ ] **安装并记录基线**。用 ADB 安装模拟器验收用的同一份带配置 APK，核对 SHA-256。分别记录 App 是否能启动、手机型号、系统版本、API level、AICore 版本和 Firebase 配置状态。
- [ ] **检查模型及下载**。在前台读取初始模型状态。遇到 `DOWNLOADABLE` 时触发下载，记录进度、结果和最终状态。若已是 `AVAILABLE`，记录模型已就绪及下载过程未覆盖。若不可用，记录诊断和手动降级，把两条推理用例保留为待验收。
- [ ] **运行纯文本用例**。在前台通过诊断页发出固定文本，确认输出包含预期的 `Paris`，记录 `ON_DEVICE`、耗时和可读取的模型版本。
- [ ] **运行单图用例**。在前台通过诊断页发送红色圆形 `Bitmap` 和图片提问，确认输出识别为红色，单独记录 `ON_DEVICE`、耗时和可读取的模型版本。
- [ ] **验证真机前后台行为**。在请求执行期间切到后台再返回，检查页面没有使用过期结果，模型状态得到刷新，用户可再次触发请求。记录 App 的中止行为或实际 SDK 错误和手动输入表现。

**通过条件**为目标真机能运行 APK，前台的纯文本和单图用例都有符合预期的 `ON_DEVICE` 响应，前后台行为有实际证据。模型已就绪和两条推理通过分别记录。

## 5. 核对范围并交接

- [x] **复查真实调用路径**。核对了诊断页、Firebase 配置、模型状态、`ONLY_ON_DEVICE` 请求、响应来源和手动输入。已用 APK 验证缺配置分支，SDK 不可用及真实响应仍以本清单的带配置验收为准。运行了 Git 差异检查。
- [x] **填写实测记录**。构建与模拟器证据见下表。开发 Firebase 配置和目标手机暂缺，D 路线的实机验收延期。

## 实测记录

2026-11-16 在 Windows x64 构建。Temurin JDK `17.0.14`、Gradle `8.10.2`、AGP `8.8.2`、Kotlin `2.4.0`、Android SDK Platform `35` rev 2、Build Tools `35.0.0`、ADB `37.0.1`。APK 的 `minSdk` 为 26，`targetSdk` 为 35。

实际解析的依赖为 Firebase AI `18.2.0`、Firebase On-Device 与 Interop `16.0.0-beta08`、App Check Debug `20.1.0`、协程 `1.11.0`、ML Kit `genai-prompt` 与 `genai-common` `1.0.0-beta5`、`genai-schema` `1.0.0-alpha2`。

从工作树根目录执行了以下构建任务。三项均通过，`apksigner verify --verbose` 的 v2 签名校验通过。

```powershell
./apps/android/gradlew.bat -p apps/android --offline --no-daemon --max-workers=5 --console=plain :app:dependencies --configuration debugRuntimeClasspath
./apps/android/gradlew.bat -p apps/android --offline --no-daemon --max-workers=5 --console=plain '-Dorg.gradle.jvmargs=-Xmx1536m -Dfile.encoding=UTF-8' :app:checkDebugAarMetadata :app:assembleDebug
Get-FileHash -Algorithm SHA256 apps/android/app/build/outputs/apk/debug/app-debug.apk
```

模拟器使用 Android Emulator `37.2.13.0`、WHPX 和 AOSP Android 15 默认镜像 rev 2（API 35，`x86_64`，构建 `AE3A.240806.019`）。测试 APK 为缺配置构建，SHA-256 为 `CA36A97165049F57CC0D02E9032BF9583CDE951C428837EBFD7AAD19E1ECB2B7`。

| 环境 | 用例 | 结果 | 命令、版本与证据 |
| --- | --- | --- | --- |
| 模拟器 | APK 安装、启动、缺配置与手动输入 | 通过 | `adb devices -l` 识别 AVD，`adb install -r` 返回 `Success`，`am start -W` 返回 `Status: ok`。UIAutomator 读回「PaperBridge · 已启动」「Firebase 尚未配置」和四个禁用按钮。`input text` 输入的 `PB006-manual` 显示在手动输入区。 |
| 模拟器 | 缺配置时的前后台切换 | 通过 | `input keyevent KEYCODE_HOME` 后 `dumpsys activity activities` 显示桌面在前台。再次 `am start -W` 后原任务回到前台，原输入保留，追加后读回 `PB006-manual-resume`。 |
| 模拟器 | 已配置时的模型状态、降级与前后台 | 待验收 | 暂缺开发 Firebase 配置。真实 `UNAVAILABLE`、下载和返回前台时的 SDK 状态复查均未执行。 |
| 目标真机 | APK 安装、启动、模型状态与下载 | 待验收 | 暂缺目标手机和带配置 APK。AICore 与模型版本尚未读取。 |
| 目标真机 | 前台纯文本 | 待验收 | 待记录 `Paris` 输出、`ON_DEVICE`、耗时与模型版本。 |
| 目标真机 | 前台单图加文字 | 待验收 | 待记录红色识别输出、`ON_DEVICE`、耗时与模型版本。 |
| 目标真机 | 推理期间的前后台切换 | 待验收 | 待核对请求中止、状态刷新和手动输入。 |
