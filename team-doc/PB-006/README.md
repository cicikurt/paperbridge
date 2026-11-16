# PB-006 Android 端侧推理技术方案

调查日期为 2026-11-16。范围以 [GitHub Issue #6](https://github.com/cicikurt/paperbridge/issues/6) 为准，代码基线为远端 [`main` 的 `017073f`](https://github.com/cicikurt/paperbridge/tree/017073fca04e2bd5cab52af53aba0d7975c3190f)。本页记录调查、实施顺序和验收口径。

## 现状与交付顺序

- PB-006 的前置任务只有 PB-001。`apps/android` 已有独立 Gradle Wrapper 和根工程，尚未包含 `:app`、Android SDK 配置或 Firebase 接入。PB-006 可以和 PB-002、PB-003 并行。PB-018 还依赖 PB-002。 [Android 骨架](../../apps/android/README.md) · [PB-018 任务卡](../../issues/PB-018.md)
- **先用 Android 模拟器**跑通 Debug APK 的安装、启动、界面与端侧不可用时的降级。可以同时核对候选演示手机的型号、系统和 AICore 状态，无需等 APK 做完才找设备。 [Android 虚拟设备](https://developer.android.com/studio/run/managing-avds) · [ML Kit 自定义生成的设备支持](https://developers.google.com/ml-kit/genai/#custom_generation_and_agent_device_support)
- **再用目标手机**安装同一份带 Firebase 配置的 Debug APK，测试一段文本和一张图片加文本，分别记录结果。没有合适手机时保留模拟器证据，端侧推理保持待验收。目标手机实测无法支持时，记录结果和降级表现，D 路线可延期。 [Issue #6](https://github.com/cicikurt/paperbridge/issues/6)

## 接入方案

### Android 工程与版本

在 `apps/android` 新增一个独立 Kotlin `:app` 模块和一个诊断 Activity。页面提供「检查模型」「下载模型」「文本测试」「图片测试」以及一个可手工编辑的输入区。分别显示 App 已启动、模型状态和最近一次请求结果。PB-018 负责产品的 Compose 任务壳，后续任务负责用户图片导入、事实提取和存储，本次用打包在 APK 中的虚构图片完成链路验证。 [PB-018](../../issues/PB-018.md) · [PB-019](../../issues/PB-019.md)

| 项目 | 首轮接入候选 |
| --- | --- |
| JDK / Gradle / AGP | 从当前 JDK 17、Gradle 8.10.2 起步。AGP 8.8.2 的官方组合是 JDK 17、Gradle 8.10.2，最高支持 API 35。 |
| Android SDK | `minSdk = 26` 满足 Firebase 端侧库下限。`compileSdk = 35`、`targetSdk = 35` 用作本地 Debug spike 的候选。发布目标由发布任务核对。 |
| Firebase SDK | 官方指南示例为 `firebase-ai:18.2.0`、`firebase-ai-ondevice:16.0.0-beta08`。端侧库独立指定版本。需要 App Check 调试时，指南使用 `firebase-appcheck-debug:20.1.0`，只放入 Debug 配置。 |
| Kotlin 与传递依赖 | 先解析 `debugRuntimeClasspath`，用 `checkDebugAarMetadata` 核对 `minCompileSdk` 和所需 AGP，再用 `assembleDebug` 验证 Kotlin 元数据和编译。依赖要求更高时按官方矩阵成组调整 Kotlin、AGP、Gradle 和 SDK，记录实际通过的版本。 |

上表是调查阶段的候选，整套版本组合以 APK 构建结果为准。Firebase Android 端侧接口仍属 Experimental，按所用版本声明必要的 opt-in。 [Firebase Android 指南](https://firebase.google.com/docs/ai-logic/hybrid/android/get-started) · [AGP 8.8 兼容表](https://developer.android.com/build/releases/agp-8-8-0-release-notes) · [Kotlin 与 AGP 兼容表](https://developer.android.com/build/kotlin-support)

### Firebase 与输入边界

1. 使用开发用 Firebase Android 应用，注册与 Debug `applicationId` 匹配的包名。可用本地 `google-services.json` 和 Google Services 插件生成配置。将配置文件加入项目忽略规则，仅在文件存在时应用插件，保证干净工作区仍能构建并打开诊断页。缺配置时显示「Firebase 尚未配置」，停在手动路径。根据测试项目的 App Check 设置使用官方 Debug provider，调试 token 保留在本机，截图和交付日志只保留脱敏状态。 [Firebase 配置文件](https://firebase.google.com/docs/android/google-services-plugin-and-file) · [App Check Debug provider](https://firebase.google.com/docs/app-check/android/debug-provider)
2. 使用 `FirebaseAIOnDevice.checkStatus()` 检查模型，`FirebaseAIOnDevice.download()` 订阅下载状态。下载完成后复查状态。模型客户端固定 `InferenceMode.ONLY_ON_DEVICE`。`firebase-ai:18.2.0` 的 Kotlin 签名要求传入 `modelName`，这里传空字符串。请求成功后检查 Firebase 响应的 `inferenceSource`，以 `ON_DEVICE` 作为成功证据。SDK 报错或来源缺失时，保留手动路径并记录。 [Firebase Android 指南](https://firebase.google.com/docs/ai-logic/hybrid/android/get-started) · [Android 推理模式](https://firebase.google.com/docs/ai-logic/hybrid/android/configuration-options) · [响应字段](https://firebase.google.com/docs/reference/kotlin/com/google/firebase/ai/type/GenerateContentResponse)
3. 文本请求使用固定虚构输入 `Extract the city name: The meeting is in Paris. Return only the city name.`，预期识别出 `Paris`。图片用一张只包含红色圆形的 PNG，解码成 `Bitmap`，并附上 `What color is the circle? Return only the color.`。分别记录文本结果、语义是否符合预期和推理来源。当前 Firebase Android 本地多模态入口需要**单张 Bitmap 加文字**，本次使用两次独立的 `generateContent` 调用。 [Firebase Android 多模态输入](https://firebase.google.com/docs/ai-logic/hybrid/android/get-started)

### 状态与前后台

| 观测结果 | 界面与处理 |
| --- | --- |
| `UNAVAILABLE` | 显示「本机暂无法使用端侧 AI，可手动继续」。设备型号、系统版本、AICore 初始化和更新均可能影响结果。 |
| `DOWNLOADABLE` | 显示下载入口。用户触发后订阅进度，失败时展示简短原因并支持重试。 |
| `DOWNLOADING` | 显示正在下载，避免重复启动。回到前台时复查，因为 AICore 的下载可能独立继续。 |
| `AVAILABLE` | 当前 Activity 在前台时开放两个测试入口，同一时间只运行一次请求。 |
| 离开前台、超时或推理异常 | App 停止等待当前结果，丢弃过期回调。回到前台后复查状态，由用户重新触发。手工编辑保留。 |

ML Kit 要求 App 是当前最前台应用才能推理。用真机覆盖「切到后台，再返回」并记录 SDK 返回的状态或 App 的中止行为。遇到新设备、AICore 刚更新或连接失败时，先分别核对支持型号、系统、AICore 版本和初始化情况。已经预装模型的设备可记录实际 `AVAILABLE`，下载过程保留为未覆盖。 [ML Kit 设备支持与后台限制](https://developers.google.com/ml-kit/genai/) · [AICore 初始化问题](https://developers.google.com/ml-kit/genai/prompt/android/get-started)

## 实施和验收清单

| 顺序 | 环境 | 操作 | 验收证据 |
| --- | --- | --- | --- |
| 1 | 开发机 | 新建 `:app`，检查依赖与 AAR 元数据，产出 Debug APK。 | 构建成功，记录 JDK、Gradle、AGP、Kotlin、SDK、Firebase 和解析出的 ML Kit 版本。 |
| 2 | 模拟器 | 安装、启动、切换前后台。用缺配置构建验证提示和手动区，再用带配置构建检查实际模型状态。 | 记录 AVD 系统镜像和 ABI、是否能打开 App、是否可手动操作。将配置缺失和 SDK 返回的不可用分别记录。若未得到真实 `UNAVAILABLE`，该场景保持未覆盖。 |
| 并行准备 | 目标手机 | 核对具体型号、系统与 AICore。从官方 **Direct model access** 支持列表筛选，安装后再以 SDK 实际状态为准。 | 记录设备实际状态。可先查团队已有的 Pixel 9/9 Pro 等在支持列表中的设备。 |
| 3 | 目标手机 | 安装第 2 步中带 Firebase 配置的同一 APK。检查模型，对可下载状态跟踪进度和结果。 | App 启动与 AI 可用性单独记录，含模型初始／最终状态，下载是否覆盖。 |
| 4 | 目标手机 | 前台依次运行固定文本和「单图＋文字」两条用例。执行一次离开前台再返回。 | 两条请求各有 `ON_DEVICE`、输出摘要及耗时。切换前后台时状态正确，手动功能仍可用。模型已就绪后可再断网复跑作补充证据。 |
| 5 | 实际不支持环境 | 检查 `UNAVAILABLE` 或环境限制导致的失败，以及手动降级。 | 提示可理解，App 可继续手动使用。用例只调用 `ONLY_ON_DEVICE`。如用假状态补测页面，记录为界面验证。 |

追踪两种结果即可。**基础 APK 可用**由可复现的构建和真实 App 启动证明。**Firebase 端侧推理通过**需要目标手机上的两条 `ON_DEVICE` 记录。模型状态可用而图片调用失败时，分别记录文本和图片结果，保留实际错误类型。 [Issue #6 验收](https://github.com/cicikurt/paperbridge/issues/6)

## 本机配置和验证命令

在 Windows 本机将 SDK、AVD、缓存和临时文件放在仓库已忽略的 D 盘 `tmp/`。APK 保留在 D 盘的模块默认输出路径，实施时将该模块的 `build/` 加入忽略规则。下列变量影响当前 PowerShell 和它启动的进程。通过 Android Studio 的 SDK Manager 选定同一个 SDK 目录，安装工具链需要的 Android SDK Platform、Build Tools、Platform Tools、Android Emulator 和系统镜像。建议本机 x64 首轮用 API 35 的 Google Play x86_64 镜像，并通过 Windows Hypervisor Platform 检查加速。AVD 的 Pixel 外形只用于模拟器界面测试。 [环境变量](https://developer.android.com/tools/variables) · [AVD 管理](https://developer.android.com/studio/run/managing-avds) · [Windows 模拟器加速](https://developer.android.com/studio/run/emulator-acceleration)

```powershell
# 从 PaperBridge 仓库根目录运行
$env:ANDROID_HOME = Join-Path $PWD 'tmp/android-sdk'
$env:ANDROID_USER_HOME = Join-Path $PWD 'tmp/android-user'
$env:ANDROID_EMULATOR_HOME = $env:ANDROID_USER_HOME
$env:ANDROID_AVD_HOME = Join-Path $env:ANDROID_USER_HOME 'avd'
$env:GRADLE_USER_HOME = Join-Path $PWD 'tmp/cache/gradle'
$env:TEMP = Join-Path $PWD 'tmp/cache/temp'
$env:TMP = $env:TEMP
# 若旧环境设置了 ANDROID_SDK_ROOT，使它与 ANDROID_HOME 一致

& "$env:ANDROID_HOME/emulator/emulator.exe" -accel-check
& "$env:ANDROID_HOME/emulator/emulator.exe" -list-avds
# 在 Device Manager 启动已创建的 AVD，或连接开启 USB 调试的目标手机
$adb = Join-Path $env:ANDROID_HOME 'platform-tools/adb.exe'
& $adb devices -l

# 以下 Gradle 任务在 :app 实现后可用
& ./apps/android/gradlew.bat -p apps/android :app:dependencies --configuration debugRuntimeClasspath
& ./apps/android/gradlew.bat -p apps/android :app:checkDebugAarMetadata :app:assembleDebug
$apk = 'apps/android/app/build/outputs/apk/debug/app-debug.apk'
Get-FileHash -Algorithm SHA256 $apk
$deviceSerial = '<从 adb devices -l 选择的设备序列号>'
& $adb -s $deviceSerial install -r $apk
# 在设备上打开 PaperBridge，点击诊断页的测试入口
```

记录 APK 哈希、设备／AVD 型号与 ABI、Android 版本和 API level、AICore 版本、Firebase 与 ML Kit 的解析版本。记录选用的模型类别，优先读取 Firebase 响应的 `modelVersion`，或用 ML Kit 查询设备当前的 Gemini Nano 版本并标注查询来源。缺值时写「版本未能读取」，设备名和支持列表只作为定位线索。每个用例补充前台状态、模型下载状态、推理来源、耗时、脱敏错误或截图。交接日志省略调试 token 与设备序列号。 [ADB 文档](https://developer.android.com/tools/adb) · [Firebase 响应字段](https://firebase.google.com/docs/reference/kotlin/com/google/firebase/ai/type/GenerateContentResponse) · [Gemini Nano 版本获取说明](https://developers.google.com/ml-kit/genai/#retrieve_gemini_nano_version)

## 初始调查证据

实施后的工具版本、APK 和设备结果见 [Milestone 实测记录](MILESTONE.md#实测记录)。

- GitHub `main` 的 `apps/android` 仍只有独立 Gradle 骨架。Windows x64 工作环境检测到 Temurin JDK `17.0.14`。使用 D 盘 Gradle 缓存运行 `apps/android/gradlew.bat -p apps/android projects --offline --no-daemon --console=plain`，返回 `BUILD SUCCESSFUL`，根项目 `paperbridge-android`，无子项目。
- 当前 `ANDROID_HOME` 指向一个不存在的目录，检查路径内没有 `adb.exe` 或 `emulator.exe`。APK 构建、AVD 安装、目标手机、AICore 下载、Firebase 文本和图片推理均待执行。
