# #36 离线交付验证

2026-11-17 美东。先 pull 到 `42e10ce`，已纳入队友 PR #68 的 Hub Docker/TLS 补验及 PR #69 的 revisioned sync API。GitHub #17/#21 已关闭；#23 仍由 power246 负责，本批未修改同步实现。

## 实际产物

- 源提交：`4efebb61f75c0ce1f30a8f1f1e448244ab3af7c4`。
- 环境：Windows、Node v24.11.1、pnpm 11.25.0；已安装的 Playwright Chromium，无浏览器或生成式模型下载。
- 命令：`pnpm package:offline`，从 `git archive` 隔离目录安装锁定依赖、构建生产扩展及静态样表。首次普通依赖安装有下载；最终构建复用 491 个依赖、下载 0。未关闭供应链检查。
- 输出目录：`tmp/releases/4efebb61f75c0ce1f30a8f1f1e448244ab3af7c4/`。包含 52 个被校验文件及 `SHA256SUMS.json`。目录为内部验收包，不是最终比赛发布。
- 本地压缩副本：`tmp/releases/paperbridge-offline-4efebb6.zip`，4,886,081 字节；SHA256 `1c061f1290caa747b781e9fcf22f21ff391013e5fc73946fca758ebca28b2b95`。压缩后另行解压，包内验证再次通过。ZIP 不承诺逐字节可复现。

## 运行证据

- 全项目 343 项单元测试通过，其中新增打包/服务器 24 项；typecheck、lint、依赖边界通过。
- 使用 `PB_PACKAGE_DIR=<产物目录> pnpm test:offline-package` 实测交付目录自己的服务器及扩展：新 profile 加载 → 合成资料 → 五字段建议 → 显式授权填写 → 回读 → 撤销 → PDF 入口。1 项浏览器流程通过，无外部 HTTP 请求和页面异常，390px 截图已检查。
- 自动化副本额外允许 localhost，用于替代工具栏 activeTab 手势；分发的 manifest 未修改，权限仅 sidePanel / activeTab / scripting，没有 host permissions。实际工具栏授权仍待独立人员安装验收。
- 构建进程外注入两个合成 WXT/VITE 环境变量 canary；52 文件中均未找到。源快照不取本机 `.env`，空 user/global npm 配置，pnpm 查询也在隔离目录运行。
- 检查修改/新增/缺少文件、缺必需文件后重建清单、秘密文件名、调试权限、路径穿越、symlink/junction、服务器非回环 Host、写请求及编码路径。SHA256 用于完整性，不证明发布者身份。

首次构建暴露原仓库缺根 `LICENSE`，因此失败而没有发布正式目录。按 `PLAN.md` 的 Apache-2.0 选型补入标准许可证和第三方边界声明；重建后通过。

## 尚未满足的完整验收

- 另一位人员使用新 profile 按包内 README 独立安装，真实工具栏授予权限和复核 PDF 导出。
- Firebase/App Check、实际本地模型、云端 Grounding 和评审期可用性仍走各自验收；队友申请付费套餐的截图不等于这些验证已通过。
- 隔离包的许可清单记录 491 个安装包（包含构建工具超集），63 个包没有根目录许可证文件，包含 Firebase/WXT 相关包。完整文本已收集到 `licenses/DEPENDENCY-LICENSES.txt`，缺项在 `DEPENDENCIES.json`；需继续检查上游/嵌套 notices，不能宣称完成许可审计或据此作为最终公开分发包。
- 未打包 APK/Hub 部署；跨设备最终交付另验。

#36 保持开放。本批完成可执行的离线交付工具、内部验收包和自动化证据，不用这些结果代替完整 M4 验收。
