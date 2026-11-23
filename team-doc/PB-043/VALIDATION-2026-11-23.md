# PB-043 验收记录

2026-11-23（北京时间）· [Issue #89](https://github.com/cicikurt/paperbridge/issues/89) · 集中验收候选 `fd55a4bbeebc7ae9cad1e5c7cde4b57ab953b222`，基于远程 `main` 的 `5219705`。测试只使用虚构资料、隔离 Chrome profile 和现有 API 35 模拟器上的独立 `PB043` 用户。交付复审的定向结果见文末。

| 交付项 | 验收结果 |
| --- | --- |
| 1 · Chrome 自动提取 | 通过，模型复跑有波动。正式 Chrome `157.0.8103.79`，实际工具栏和侧栏，用 `pb005-debug` 导入两份无标签样例。首轮两份都保存了可定位的事实，重开侧栏后得到 3 条预览，网页仍未写入。在同一份笔记上依次解决姓名和学校冲突。再次启动推理后通过扩展清库入口清空测试库，后台确认清空，迟到提交收到失效提示，IndexedDB 中记忆为空。 |
| 2 · 多页准备度 | 通过。Chromium `153.0.8010.12` 打包扩展跑两页 Demo，复核已填、待补、待查和未检查范围。打开条件字段、同页重扫、返回并手改后刷新原页记录。保留任务 ID 和逐页授权。 |
| 3 · 公开查询与规则 | 通过，限 `pb007-debug`。从待查项打开预览并开启 Google Search，主动发送 1 次。App Check 和 Agent Platform 均返回 HTTP 200，页面显示 `IN_CLOUD`。正文与预览逐字相同，监测的请求 URL、头和正文中虚构私人标记为 0。关掉结果页后回到任务，显示本机已审阅的合成规则版本 1、有效期至 2027-12-31、来源及比较结果。打包扩展断网复验显示 App Check 网络错误，将比较日期置于 2028-01-20 后显示规则过期，两种情况下均保留待查。常规包发送按钮禁用。 |
| 4 · Android 导入到填写 PDF | 通过，限 API 35 x86_64 模拟器上的 `-PqwenDocuments` 开发包。断网时在真实 APK 导入 PDF 和图片，分别保存 2/2 和 1/1 条事实。点 PDF 导入结果中的姓名查看指纹、页行及摘录，进入「填写 PDF 副本」，绑定姓名并只批准 `Name`，通过系统文件选择器另存。真机和 Android Firebase 端侧模型本轮 `not run`。 |
| 5 · 上下文冲突 | 通过。打包扩展从人工复核入口保存有 PDF 来源的 `Student`（通用）、`Graduate`（Demo 专用）和 `Applicant`（2020-06-30 到期）。重开后，一般表单预览 `Student`，Demo 预览 `Graduate`，历史状态未进入预览。导入同用途且当前适用的 `On leave` 时须显式选择，更正后保留原 PDF 指纹，重开后读到更正值。 |
| 6 · 当前能力说明 | 已走读根 README、PLAN 和验证索引。构建、运行入口及限制均有对应记录。PB-036 的第三方公开表单只读验证仍待执行，原合成样表首轮为 3/3 正确／尝试及 3/5 覆盖，同表适配复测为 4/4 和 4/5。 |

## 设备与取证

Chrome 端侧构建使用真实 App Check。实际模型组件版本 `2025.8.8.1141`。只有 SDK 返回 `ON_DEVICE` 且候选通过原文核对后，应用才会保存。以下耗时从选文件到 UI 报告保存，含 PDF 读取或图片 OCR、推理及写库。

| 无标签样例 | 正确／预期 | 额外候选 | 本轮用时 | 观测到的云端生成 |
| --- | ---: | ---: | ---: | ---: |
| `narrative.pdf`，第 1 页第 1 行 | 2/2 | 0 | 20.990 秒 | 0 |
| `narrative.png`，OCR 区域 `(36,56)–(728,97)` | 1/1 | 0 | 3.465 秒 | 0 |

冲突复跑中 PDF 另保存了原句中的 `enrolled` 状态，超出登记的两项预期，图片仍为 1/1。首轮尝试通过另一扩展页清库时自动化等待超时。后续从同一侧栏在实际推理过程中调用现有清库入口，收到迟到提交的失效提示并核对空库。该轮 PDF 为 2/2，图片报告无可支持事实，为 0/1，未额外保存。两次边界测试均无模型云端生成请求。

公开查询实际发出的正文为「请说明高校在公开表单中通常如何定义当前在读学生身份。请引用公开来源，不判断任何人的申请资格。」请求附加 `googleSearch` 工具。测试使用公开调试包的回环授权副本，授权用于打开 Demo，源文件与目录请求逻辑相同。上线前若拟开放公开查询，仍需对发布包验收生产 App Check。

Android API 35 模拟器 `emulator-5580`，LiteRT-LM Android `0.19.1` CPU 后端，Qwen3-0.6B INT4 权重 SHA-256 `2df6821ec12702dafd33915e7a1a1adc7c4b053f3672fd9555dfaf3a114c4139`。PDF 导入的模型日志为 `ON_DEVICE`，加载 5.547 秒、生成 6.117 秒，选文件到报告保存约 15.198 秒。图片同样返回 `ON_DEVICE`，加载 1.914 秒、生成 2.655 秒，选图到报告保存约 6.614 秒。点本次图片结果显示专业 `Computer Science`、`1150×160` 原图中的 `[62, 48, 732, 94]` 区域及 OCR 摘录。前后两次检查均为 `Active default network: none`。

用设备返回的原件和副本分别交给 `pdf-lib` 独立回读，只有 `Name` 从空变为 `Alex Example`，`School`、`Major` 保持为空。原件字节与样例一致。原件 SHA-256 `1e2cc454f4834f1296148c1d7016ed920daa85d35932bf81d7a3426f961f5930`，副本 SHA-256 `313009ecc5d5731ed89a8e53b29ccb567078cb0eaf10e428200983924cf295f6`。

## 构建与回归

- Node `24.21.0`、pnpm `11.25.0`、WXT `0.21.5`。`pnpm contracts:generate` 产物与已提交文件一致。`pnpm typecheck`、`pnpm test --pool=threads --maxWorkers=2`、`pnpm lint --ignore-pattern 'apps/android/**/build/**'`、`pnpm check:deps` 通过。Vitest 38 个文件 560 项通过。
- `pnpm build`、`pnpm build:extension:pb005`、`pnpm build:extension:pb007` 均通过。扩展分别在 `.output/chrome-mv3`、`.output/chrome-mv3-pb005-debug` 和 `.output/chrome-mv3-pb007-debug`。构建有现有资源体积提示。`pnpm test:e2e --workers=2` 共 23 项通过，覆盖任务、人工导入、规则、授权、保护库和 PDF。自动化在指定用例采用回环授权副本，另有常规包未经授权拒绝访问的独立用例。
- 首轮保护库用例复用了工作树内已有的保护包。随后以候选执行 `pnpm build:extension:pb042`，并单独复跑 `tests/e2e/protected-storage.spec.ts`，保护库升级、锁定与恢复通过。Android 的 `-Ppb042 :app:compileDebugKotlin` 也通过。
- JDK `17.0.14`、Gradle Wrapper `8.10.2`、Android SDK 35。普通构建运行 `:app:assembleDebug :app:compileReleaseKotlin`。Qwen 开发构建运行 `-PqwenDocuments :app:assembleDebug :app:assembleDebugAndroidTest :app:testDebugUnitTest`，16 项 JVM 测试通过。本机构建复用 D 盘 SDK、Gradle 缓存及既有离线依赖镜像。APK 校验和见下表。
- 用 `adb shell am instrument --user 10 -w -r` 在候选运行 `PdfProductTest`、`MemoryRepositoryTest`、`ImageReviewScreenTest`、`SyncRepositoryTest`，22 项通过。首轮测试命令用了不存在的图片测试类名，实际重新运行了正确的完整分组。线上 Hub 和跨设备完整业务闭环本轮 `not run`。

| APK | SHA-256 |
| --- | --- |
| 普通 Debug | `2f894e6477785947b40525896772e0931bbb13ec389e491ee558f8c56c695a78` |
| Qwen Debug | `d5fa30c47231bbf00568132a6fe0c46296af0bfebc593811e0a87aff3ec3c69c` |
| Qwen Debug 仪器测试包 | `2251711da2a6a2d79fa427ccf7566ffe1f366365f171b800697c07543525069a` |

本机证据集中在检出的 `tmp/pb043-validation/`。`chrome-results.json` 是两份真实端侧样例，`chrome-extraction-boundaries*.json` 记录冲突与清库复验，`public-extension-result.json` 和 `lookup-failure-and-expiry.json` 记录实际发送、断网及过期，`status-result.json` 为状态范围复验。Android 的 `android-source.xml`、`android-image-source.xml`、`android-approval.xml`、`android-saved.xml` 和 `android-field-readback.json` 分别记录来源、批准、保存状态和字段回读。证据使用的模型、App Check 调试配置和 APK 产物都留在本机。

## 交付复审

- Chrome 在表单适配器回读成功后立即记录已写字段，最终扫描再更新整页准备度。扫描暂时失效时保留已确认的进度，页面失效后将原计数标为上次检查。`pnpm typecheck`、受影响文件的 ESLint 和任务继续、控制器、提取、记忆及同步的 95 项 Vitest 定向检查均通过。
- Android 的本次导入结果与当前本机事实核对。删除或更正后，旧值和旧来源入口会从结果中消失。`-PqwenDocuments :app:assembleDebug :app:assembleDebugAndroidTest` 构建通过。在同一 API 35 模拟器的独立 `PB043` 用户运行 `ImageReviewScreenTest`，3 项通过，覆盖删除后隐藏导入结果。
- 收尾范围为 PB-043 的六项交付。生产 App Check、Android Firebase 真机与跨设备整链实测的状态为 `not run`。
