# PB-034 Chrome 端侧与云端复验

日期为 2026-11-22（北京时间）。候选源码 `cad3c4c50c48073311d04442e7f72a2940d30851`。环境为 Windows 11 构建 26100、Chrome `157.0.8103.79`、Firebase JavaScript SDK `13.3.0`。云端复用 11 月 21 日同一候选的真实结果。[11 月 21 日验收记录](VALIDATION-2026-11-21.md)

## 实际验收

| 路径 | 结果 | 证据 |
| --- | --- | --- |
| Chrome 内置模型 | 已就绪 | 使用 `chrome://version` 核对 D 盘既有开发配置。Chrome 已保存 **Gemma 4 for Built-in AI** 选项，重启后 `LanguageModel.availability()` 返回 `available`。活动模型加载日志显示 `gemma4_gpu_high_tier_model`，组件安装清单显示 `gemma4-2b-it`、模型版本 `2026.06.10.0000`、组件版本 `2026.8.7.929`。早先 77.7% 来自误用的临时浏览器目录，已通过显式配置路径和启动核对纠正。 |
| PB-005 端侧 | 通过 | 通过 Chrome 原生扩展动作启动，使用同一 Chrome 开发配置、原样候选扩展和独立虚构事实。扫描时两字段为空，仅邮箱有规则建议。真实端侧推理耗时 15.647 秒，应用接受 `ON_DEVICE` 后显示证书姓名候选与来源。App Check HTTP 200，云端模型生成请求为 0。 |
| 授权、回读与撤销 | 通过 | 复核时字段为空。勾选披露授权后，证书姓名和邮箱共 2 个字段均写入并回读。手改姓名后撤销，姓名保留，邮箱恢复为空。 |
| PB-007 公开云查证 | 通过 | 候选 `pb007-debug` 在 Chrome 原生入口展示英文目录预览。App Check 和 Agent Platform Gemini API 均返回 HTTP 200，页面显示 `IN_CLOUD`。实际唯一生成请求正文与预览逐字一致，观测的请求无虚构私人标记。Search Grounding 保持关闭。 |

验收使用 `tmp/pb034-media/rehearse-ai.mjs pb005` 与 `pb007`。本机证据位于同一忽略目录的 `pb005-result.json`、`pb007-result.json`、`chrome-v4-progress.json`、`chrome-v4-install-runtime.log` 及脱敏画面。Chrome 模型和选择保存在项目历次共用的本机开发配置，测试视频及 Git 交付不包含模型权重、浏览器配置或调试令牌。

## 恢复 Chrome 默认模型

按最新决定，在同一个 D 盘 Chrome 开发配置中将 **Gemma 4 for Built-in AI** 恢复为 `Default`，并删除安装清单标为 `gemma4-2b-it` 的组件及其下载缓存，共 4,680,660,888 字节。原已安装的 `v3Nano` 组件版本为 `2025.8.8.1141`，基础模型版本为 `2025.06.30.1229`。Gemma 4 实测录像和原始结果用于追溯 11 月 22 日的功能验收。删除证据见 `tmp/pb034-media/gemma4-removal.json`。

恢复默认后重新启动原 Chrome 开发配置，确认 Gemma 4 未重新安装，内置模型 API 返回 `available`，唯一可见的基础模型组件为 `v3Nano`。PB-005 分别直接发起推理和先用设置页 **Prepare local model** 初始化后再推理。两次 App Check 均返回 HTTP 200，实际生成均触及应用的 60 秒超时，云生成请求均为 0。当前默认配置复测未取得 `ON_DEVICE` 成功结果。证据见 `tmp/pb034-media/chrome-nano-v3-recheck/pb005-result.json` 和 `retry/pb005-result.json`。

## Android 云真机补验

2026-11-22 使用 Firebase Android Device Streaming 连接 **Google Pixel 10 Pro** 真机（Android 16，API 36）。复用 D 盘 SDK 35、JDK 17 和已匹配的 PaperBridge Android Firebase 配置。Gradle Wrapper `8.10.2` 通过命令行离线执行 `:app:assembleDebug`，包含 `:app:processDebugGoogleServices`。IDE 的项目同步仍报 JDK 17 工具链未选定，验收包通过命令行安装并成功启动。APK SHA-256 为 `045f1ac7a5a876e78d055d5e6cad5156de8b29ebb0eeebd7f8e2561db8a0c5f3`。

| 检查 | 实际结果 |
| --- | --- |
| AICore | 系统应用 `com.google.android.aicore` 的版本为 `0.stub.stub_aicore_20250905.00_RC00.803343729`。Play 商店显示登录页，系统设置搜索 `AICore` 无结果，Google 服务的全部服务列表未显示系统服务更新入口。 |
| 端侧模型 | PaperBridge 主界面和诊断页均返回 `UNAVAILABLE`。诊断页可重新检查及手动输入，模型下载、文本测试和图片测试均不可用。Gemini Nano 4 下载及版本核验未完成，两条 `ON_DEVICE` 推理未执行。 |
| 会话 | ADB 成功安装并打开应用。连接因高延迟中断两次，均重连原分配设备。约 11:10 至 11:18 完成检查并归还设备，ADB 确认远端设备已断开。云真机实际账单未核对。 |

本机证据在 `tmp/pb034-media/android-nano4/`，包含设备信息、AICore 版本、诊断文本和截图。Android 真机推理在设备能提供并确认 Gemini Nano 4 后继续。 [云真机说明](https://firebase.google.com/docs/test-lab/android/android-device-streaming) · [AICore 下载说明](https://developers.google.com/ml-kit/genai/aicore-dev-preview)

## 英文演示成片

成片 `tmp/pb034-media/PaperBridge-Chrome-v4-demo.mp4` 为 **123.000 秒**，H.264／24 fps，1920×1080。0:00–1:24 为端侧推理、来源、授权、回读和撤销，1:24–1:53 为公开问题预览和云端结果，1:53–2:03 为候选版本和测试说明。英文字幕烧录在画面内，同时提供 `PaperBridge-Chrome-v4-demo.en.srt`。FFmpeg 9.0.2 全片解码无错误，Chrome 完整播放到结尾，复核了字幕与关键画面。

- MP4 SHA-256 为 `77b7dc8cd0c6682dd5de69cebae31892235b4e3f7c14621e432d2f0ee64150de`。
- SRT SHA-256 为 `5e05ccc035c178cc86ae6a78ae4e88d385751be6ef0d6bb21f9495d8c6d894c1`。

## 参赛口径

赛事规则第 6 节的 Web（Chrome）条款写作 **Gemini Nano 4 via Firebase AI Logic**。2026-11-22 在 Devpost 官方 `#hackathon-help` 核对了两条答复。 [赛事规则](https://firebasehybridaihackathon.devpost.com/rules) · [官方答疑渠道](https://firebasehybridaihackathon.devpost.com/resources)

- **2026-11-13，Nano v3。** Devpost 工作人员转述 Firebase 团队答复。Chrome 默认提供的 Gemini Nano v3 可以用于 Web 赛道的端侧推理，条件是通过 Firebase AI Logic SDK 调用模型。原帖的测试已经取得实际端侧推理结果。 [Nano v3 答复](https://discord.com/channels/861966823054639134/1561940739783524372/threads/1570510897108222113)
- **2026-11-17，Gemma 4。** Devpost 工作人员说明 SDK 使用 Chrome 提供的端侧模型，并给出了 Firebase 团队在 Build Session 推荐的配置 `chrome://flags/#gemma4-for-built-in-ai`。PB-034 的 Chrome 157 实录使用此配置，组件清单标为 `gemma4-2b-it`，扩展取得 `ON_DEVICE`。 [Gemma 4 设置答复](https://discord.com/channels/861966823054639134/1561940739783524372/threads/1571845120829956159)

团队决定采用已有答复作为 Chrome 模型参赛口径。恢复默认后的 Nano v3 实测两次超时。独立试装需按[评委试装说明](JUDGE-TESTING.md)记录浏览器、模型和实际 `ON_DEVICE` 结果，评审期访问及负责人发布也待完成。
