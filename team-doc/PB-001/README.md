# PB-001 Monorepo 初始化与开发环境

执行顺序和可勾选验收见 [PB-001 Milestone](MILESTONE.md)。

PB-001 的产出是一个可交给下一位开发者的仓库骨架。干净环境安装依赖后，能加载 Chrome MV3 扩展、打开侧栏和本地 demo。Android 有独立 Gradle 入口，Hub 有明确的配置与启动说明入口。Firebase 实测、Android APK 和 Hub 连通性分别由后续任务验收。 [Issue #2](https://github.com/cicikurt/paperbridge/issues/2) · [开发计划](../../PLAN.md)

## 起始基线

- 远端 `main` 为 `8d3723475d1412eb3515395fdcf7066a500441ed`。49 个受版本控制的文件已同步至本机工作目录，逐一核对了 Git blob SHA。基线包含计划、任务卡和 PR 模板，应用骨架待实现。
- 开发起于 GitHub 文件快照。交付时从已核对的远端 `main` 基线新建独立 Git checkout，在其中复查构建和差异。
- 以 GitHub Issue #2 的验收条件为准。仓库里的原任务卡仍把 Android 构建列在较早的验收口径里，实际 APK 构建及目标设备验证已归 [PB-006 #6](https://github.com/cicikurt/paperbridge/issues/6)。 [原任务卡](../../issues/PB-001.md)
- 当前骨架的实现和验证进度见 [里程碑记录](MILESTONE.md#实测记录)。

## 预期目录和职责

~~~text
paperbridge/
├── package.json                 # private、packageManager、统一开发和构建命令
├── pnpm-workspace.yaml
├── pnpm-lock.yaml               # 挑选并实测首版依赖后提交
├── apps/
│   ├── extension/               # WXT + React + TypeScript
│   │   ├── wxt.config.ts
│   │   ├── tsconfig.json
│   │   ├── .env.example
│   │   └── entrypoints/
│   │       ├── background.ts
│   │       └── sidepanel/
│   │           ├── index.html
│   │           └── main.tsx
│   ├── demo-forms/              # Vite 静态 demo 壳
│   └── android/                 # 独立 settings.gradle.kts、Wrapper 和 README
├── packages/
│   ├── contracts/               # PB-002 接入共享合同及校验
│   ├── core/                    # 可复用逻辑入口
│   └── test-fixtures/           # PB-003 接入虚构资料与测试样表
├── services/
│   └── memory-hub/              # 目录、环境示例和后续任务说明
├── infra/                       # 服务启动与部署配置的落点
└── team-doc/
    └── PB-001/
        ├── README.md
        └── MILESTONE.md
~~~

已有的根 README、计划和任务卡继续作为导航。仅预留的目录用短 README 说明用途和接手任务。业务接口在 PB-002 定义，六字段表和样例数据在 PB-003 落地。 [PB-002 #3](https://github.com/cicikurt/paperbridge/issues/3) · [PB-003 #4](https://github.com/cicikurt/paperbridge/issues/4)

## 实施顺序

### 1. 建立 pnpm workspace

根包设为 `private`。建议从已可用的 Node.js 24 LTS 和 pnpm 11.25.0 试起，记录实际通过的版本，使用 `packageManager` 固定 pnpm。正式提交由同一工具链生成根锁文件。 [Node.js 发布](https://nodejs.org/en/about/previous-releases) · [pnpm 工作区](https://pnpm.io/workspaces)

~~~yaml
packages:
  - apps/extension
  - apps/demo-forms
  - packages/*
  - services/*
~~~

`apps/android` 自有 Gradle 入口。点名列出两个 Web 应用，使 Web 安装与构建可独立运行。根命令建议如下。

| 根命令 | 实际任务 |
| --- | --- |
| `pnpm dev:extension` | 扩展包执行 `wxt -b chrome --mv3`，由 WXT 启动开发流程。 |
| `pnpm build:extension` | 同一 workspace 包执行 `wxt build -b chrome --mv3`。 |
| `pnpm dev:demo` | `pnpm --filter @paperbridge/demo-forms dev`，启动绑定 `127.0.0.1` 的 Vite 开发服务器。 |
| `pnpm build:demo` | demo 包执行 `vite build`。 |
| `pnpm build` | 依次调用两个构建命令，任一失败即返回失败。 |

### 2. 跑通扩展侧栏与本地 demo

- 从 WXT 的 React TypeScript 模板取最小结构，使用 `@wxt-dev/module-react`。给扩展包设置可识别的 `version`，例如 `0.1.0`。将侧栏放入 `entrypoints/sidepanel/index.html`，由 React 挂载状态页。TypeScript 配置继承 WXT 生成的 `.wxt/tsconfig.json`。需要单独生成时，在扩展包运行 `wxt prepare`。 [WXT 入口](https://wxt.dev/guide/essentials/entrypoints#side-panel) · [WXT TypeScript 配置](https://wxt.dev/guide/essentials/config/typescript)
- 在基础 manifest 配置 `sidePanel` 和工具栏 `action`。后台入口调用 `browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`，提供可复现的打开入口。安装时从 `chrome://extensions` 加载生成的 `apps/extension/.output/chrome-mv3`。骨架保持无页面注入和站点访问权限。 [Chrome Side Panel API](https://developer.chrome.com/docs/extensions/reference/api/sidePanel) · [WXT 构建](https://wxt.dev/api/cli/wxt-build)
- 侧栏先显示项目名与「Firebase 尚未配置」状态。清洁环境即可启动。待 PB-005 和 PB-007 接入模型及公开查询，再各自验证实际的配置、请求和失败行为。 [PB-005 #5](https://github.com/cicikurt/paperbridge/issues/5) · [PB-007 #7](https://github.com/cicikurt/paperbridge/issues/7)
- demo 先用一个可访问的静态页面验证 Vite 启动和构建。开发者访问终端打印的本地 URL，生产输出为 `apps/demo-forms/dist/index.html`。 [Vite 入门](https://vite.dev/guide/)

### 3. 建立 Android 与 Hub 的接手入口

| 模块 | PB-001 交付 | 后续验证 |
| --- | --- | --- |
| Android | 提交独立的 `settings.gradle.kts`、最小根构建文件、`gradlew`、`gradlew.bat` 与 `gradle/wrapper/` 文件。用 `gradlew projects` 确认独立入口，README 记录 JDK 及 Wrapper 版本。 | PB-006 为目标手机确定兼容的 AGP、Kotlin、Gradle、SDK 组合并验收 APK 和模型。 [Gradle Wrapper](https://docs.gradle.org/current/userguide/gradle_wrapper.html) · [Gradle 兼容性](https://docs.gradle.org/current/userguide/compatibility.html) |
| Hub | 提供目录、占位环境示例和配置说明，为 Fastify／PostgreSQL／Compose 留出入口。 | PB-008 验证局域网与 TLS。服务、数据库及运行时在后续 Hub 任务落地。 [PB-008 #8](https://github.com/cicikurt/paperbridge/issues/8) · [PB-021 #13](https://github.com/cicikurt/paperbridge/issues/13) |

### 4. 检查配置和产物

- 环境示例只包含安全占位值。WXT 的 `WXT_` 或 `VITE_` 变量可供扩展运行时代码读取，只用于可以出现在客户端包里的配置。服务账号、私钥、调试 Token、数据库密码和真实文件留在本地，并复核最终暂存清单。 [WXT 环境变量](https://wxt.dev/guide/essentials/config/environment-variables)
- 现有 `.gitignore` 覆盖 `.env`、`.env.*`、`node_modules/`、`.wxt/`、`.output/`、`dist/`、`.gradle/`、`local.properties`、`tmp/` 和 `secrets/`，并允许提交 `.env.example`。加入真实 Android 构建目录或 Hub 数据目录前，补查各自产物的忽略规则。 [现有忽略规则](../../.gitignore)
- README 记录需要安装的工具、命令、成功时看到的内容与已知限制。第一次合入以范围小、可构建、可复现为准，CI 接入随后由 PB-004 完成。 [PB-004 #9](https://github.com/cicikurt/paperbridge/issues/9)

## 本机 D 盘约定

以下为这台 Windows 电脑的 PaperBridge 本地配置。其他开发者可选择自己的工作路径。仓库、`node_modules`、WXT 输出、Vite 输出都位于 D 盘的项目目录。项目专用缓存和临时文件可放在已忽略的 `tmp/cache` 下。

~~~powershell
$paperbridgeRoot = 'D:\projects\paperbridge'
$paperbridgeCache = Join-Path $paperbridgeRoot 'tmp\cache'
$paperbridgeTemp = Join-Path $paperbridgeCache 'temp'
New-Item -ItemType Directory -Path $paperbridgeTemp -Force | Out-Null
$env:TEMP = $paperbridgeTemp
$env:TMP = $paperbridgeTemp
$env:npm_config_cache = Join-Path $paperbridgeCache 'npm'
$env:GRADLE_USER_HOME = Join-Path $paperbridgeCache 'gradle'

Set-Location -LiteralPath $paperbridgeRoot
pnpm install --frozen-lockfile --store-dir (Join-Path $paperbridgeCache 'pnpm-store') --cache-dir (Join-Path $paperbridgeCache 'pnpm-metadata')
~~~

上述环境变量只在当前终端及其子进程生效。在正式 Git checkout 中执行时，将 `$paperbridgeRoot` 改为该 checkout 在 D 盘的实际路径。PB-006 开始时，可在 Android Studio 为本项目选择 D 盘 SDK 和模拟器存储。PB-008 启动 Hub 前，先核对 Docker Desktop 实际的镜像与卷落盘位置。Docker 的存储设置影响其他项目，变更属于本机运维。 [Docker Desktop 存储设置](https://docs.docker.com/desktop/settings-and-maintenance/settings/)

## 验收流程

在有仓库访问权限的第二个干净 checkout 中执行。下面命令对应 PB-001 完成后应提供的入口。

~~~powershell
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm build
pnpm dev:demo
~~~

- [ ] **构建和运行**。根锁文件冻结安装通过，扩展和 demo 两次构建均成功。Chrome 加载 MV3 产物后点击工具栏图标，出现侧栏状态页。浏览器可打开 demo，Vite 输出也存在。
- [ ] **缺配置降级**。全新 checkout 无本地 `.env` 时，侧栏仍可打开并提示未配置。demo 独立运行，构建无需 Android SDK、Docker、Firebase 凭证。
- [ ] **独立 Gradle 入口**。从仓库根目录在 Windows 运行 `apps\android\gradlew.bat -p apps/android projects`，或在 macOS／Linux 运行 `./apps/android/gradlew -p apps/android projects`。记录 Wrapper 与 JDK 版本。APK 与设备端验收链接到 PB-006。
- [ ] **提交检查**。检查 `git status --short --untracked-files=all`、`git diff --cached --name-only` 和 `git diff --cached --check`。确认锁文件、示例配置和 Wrapper 纳入提交，待提交内容无真实资料、凭证或数据库卷。

记录实际命令、系统与工具版本、构建输出、Chrome 实际侧栏与 demo 的屏幕证据、失败和未覆盖项。PB-005、PB-006、PB-007、PB-008 的验收记录各放各的任务。

## 本次核查记录

2026-11-16 在本机 Windows 的 `tmp/pb001-probe/` 下做了最小试验。首轮生成锁文件，第二轮拷贝源码与锁文件到另一个空目录，复用同一个 D 盘 pnpm store。

| 核查 | 结果 |
| --- | --- |
| 工具链 | Node.js `24.21.0`、pnpm `11.25.0`、WXT `0.21.5`、WXT React 模块 `1.2.2`、Vite `8.3.8`、React `19.3.1` 和 TypeScript `5.9.3`。这些版本适合从验证过的骨架开始。 |
| 冻结安装 | 空目录执行 `pnpm install --offline --frozen-lockfile` 并指定 D 盘 store 和 metadata cache。复用了 136 个包，锁文件 SHA-256 一致。 |
| 扩展和 demo | `pnpm run build` 成功。扩展产物包含 Manifest V3、`sidepanel.html` 和后台入口，权限仅为 `sidePanel`，无站点权限或注入脚本。demo 生成 `dist/index.html`。 |
| 需要纳入正式验收 | Chrome 中点击工具栏实际打开侧栏、访问 demo、另一台机器复现，以及 Android Gradle 入口。Firebase、手机 APK、Hub TLS 按对应任务验收。 |

试验中的 WXT 提示扩展版本缺失并采用 `0.0.0`；正式扩展包已设置 `0.1.0`。试验和缓存均放在 D 盘的已忽略目录中。
