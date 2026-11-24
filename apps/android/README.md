# PaperBridge Android

独立的 Gradle 工程。设置 `JAVA_HOME` 指向 JDK 17，`ANDROID_HOME` 指向装有 Android SDK Platform 35、Build Tools 35.0.0 和 Platform Tools 的 SDK 目录。Gradle Wrapper 固定为 8.10.2，首次运行会下载并校验 Gradle。

在新 Windows 11 电脑上重建 SDK、模拟器和 Qwen 离线环境，见 [模拟器复现手册](EMULATOR-WINDOWS.md)。

从仓库根目录执行：

| 平台 | 命令 |
| --- | --- |
| Windows | `apps\android\gradlew.bat -p apps/android :app:assembleDebug` |
| macOS / Linux | `sh apps/android/gradlew -p apps/android :app:assembleDebug` |

APK 位于 `apps/android/app/build/outputs/apk/debug/app-debug.apk`。先用 `adb devices -l` 选定设备，再执行 `adb -s <serial> install -r apps/android/app/build/outputs/apk/debug/app-debug.apk`，从系统桌面打开 PaperBridge。「当前任务」可发起端侧地点提取，「记忆」可编辑临时草稿，「设置」可检查模型并打开 PB-006 诊断页。缺少 Firebase 配置时，页面显示「Firebase 尚未配置」，临时草稿仍可编辑。

日常 Android 测试和最终视频中的 Android 展示使用 API 35 AOSP 模拟器。普通 Debug APK 用于验证启动、设置提示、手动操作和界面恢复。涉及模型输出、取消和中断时，使用测试 APK 注入可控适配器。视频展示模拟结果时在画面中标明。支持手机上的真实 `ON_DEVICE` 推理是可选补验。

## 开发用 Firebase 配置

1. 在开发用 Firebase 项目注册包名 `com.paperbridge.android`，按官方指南启用 AI Logic 和 App Check。将对应的 `google-services.json` 放在 `apps/android/app/`，重新构建 Debug APK。 [Firebase Android 指南](https://firebase.google.com/docs/ai-logic/hybrid/android/get-started)
2. 在各测试设备的本机 Logcat 中查看 App Check 调试 token，并在开发项目注册。配置、调试 token 和测试 APK 留在本机。 [App Check 调试配置](https://firebase.google.com/docs/app-check/android/debug-provider)
3. 在「设置」查看模型状态。显示 `DOWNLOADABLE` 时点击下载。显示 `AVAILABLE` 后，在「当前任务」输入虚构样例 `The meeting is in Paris.`，点击「开始端侧提取」。成功时页面显示待核对的 `Paris`、来源、耗时和可读的模型版本。可从设置进入诊断页，另行运行 PB-006 的固定文本和图片样例。

普通 APK 的构建、模拟器验收与可选真机补验见 [PB-018 验收清单](../../team-doc/PB-018/MILESTONE.md)。诊断样例的验收见 [PB-006 验收清单](../../team-doc/PB-006/MILESTONE.md)。

## 开发版文档提取用 Qwen

在构建 Debug APK 的命令中加 `-PqwenDocuments`，为本人图片和文本 PDF 导入选用 LiteRT-LM Android 0.19.1 的 CPU 后端。使用 [PB-032 验收过的 Qwen3-0.6B INT4 权重](../../team-doc/PB-032/VALIDATION-2026-11-20.md#模拟器离线文本模型)。权重由开发者放入该安装的私有目录。安装 APK 后，在本机终端执行以下操作，将 `SERIAL` 和 `WEIGHTS.litertlm` 换成测试设备序列号与实际文件路径。

```text
adb -s SERIAL push WEIGHTS.litertlm /data/local/tmp/pb-qwen-document.litertlm
adb -s SERIAL shell "cat /data/local/tmp/pb-qwen-document.litertlm | run-as com.paperbridge.android sh -c 'mkdir -p files && cat > files/document-model.litertlm'"
adb -s SERIAL shell run-as com.paperbridge.android sha256sum files/document-model.litertlm
```

文件的 SHA-256 应为 `2df6821ec12702dafd33915e7a1a1adc7c4b053f3672fd9555dfaf3a114c4139`。进入「记忆」，使用「从本人图片提取并保存到本机」或「从本人 PDF 提取并保存到本机」。模型可离线处理已读取的正文，返回值仍须通过原文核验和冲突检查。Qwen 的加载和生成耗时可用 `adb logcat -s PaperBridgeQwen` 查看。[模拟器断网验收](../../team-doc/PB-034/VALIDATION-2026-11-23-ANDROID-QWEN.md)

## 在 Android 上处理 PDF

在 Android 15（API 35）及以上打开「记忆」。选择「导入 PDF 文字」可逐页核对嵌入文字，选定事实、主体与保存范围。扫描页可改用图片识别或手动录入。已保存事实的「来源详情」可重选原件，应用按 SHA-256 核对后回到对应页。

选择「填写 PDF 副本」，可为普通单行 AcroForm 文本输入值或选择已确认资料，再逐字段批准。首版支持可见 ASCII 字符、经过检查的 Helvetica 控件，以及新位置的副本保存和回读。加密、签名、XFA 和含活动内容的 PDF 会拒绝填写，其他类型或不合格控件会显示原因。

原件、文件 URI 和副本留在设备端。记忆保存后可通过既有界面另行批准同步。现有手动功能和图片导入可继续在应用支持的旧版 Android 使用。[PB-038 技术调查与支持范围](../../team-doc/PB-038/README.md)
