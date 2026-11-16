# PB-004 CI 与依赖边界技术方案

PB-004 为 Web 工作区添加 GitHub Actions 检查。一次干净 checkout 应能完成冻结安装、构建、Lint、合同与纯规则测试、密钥扫描和模块依赖检查。现有 PR 模板用于记录验证证据。Android 基础检查随 D 路线接入。 [Issue #9](https://github.com/cicikurt/paperbridge/issues/9) · [实施与验收清单](MILESTONE.md)

## 代码基线

调查以 [`main` 的 `2f6e71b`](https://github.com/cicikurt/paperbridge/commit/2f6e71b6fda8a6975f74c3b1164037ed4b851119) 为准，三个前置 Issue 均已关闭。PB-001 提供根工作区与构建脚本，PB-002 和 PB-003 已交付实际合同、规则、样例和 demo。 [PR #44](https://github.com/cicikurt/paperbridge/pull/44) · [PR #45](https://github.com/cicikurt/paperbridge/pull/45)

| 现有入口 | CI 中的用途 |
| --- | --- |
| 根 `package.json`、`pnpm-lock.yaml` | Node 24，pnpm 读取 `packageManager`（基线为 `11.25.0`），显式冻结安装。 |
| `packages/contracts/generate.mjs` | 实际 Schema 定义和 Ajv standalone 生成入口，写出三份受版本控制的产物。 |
| `tests/core.test.ts`、`tests/fixtures.test.ts` | 现有合同校验和纯规则用例，复用 `packages/test-fixtures` 的虚构资料。根 `pnpm test` 还覆盖 DOM 和存储。 |
| 根 `pnpm typecheck`、`pnpm build` | 类型检查先执行 `wxt prepare`。构建输出 Chrome MV3 扩展及 Vite demo。 |
| `.github/pull_request_template.md` | 保留现有模板。基线尚无 Actions workflow、Lint 和模块依赖检查入口。 |

## CI 执行顺序

Web job 使用 GitHub 托管的 `ubuntu-24.04`，覆盖指向 `main` 的 `pull_request` 及 `main` 的 `push`。工作流权限为 `contents: read`，checkout 使用完整历史，关闭持久化凭证。所用 Actions 固定到核验过的提交 SHA。`actions/setup-node` 设置 Node 24，`pnpm/action-setup` 从根 `packageManager` 读取 pnpm 版本。两者均关闭缓存，依赖在单独的步骤中按锁文件安装。 [GitHub Actions 事件](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request) · [actions/checkout](https://github.com/actions/checkout) · [actions/setup-node](https://github.com/actions/setup-node) · [pnpm/action-setup](https://github.com/pnpm/action-setup)

| 顺序 | 步骤 | 通过条件 |
| --- | --- | --- |
| 1 | Checkout，运行密钥扫描 | 扫描当前 Git 历史，日志脱敏，命中时退出非零。 |
| 2 | 设置工具链，运行 `pnpm install --frozen-lockfile` | 版本匹配根配置，依赖按锁文件安装。 |
| 3 | 运行 `pnpm contracts:generate`，检查生成差异 | Schema 编译成功，三份提交产物与重新生成结果一致。 |
| 4 | 运行 `pnpm typecheck` | WXT 生成 `.wxt/tsconfig.json`，TypeScript 检查通过。 |
| 5 | 运行 `pnpm test` | 现有 Vitest 套件全部通过。 |
| 6 | 运行 `pnpm build` | 生成 `apps/extension/.output/chrome-mv3/manifest.json` 和 `apps/demo-forms/dist/index.html`。 |
| 7 | 运行新增的 `pnpm lint`、`pnpm check:deps` | 两个步骤各自报告错误位置。依赖检查可读取已生成的 WXT 配置。 |

**Typecheck 必须在 Vitest 之前。** 干净 checkout 的 `apps/extension/tsconfig.json` 继承 `.wxt/tsconfig.json`。现有 DOM 和存储测试会导入扩展源码，由 `pnpm typecheck` 先生成所需配置即可。各项检查按失败退出，README 中的本地命令与 CI 顺序保持一致。

### 合同生成和测试

复用现有生成器和现有 Vitest 套件。生成后检查 `git diff --exit-code HEAD -- packages/contracts/schemas.json packages/contracts/src/validators.js packages/contracts/src/validators.d.ts`。Schema 写错时应看到生成命令失败。仅生成产物过期时应看到差异检查失败。扩展继续消费预编译校验器。 [Ajv standalone](https://ajv.js.org/standalone.html)

### Lint 与依赖边界

Lint 采用 ESLint flat config 与 TypeScript 推荐规则，覆盖实际 JS、MJS、TS、TSX 及测试。排除 `node_modules/`、`.output/`、`.wxt/`、`dist/`、`tmp/` 和生成的 `packages/contracts/src/validators.js`、`packages/contracts/src/validators.d.ts`。 [ESLint flat config](https://eslint.org/docs/latest/use/configure/configuration-files) · [typescript-eslint](https://typescript-eslint.io/getting-started/)

模块边界由 dependency-cruiser 按解析后的路径检查，覆盖相对导入、实际 workspace 包名和 TypeScript 类型导入。工具读取扩展的 tsconfig，报告被禁止的规则、来源和目标。 [dependency-cruiser CLI](https://github.com/sverweij/dependency-cruiser/blob/main/doc/cli.md)

| 来源 | 首版阻断 | 保留的现有用法 |
| --- | --- | --- |
| `packages/contracts`、`packages/core` | 指向 `apps/`、`services/`、`infra/` 的依赖 | `core → contracts` |
| `packages/test-fixtures` | 指向应用和服务实现的依赖 | `test-fixtures → contracts`（含类型导入） |
| `apps/demo-forms` | 扩展运行时代码、Android 和 Hub 实现 | 可使用共享合同及虚构样例 |
| `apps/extension` | Android、Hub 服务端实现 | `extension → core/contracts/test-fixtures`，现有侧栏通过 fixtures 加载演示资料 |

根 `tests/` 可以导入被测的扩展和共享包。公开查证与私人记忆之间的业务边界随对应适配器落地后核对实际调用。

### 密钥扫描和 PR 模板

用经校验的固定版本 Gitleaks CLI 执行 `gitleaks git --redact=100 --log-opts=HEAD .`。完整 checkout 可覆盖本次提交可达的历史，包括加入后又删除的内容。反例只用扫描器测试认可的虚构 canary，在 D 盘独立临时 checkout 复现。日志保留规则、路径及提交等脱敏证据。 [Gitleaks CLI](https://github.com/gitleaks/gitleaks#commands)

在 GitHub 的实际 PR 表单核对现有模板。验证栏分别填写 CI／虚构样例与实机结果，记录未覆盖项。普通 Web CI 使用虚构数据与占位配置。现有 `pnpm test:e2e` 属于浏览器自动化，可单独记录。真实工具栏授权、Firebase `ON_DEVICE`、App Check、Android 和 Hub 按各自任务验收。 [Chrome M1 验证记录](https://github.com/cicikurt/paperbridge/blob/2f6e71b6fda8a6975f74c3b1164037ed4b851119/team-doc/M1/VALIDATION.md)

## 实施验收

先在干净 checkout 通过正常链路，再在本地临时 checkout 每次引入一个反例。使用与 workflow 相同的入口，记录非零退出和命中位置。具体步骤见 [Milestone](MILESTONE.md)。

| 反例 | 预期结果 |
| --- | --- |
| 修改 `packages/contracts/generate.mjs` 中的一处实际 Schema 类型为非法值 | `pnpm contracts:generate` 失败。 |
| 在一个临时提交加入虚构 canary，下一提交删除 | Git 工作树无 canary，Gitleaks 仍命中历史提交。 |
| 在 `packages/core` 中临时导入实际扩展源码 | `pnpm check:deps` 失败并报告共享层到扩展的边。 |

## 本地基线实测

Windows x64、Node `24.21.0`、pnpm `11.25.0`。在 D 盘独立 Git checkout 拉取 `2f6e71b`，用 D 盘 store 执行冻结安装。合同生成后三份产物与提交一致。直接运行 Vitest 暴露缺少 WXT 配置的问题。调整为 `pnpm typecheck → pnpm test → pnpm build` 后，类型检查、39 项测试和扩展／demo 构建均通过。本轮证据来自当前 main 的已有入口。新增 workflow、Lint、依赖检查、密钥扫描和三个反例由实施阶段验收。
