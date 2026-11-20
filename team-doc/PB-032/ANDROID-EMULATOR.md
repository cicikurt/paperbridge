# Android 模拟器离线文本模型备选方案

2026-11-20 调查。候选路径为 **LiteRT-LM Android + Qwen3 0.6B INT4 + CPU 推理**。已核对发布包的架构和模型文件，加载及生成仍待在模拟器上实测。使用范围见 [PB-032 验收目标](README.md) 和 [验收矩阵](ACCEPTANCE.md)。

## 适用范围

| 场景 | 使用的入口 | 可取得的证据 |
| --- | --- | --- |
| 图片导入和候选事实 | 现有 APK 内置 ML Kit OCR，沿用系统选图与来源确认。 | 在 API 35 模拟器可先跑离线选图、识别、保存和来源核对，随后到真机跑 PB-032 正式旅程。 |
| 「当前任务」从短文提取地点 | 候选 LiteRT-LM 加本机文本模型，先用独立测试 APK。 | 在 Android 进程内加载权重、离线生成、校验结果，接入后可补测取消及手动降级。 |
| APK 中的 Gemini Nano 诊断 | 现有 Firebase AI Logic 使用 AICore。 | Gemini Nano 的文本及图片证据依赖支持设备。当前 API 35 AOSP `x86_64` 的 ADB 实测缺少 `com.google.android.aicore`。 |
| 真机、局域网及公开查证 | 依 [操作手册](RUNBOOK.md) 使用真机、真实 HTTPS Hub 和 Chrome。 | Issue #33 完整验收仍需真机导入、Wi-Fi LAN 和真实云端 Grounding。 |

## 安装与实测顺序

1. **先验证 Android APK 能加载引擎。** 在 D 盘建立隔离测试工程，选用 `com.google.ai.edge.litertlm:litertlm-android:0.19.1`。此前直接检查 Google Maven AAR 的文件目录，确认存在 `jni/x86_64/liblitertlm_jni.so`。用已安装的 API 35 AOSP `x86_64` 模拟器做实际安装，记录 APK、Android ABI 和加载结果。当前 AVD 配置为 2 GiB 内存，发生内存不足时再单独复验并记录调整值。 [LiteRT-LM Android 指南](https://developers.google.com/edge/litert-lm/android#add-the-gradle-dependency)
2. **传入单个模型文件。** 使用 `litert-community/Qwen3-0.6B-int4` 的 `qwen3_0.6b_nothink_q4_block32_ekv1280.litertlm`，约 347 MB，Apache-2.0。下载到 `D:/projects/paperbridge/tmp/pb032-acceptance/models/`，记录发布修订、文件大小和 SHA-256。用 `adb -s <serial> push` 传到模拟器的 `/sdcard/Download/`，测试 APK 通过系统文件选择器导入应用私有目录。模拟器用户数据由 D 盘的 AVD 目录承载。 [候选模型文件](https://huggingface.co/litert-community/Qwen3-0.6B-int4/blob/main/qwen3_0.6b_nothink_q4_block32_ekv1280.litertlm) · [Android SDK 与 AVD 路径](https://developer.android.com/tools/variables)
3. **验证真实离线输出。** 测试 APK 在后台线程用 `Backend.CPU()` 初始化 `Engine`，创建一次性会话，关闭模拟器网络并在 Android 进程中推理。分别输入 `The meeting is in Paris.` 和 `The meeting is in Helsinki.`，要求只输出各自原文中的单个地点。保存实际输出、加载耗时和推理耗时。可让独立测试 APK 省略网络权限，用包清单与执行记录共同证明模型在模拟器内运行。 [LiteRT-LM 初始化与会话](https://developers.google.com/edge/litert-lm/android#initialize-the-engine)
4. **实测通过后再接入 PaperBridge。** 在开发构建显式选择 `LocalModelAdapter` 的 LiteRT-LM 实现，由 `MainActivity` 已有的 `TaskViewModel` 装配点注入。保持 `extractLocation` 的单地点合同。实际本地生成成功才返回 `ModelSource.ON_DEVICE`，`modelVersion` 标明 Qwen 模型及 LiteRT-LM 版本，便于与 Firebase 的推理来源区分。模型缺失时提示导入，初始化或生成失败时保留手动入口。继续使用任务的超时、取消、前台和来源校验，核对迟到输出不会覆盖新任务。 [现有适配器](https://github.com/cicikurt/paperbridge/blob/d9c7a0b139e9dd0b005ba3467217d005b4926474/apps/android/app/src/main/java/com/paperbridge/android/LocalModelAdapter.kt) · [任务装配点](https://github.com/cicikurt/paperbridge/blob/d9c7a0b139e9dd0b005ba3467217d005b4926474/apps/android/app/src/main/java/com/paperbridge/android/MainActivity.kt)

## 补验记录

| 项目 | 验收证据 | 本轮状态 |
| --- | --- | --- |
| 模型装载 | API 35 AOSP `x86_64` 中，独立 APK 使用 LiteRT-LM Android 0.19.1 的 CPU 后端装载 Qwen3 0.6B INT4。 | 通过，6542 ms |
| 离线生成 | 测试 APK 的权限清单和系统网络状态均已核对。两条虚构文本分别返回 `Paris`、`Helsinki`。 | 通过，5760 ms 与 3544 ms |
| 应用接入 | 在「当前任务」看到待核对的地点，记录取消／晚到、模型缺失和手动继续的表现。 | 后续工作 |

[独立 APK、模型哈希和运行记录](VALIDATION-2026-11-20.md#模拟器离线文本模型)

该模型覆盖文本方式的地点提取。图片入口继续用 ML Kit OCR，真机 PB-032 与 Firebase Gemini Nano 诊断按各自入口保留证据。
