# PB-038 Android PDF 模拟器实测

下文前半部分保留候选实验及当时的真机口径。用户随后明确改用模拟器，正式产品记录见文末。

2026-11-20。`codex/pb-038-android-pdf` 基于当日拉取的 `origin/main`（`c5b634ccd08f28a529078d5194ff50faf4b30c11`），使用已有检出 `D:\projects\paperbridge\tmp\pb038-research-c5b634c`。保留开工时的三份未跟踪调查文档。核对了 [Issue #38](https://github.com/cicikurt/paperbridge/issues/38) 的目标手机条件，以及已合入的 [PB-019 PR #61](https://github.com/cicikurt/paperbridge/pull/61)、[PB-020 PR #60](https://github.com/cicikurt/paperbridge/pull/60) 和 [PB-032 PR #83](https://github.com/cicikurt/paperbridge/pull/83)。运行前和本轮复查时，`adb devices -l` 均只列出测试模拟器，`adb mdns services` 无发现。原计划参考设备为 OnePlus PJD110，实际手机设备信息、时段和 M3 结果待补。

## 环境和证据

- Android 15 AOSP `emulator-5572`，API 35、`x86_64`、`Android/sdk_phone64_x86_64/emu64x:15/AE3A.240806.019/12368160:userdebug/test-keys`。运行时 SDK 扩展级别报告 `{33=13, 34=13, 35=13, 30=13, 31=13, 1000000=13}`。模拟器 `37.2.13.0`，ADB `37.0.1`。模拟器使用独立数据目录，关闭 Wi-Fi 和数据并启用飞行模式，`dumpsys connectivity` 显示默认网络为 `none`。
- JDK 17.0.14、Android SDK/Build Tools 35.0.0、Node 24.21.0、pdf-lib 1.17.1、Pillow 13.0.0、pypdf 6.21.4、Poppler 26.07.0、Chrome 157.0.8103.79。D8 报告其 API 级别警告，两个签名 APK 均在 API 35 成功安装和运行。APK 无网络权限，未在主应用引入依赖，也未改变 `minSdk = 26`。
- 本机证据根目录为 `D:\projects\paperbridge\tmp\pb038-evidence`。APK、19 份合成样例和全部输出字节保留在该目录。两次生成的 19 份样例哈希一致。`independent.jsonl` 保存全部输入哈希、导出哈希、字段值、控件页码和外观对象检查。`emulator-5572/{framework,pdfbox}/results.jsonl` 逐条记录设备观察值、解析或写出耗时及 Java 堆用量。`chrome/` 和 `poppler/` 保存渲染证据。
- 实验包 `com.paperbridge.pb038.framework` 和 `com.paperbridge.pb038.pdfbox` 相互独立。前者使用系统 `PdfRenderer`，后者使用 `com.tom-roush:pdfbox-android:2.0.27.0`。均用 `am instrument` 执行后通过 `run-as` 拉取设备生成的文件，报告 `PB-038 probe completed` 代表探针完成，单例结果见下表。

| APK | 字节 | SHA-256 |
| --- | ---: | --- |
| `framework.apk` | 100191 | `d801fdb0abc94d1ba977d07057ac7f53f6d658f1f5b35e978378c7ad80614e9a` |
| `pdfbox.apk` | 4645901 | `d5c1dde128c79124239d5c3ab7044639fcacaaa692ac8fc5449e8af35a8c03c7` |

## P01–P08

| ID | 状态 | 系统 `PdfRenderer` | PdfBox-Android |
| --- | --- | --- | --- |
| P01 | pass，模拟器实验 | 按页读出第 1 页 `Name: Avery Sample` 和第 2 页 `Student code: 00041`。这两个结果的 `bounds` 均为空，用页和提取行定位。 | 两页同样读出预期值和前导零。 |
| P02 | partial | 第 2 页扫描图和第 3 页空白均无文本，第 2 页实际有渲染内容，但该构建的 `getImageContents()` 返回空。第 4 页尺寸为旋转后的 `700×540`，能读预期值，也返回裁剪区外 `OUTSIDE CROP`。 | 第 2、3 页无文字。第 4 页识别旋转 90° 和 CropBox，但输出将 `Student` 拆行，也读出裁剪区外内容。两引擎均需避免把原始提取行当作精确视觉位置。 |
| P03 | pass，模拟器实验 | 样例的访问性标签为空。用已知样例的控件索引，分别写 `Avery After` 或 `00073`，重开并用 pypdf 核对全部四个字段和控件，未选字段保持，源哈希保持。Chrome 和 Poppler 显示正确。 | 用规范字段名更新相同值并写出。默认表单修复开启时普通文本可更新。pypdf 回读字段、控件和外观对象，通过源哈希检查。Poppler 显示更新后的姓名和原学号、原参考值。 |
| P04 | partial | 下拉选择显示名 `Engineering` 后，独立回读为 `ENG`，Chrome 显示对应选项。复选 `/Yes`、单选 `/1` 通过值与状态检查。跨页学号的逻辑值更新为 `00073`，第 2 页外观流未更新，Poppler 仍显示 `00041`。多行由 LF 转成 CRLF，Poppler 只显示第一行。超长值静默截为 `ABCDEFGHIJKLMNOP`，`getMaxLength()` 在该字段上报告 `-1`。缺字样例的逻辑值包含 `☃`，Chrome 显示只有 `Avery 漢`。 | 多行 LF、下拉 `ENG`、复选、单选、跨页控件通过逻辑值检查。多行外观在 Poppler 同样只显示第一行。跨页两侧外观流均更新，第 2 页显示 `00073`。超过 `/MaxLen 16` 仍写入并显示 36 字符。Helvetica 无法编码 `漢` 时直接抛出异常，未生成副本。 |
| P05 | partial | 加密带密码文件报错，XFA 报告类型 `3`。仅限制权限的加密文件仍以普通表单打开。空签名和隐藏控件未出现在枚举结果，已枚举的只读控件能看到标志。结构级 `OpenAction` 无法从公开结果确定。此组只读观察。 | 密码文件报 `InvalidPasswordException`。权限文件可读，报告 `isEncrypted=true`、`canFill=false`。识别 `/Sig`（空签名）、XFA、`OpenAction`、隐藏、NoView 和只读。此组只读观察，完整活动内容检查和已签名文件仍待覆盖。 |
| P06 | partial | 可处理 8 MiB 以下样例、49 页、100 控件。探针挡住 8 MiB 以上、51 页和 101 控件，框架拒绝截断和缺 xref 文件。 | 同样执行三项探针上限，截断文件解析成 0 页后由探针拒绝，缺 xref 文件会恢复并继续打开。 |
| P07 | partial | 系统选择器读到 P01 的第 2 页学号，拒绝了同名变体并提示 SHA-256 不匹配。取消选取显示 `Selection cancelled`。P03 取消保存显示 `Export cancelled`，目录未新增文件。再次保存相同名称后系统创建 `P03-ordinary (1).pdf`，实验包用返回的 URI 回读，宿主也独立核对字段和源哈希。 | 独立探针走应用私有文件，未执行本机选择器。 |
| P08 | not run | 主应用接入待 M3。复测种子与预期见下。 | 主应用接入待 M3。 |

探针的 8 MiB、50 页、100 控件都是实验阈值。记录了 Java 堆和阶段耗时，未测原生峰值，未证明上限适用于量产设备。正常文字双页用例在本轮约 `100 ms`（系统）和 `42 ms`（PdfBox-Android，首次初始化另约 `2 s`）。两边 49 页测试均低于 `1 s`。时限终止和快速换文件仍需产品验收。

P03 原件 SHA-256 为 `7b9314709c0499e4ce3b3149b71e9f2106f2c1135949e1bc06ab834aa3211c03`。系统姓名副本为 `6a98972f72b2e95335b0b49bc4b02dd36f89bea07050e1a77adcea090ace3e0e`，PdfBox-Android 姓名副本为 `5d8747b5cef4705edf850389b729bfe5d3a7e592da92b7292370db21474c05d1`。输出为可再次读取的填表 PDF，四个字段及控件仍在。截图示例为 `chrome/framework-name.png`、`chrome/framework-code.png`、`chrome/framework-glyph.png`、`poppler/pdfbox-name-1.png`、`poppler/framework-repeated-2.png`。

`picker-delivered.pdf` 来自系统文件选择器的实际保存位置，SHA-256 为 `9b5cf947a5b893cee6c5184940d3b45cf51756d6b467d0a5ad437e0ade023670`。`picker-field-readback.json` 比较原件和副本的四个字段，只有 `Full name` 从 `Avery Before` 变为 `Avery After`，原件哈希仍与 P03 输入一致。Chrome 和 Poppler 均显示新姓名和原学号 `00041`。截图为 `chrome-saf/pb038-evidence-picker-delivered.png`、`poppler/picker-delivered-1.png`，同批 Chrome 也打开了 PdfBox-Android 的 `name.pdf`（`chrome-saf/pdfbox-name.png`）。选择、同名不符、取消与回读界面树保存在 `picker-*.xml`。尚未注入提供方写入失败或撤销授权。

P08 复测使用 `P01-text.pdf` 的第 1 页姓名和第 2 页学号。选姓名写本机并重启检查来源，学号选择「仅本次」后结束手动任务，随后检查 Room 和同步预览。用已保存的姓名批准 P03 字段，再修改源事实为 `Avery Revised` 并推进版本，重验旧批准失效、当前值需重新确认。选择文件前开始手动任务，选择器返回时用已结束的任务再确认一次，核对写入被拒。虚构样例同名变体将学号改为 `99999`，用于哈希复核。对应源码入口为 `MainActivity` → `ImageImportViewModel.confirm` → `TaskViewModel.addManualFacts` 或 `MemoryRepository.save`。Chrome 对照入口为 `document-import.ts` 的分页提取、`import-confirmation.ts` 的页码／原文确认及 `fillable-pdf-core.ts` 的显式选择和副本回读。

## 暂定结论与选型条件

系统路径能提供 API 35 的逐页嵌入文字和普通表单写出，但这批样例已揭示了超长截断、缺字、字段名和受限制文档识别的缺口。**系统框架单独用于通用表单填写的本轮判定为不可用。** PdfBox-Android 可以看见更多表单结构，并在默认修复下写出普通文本，但需单独验证超长、恶劣外观、活动内容和依赖维护。现有实验不足以开放生产填写。文本提取的首个复测候选仍为系统框架，优先验证逐页提取、空白提示和旋转裁剪页；正式结论等目标手机。

本轮补看了 AndroidX 的 `EditablePdfDocument`。公开合同同样提供表单类型、控件与注释，文档中没有找到可单独证明 P05 全部文档级限制的检查入口，设备结果为 `not run`。MuPDF 保留在调查候选，设备试验与许可证采用决定均待实际需要。 [AndroidX 接口](https://developer.android.com/reference/androidx/pdf/EditablePdfDocument) · [MuPDF 许可](https://mupdf.readthedocs.io/en/latest/license.html)

### PdfBox-Android 制品与许可

| 制品 | SHA-256 |
| --- | --- |
| `pdfbox-android-2.0.27.0.aar` | `30277f879cfd571db2a137582c95516a0d4ea6778e945519bc58ca93d57d88c7` |
| `pdfbox-android-2.0.27.0.pom` | `92438da87a07bc5e1acf4de9e27c2fb3f4015a61e13c493975c7e1d5bb2060b6` |
| `bcprov-jdk15to18-1.72.jar` | `ea66ea8a450810b2193e8bf9a7ad3e46307c9896224c0f407d1b7d96ba1221cc` |
| `bcpkix-jdk15to18-1.72.jar` | `d9b97477b72499bcee02f5a906510810257ff36a94bf69fbca0b1e65e7ffdb6e` |
| `bcutil-jdk15to18-1.72.jar` | `d92184bdeb3105a11ad9e36acbd66b5f8eed091b08b9c8f3e2549e42b7f131f1` |

三项 Bouncy Castle 1.72 由实际 POM 声明。本次包中的 AAR 资源和 Java 字节码一同打包，无 `lib/<ABI>/` 原生库。PdfBox-Android 源码的 Apache-2.0 `LICENSE.txt` 和 `NOTICE.txt` 原文保存在 `deps/`，NOTICE 涵盖 FontBox、Adobe Glyph List 等来源。Bouncy Castle 使用其许可文本。该 Android 发布标签基于 Apache PDFBox 2.0.27，已核对标签与制品，后续上游 PDFBox 更新能否覆盖此移植分支仍需逐项确认。Apache 公告近年的 `ExtractEmbeddedFiles` 项注明影响样例模块，本实验未调用该模块。 [发布标签](https://github.com/TomRoush/PdfBox-Android/releases/tag/v2.0.27.0) · [Maven Central POM](https://repo.maven.apache.org/maven2/com/tom-roush/pdfbox-android/2.0.27.0/pdfbox-android-2.0.27.0.pom) · [上游公告](https://pdfbox.apache.org/security.html) · [Bouncy Castle 许可](https://www.bouncycastle.org/licence.html)

## 复跑

从当前分支的检出目录用 PowerShell 7 运行。`$evidence/deps` 事先放入上表的 AAR、POM 和三个 JAR。Node 使用仓库锁文件中的依赖，Python 需要 Pillow、pypdf。`$evidence` 指向 D 盘忽略目录，`$sdk` 是 Android SDK 目录，`$serial` 从 `adb devices -l` 获取。探针只打包脚本生成的合成 PDF。

```powershell
$probe = 'team-doc/PB-038/probe'
$adb = Join-Path $sdk 'platform-tools/adb.exe'
python "$probe/make-negative-fixtures.py" "$evidence/fixtures" scan
node "$probe/make-fixtures.mjs" "$evidence/fixtures"
python "$probe/make-negative-fixtures.py" "$evidence/fixtures" variants
keytool -genkeypair -keystore "$evidence/probe-debug.keystore" -storepass android -keypass android -alias androiddebugkey -dname 'CN=PB038 Lab' -keyalg RSA -keysize 2048 -validity 1000
& "$probe/build.ps1" -Sdk $sdk -Output $evidence -Keystore "$evidence/probe-debug.keystore"
python "$probe/run.py" --adb $adb --serial $serial --engine framework $evidence
python "$probe/run.py" --adb $adb --serial $serial --engine pdfbox $evidence
python "$probe/verify.py" "$evidence/fixtures" "$evidence/$serial/framework" "$evidence/$serial/pdfbox" |
    Set-Content -Encoding utf8 "$evidence/independent.jsonl"
node "$probe/chrome-readback.mjs" $chrome "$evidence/chrome" "$evidence/fixtures/P03-ordinary.pdf" "$evidence/$serial/framework/name.pdf" "$evidence/$serial/framework/code.pdf"
pdftoppm -png -r 110 "$evidence/$serial/framework/name.pdf" "$evidence/framework-name"
```

复跑 P07 时把 P01 和 P03 推送到设备的 `/sdcard/Download/PB038`，把 P01 的同名变体推送到子目录 `changed`，文件名设为 `P01-text.pdf`。通过 `adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///storage/emulated/0/Download/PB038/<file>` 刷新下载列表，再用 `adb shell am start -W -n com.paperbridge.pb038.framework/com.paperbridge.pb038.PickerActivity` 启动实验入口。选择 P03，点批准按钮后取消一次，再次保存到同一目录。把原文件及系统生成的新副本分别拉回，核对 SHA-256、四个表单值及外观。路径有空格时将整个设备路径作为一个参数传给 `adb pull`。

保留有代表性的初次失败。Windows `aapt2 -A` 把目录层级写成反斜杠，APK 只完成设备报告，修复 ZIP 条目后重跑。系统引擎按字段名查不到控件，初次结果见 `initial-missing-labels.jsonl`，之后仅用已知夹具的索引验证写出。PdfBox-Android 初次通过 `getAcroForm(null)` 写入时返回 `/DR is a required entry`，`before-default-form-fixups.jsonl` 保存失败结果。重跑读取原结构时仍关闭修复，编辑时使用默认表单修复。Chrome 的首张 CLI 截图赶在 PDF 阅读器渲染前完成，Playwright 等待 `load` 也曾超时。换隔离配置后，等待导航提交和阅读器渲染，再检查实际画面。

## 待验证

M3 目标手机和正式选型为 `not run`。M4–M5 的主应用来源确认、任务及事务写入、事实版本绑定、逐字段批准和副本交付均为 `not run`。`assembleDebug`、`testDebugUnitTest` 和 `connectedDebugAndroidTest` 是 M6 产品回归入口，本轮只构建并运行两份独立实验 APK。API 26–34、真实文件提供方失败和实际发布依赖的许可核对留在后续验证。

## 同日续轮 · 主应用

用户确认「没有真实手机，就用 Android 模拟器验收」。采用新的空白 AVD `PaperBridge_PB038_API35`（`emulator-5574`），运行正常 `com.paperbridge.android` Debug APK，Android 15 / API 35 / `x86_64`，构建指纹 `Android/sdk_phone64_x86_64/emu64x:15/AE3A.240806.019/12368160:userdebug/test-keys`。用 `svc wifi disable`、`svc data disable`、`cmd connectivity airplane-mode enable` 断网，采证时默认网络为 `none`。

### 支持范围

- 提取和预览走系统 `PdfRenderer`，仅在 API 35 及以上可用。逐页记录提取行与短摘录，扫描和空白页提示无嵌入文字。定位使用原件页预览。实验中提取行可能包含裁剪区之外的字样，因此用户仍需对照原件。
- 填写走 `com.tom-roush:pdfbox-android:2.0.27.0`，制品与传递依赖哈希见前文。APK 将 PDFBox 的 LICENSE／NOTICE 与 Bouncy Castle 1.72 许可收入 `assets/licenses`。首版要求可见、单一、单行的普通文本控件，使用本轮验证过的 Helvetica 外观与可见 ASCII 值。最长 300 字符，同时受表单自身字符数与显示宽度限制。签名、加密、XFA、活动内容拒绝整份填写，锁定、不支持或超界控件给出单字段原因。
- 以只读文件描述符读取输入，提供方不可 seek 时才创建有大小上限的私有临时输入。每次核对 SHA-256。填写先写入私有临时文件并重开核对字段和出现的文字绘制指令，之后由系统选择器保存新文件并对实际 URI 回读。原件、URI 和输出均不进入记忆记录。Room 接口及共享合同沿用现有实现。

### 构建和回归

- 本机用 Gradle Wrapper 8.10.2、JDK 17.0.14、SDK / Build Tools 35.0.0。`:app:assembleDebug :app:testDebugUnitTest :app:assembleDebugAndroidTest` 通过。单测 16 通过。离线依赖使用本机 OCR、KSP 和 Maven 制品缓存，未改变仓库解析配置。日志为 `product-final-build.log`。
- `adb -s emulator-5574 shell am instrument -w -r -e class com.paperbridge.android.PdfProductTest com.paperbridge.android.test/androidx.test.runner.AndroidJUnitRunner` 首轮 3 项通过，覆盖分页面事实、同路径文件哈希变化、选择性副本和原件保持、字符及长度限制、资料修订使旧批准失效。
- 初次尝试 `:app:connectedDebugAndroidTest` 时，离线缓存缺少 `com.google.testing.platform:launcher:0.0.9-alpha02` 的 JAR，产品相关测试先通过 APK 的原生 Android JUnit 入口复验。原错误日志为 `product-connected.log`。
- 使用现有本机镜像补齐 launcher 后，Gradle 联机包仍缺少 `com.android.tools.utp:android-device-provider-ddmlib:31.8.2`。本轮的设备回归以同一套 APK 的 AndroidJUnitRunner 结果为准。重试日志为 `product-connected-final.log`。
- 在最终签名 APK 和最终测试 APK 上直接运行 `adb -s emulator-5574 shell am instrument -w -r com.paperbridge.android.test/androidx.test.runner.AndroidJUnitRunner`。共发现 33 项，27 项通过，6 项因缺少真实 Hub 运行参数跳过。其中 3 项 PDF 测试全部通过。首轮证据为 `product-all-instrument.txt`，跳过的 6 项均已在后续 Docker Hub 补测中通过。

| 制品 | SHA-256 |
| --- | --- |
| 提交验收的 `app-debug.apk` | `e60c6a13cebacd0378e22f8285e6bef670b4d4df305f641772a182fe3f21b958` |
| 正常 UI 取证时的 `app-debug.apk` | `e666c555e701e1b8616978d9df2dbfca472a57885a7024181b65f2b45be1fe94` |
| `app-debug-androidTest.apk` | `8a1567c403753049739ebb5261388cd05eb9be3736582355c0c7f64db72e58f4` |

UI 取证后只规范了第三方许可文本的换行和文件末尾空行。重新构建后比较 APK 条目哈希，除许可文件和签名元数据外的全部内容相同。日志为 `product-license-assets-build.log`。

### 从正常入口取得的证据

- P01 和 P08。通过系统下载文件选择器打开两页 `P01-product.pdf`（SHA-256 `ba7a865541f6380c887f044c4a48082cff1709eb04e3803d92a2c18959ec6cd2`），读出姓名、邮箱两页候选，并预览原件第 2 页。只勾选姓名，选择「本人」「保存到本机」。重启后仍显示 `Avery Sample`。Room 实际读回 1 条活动记忆、版本 1、outbox 0，未勾选邮箱和文件 URI 均未入库。证据为 `product-p01-preview.png`、`product-p08-after-restart.xml`、`product-room.json`。
- 首轮复核保存的来源时，页码解析没有跳过标题之后的空格，导致「重选 PDF 原件」未显示。修复后按 SHA-256 定位固定来源标记，并在 `PdfProductTest` 加入页码回归。
- P03 和 P07。系统选择器打开 `P03-ordinary.pdf`，从已确认资料选择姓名，批准一个字段，生成并用 `ACTION_CREATE_DOCUMENT` 保存同名的新副本。首次产品副本 `product-delivered-initial.pdf` 中姓名为 `Avery Sample`，日期为空、学号仍为 `00041`、参考字段仍为 `KEEP-ORIGINAL`，四个控件均在，原件 SHA-256 与输入一致。
- 最终 APK 重选 P01 原件成功定位第 1 页。重选相同名称、不同内容的文件得到「SHA-256 不匹配」。证据为 `product-p01-source-reopened.xml` 和 `product-p01-hash-mismatch.xml`。
- P02。最终 APK 提示第 2、3 页无可提取文字，从界面打开第 4 页后看到旋转后的学号，裁剪区外字样未出现在预览中。证据为 `product-p02-rotated.png`。
- P04 和 P05。最终 APK 显示跨页重复、只读、隐藏、非单行文本控件的限制。使用虚构文件核对签名字段、密码、仅限制权限的加密、XFA 和活动内容提示。回归测试另验证超过字段长度和缺字输入会被拦住。
- 最终 APK 在系统文件选择器取消一次保存，随后导出 `P03-ordinary (2).pdf` 并在应用中回读。pypdf 核对四个控件的位置、值及外观流，只有选中的姓名值和对应外观流变化，原件字节不变。副本 SHA-256 为 `f42a3e5df2273ea4e36c42a6b0af8950b05b8f85b910aaeb98062758ec5d8a21`。Chrome `157.0.8103.79` 和 Poppler 均显示 `Avery Sample`、原学号 `00041` 及原参考值。证据为 `product-delivered.pdf`、`product-copy-readback.json`、`product-chrome/pb038-evidence-product-delivered.png`。
- P06。正常入口挡住 101 控件、超过 8 MiB、51 页和截断文件，确认为可恢复提示。取消打开恢复到「记忆」入口。证据为 `product-P06-*.xml` 和 `product-p06-picker-cancelled.xml`。上限以内的 49 页、100 控件和 8 MiB 附近输入在候选包已测。
- P08。在打开系统选择器之前启动的手动任务随暂停结束，返回后不能把资料加入旧任务。新建手动任务并重新选择「仅本次」后，邮箱出现在当前任务，结束后清除。再次读 Room，仍只有原姓名、无临时邮箱、outbox 为 0。证据为 `product-p08-picker-ended-task.xml`、`product-p08-active-task.xml`、`product-p08-ended-task.xml` 和 `product-room-after-task.json`。资料修订导致旧填写批准失效由连接模拟器的 `PdfProductTest` 复验。

### 未覆盖的条件

真机、API 26–34 上手动入口的运行时回归、非下载提供方的不可 seek 和撤销授权、写入中断与超时注入、快速切换时人为延迟的解析回调均未实测。本轮 P06、P07 记为部分覆盖。Hub 批准沿用现有入口，此轮在断网且未配置 Hub 的条件下验证本机保存无 outbox、仅本次资料未持久化。

复跑常用命令如下，设备路径按实际 `adb devices -l` 替换。证据在 `D:\projects\paperbridge\tmp\pb038-evidence`，保留两轮日志及样例。

```powershell
& ./apps/android/gradlew.bat -p apps/android :app:assembleDebug :app:testDebugUnitTest :app:assembleDebugAndroidTest
& $adb -s $serial install -r apps/android/app/build/outputs/apk/debug/app-debug.apk
& $adb -s $serial install -r apps/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
& $adb -s $serial shell am instrument -w -r -e class com.paperbridge.android.PdfProductTest com.paperbridge.android.test/androidx.test.runner.AndroidJUnitRunner
& $adb -s $serial shell am start -W -n com.paperbridge.android/.MainActivity
```

## Docker Hub 补测

在同一台 Android 15 / API 35 模拟器上，以真实容器、真实 PostgreSQL 和 Caddy HTTPS 跑完首轮跳过的 6 项，6 项通过。开发 Hub 由当前分支的 `services/memory-hub/Dockerfile` 构建。Docker 29.9.2、Compose v5.6.1、PostgreSQL 17.11、Caddy 2.11.9。只用虚构资料，开始时记忆库为空。测试 APK 用 `-Ppb025TrustRes` 只为 `localhost` 加入对应的 CA，模拟器经 `adb reverse` 连接。测试完成后移除验收专用端口映射，并恢复原始 Debug APK 及测试 APK。

| AndroidJUnitRunner 用例 | 结果 |
| --- | --- |
| `realPullAndCommittedPushCannotCrossClear` | 通过。真实 HTTPS pull 和已提交的 push 返回 200，迟到响应未恢复已清除状态。 |
| `processReopenKeepsClearedState` | 通过。强制停止应用后由新进程读回清除结果。 |
| `realComposeReviewRestoresAHubTombstone` | 通过。Compose 评审使用真实 Hub 中的删除记录，经明确操作后恢复。 |
| `revokedAndExpiredCredentialsKeepAndroidConflictsAndFrozenRestores` | 通过。设备凭证被撤销或过期时，4 个真实请求场景保留冲突和待处理恢复。 |
| `allOldHubResponsesStayIsolatedAfterEpochChange` | 通过。旧库版本的 note、pull、push、restore 响应在 4 次清库前后均保持隔离。 |
| `freshProcessVerifiesEpochMatrixClear` | 通过。新进程读回第 7 版库的清除状态。 |

连续配对时第 5 项初次触发 `HTTP 429`。保留 Hub 每分钟 10 次的原始限流设置，窗口过后从第 5 项续跑。证据目录为 `D:/projects/paperbridge/tmp/pb038-evidence/hub-regression`，包含每项 `adb shell am instrument -w -r -e class ...` 的结果、`results.json`、真实 HTTPS 验收标签 `android-acceptance-tags.txt` 和历史限流日志 `initial-matrix-pair-limit.txt`。

### 持久开发服务

按用户确认，原 Compose 项目 `pb038-sync-regression` 保留为本机开发 Hub。地址为 `https://localhost:19447`，只绑定 Windows 本机回环地址。管理脚本和根证书在 `D:/projects/paperbridge/secrets/development-hub`，凭证文件存放在该目录下受 Windows ACL 保护的位置。

重建容器后，用原 CA 校验 HTTPS `/health` 返回 `{"ok":true}`。核对 PostgreSQL 仍挂载 `pb038-sync-regression_pgdata`，Caddy 仍挂载 `pb038-sync-regression_pairing_caddy_data`，根证书字节和库状态前后一致。库版本为 7，记忆、变更、回执和冲突数均为 0，虚构验收设备的凭证已撤销。三个常驻容器启用 `unless-stopped`。证据为 `persistent-hub.json`。

```powershell
$hubManager = 'D:/projects/paperbridge/secrets/development-hub/Manage-Hub.ps1'
& pwsh -NoProfile -File $hubManager status
& pwsh -NoProfile -File $hubManager up
& pwsh -NoProfile -File $hubManager issue-code
```

`status` 查看运行状态，`up` 启动并复用原卷，`issue-code` 将五分钟有效的单次配对码写入本机受保护文件并显示路径。已实测生成配对码，随后移除该临时文件。用 `stop` 暂停时保留卷。开发客户端需要信任该目录中的 `root.crt`。Windows 自带的 Schannel curl 报证书吊销状态未知，本机健康检查使用 Python SSL 加载指定 CA，验证证书与主机名后得到 HTTP 200。

带清库步骤的上述验收只适用于空库，在保存开发资料后用新的空库执行同类回归。
