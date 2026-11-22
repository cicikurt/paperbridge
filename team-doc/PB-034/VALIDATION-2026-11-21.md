# PB-034 演示与交付验收记录

日期为 2026-11-21（北京时间）。候选源码 `cad3c4c50c48073311d04442e7f72a2940d30851`，由远程 `main` 拉取。本次沿用已有干净检出 `D:/projects/paperbridge/tmp/pb034-main-cad3c4c`，在该检出创建 `codex/pb-034-demo-submission`，未新建工作树。根目录是缺少 Git 元数据的文件快照，原始里程碑和方案复制到分支后再更新。

## 规则与依赖

- GitHub 实查 [PB-034 #41](https://github.com/cicikurt/paperbridge/issues/41)、[PB-033 #36](https://github.com/cicikurt/paperbridge/issues/36) 和 [PB-036 #35](https://github.com/cicikurt/paperbridge/issues/35) 开放，[PB-032 #33](https://github.com/cicikurt/paperbridge/issues/33) 已关闭。仓库为私有，GitHub 识别 Apache-2.0。
- 官方要求 Chrome 路线使用 Firebase AI Logic 和 Gemini Nano 4，允许 App Check 调试令牌。提交使用英文材料及三分钟内的公开 YouTube 视频，源码公开并有可识别许可证。北京时间 **12 月 1 日 06:00** 截止，评委试用入口保持免费可用至 **12 月 17 日 06:00**。 [官方规则](https://firebasehybridaihackathon.devpost.com/rules)
- 用户确认可由团队内部承担提交和独立试装。授权提交人、独立试装人、全组贡献及复用声明待团队落实。PB-036 覆盖研究处于开放状态，初稿未引用覆盖率。

## 实际验证

环境为 Windows `10.0.26100`、官方 Chrome `157.0.8103.79`、Node.js `24.21.0`、pnpm `11.25.0`、WXT `0.21.5`。Chrome 测试配置使用项目忽略目录，仅加载对应候选和虚构数据。

| 路径 | 结果 | 操作及证据 |
| --- | --- | --- |
| 离线包 | 通过 | 执行 `node scripts/package-offline.mjs --commit cad3c4c50c48073311d04442e7f72a2940d30851`。成品与 ZIP 重新解压分别执行 `node verify-package.mjs .`，各校验 54 文件通过。离线包内未找到 APK、EXE、DLL、原生 Node 插件或测试密钥文件。依赖清单含 492 项、0 项完全缺少许可证据、3 项复核限制。复核限制见成品 `licenses/DEPENDENCIES.json`。 |
| 离线包实际入口 | 通过 | 用正式 Chrome 的干净测试 profile 加载原样成品。通过 Chrome DevTools `Extensions.triggerAction` 在 `http://127.0.0.1:5173/` 触发浏览器原生工具栏动作并打开侧栏。加载虚构事实，页面授权前为空，5 个获批字段填入并回读。手改姓名后撤销恢复其他字段，保留手改姓名。样表、侧栏观测到的外部请求为 0。未给成品增加 host 权限。证据 `offline-result.json`。 |
| 仓库离线包 Playwright 用例 | 未完成 | `node node_modules/@playwright/test/cli.js test --config playwright.offline.config.ts` 启动时缺少锁定的 Chromium 159。专用缓存下载长时间为 0 字节，已停止下载。上行正式 Chrome 原样成品试装另有通过记录。 |
| PB-005 构建和端侧入口 | 构建通过，真实生成未通过 | `pnpm build:extension:pb005` 通过。加载真实扩展、打开原生侧栏、保存虚构姓名和邮箱，在 `http://127.0.0.1:5174/certificate.html` 扫出 1 条规则建议。表单为空。模型状态为 `downloadable`，App Check 返回 HTTP 403，应用提示端侧不可用，模型云生成请求为 0。Gemini Nano 4 身份和 `ON_DEVICE` 待实测。证据 `pb005-result.json`。 |
| PB-007 构建和公开查询 | 构建通过，真实生成未通过 | 设置 `WXT_FIREBASE_AI_BACKEND=agent-platform` 后执行 `pnpm build:extension:pb007`。不在目录中的选项禁止发送。实际预览英语目录项 **General student enrollment status**，点击发送一次。App Check HTTP 403，产生 0 条生成请求，观测的请求未包含虚构私人标记。实际请求正文与预览一致性、`IN_CLOUD`、Search 和配额待核验。证据 `pb007-result.json`。 |
| Android 模拟器和 Hub | 未执行产品验收 | `adb devices -l` 和 `adb shell getprop ro.build.version.sdk` 确认 `PaperBridge_API_35`、`PaperBridge_PB042` 均为 API 35。当前 PB-033 候选仅打包 Chrome，因此本轮演示采用 Chrome 路线。 |
| 评委环境、人员和发布 | 未执行 | 干净 profile 的自动化操作者为本轮执行者。独立队友试装、评委下载入口、Firebase 测试项目评审期可用性、公开源码和 YouTube、Devpost 回执仍待完成。 |

## 成品与证据

以下候选文件和证据均位于本检出忽略目录 `tmp/pb034-media/`。包内无配置的离线模式与测试用 AI 构建分别记录。

| 文件 | SHA-256 或用途 |
| --- | --- |
| `PaperBridge-offline-cad3c4c.zip` | `89967f2387c55e50306efac064d5420883970f0417f0f6414fde8dbd73c09f2f` |
| 成品 `SHA256SUMS.json` | `0a30b1be9a0a7883d76dbfa543c6b9306a558c82569cfaf92ab325b61a599e4a` |
| `fixtures/certificate.html` | `ee0d11dde5a09da998b61d64ecf42a8c483275973fd09d7e67e9c9b55f471c13` |
| `offline-result.json`、`pb005-result.json`、`pb007-result.json` | 脱敏步骤和状态摘要。 |
| `PaperBridge-rehearsal.mp4` | `d3211ca05346a5f4c18be2d6a264148ba4c9859e490fead7b6bd70665dcbf88e` |
| `PaperBridge-rehearsal.en.srt` | `f0f534e01f63fe85d42c1837a88a9af4a49f835c8af5729239eab3b5976501fb` |

试录由 8 个实际浏览器画面剪成，使用屏幕英文字幕和同时间轴的 SRT，时长 **75.000 秒**，1920×1080，H.264／24 fps。FFmpeg 9.0.2 完整解码无错误，Chrome 以 4 倍速播放到结尾并复核关键画面和字幕。0:00–0:46 为离线流程，0:46–0:55 为 PB-005 本机入口受阻，0:55–1:15 为 PB-007 公开问题预览和真实 403。当前文件用于内部试录。正式视频需要补拍真实端侧和云端成功画面，再复核候选与评委入口。

[英文分镜](DEMO-SCRIPT.md) · [Devpost 英文初稿](DEVPOST-DRAFT.md) · [英文试装说明](JUDGE-TESTING.md)

## 同日复验

用户授权在已打开的 Chrome 中操作 Firebase Console。已为测试项目的 **PaperBridge Grounding Test** Web 应用登记 `PB-034 rehearsal` 调试令牌。登记状态由 Firebase 列表及两端实测 HTTP 200 核对。配置和令牌仅保存在本机忽略目录，录像和验收记录未收录令牌。 [Firebase 调试令牌官方说明](https://firebase.google.com/docs/app-check/web/debug-provider)

- **PB-007 公开查询通过。** 官方 Chrome `157.0.8103.79` 加载候选 `pb007-debug`，通过原生扩展动作打开入口。目录外选项仍禁用发送。选择 **General student enrollment status** 与 **English**，核对预览并点击一次发送。App Check 和 Agent Platform Gemini API 分别返回 HTTP 200，页面显示 `Cloud response received · IN_CLOUD`。发出的唯一生成请求使用 `global` 位置的 `gemini-3.5-flash-lite`，正文与预览逐字相同，观测到的请求无虚构私人标记。Search Grounding 在本轮保持关闭。证据 `pb007-result.json`、`cloud-01-preview.png` 和 `cloud-02-result.png`。
- **PB-005 端侧准备复验。** App Check 返回 HTTP 200，云模型生成请求为 0。首次登记后试跑中 `LanguageModel.availability()` 为 `downloadable`，在 85 秒观测期内侧栏仍显示正在准备模型。Chrome 组件清单报告 `v3Nano`，基础模型版本 `2025.06.30.1229`，组件版本 `2025.8.8.1141`。该安装清单不能作为 Gemini Nano 4 验收证据。 [Chrome 模型管理说明](https://developer.chrome.com/docs/ai/understand-built-in-model-management) · [赛事规则](https://firebasehybridaihackathon.devpost.com/rules)
- **默认模型重试。** 在 D 盘清理本轮重复复制的临时模型权重后，从约 23 GB 可用空间启动独立 Chrome 测试配置。正常入口观察到下载开始并到达 4%，测试脚本随后结束，未取得新的建议。仍为 0 条云模型生成请求。测试 App Check 成功与端侧推理成功分别记账。
- **Chrome v4 技术核对。** Chromium 提供实验选项，将内置 AI 模型版本选择设为 `v4`，实现称为 Gemma 4。自动审批拦截了在独立 Chrome 测试配置启用该选项的命令，理由是这会改变模型选择并触发模型下载。该次命令未运行。比赛所需 Gemini Nano 4 的实际运行和选项可复现性仍待确认。 [Chromium 标志源码](https://chromium.googlesource.com/chromium/src/+/HEAD/chrome/browser/about_flags.cc) · [赛事规则](https://firebasehybridaihackathon.devpost.com/rules)
- **审阅成片。** `tmp/pb034-media/PaperBridge-Chrome-demo.mp4` 为 94.000 秒，H.264／24 fps，1920×1080。0:00–0:46 展示离线授权、回读和保留手改，0:46–0:55 展示端侧模型下载状态，0:55–1:24 展示英文公开问题预览和真实 `IN_CLOUD` 结果。片尾标注 Nano 4 尚未验收。FFmpeg 全片解码无错误，Chrome 播放到结尾，关键画面与字幕复核通过。MP4 SHA-256 为 `5440688a996033649e0229ace4054ebb94e2bb279a6b326ab3230e05afd4dc54`，英文 SRT SHA-256 为 `600b618a4c550e484181639fd57c838d84c24bb57b0945c43621df98ae7a4d54`。

正式参赛版待取得 Chrome 端侧成功证据与模型身份，再替换审阅成片的下载片段。独立评委安装说明复现、评审期访问和负责人公开发布仍按 PB-034 里程碑核对。
