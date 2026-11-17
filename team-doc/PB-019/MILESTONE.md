# PB-019 Android 图片导入与来源确认实施清单

[GitHub Issue #20](https://github.com/cicikurt/paperbridge/issues/20) · [技术方案](README.md) · [Android 构建入口](../../apps/android/README.md)

按第 1 到 4 节实施，每阶段通过对应检查后再继续。第 5 节用 API 35 AOSP x86_64 模拟器验收普通 APK。每项按实测结果勾选。无法运行的用例记录 `not run`、原因和补验条件。

## 1. 核对基线并准备合成样例

- [x] 记录提交与工作树，核对 Issue #20、PB-018 的 `TaskViewModel` 手动任务和 PB-020 的 `MemoryRepository.save()`、`Fact`、`Source`。保留现有「记忆」入口与共享 v1 合同，先在现有 Gradle 工程运行 `:app:assembleDebug` 取得基线。
- [x] 准备英文印刷证明样例。至少准备一张 PNG 和一张带旋转或镜像 EXIF 的 JPEG，使用 `Name: Alex Example`、`School: Example University`、`Current status: 00123` 等虚构值。补齐空白、超限和损坏样例，并事先标出预期字段及所在行。

## 2. 接通系统选图并归一化位图

- [x] 从「记忆 → 导入单张图片」调用 `PickVisualMedia(ImageOnly)`，验证真正的系统选择器可返回一张图。仅使用本次 URI 的读取授权。用户取消时返回导入入口，读取遭拒或授权失效时可重新选图或手动录入。检查合并后的 Manifest 未新增全相册或外部存储权限。
- [x] 在后台有界读取，校验单帧 PNG/JPEG、内容完整性和实际尺寸。沿用技术方案的 5 MiB、4,000,000 像素和单边 4,096 px 上限。用合成样例验证伪装格式、截断、超限及多帧输入会在进入 OCR 前被拒绝。
- [x] 在当前 `minSdk 26` 下实现等比采样、EXIF 旋转与镜像校正。预览和 OCR 使用同一张正向位图。用含方向标记的样例核对像素方向、输出尺寸与高亮坐标换算，包括预览留白。

## 3. 验证离线 OCR 并映射候选

- [x] 以技术方案的 bundled Latin 模型依赖为候选。在现有工具链跑 AAR 检查和 Debug 构建，核对 APK 里的模型资源与 `x86_64` 原生库。在 API 35 AOSP 上先跑通一张合成图的真实识别，再沿用这一条路径接审阅。
- [x] 从正向位图取得 OCR 文字行和区域，沿用 Web 的显式标签映射生成 `FactKey` 候选。用定向样例验证 `00123`、同键异值、未知标签、无效区域和空结果。只有能定位到原图的行形成候选，候选过多时提示换图。
- [x] 限制同一时间只有一次识别。为每次导入标识会话，取消、重选或退出前台后使旧结果失效。用可控适配器测试繁忙、超时、失败和晚返回，确认提示可以重试、换图或手动录入，旧图片结果无法覆盖新会话。

## 4. 接通审阅、来源和保存

- [x] 展示图片、候选值、识别摘录与可点击的来源高亮。初始候选均未选中。用户勾选候选、核对或编辑值，并明确选择主体和保存范围后才能确认。用定向测试验证缺项、候选已过期、无效值以及冲突候选的复核提示。
- [x] 用 `image:<原始字节 SHA-256>` 标识来源，在现有 `Source` 保存初始版本、尺寸、区域和所选行的有限摘录。值被修正时保留原始摘录，并标明修正。验证来源详情可回看证据摘要。整图、URI、文件路径、未选中行和完整 OCR 文本不进入 Room、outbox、恢复状态或日志。
- [x] 「保存到本机」调用 PB-020 的仓库一次提交所选事实，沿用默认只保存本机。验证只出现一笔保存、列表刷新及来源详情。保存失败保留审阅内容供重试，提交期间避免重复写入。
- [x] 「仅本次」在系统选图返回后重新查活动任务。若原任务因暂停已结束，保留当前审阅并提示明确开始新手动任务。确认时按仍有效的任务 ID 一次追加所选事实，旧任务或 ID 不一致时整批拒绝。验证 Room 和 outbox 的内容保持原样，结束任务或进程退出后临时资料消失。

## 5. 在模拟器验收真实流程

用 `adb devices -l` 选定 API 35 AOSP x86_64 模拟器，在媒体库放入合成样例，安装无 Firebase 配置的普通 Debug APK。首次启动识别前关闭模拟器网络。

- [x] **真实选图与断网 OCR。** 从应用调用系统选图器，分别选 PNG 和 EXIF JPEG。核对正向预览、姓名与学校候选、前导零以及点击候选时的高亮位置。记录 APK、ABI、识别依赖版本和实际耗时。
- [x] **确认与重启。** 确认前核对记忆库保持原样。只勾选姓名，修正该值，选择主体与「保存到本机」。核对只新增所选事实，在来源详情查看原摘录与修正标记。结束应用进程并从桌面重新打开，再查值和来源。
- [x] **仅本次与旧任务失效。** 先开手动任务再启动选图器，记录选图返回后的任务状态。若原任务被清空，确认页须等用户显式开始新任务。保存后在活动任务中查阅，随后结束任务或重启应用，确认临时事实和出处消失。补测审阅期间更换任务，使确认时持有旧 ID，验证整批写入被拒绝。
- [x] **失败后可继续。** 实际选取空白、超限和损坏图，再取消一次选择。用测试侧模拟读取授权失败、识别繁忙、超时和晚到结果。逐项核对提示、重新选图或手动录入入口，以及库内没有新事实。把可控适配器证据与真实 OCR 记录分开。

## 6. 回归和交接

- [x] 开发中先按改动跑定向测试和 lint，稳定后从仓库根目录执行下列回归。确认 Android 连接测试指向目标模拟器，复验 PB-018 手动任务和 PB-020 手动录入、查找、来源详情与删除。交付前检查 `git diff` 和 `git diff --check`。

  ```powershell
  apps\android\gradlew.bat -p apps/android :app:checkDebugAarMetadata :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
  apps\android\gradlew.bat -p apps/android :app:connectedDebugAndroidTest
  ```

- [x] 记录提交、命令、Android 版本、ABI、构建变体、实测结果和未覆盖项。物理设备可补验系统选择器、EXIF 和真实 OCR。支持 AICore 的设备若补验 Firebase 图片推理，另记型号、实际 `ON_DEVICE` 和模型版本。真实双端同步交由 PB-025／PB-032 的链路验收。

## 实测记录

- 基线：2026-11-17 从 GitHub 拉取 `origin/main`，`FETCH_HEAD` 与 `origin/main` 均为 `44cacebd98111a81a21c1bdf3787eede42a163d1`。在已有检出切换到 `codex/pb-019-android-image`，保留原有 PB-019 方案和清单。对照 [Issue #20](https://github.com/cicikurt/paperbridge/issues/20) 与 PB-018 / PB-020 的实现，先跑基线 `:app:assembleDebug` 成功。
- 环境：JDK 17.0.14、Gradle 8.10.2、AGP 8.8.2、Kotlin 2.4.0、KSP 2.3.4、compileSdk 35、minSdk 26。模拟器 `emulator-5556` 为 Android 15 AOSP API 35、`x86_64`，构建号 `12368160`。应用为未配置 Firebase 的普通 Debug（`com.paperbridge.android`）。
- 输入为虚构证明。用 `./team-doc/PB-019/new-samples.ps1 -OutputDirectory <目录>` 生成图片。第 2、3、4 行依次为 `Name: Alex Example`、`School: Example University`、`Current status: 00123`。正向 1040×720，左上红、右下蓝；JPEG 原始像素 720×1040，EXIF 方向值为 7（旋转并镜像）。负例包括空白图、2100×2000 像素图、截断 PNG。媒体库准备使用 `adb push` 到 `/sdcard/Pictures/` 后逐张触发媒体扫描。
- 打包：APK 中有 `assets/mlkit-google-ocr-models/` 和 `lib/x86_64/libmlkit_google_ocr_pipeline.so`，使用 ML Kit bundled Latin `text-recognition:16.0.1`。合并 Manifest 未增加相册、图片或外部存储权限。当前 APK 位于 `apps/android/app/build/outputs/apk/debug/app-debug.apk`，大小 61,789,365 字节，SHA-256 `4aa73b76f39d5ab6a34f025ff12240371240e79e71e36b0e424a8ea7d47fadd4`。
- **系统选图及真实断网 OCR。** 新装 Debug 之前开启飞行模式，关闭 Wi-Fi、移动数据（全局状态分别为 `1/0/0`），从桌面打开普通应用，通过系统选图分别选 PNG 与 EXIF JPEG。实际识别约 1,609 ms、1,927 ms，姓名、学校、`00123` 一致。JPEG 的预览标记方向正常、学校行高亮落在实际位置。保存前记忆列表为空，候选初始未勾选。
- **本机保存及重启。** 只勾 JPEG 姓名，改成 `Alex Example Reviewed`，主体选「示例」，范围选「保存到本机」。仅出现一条姓名事实，来源详情显示 JPEG 尺寸、区域、`Name: Alex Example` 与修正标记。强制停止后从桌面重开（PID `5905 → 7037`），值和来源仍在。
- **仅本次。** 先开手动任务再选 PNG；返回后原手动任务为空，确认按钮不可用。明确开始下一轮手动任务、重新选「仅本次」后才可确认。在「当前任务」看到姓名和 PNG 区域摘录，结束任务后资料和出处消失，原本机姓名不变。
- **真实错误路径。** 从同一个系统选图器实际选择空白、2100×2000 像素图和截断 PNG，分别显示无候选、尺寸超限、格式损坏；每项都能重选或回到手动录入。取消选择返回导入入口。记忆列表仍只有已经确认的姓名。
- **插桩证据与真实选图分开。** `ImageDecodeTest` 使用 APK 内的真实 OCR，另测 EXIF 像素方向、行坐标、等比采样及拒绝伪装、截断、APNG 和拼接 JPEG。`ImageReviewScreenTest` 用可控读取和 OCR，覆盖读取失败、识别超时、繁忙、识别报错、晚回调、旧任务 ID 整批拒绝和保存失败重试。真实 Room 检查确认只保存一次、未选中行及 URI 不进入笔记、仅本次不改笔记／事实投影／outbox。
- Android 构建回归通过 `:app:checkDebugAarMetadata :app:testDebugUnitTest :app:lintDebug :app:assembleDebug :app:assembleDebugAndroidTest`，12 个单测通过，Debug Lint 0 错误（6 条既有警告）。
- `:app:connectedDebugAndroidTest` 只连接 `emulator-5556`，最后一轮 13 项通过、0 失败、0 跳过，包含 6 项 PB-019 新增用例及 PB-018、PB-020 的 7 项原有用例。报告：`apps/android/app/build/reports/androidTests/connected/debug/index.html`。
- 普通 APK 回归：手动新建 `PB019MANUAL`、按值查找、查看「由用户确认」来源，删除后搜索不再命中。PB-018 的手动任务进入、结束与切换已在仅本次流程复验。

本机离线 Gradle 复验参数如下。附加 init script 从现有缓存解析 KSP、PB-019 新增的 Google Maven 制品以及 Lint 或 UTP；它们只用于本机复验，工程依赖仍走 `google()` 和 `mavenCentral()`。有网络且 Gradle 可正常拉取依赖时可用上面的标准命令。

```powershell
$env:ANDROID_HOME = 'D:/projects/paperbridge/tmp/android-sdk'
$env:ANDROID_USER_HOME = 'D:/projects/paperbridge/tmp/android-user'
$env:GRADLE_USER_HOME = 'D:/projects/paperbridge/tmp/cache/gradle'
$env:ANDROID_SERIAL = 'emulator-5556'
$common = @('-p', 'apps/android', '--offline', '--console=plain', '--max-workers=4',
  '-Pkotlin.compiler.execution.strategy=in-process',
  '-I', 'D:/projects/paperbridge/tmp/pb020-ksp-local.init.gradle',
  '-I', 'D:/projects/paperbridge/tmp/pb019-ocr.init.gradle')
& apps/android/gradlew.bat @common -I D:/projects/paperbridge/tmp/pb018-lint-local.init.gradle `
  :app:checkDebugAarMetadata :app:testDebugUnitTest :app:lintDebug :app:assembleDebug :app:assembleDebugAndroidTest
& apps/android/gradlew.bat @common -I D:/projects/paperbridge/tmp/pb020-utp-local.init.gradle `
  :app:connectedDebugAndroidTest
```

普通包的实际选图截图留在本机 `D:/projects/paperbridge/tmp/pb019-acceptance`。真机选图和 OCR、API 26–27 的解码分支、Firebase AICore 图片推理及真实双端同步为 `not run`。分别在兼容真机、较低 API 的系统、支持 AICore 的已配置设备和 PB-025／PB-032 双端环境补验；API 35 本机 OCR 不依赖 Firebase。
