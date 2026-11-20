# PB-038 Android 原生 PDF 技术调查

2026-11-20。远程默认分支 `main`，核对提交 `c5b634ccd08f28a529078d5194ff50faf4b30c11`。[Issue #38](https://github.com/cicikurt/paperbridge/issues/38) 开放，要求在目标手机上比较、实测 Android PDF 库，再定提取与填写方案。本文给出候选方案、实现边界与选型条件。样例和可复跑步骤见 [验收方案](VALIDATION-PLAN.md)。

2026-11-20 用户确认改用 API 35 AOSP 模拟器验收 PB-038。选型为系统 `PdfRenderer` 提取文字并预览原件，PdfBox-Android `2.0.27.0` 检查 AcroForm 结构并写出副本。首版填写支持具备单一可见控件、采用经过检查的 Helvetica 字体的普通单行文本字段。多行、选项及跨页重复控件显示限制。加密、签名、XFA 和活动内容触发整个表单拒绝填写。另见[候选对照](VALIDATION-2026-11-20.md)。

项目现有 `compileSdk = 35` 提供框架 PDF 接口，应用继续支持 `minSdk = 26`。PDF 功能由 API 35 起启用。候选实验中系统引擎无法可靠识别受限文档，并出现缺字和跨页外观过期，因此填写使用经结构与外观回读核验的 PdfBox-Android 路径。真机及旧系统扩展分支留作兼容验证。

## 1. 前提 PR 与可复用行为

| 前提 | 在当前 `main` 核对的实际改动 | PB-038 可复用的部分 |
| --- | --- | --- |
| PB-019 [Issue #20](https://github.com/cicikurt/paperbridge/issues/20) · [PR #61](https://github.com/cicikurt/paperbridge/pull/61) · `2cdc454` | `ImageImportScreen` 使用仅图片的 Photo Picker。`ImageImport.kt` 解码 PNG/JPEG、做 EXIF 纠正并调用打包 ML Kit。`ImageImportViewModel.confirm` 要求活动审阅、主体、所选事实和保存范围，再送往本机保存或仍有效的手动任务。 | 复用「候选 → 用户核对 → 保存范围」流程及取消、晚到结果的约束。PDF 需要自己的文件选择与解析入口，图片选取和像素坐标沿用原语义。 |
| PB-020 [Issue #16](https://github.com/cicikurt/paperbridge/issues/16) · [PR #60](https://github.com/cicikurt/paperbridge/pull/60) · `44caceb` | 引入 Room、Kotlin `Source/Fact/Memory` 及事务保存。当前 `MemoryRepository.save` 默认 `enqueue = false`，验证事实和版本并更新正文、投影。后续 PR 已把 Room 升级至 v3，并添加显式同步批准。 | PDF 确认后的事实走同一事务，沿用来源和现有同步批准。只在当前任务使用的事实由任务持有，导出动作与记忆保存是独立操作。 |
| PB-032 [Issue #33](https://github.com/cicikurt/paperbridge/issues/33) · [PR #83](https://github.com/cicikurt/paperbridge/pull/83) · `c5b634c` | 合并差异只有六份验收与交接文档。实际记录为 API 35 模拟器 PNG OCR → 手动批准 → HTTPS Hub → Chrome 同源两页，采用 ADB reverse。真机 Wi-Fi、Grounding 保留为未覆盖。独立 APK 另证实了 Qwen 文本推理。 | 可重用原件与结构化记忆的边界、同步取证方法与故障记录。PB-032 和 PB-038 的模拟器验收分别由用户明确确认。 [验收记录](https://github.com/cicikurt/paperbridge/blob/c5b634ccd08f28a529078d5194ff50faf4b30c11/team-doc/PB-032/VALIDATION-2026-11-20.md) · [结项范围](https://github.com/cicikurt/paperbridge/issues/33#issuecomment-7037677255) |

以上三个前提 Issue 均已关闭，PR 已合入，并用合并提交相对第一父提交的差异核对了改动范围。Chrome 语义以两个实际入口为准。

- **文本导入**使用 PB-015 的 `document-import.ts` 与 `import-confirmation.ts`（[PR #53](https://github.com/cicikurt/paperbridge/pull/53)）。本机提取 PDF 文本层，记录文件名、SHA-256、从 1 开始的页码、提取行和短摘录。页面无文本时提示可能为空白或扫描件，解析失败时提示未导入。提取行用于定位，实际视觉行序需要另验。
- **填写副本**使用 PB-037 的 `FillablePdf.tsx` 和 `fillable-pdf-core.ts`（[PR #67](https://github.com/cicikurt/paperbridge/pull/67)）。用户手填或明确选择合格记忆，逐字段勾选，改值或换来源后重新勾选。写入新副本后重开校验已选、未选字段及外观。Chrome 的格式和字体限制可作为 Android 对照用例。 [Chrome 操作与实测记录](https://github.com/cicikurt/paperbridge/blob/c5b634ccd08f28a529078d5194ff50faf4b30c11/team-doc/M4/FILLABLE-PDF.md)

## 2. Android 候选方案

| 候选 | 文本提取 / 读取表单 / 写出 | 兼容性、维护与许可证 | 本轮取舍 |
| --- | --- | --- | --- |
| **系统 `android.graphics.pdf.PdfRenderer`** | API 35 的 `getTextContents`、`getPdfFormType`、`getFormWidgetInfos`、`applyEdit`、`write` 可分别验证文本、控件及保存。旧版渲染接口只能证明能显示。 | 随系统提供，应用无需打包新的 PDF AAR。API 30–34 的 `PdfRendererPreV` 需按实际可用 API 与扩展版本另测，相关方法标注 S Extensions 13。API 26–29 的系统渲染无法提供同类提取和填写接口。 [框架参考](https://developer.android.com/reference/android/graphics/pdf/PdfRenderer) · [扩展页 API](https://developer.android.com/reference/android/graphics/pdf/PdfRendererPreV.Page) | 优先实测。重点查 API 35 能否看见实际值、控件标志、签名、活动内容与页面关系，能否在写出后稳定保留字段及外观。签名控件枚举可查到，不代表能区分所有签名情形。 |
| **Jetpack `androidx.pdf`** | `pdf-core` 提供文档接口，含 `EditablePdfDocument` 和保存句柄。Viewer 可以处理表单交互。支持的文档读取、渲染与编辑分别核对。 | 官方发布页列出 `1.0.0-beta01`（2026-08-26）。读取／渲染有向 API 28 的回移，编辑的实际 SDK、扩展级别和构建兼容性需独立验证。引入时核验 AAR 及传递依赖的 Apache-2.0 资料和 NOTICE。 [发行说明](https://developer.android.com/jetpack/androidx/releases/pdf) · [编辑接口](https://developer.android.com/reference/androidx/pdf/EditablePdfDocument) | 框架实验暴露寻页、编辑或隔离方面的缺口时比较。当前先验证文档接口，完整 PDF Viewer 的 UI 改动没有前置必要。 |
| **TomRoush PdfBox-Android** | PDFBox 的 Android 移植。可用 `PDFTextStripper`、`PDAcroForm` 和 `PDDocument.save` 作为解析、探测和写出对照。多控件同字段、选项导出值和字体外观需设备实测。 | Maven Central 的 `com.tom-roush:pdfbox-android:2.0.27.0` 于 2023 年发布。仓库主代码为 Apache-2.0，仍需审查 AAR、传递依赖和上游修复覆盖。Apache PDFBox 上游的更新不能直接推断到 Android 移植版。 [发布页](https://github.com/TomRoush/PdfBox-Android/releases/tag/v2.0.27.0) · [制品](https://central.sonatype.com/artifact/com.tom-roush/pdfbox-android) · [上游安全公告及适用范围](https://pdfbox.apache.org/security.html) | 可在隔离实验包与系统路径跑同一批虚构样例。若要补旧系统或为写入提供结构校验，先用维护证据、依赖与结果决定能否采纳。 |
| **Artifex MuPDF Android** | 有 Android 原生集成，支持结构化文字，提供 PDF widgets 与文档保存能力。具体 Android AAR 暴露的表单接口和输出限制需另验。 | 上游仍有版本化 Android 文档。提供 AGPL 或商用许可，且需考虑随 APK 发布的原生 ABI 和许可义务。 [Android 集成](https://mupdf.readthedocs.io/en/1.28.6/guide/using-with-android.html) · [许可](https://mupdf.readthedocs.io/en/latest/license.html) | 作为能力和维护对照。只有明确许可路径后才进入依赖和发布选型。 |

本机用 JDK 17 的 `javap` 检查 Android SDK 35 的 `android.jar`，确认框架的上述方法、`FormEditRecord.Builder` 设置文字、选项与点击点的方法，以及签名和只读控件元数据存在。该结果只覆盖编译接口。运行时以设备构建、扩展版本、PDF 样例、实际写出的字节和独立回读为准。

候选使用同一批虚构 PDF 比较读取、边界检查和导出。正式选型范围见上文和实测记录。Chrome 的 `pdfjs-dist` 和 `pdf-lib` 用于对照语义和生成测试夹具。

## 3. 建议的实现边界

### 本地选择与来源定位

1. 通过 Storage Access Framework 的 `ACTION_OPEN_DOCUMENT` 选择 `application/pdf`，只读打开。先计数限制及基本类型检查。遇到不可 seek 的提供方，可按上限流式落到应用私有临时文件，为系统 PDF 解码提供可 seek FD。以同一个只读快照计算 SHA-256、解析及预览，处理关闭、取消和超时。试验使用虚构文件。面向用户选入的不可信文件时，按框架建议验证最小权限的解析隔离，并保持 PDF 脚本、链接、提交动作与网络调用在应用流程之外。 [Android 文档选取与保存](https://developer.android.com/training/data-storage/shared/documents-files) · [框架构造与隔离说明](https://developer.android.com/reference/android/graphics/pdf/PdfRenderer#PdfRenderer(android.os.ParcelFileDescriptor))
2. 将文本导入和表单填写作为两种明确操作。文本导入先验证有嵌入文本的 PDF，报告空白、无文本和漏页。页面定位记录从 1 开始的页码与提取行，具备稳定坐标时才展示区域。页面旋转和 CropBox 需在样例中验证坐标。扫描 PDF 首轮提示使用图片 OCR 或手动录入，后续如果要做逐页 OCR，可评估复用 `BundledImageOcr`。
3. `Source` 当前只有 `id/label/revision/available`。可沿 Chrome 的 `pdf:<sha256>` 与页码、提取行、短摘录及人工修正描述，确认后存入现有 Memory 合同。原始 URI 及文件快照保留本机，来源摘要能随用户批准的事实同步。首轮把本机定位定义为会话内打开对应页，以及重选文件后按哈希复核、匹配页码。文件移动或授权撤销时提示重选。未来若需要跨进程直接重开，再评估本机持久化最小 URI 授权及撤销能力。

### AcroForm 编辑与副本验证

1. 先证明单个普通文本字段读、改、写、重开，再用样例确认下拉、复选、单选、多行和多控件。首轮只声明样例证明的类型和字符范围。显示文本与导出值、复选框的非标准 on 值、单选组及跨页同名控件应在模型中区分。以文档快照、页及控件索引标识操作，显示规范字段名与当前值。若同一字段多个控件的关联无法验证，直接报告限制。
2. 在填写会话内提供原值、新值和选定来源，默认未批准。复用当前合格事实约束，改值或换来源撤销该字段批准。导出开始前及提交结果前核对来源版本／值和会话，换文件、取消、进程重建或来源变化时使旧结果失效。选项需映射为实际导出值，写出前检查只读、未知类型、签名、XFA、加密、活动内容及越界／隐藏字段等已有 Chrome 边界。仅有 `WidgetInfo` 时，对无法可靠判断的结构单独记录能力缺口。
3. 读取输入时用只读句柄，先写应用私有临时副本。若使用框架 `write`，关闭页面后写新文件，`removePasswordProtection` 传 `false`。重开比较字段清单、已选字段值、未选原值及渲染结果。通过后以 `ACTION_CREATE_DOCUMENT` 让用户选新文件位置，再复制并回读实际输出。失败、取消或提供方写入不完整时显示真实状态，保留原件。保存结果只表示副本可复核，最终提交由用户完成。 [框架写入合同](https://developer.android.com/reference/android/graphics/pdf/PdfRenderer#write(android.os.ParcelFileDescriptor,boolean)) · [新建文件语义](https://developer.android.com/training/data-storage/shared/documents-files#create-file)

构建验证和用户验收均使用虚构数据。既有 Chrome 文件大小、页数、字段数和超时可作为压力对照点，Android 的最终阈值按目标设备的耗时与内存实测决定。正常文件只需本地存储和 PDF 能力，模型、Firebase 和 Hub 都可以保持关闭。
