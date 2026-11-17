# PB-019 Android 图片导入、端侧提取与来源确认

调研基线为远程 `main` 的 `44caceb`。PB-019 对应开放的 Issue #20。PB-018 与 PB-020 均已合入，分别提供 Android 原生任务入口和 Room 记忆仓库。首条产品路径建议从「记忆 → 导入单张图片」进入，用系统选图器、应用内离线 OCR 和人工确认完成虚构证明图片的导入。[PB-019 Issue #20](https://github.com/cicikurt/paperbridge/issues/20) · [基线提交](https://github.com/cicikurt/paperbridge/commit/44cacebd98111a81a21c1bdf3787eede42a163d1) · [PB-018 合并](https://github.com/cicikurt/paperbridge/pull/59) · [PB-020 合并](https://github.com/cicikurt/paperbridge/pull/60)

## 1. 现有代码可以直接提供什么

| 位置 | 对本次实现的影响 |
| --- | --- |
| `MainActivity.kt`、`MemoryScreen.kt` | 「记忆」页已有本机保存、列表、编辑、搜索与来源详情。把导入入口放在该页，用独立的审阅状态承载图片和候选。已有 `MemoryEditor.toFact()` 会给手输值创建「由用户确认」来源，因此导入应以审阅后的事实和图片出处调用同一个仓库。 |
| `LocalModelAdapter.kt`、`DiagnosticActivity.kt` | `LocalModelAdapter` 的产品接口是纯文本 `extractLocation()`。`FirebaseLocalModelAdapter.diagnoseImage(bitmap)` 是固定红圆测试，已有 `ONLY_ON_DEVICE` 调用与响应来源字段。它可提供设备能力对照，不能直接作为通用图片提取入口。PB-018 的 API 35 AOSP 验收已完成，支持手机的实际 Gemini Nano 推理仍待补验。 |
| `TaskViewModel.kt` | `beginManualTask()` 建立进程内任务，`addManualFact(taskId, fact)` 只写入匹配任务，`leaveForeground()` 清空手动任务。`MainActivity` 在 `onPauseOrDispose` 调用它，启动系统选择器时可能使此前的任务结束。 |
| `MemoryRepository.kt`、`MemoryContract.kt` | `save(id, facts, expectedRevision, enqueue = false, sourceDevices = …)` 接收一组已确认事实，在 Room 事务中生成规范 Markdown、版本、事实投影和可选 outbox。`Source` 只有 `id/label/revision/available`；`StoredMemory.sourceDevices` 单独用于远端显示。现有仓库没有图片附件表或原件打开入口。 |
| Chrome 图片导入 | `image-import.ts` 对单帧 PNG/JPEG 做有界、离线识别，`import-confirmation.ts` 把值和来源分开核对，已有图片区域、高亮、主体和保存范围。Android 对齐这些可见行为和共享键，使用 Android 原生选择、识别与界面。 |

[Android 当前源码](https://github.com/cicikurt/paperbridge/tree/44cacebd98111a81a21c1bdf3787eede42a163d1/apps/android/app/src/main/java/com/paperbridge/android) · [PB-018 验收](https://github.com/cicikurt/paperbridge/issues/12) · [PB-020 验收](https://github.com/cicikurt/paperbridge/issues/16#issuecomment-6949579172) · [Web 确认逻辑](https://github.com/cicikurt/paperbridge/blob/44cacebd98111a81a21c1bdf3787eede42a163d1/apps/extension/lib/import-confirmation.ts)

## 2. 用系统选择器读一张图片

1. 在 Compose 注册 `ActivityResultContracts.PickVisualMedia`，请求 `ImageOnly`，一次接收一个 URI。AndroidX 会按系统支持情况选择 Photo Picker 或回退到 `ACTION_OPEN_DOCUMENT`。`null` 表示用户取消选择，回到导入前界面。短时打开选中的 URI，无需申请全相册或外部存储权限，也不保存持久 URI 授权。文件提供器拒绝访问、授权已撤回或读取失败时，提示重新选择或继续手动录入。[Android Photo Picker](https://developer.android.com/training/data-storage/shared/photopicker) · [AndroidX 选择器契约](https://developer.android.com/reference/androidx/activity/result/contract/ActivityResultContracts.PickVisualMedia)
2. 用 `ContentResolver` 在后台线程有界读取。首版与 Web 对齐，只接受单帧 PNG/JPEG，原始文件上限 5 MiB、4,000,000 像素、单边 4,096 px。流式计数与实际文件格式共同判定，文件后缀、提供器声明的 MIME 或长度只作参考。先检查内容类型、必要的完整性条件和尺寸，再解码，乘法用 `Long`。错误样例包括伪装格式、损坏／截断文件以及 PNG 动画，失败时保留重新选图入口。
3. 保留 `minSdk 26`。建议用 `BitmapFactory.Options.inJustDecodeBounds` 检查实际尺寸，用 `inSampleSize` 做等比采样，初始目标长边不超过 2,048 px，验收时用证明图片确认清晰度。读 EXIF 方向，处理旋转与镜像一次；审阅预览与 OCR 都使用最终同一张正向位图，识别输入旋转参数为 `0`。把坐标保存为最终位图的像素坐标，预览按实际绘制区域投影高亮，包括缩放和留白。缺图或区域越界的行不进入可确认候选。[Android 位图采样](https://developer.android.com/topic/performance/graphics/load-bitmap) · [AndroidX ExifInterface](https://developer.android.com/reference/androidx/exifinterface/media/ExifInterface)

选择页打开期间只等待选择结果，图像处理等应用返回前台再启动。预览、输入流和识别任务只存在于当前导入会话。重选、返回取消或进程退出后释放资源，打开后由用户重新选择。系统选择器可能返回在线文件提供器的 URI，离线验收使用模拟器内已就绪的合成图片。

## 3. 端侧识别与候选映射

推荐用 **ML Kit Text Recognition v2 的 bundled Latin 模型**处理英文印刷证明图，接入时先以 `com.google.mlkit:text-recognition:16.0.1` 验证当前 Gradle、AOSP x86_64 构建及实际识别。官方打包方式把识别模型放在应用内，适合在无 Firebase 配置的模拟器用真实图片完成正向流程。识别文本与生成式 Gemini Nano 是不同能力。PB-019 以 OCR 提取带区域的文字为主路径，支持手机上的 Firebase 图片生成式推理可单独补验。ML Kit 说明输入和结果在设备端处理，SDK 仍可能发送性能与使用指标；验收要记录首轮断网识别结果，发布文案用准确的「图片在设备上识别」。[ML Kit Android OCR](https://developers.google.com/ml-kit/vision/text-recognition/v2/android) · [ML Kit 数据说明](https://developers.google.com/ml-kit/terms) · [GenAI 设备支持](https://developers.google.com/ml-kit/genai#custom-generation-and-agent-device-support)

- 把正向 `Bitmap` 经 `InputImage.fromBitmap(bitmap, 0)` 交给识别器，读取文字行和行级区域。Kotlin 用与 Web 一致的显式标签映射，将 `Name: Alex Example`、`School: Example University`、`Current status: 00123` 等行转为对应 `FactKey`。保留前导零，候选数量沿用 Web 的最多 50 条，超过就提示选择更小的单图。未知标签、不清楚的值和无法定位的候选留给人工录入，首版以同一行中可定位的标签和值为准。用少量共享合成样例固定标签、前导零和冲突的规则。[Web 候选映射](https://github.com/cicikurt/paperbridge/blob/44cacebd98111a81a21c1bdf3787eede42a163d1/apps/extension/lib/document-import.ts)
- 导入状态按「选图 → 校验和归一化 → 识别 → 审阅 → 用户确认」推进。同一时间只允许一个识别操作，选图或保存忙碌时界面反馈当前动作。识别失败、超时或者识别器尚在处理上次请求时，请用户稍后重试、换图或手动输入。用导入会话 ID 丢弃取消、重选或离开前台后的旧结果。若底层 SDK 仍在工作，只停止等待并释放已不再使用的资源；底层完成后才释放它仍在读取的位图。模型不可用和繁忙入口也应可定向测试。

## 4. 审阅、来源和两种保存范围

- **先核对原图，再确认事实。** 审阅页显示正向图、每条候选的来源高亮、识别片段和可编辑值。候选初始均未选中，主体与保存范围由用户明确选择。低质量或冲突项给出复核提示。校验选中的候选仍属于该图及本次导入，所填值通过共享约束后才生成 `confirmed=true` 的 `Fact`。多条同键异值仍按 PB-020 规则提示复核，识别结果只提供候选。
- **保留可追溯的最小出处。** 沿用 Web 的 `image:<原始字节 SHA-256>` 来源标识与初始 `revision=1`。在现有 `Source.label` 中保留图片类型、正向位图尺寸及所选行的坐标、受长度约束的必要摘录。用户修正 OCR 值时保留原始摘录并标明值经修正。已确认的摘录在本机来源详情可查看，界面标明原图仅用于本次预览。`available` 指当前出处摘要可用，打开原图是独立能力。原件留在原设备，本期不复制到数据库，不记录可访问路径或 URI，不持久化整图、整页 OCR 文字或未选中行。
- **保存到本机。** 为一次确认分配笔记 ID，通过 `MemoryRepository.save(id, selectedFacts, expectedRevision = 0)` 一次提交所选事实，沿用默认不排队。成功后由现有 Flow 刷新记忆列表，来源详情沿用 PB-020。保存失败保留审阅内容供重试，并禁止重复点击造成第二笔保存。
- **仅本次。** 系统选择器返回后重新读取活动手动任务。原任务已清空时，在审阅时提示用户明确开始一轮手动任务，再选择「仅本次」。同一 Activity 切换到「当前任务」再返回审阅可沿用进程内导入状态。确认时再核对任务 ID，建议把 `addManualFact` 扩成支持一批事实的原子追加，旧的单条入口委托给它。避免逐条写入后因任务结束而只追加一半。失效时提示用户重新选择任务范围。临时事实及出处全程留在任务内存，任务中止、结束或进程退出时清理。

PB-025 负责真实同步和远端来源设备元数据，PB-032 验证 Android 到 Chrome 的完整链路。这次通过现有「来源详情」展示结构化出处，保持共享 v1 结构。[PB-025 同步任务](https://github.com/cicikurt/paperbridge/issues/24) · [PB-032 双端验收任务](https://github.com/cicikurt/paperbridge/blob/44cacebd98111a81a21c1bdf3787eede42a163d1/issues/PB-032.md)

## 5. 实施顺序和验收证据

| 顺序 | 在哪里验证 | 通过条件 |
| --- | --- | --- |
| 1. 选择器与归一化 | API 35 AOSP x86_64，普通 APK，用系统选图器选择预先放入媒体库的合成 PNG 和带旋转／镜像 EXIF 的 JPEG | 可选单图，预览方向正确。取消、拒绝读取、超限和损坏不会产生任何候选或写库，界面可重选。 |
| 2. 真正的本地 OCR | 同一模拟器，用未配置 Firebase 的正式调试入口，从首次安装后断网打开已在本机的虚构证明图 | 识别 `Alex Example` 与学校等字段，点候选能高亮正确行。空白图显示无候选。记录依赖版本、ABI、样例和识别时长。 |
| 3. 确认和持久化 | 同一 APK 与真实 Room，确认前后检查记忆列表及测试库 | 全部未选中时不可提交。选一条、改值、选择主体后只存所选行。进程重启仍可找到值和出处。仅本次结果显式绑定新任务，取消或重启后消失，笔记与 outbox 中均无临时数据。 |
| 4. 错误及竞态 | 可控适配器用来稳定复现繁忙、超时和晚到结果，Android 插桩测试走真实页面 | 有明确反馈及可继续操作，旧结果不会覆盖新图，也不能向过期手动任务写入。可控适配器的结果单独记录。 |
| 5. 物理设备补验 | 实际 Android 手机可补验系统选择器、EXIF 与真实 OCR；有 AICore 支持的手机另补 Firebase 图片调用 | 确认普通导入和端侧生成式能力的不同证据。若补验 Firebase，记录真实来源 `ON_DEVICE`、型号、系统和模型版本。 |

实现后从仓库根目录运行 `apps\android\gradlew.bat -p apps/android :app:checkDebugAarMetadata :app:testDebugUnitTest :app:lintDebug :app:assembleDebug`，再对目标模拟器跑 `:app:connectedDebugAndroidTest`。APK 需核对打包进来的 OCR 模型与 `x86_64` 原生库。从系统选择器选择已放进 MediaStore 的虚构图片，录制候选初始未选中、点亮来源、选范围后保存的过程。真机和模拟器分别记录构建变体、Android 版本与实测结果。[PB-020 模拟器构建与连接测试记录](https://github.com/cicikurt/paperbridge/blob/44cacebd98111a81a21c1bdf3787eede42a163d1/team-doc/PB-020/MILESTONE.md#实测记录)

实际实现使用 bundled Latin `text-recognition:16.0.1`。先检查输入结构和尺寸；API 28+ 由 `ImageDecoder` 进行采样、应用 EXIF 并拒绝部分解码，API 26–27 由 `BitmapFactory` 和 AndroidX `ExifInterface` 处理方向。普通 APK 在 API 35 AOSP 模拟器的系统选图、断网识别和保存结果见 [PB-019 实测记录](MILESTONE.md#实测记录)。[Google Maven 制品](https://dl.google.com/dl/android/maven2/com/google/mlkit/text-recognition/16.0.1/text-recognition-16.0.1.aar)
