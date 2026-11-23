# Android 开发版 Qwen 断网验收

2026-11-23（北京时间），使用 `main` 的 `5a754f2` 为基线，以审查修正后的源码构建 `-PqwenDocuments` Debug APK。复用 `PaperBridge_API_35` 模拟器（API 35，x86_64），用临时 Android 用户从空记忆库开始。LiteRT-LM Android `0.19.1` 使用 CPU 加载 D 盘既有的 Qwen3-0.6B INT4 权重。宿主与设备内权重 SHA-256 均为 `2df6821ec12702dafd33915e7a1a1adc7c4b053f3672fd9555dfaf3a114c4139`。

## 实测结果

| 无标签样例 | 实际自动保存 | 正确事实 / 预期事实 | 模型加载 | 生成 | 合计 |
| --- | --- | ---: | ---: | ---: | ---: |
| 文本 PDF `narrative.pdf` | 姓名 `Alex Example`、学校 `Example University` | 2 / 2 | 3.104 秒 | 3.952 秒 | 7.056 秒 |
| 图片 `android-narrative.png` | 专业 `Computer Science` | 1 / 1 | 1.403 秒 | 2.691 秒 | 4.094 秒 |

两份虚构样例共正确保存 3 / 3 条事实，未多存字段。耗时为 APK 中 `ON_DEVICE` 日志记录的模型阶段，文件读取、OCR、界面操作和数据库写入另计。图片正文首字符 `I` 被 OCR 读为小写 `l`，应用保留实际 OCR 摘录，专业值仍准确。调试初期模型输出带有额外内容，应用按格式错误处理且未写入。最终开发版用独立示例对话稳定字段格式，并在 Qwen 适配器中去掉数组后多出的孤立字段，共用的原文核验和写入流程照常执行。

- 断网前置条件和复查均为 Wi-Fi 与移动数据关闭，`Active default network: none`。两次导入均走 LiteRT-LM CPU，应用记录 `ON_DEVICE`。文档提取只调用所选本地生成器，这两次导入没有云端回退。
- 选定源文件后无冲突，两次导入直接保存，无需逐条确认。本机库共有两条记忆记录、三条本人事实，outbox 为 0。PDF 保留原文件 SHA-256、第 1 页第 1 行和摘录。图片保留原图 SHA-256、`1150×160` 尺寸、`[62, 48, 732, 94]` 区域和 OCR 摘录。
- 强制停止并重新启动应用后，在「填写 PDF 副本」打开测试 AcroForm，从本机记忆逐项选择三条事实。UI 验证 `Name`、`School`、`Major` 的预览输入框分别显示上述值。验收到预览，未批准写入副本。

## 构建与证据

- Gradle Wrapper `-PqwenDocuments :app:assembleDebug :app:assembleDebugAndroidTest :app:testDebugUnitTest` 通过，16 项单元测试通过。默认配置 `:app:compileDebugKotlin :app:compileReleaseKotlin` 通过。验收 APK SHA-256 为 `5fb73d805027a0fd88625b097b3e6b54836d82d7680fec3b00716d8e5b75e115`。
- 在同一模拟器运行 `PdfProductTest`，5 项通过。用测试生成器覆盖同一记忆中两个字段冲突依次解决、清空记忆后拒绝迟到的提取结果、已选填写值因来源版本变化而失效。
- 本机证据位于工作树的 `tmp/qwen-document-acceptance/`。`review-pdf.log` 和 `review-image.log` 记录模型耗时和导入界面，`review-instrument.log` 记录仪器测试，`memory-verification.json` 记录数据库核对，`preview-*-bound.xml` 和 `review-preview-bind.log` 记录真实界面中的三个预览值。APK、权重、测试数据库及屏幕快照均留在本机。
