# PB-018｜Android 原生任务界面与端侧模型适配

调研日期：2026-11-17。调研基线为远程 `main` [`1c22cc5`](https://github.com/cicikurt/paperbridge/commit/1c22cc5ad35a3a860035cb720b0f74375e8d9004)。对应 [GitHub Issue #12](https://github.com/cicikurt/paperbridge/issues/12)，实际实现与验收结果见 [里程碑](MILESTONE.md)。

## 1. 现在有什么，可以从哪里开始

| 依据 | 对 PB-018 的影响 |
| --- | --- |
| [PB-002 #3](https://github.com/cicikurt/paperbridge/issues/3) 已关闭。仓库有 [`schemas.json`、`CONTRACT.md` 和 TS 类型](https://github.com/cicikurt/paperbridge/tree/1c22cc5ad35a3a860035cb720b0f74375e8d9004/packages/contracts)。 | 沿用共享结果及错误语义。现有 `Task` 必填 `pageId`、`tabId`、`url` 等网页字段，Android 本地短任务用进程内状态，避免造假的页面身份或修改 v1 Schema。长期记忆映射由 PB-020 验证。 |
| [PB-006 #6](https://github.com/cicikurt/paperbridge/issues/6#issuecomment-6909794535) 已关闭。[验收记录](https://github.com/cicikurt/paperbridge/blob/1c22cc5ad35a3a860035cb720b0f74375e8d9004/team-doc/PB-006/MILESTONE.md#实测记录)证明了 APK 构建和 API 35 AOSP 模拟器上的无配置、手动编辑和前后台恢复。 | 可以开始做界面和适配。目标手机上，带配置的纯文本与单图加文字 `ON_DEVICE` 仍缺验收证据。PB-018 覆盖自己的真实短文本；单图证据仍归 PB-006／PB-019。 |
| [Android 工程](https://github.com/cicikurt/paperbridge/tree/1c22cc5ad35a3a860035cb720b0f74375e8d9004/apps/android)已是独立 Gradle 项目。有 `DiagnosticActivity`，用传统 View 实现 SDK 状态检查、下载、固定文本／图片诊断和独立手动输入。还存在 PB-008 的独立 Hub 诊断变体。 | 在同一 `apps/android` 接入 Compose。把已编译进 APK 的 SDK 调用抽到单一适配器，诊断保留作对照；PB-008 的 LAN 探针、证书和专用构建变体独立保留。 |
| [Chrome 端侧适配器](https://github.com/cicikurt/paperbridge/blob/1c22cc5ad35a3a860035cb720b0f74375e8d9004/apps/extension/lib/local-ai.ts) 已区分模型准备、推理、取消、超时和结果拒绝。 | Android 对齐「可用性可见、失效结果丢弃、手动可继续、无私人云回退」，沿用 [PLAN.md](https://github.com/cicikurt/paperbridge/blob/1c22cc5ad35a3a860035cb720b0f74375e8d9004/PLAN.md) 的 `success / needs_user / unavailable / rejected`。浏览器的初始化 API 和表单映射无需移植到 Android。 |

Issue #12 写了「三入口」，未列出名称；建议沿用 PaperBridge 已有的「当前任务 / 记忆 / 设置」用语。这里按以下最小原生流程落地：

| 入口 | 本期可操作行为 |
| --- | --- |
| 当前任务 | 用户输入一小段文字，主动发起一个固定类型的端侧任务，例如从「The meeting is in Paris.」提取地点。可查看运行状态、取消、显式重试或继续手动。有效结果只显示为待核对建议，由用户决定是否手动采用。 |
| 记忆 | 查看和编辑一条有明确标记的临时草稿，用虚构资料验证；没有 Firebase 配置也能操作。草稿只在内存中，旋转和同一进程内切换页面可保留，进程退出后不保证恢复。持久记忆、来源管理和删除由 [PB-020 #16](https://github.com/cicikurt/paperbridge/issues/16) 接入。 |
| 设置 | 显示设备能力和后续动作：未配置、检查中、不可用、可下载、下载中、已就绪或检查失败。用户可主动检查、准备模型；连接／下载出错仍能返回手动入口。 |

图片选择、实际图像归一化及来源确认归 [PB-019 #20](https://github.com/cicikurt/paperbridge/issues/20)；Hub 同步和 Chrome 页面写入都不属于这个短任务。端侧输出不会自动写入草稿、长期记忆或提交表单。

## 2. 方案：Compose 负责界面，适配器负责端侧能力

1. **复用现有 APK 和构建入口。** 增加 `ComponentActivity` 与 Compose，让原生任务界面成为普通 APK 的启动入口。三个入口先用一个 Activity 和简单的选中页状态，按需要引入 `activity-compose`、Material 3 和 Lifecycle Compose。当前为 Gradle Wrapper 8.10.2、AGP 8.8.2、Kotlin 2.4.0、JDK 17、`compileSdk/targetSdk 35`、`minSdk 26`。Compose 编译器插件与 Kotlin 固定同版本；Compose BoM 管理 UI 库版本，另核对实际版本的 AAR 对 SDK/AGP 的要求。先尽量维持当前工具链，依赖检查、构建及 APK 启动过关后再确认选择。参见 [Compose 编译器设置](https://developer.android.com/develop/ui/compose/setup-compose-dependencies-and-compiler)及 [Compose BoM](https://developer.android.com/develop/ui/compose/bom)。
2. **集中管理状态。** 一个 `ViewModel` 暴露 `StateFlow`，Compose 用 `collectAsStateWithLifecycle` 订阅。界面只派发「检查、下载、开始、取消、编辑」事件。进入前台时可刷新能力；刷新不是启动任务。保存状态只记录选中入口、是否有中断提示等小量元数据。输入、模型建议、授权、源文件、任务对象和调试 token 不写入 `SavedStateHandle`。参见 [Compose 状态提升](https://developer.android.com/develop/ui/compose/state-hoisting)及 [状态恢复](https://developer.android.com/develop/ui/compose/state-saving)。
3. **从 PB-006 抽出一个窄适配器。** 暴露能力检查、显式下载进度、前台执行一次有界文本请求。现有锁定依赖为 `firebase-ai:18.2.0`、`firebase-ai-ondevice` 和 interop `16.0.0-beta08`。优先复用当前 `FirebaseAIOnDevice.checkStatus()/download()` 和已接好的 `OnDeviceConfig`；官方参考已将旧入口标为弃用，建议 `GenerativeModel.OnDeviceExtension`。本期不把 SDK 迁移和界面交付绑在一起，新旧入口只保留实际使用的一条实现。开发用 Android Firebase/App Check 按 [仓库配置说明](https://github.com/cicikurt/paperbridge/tree/1c22cc5ad35a3a860035cb720b0f74375e8d9004/apps/android#开发用-firebase-配置)；缺配置也能构建、启动和手动编辑。参见 [Firebase Android 端侧接入](https://firebase.google.com/docs/ai-logic/hybrid/android/get-started)、[状态 API 参考](https://firebase.google.com/docs/reference/kotlin/com/google/firebase/ai/ondevice/FirebaseAIOnDevice)及 [App Check 调试](https://firebase.google.com/docs/app-check/android/debug-provider)。
4. **固定端侧路径。** 每次推理必须使用 `InferenceMode.ONLY_ON_DEVICE`；调用成功后仍要校验 `inferenceSource == ON_DEVICE`，再校验输出。初始用例只收有长度上限的一段文本，不附加完整记忆或历史。以「提取地点」为例，只显示长度与格式合规、确实出现在原句中的单值，并明确它是建议；不凭模型自报置信度补值。以明确的短英文样例作为端侧正向基线。官方端侧能力与设备、前台和输入规模有关，其他语言的模型质量单独记录。App Check 和模型下载可能联网；这两步不携带用户任务正文，其成功也不证明实际推理为端侧。参见 [Firebase 推理配置与来源](https://firebase.google.com/docs/ai-logic/hybrid/android/configuration-options)及 [ML Kit 设备支持](https://developers.google.com/ml-kit/genai/prompt/android)。

## 3. 任务状态、取消和错误

状态最小路径：`空闲 → 运行 → 待核对建议`，运行也可到 `已取消`、`已中断` 或 `失败／仍可手动`。设备能力状态单独维护，例如「模型就绪」与「上个任务失败」可同时成立。

| 触发 | 处理与可见结果 |
| --- | --- |
| 点击开始 | 验证输入、设备能力与前台状态，每次只允许一个推理。生成新 `runId`，并在超时前等待结果（可先沿用 PB-006 的 60 秒推理上限，状态检查复用 20 秒上限；下载独立显示进度）。 |
| 用户取消、应用离开前台 | 更新界面为取消／中断，使旧 `runId` 失效，取消或停止等待协程；`CancellationException` 继续传播，不记作 SDK 故障。如 SDK 仍在收尾，不承诺系统推理已停止；晚到结果丢弃，适配器未空闲时提示稍后重试。参见 [Kotlin 协程取消](https://kotlinlang.org/docs/cancellation-and-timeouts.html)。 |
| 旋转、回前台、进程重建 | 同一进程的旋转可以保留草稿和界面状态；若 Activity 失去前台而中断任务，重建后显示中断即可，不重复调用。返回前台仅刷新能力。系统杀进程后，能恢复的旧运行标记显示「已中断」；系统没有提供保存状态时回到空闲。任何情况下都要用户再次点击才新建任务。 |
| 模型缺配置、不支持、未下载、繁忙、SDK 报错、超时 | `unavailable / UNAVAILABLE`，按已知原因提供设置、稍后重试或手动继续。只有 SDK 提供明确的忙碌状态才显示「忙碌」；未知异常归为通用不可用。下载取消表示停止应用内等待，返回时重新查询系统状态。 |
| 输入为空或超限；输出为空或无法核对；来源错误 | 输入为 `needs_user / INVALID_INPUT`；可核对条件不足的输出为 `needs_user`，提示手动处理；来源缺失、未知或非端侧为 `rejected / REJECTED`，不给候选值。只有通过来源和输出检查才返回 `success`。取消／中断是任务状态，不新增共享错误码。 |

`runId` 在发出新请求、取消以及结果将被采用时都应参与新旧判断；SDK 返回后还要检查当前协程和前台状态，避免旧结果覆盖新任务。日志只记录任务状态、归类错误、响应来源、耗时和可读取的模型版本。禁止记录私人原文、结果全文、凭证和 App Check token。手动入口可独立于适配器工作。

## 4. 验收方案

交付验收和最终视频中的 Android 段落使用 API 35 AOSP 模拟器。普通 APK 展示真实界面和手动操作。展示模拟适配器输出时在画面标明。支持手机上的真实端侧推理为可选补验。

| 环境 | 核对内容 | 可以据此得出的结论 |
| --- | --- | --- |
| JVM 定向测试 | 用可控适配器模拟慢响应、超时、输入错误、空结果、非 `ON_DEVICE`、取消后的晚结果、重新开始。断言状态和候选文本，尤其是旧结果不覆盖新任务、手动编辑未被覆盖、恢复不发第二次调用。 | 证明应用状态和返回值校验正确，不证明真实 SDK 或 AICore。 |
| Android 模拟器（先用 PB-006 的 API 35 基线） | 用不带 Firebase 配置的 APK 从系统桌面打开，检查三入口、能力提示、检查／运行按钮和手动查看编辑。旋转、按 Home 再回来，验证页面与草稿；将应用置于后台后用 `adb -s <serial> shell am kill com.paperbridge.android`，确认原 PID 已退出，再重新打开，验证无自动运行。`force-stop` 或移除最近任务可另测冷启动，不能拿来证明 `SavedStateHandle` 恢复。需要稳定复现运行中取消／超时可用仅测试可注入适配器，记录为模拟。 | 证明实际 APK、界面、无配置降级和恢复边界；模拟器的负向或 mock 不算 `ON_DEVICE` 成功。 |
| 支持设备的目标手机（可选补验） | 配置开发用 Firebase/App Check 后，实测检查、必要时显式下载以及前台文本请求。保存成功时的虚构样例结果与 `ON_DEVICE`、耗时、型号/系统/SDK、可读模型版本；再检查运行中取消、离开前台、中断后显式重试。模型就绪后如设备允许，补做断网下的正常或失败行为，区分 App Check／下载联网与私人推理是否被发送。 | 原生产品入口返回有效的 `ON_DEVICE` 结果时记为真实端侧通过。诊断页结果记为诊断证据。缺合适设备或配置时列为 `not run`。 |

Windows 上从仓库根目录运行 Android Wrapper：`apps\android\gradlew.bat -p apps/android :app:checkDebugAarMetadata :app:testDebugUnitTest :app:lintDebug :app:assembleDebug`。按 [Android README](https://github.com/cicikurt/paperbridge/tree/1c22cc5ad35a3a860035cb720b0f74375e8d9004/apps/android)选定 `adb` 序列号安装 Debug APK，记录命令、构建变体、环境和实际结果。若改变 Manifest 或诊断入口，再验证 PB-008 专用变体仍可构建，普通发布产物不含调试 App Check Provider、测试 CA 或 Hub 诊断入口。本机下载、SDK、Gradle 缓存和 APK 尽量留在 D 盘，这项不写入共享 Gradle 配置。
