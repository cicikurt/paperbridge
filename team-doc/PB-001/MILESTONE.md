# PB-001 Milestone 与 Coding Agent 待办

本清单用于执行 [Issue #2](https://github.com/cicikurt/paperbridge/issues/2)。完成标准是另一台干净环境能按 README 冻结安装、构建并实际打开 Chrome 扩展侧栏和 demo。Android 提供独立 Gradle 入口与构建说明，Hub 提供可接手的目录与配置说明。实现细节与已验证的工具版本见 [技术方案](README.md)。

当前工作区的骨架已实现。独立 Git checkout 通过 Web 构建、Android 入口与暂存差异检查，本机 Chrome 通过侧栏点击验收。第二台机器复现与远端 Issue 正文核对仍待完成。

## 执行约定

- 动手前读取当前 Issue、技术方案和实际目录，核对已有脚本、锁文件、用户改动和可用工具。目录仍是文件快照时，可以在现有授权范围内做本地工作，Git 专属检查留到有权限的 checkout。
- 先跑通真实入口，再扩大验证。沿用仓库结构和已有脚本，一个缺配置状态与清晰的错误提示足够支撑本任务。遇到阻塞先复现并查当前代码或官方资料，只有范围、兼容性或团队决策仍不明确时再询问。
- 改动限于 PB-001 所需的文件。共享合同、六字段样表、CI、Firebase 调用、Android APK 和 Hub 连通性分别由 [PB-002](https://github.com/cicikurt/paperbridge/issues/3)、[PB-003](https://github.com/cicikurt/paperbridge/issues/4)、[PB-004](https://github.com/cicikurt/paperbridge/issues/9)、[PB-005](https://github.com/cicikurt/paperbridge/issues/5)／[PB-007](https://github.com/cicikurt/paperbridge/issues/7)、[PB-006](https://github.com/cicikurt/paperbridge/issues/6) 和 [PB-008](https://github.com/cicikurt/paperbridge/issues/8) 接手。技术方案中的隔离试验可用于选版本，以下勾选依据是正式骨架上的实测。
- 本机优先把 checkout、下载缓存、临时文件、浏览器测试配置与构建产物放在 D 盘。沿用技术方案中基于 `tmp/cache` 的本地配置。共享脚本使用相对路径。

## 1. 核对基线并建立工作区

- [x] **本地基线**。记录工作目录、快照版本、Node 和 pnpm 版本，核对本地技术方案与任务卡。
- [ ] **远端 Issue**。核对 GitHub Issue #2 的当前验收要求。
- [x] **工作区**。使用根 `private` package、精确的 `packageManager` 和 `pnpm-workspace.yaml`。为扩展与 demo 约定包名，以它们的实际脚本为根命令入口。预留目录提供职责说明。

**通过条件**：pnpm 从根目录识别扩展与 demo 两个 Web 包，Gradle 工程保持独立。包名和目录与后续脚本将引用的名称一致。

## 2. 跑通 Chrome 扩展侧栏

- [x] **实现最小入口**。创建 WXT／React／TypeScript 侧栏、开启工具栏入口和最小权限，设置扩展版本。提供可提交的环境配置示例。
- [x] **检查实际产物**。运行 `pnpm build:extension`，检查输出的 `manifest.json`、侧栏 HTML、后台脚本与路径。manifest 为 MV3，权限只有 `sidePanel`，骨架不访问网站或注入脚本。
- [x] **打开侧栏**。从 `chrome://extensions` 加载构建目录，点击工具栏图标。在无本地 `.env` 时，确认侧栏能打开且可见「Firebase 尚未配置」。

**通过条件**：构建成功，真实侧栏入口和缺配置状态均可复现。产物存在和隔离探针通过属于构建证据。

## 3. 跑通 demo 和根构建

- [x] **实现静态 demo**。添加 Vite 静态页面与开发、构建脚本，开发服务器绑定回环地址。请求终端打印的 URL，确认返回预期页面。
- [x] **串联构建**。提供通过实测的根 `pnpm-lock.yaml`，用 `pnpm build` 构建扩展和 demo。验证 Vite 产出 `dist/index.html`，并检查子构建失败时根命令返回失败。

**通过条件**：根命令可启动两条实际构建路径，仅依靠 Web 工具链即可运行。

## 4. 留出 Android 与 Hub 接手入口

- [x] **Android**。在 `apps/android` 提供独立 Gradle 设置、Wrapper 和 JDK 说明。执行 `gradlew.bat projects`，记录 Wrapper 和 JDK 版本。
- [x] **Hub**。在 `services/memory-hub` 和 `infra` 记录职责与接手任务，提供只有占位值的环境示例。说明与实际目录对应。
- [x] **复查独立性**。仅用 Web 源码、Node 和 pnpm 完成干净副本的安装与构建，无需 Android 工程、Docker 配置或 Firebase 凭证。

**通过条件**：Android 入口可单独执行。Hub 的目录和说明可交给后续任务。这一节可与 Web 骨架并行。

## 5. 干净环境验收与交接

- [ ] **复现实际路径**。在另一台干净环境按根 README 执行 `pnpm install --frozen-lockfile` → `pnpm build` → 加载 Chrome 扩展并点击侧栏 → 启动并访问 demo。记录系统、Node、pnpm、Chrome 和实际输出。
- [x] **复核构建约定**。从根脚本核对 workspace 包名、包脚本、产物路径、manifest 到构建入口，确认无凭证构建产物的侧栏实际显示缺配置提示。
- [x] **复核改动范围**。在独立 Git checkout 检查暂存差异和文件清单，确认包含锁文件、配置示例和 Wrapper。真实资料、凭证、缓存、构建产物及数据库卷留在本机。
- [x] **记录证据**。记录命令、版本、结果、产物和未覆盖项。

若缺少真实 checkout 或另一台环境，继续完成可执行的构建和本机验证，把对应验收项保留为待办。

## 实测记录

2026-11-16，Windows 11（26100），工作目录 `D:\projects\paperbridge`。原目录为文件快照。另建独立 Git checkout，通过远端核对 `main` 基线为 `8d3723475d1412eb3515395fdcf7066a500441ed`。

| 命令或操作 | 实际结果 |
| --- | --- |
| `node --version`、`pnpm --version`、`pnpm list -r --depth -1` | Node `24.21.0`、pnpm `11.25.0`。识别根包和 `@paperbridge/extension`、`@paperbridge/demo-forms`。 |
| 干净副本执行 `pnpm install --frozen-lockfile` | 无 `node_modules`、本地 `.env` 和已生成目录，使用新建 D 盘 store 和缓存，从 npm 下载 136 个包。锁文件未变（SHA-256 `63e0c34bdc8431702c7937493deb8c4d241d52d4f5b47c773dfb32b20eeaee09`）。 |
| 干净副本执行 `pnpm build` 和 `pnpm --filter @paperbridge/extension exec tsc --noEmit` | 两项构建与类型检查通过。扩展产物位于 `apps/extension/.output/chrome-mv3`，版本 `0.1.0`、MV3、仅 `sidePanel`，后台和侧栏路径均存在；编译产物包含「Firebase 尚未配置」。demo 生成 `apps/demo-forms/dist/index.html`。 |
| 在 `chrome://extensions` 加载 `apps/extension/.output/chrome-mv3`，点击工具栏中的 PaperBridge 图标 | Windows 11 的独立测试配置使用 Chrome `157.0.8103.78`。扩展列表显示 PaperBridge `0.1.0` 已启用。扩展目录无本地 `.env`，点击后打开右侧面板，实际显示「PaperBridge」和「Firebase 尚未配置」。本次验收对话中有侧栏截图。 |
| 干净副本临时移开 demo 的 `index.html`，执行 `pnpm build`，随后恢复入口 | 扩展构建通过、demo 报入口缺失，根命令返回 1。恢复后 `pnpm build:demo` 成功。 |
| 干净副本执行 `pnpm dev:demo`，访问终端打印的地址 | Vite `8.3.8` 绑定 `127.0.0.1:5174`（默认端口已占用）。HTTP 200，页面标题及提示文字正确。 |
| `apps\android\gradlew.bat --no-daemon -p apps/android projects`、`apps\android\gradlew.bat --version` | Gradle `8.10.2`、Temurin JDK `17.0.14+7`，清除 Android SDK 环境变量后仍显示 `Root project 'paperbridge-android'` 和 `BUILD SUCCESSFUL`。Wrapper JAR 的 SHA-256 与官方值一致。试用二进制包时下载很慢；最终配置使用官方 `-all` 发行包，实测复用 D 盘缓存，空缓存下载尚未验证。 |
| 在独立 Git checkout 复跑冻结安装、`pnpm build`、TypeScript 检查与 `gradlew.bat projects` | 复用 D 盘缓存，所有命令通过，锁文件未变。 |
| 检查文档链接、示例配置，执行 `git diff --cached --check` 并复核暂存清单 | 本地链接有效，两个环境示例均为占位配置。暂存检查通过，锁文件与 Wrapper 已纳入，`gradlew` 标为可执行；清单未包含本地凭证、真实资料、构建产物或缓存。 |

待验收：

- **第二台机器**：本轮是同一台 Windows 的干净副本。请在另一台有权限的环境按根 README 重做冻结安装、构建、侧栏点击和 demo 访问。
- **远端 Issue**。GitHub Issue 接口返回 404，[Issue #2](https://github.com/cicikurt/paperbridge/issues/2) 正文待核对。
