# PB-004 Milestone 与 Coding Agent 待办

按 [Issue #9](https://github.com/cicikurt/paperbridge/issues/9) 和 [技术方案](README.md) 执行。PB-001、PB-002、PB-003 已交付，复用当前 Web 工作区的构建、合同生成和测试入口。Android 基础检查随 D 路线接入。

每一步在真实入口通过后勾选。先走通干净 checkout 的正常链路，再逐项验证失败路径。改动集中在 workflow、检查配置、根脚本及其锁文件。遇到现有代码导致检查失败，先复现并定位具体规则，再作最小修复。

## 1. 核对基线

- [x] **读取当前工作树**。查看最新 `main`、Issue、根 `package.json`、合同生成器、Vitest 配置及 PR 模板。执行 `git status --short`，保留已有改动。用干净 checkout 复跑冻结安装 → 合同生成和差异检查 → Typecheck → Vitest → 构建。本机临时 checkout、缓存和产物优先放 D 盘。

**通过条件**为记录基线 SHA、Node／pnpm 版本、真实脚本和结果。技术方案已记录 `2f6e71b` 上的本机通过结果，接手时以实际 checkout 为准。

## 2. 打通 Web CI 和合同检查

- [x] **接入一个 Web job**。在 `.github/workflows/ci.yml` 监听指向 `main` 的 PR 和 `main` 的 push。固定 Actions 版本，使用只读仓库权限、完整 Git 历史和非持久化 checkout 凭证。Node 24 与根 `packageManager` 一致，独立运行 `pnpm install --frozen-lockfile`。
- [x] **接入合同生成**。运行 `pnpm contracts:generate`，再运行 `git diff --exit-code HEAD -- packages/contracts/schemas.json packages/contracts/src/validators.js packages/contracts/src/validators.d.ts`。沿用当前 Ajv 生成入口及已提交产物。
- [x] **按顺序接现有命令**。运行 `pnpm typecheck → pnpm test → pnpm build`。Typecheck 内的 `wxt prepare` 先生成 `.wxt/tsconfig.json`。在干净 checkout 核对测试实际执行，扩展 manifest 和 demo `dist/index.html` 都存在。

**通过条件**为干净环境中已存在的合同、类型、测试和构建步骤均成功。每项有独立的步骤日志。

## 3. 补齐 Lint、模块边界和密钥扫描

- [x] **接 Lint**。新增 `pnpm lint`，覆盖技术方案列出的源码与测试。排除构建、缓存与生成代码。运行真实脚本，核对当前源码通过并且失败会使步骤退出非零。
- [x] **接模块边界**。新增 `pnpm check:deps`，按技术方案的来源和目标设错误级规则。检查解析结果包含现有的 `core → contracts` 和 `extension → test-fixtures`，且允许根测试导入被测代码。检查启用的 TypeScript 配置能解析类型导入和项目实际使用的包名。
- [x] **接密钥扫描**。固定并校验 Gitleaks CLI，在完整历史上运行 `gitleaks git --redact=100 --log-opts=HEAD .`。核对基线扫描结果，并确认命中信息经脱敏处理。
- [x] **核对 PR 模板**。检查实际 GitHub PR 表单是否载入现有模板。在验证栏分别填写 CI／虚构样例、浏览器自动化、实机结果与未覆盖项。只有需要澄清填写方式时补改模板。

**通过条件**为新增检查从 workflow 的实际入口运行，重复使用同一份配置，干净代码能通过。

## 4. 逐项验证三个失败反例

各用独立的本地临时 checkout 或分支，每次只注入一种变化，运行与 CI 相同的入口。记录退出码及失败位置，验收分支只保留正式改动。

- [x] **错误 Schema**。修改 `packages/contracts/generate.mjs` 内一处实际类型声明为非法值。`pnpm contracts:generate` 应退出非零并指向对应 Schema。
- [x] **历史里的虚构密钥样例**。用扫描器认可的虚构 canary 做一次临时提交，下一提交删除。确认文件内容已不在当前树中，再运行完整历史扫描。应报告命中的历史提交、规则和路径。保留脱敏证据，临时提交留在本地。
- [x] **禁止的模块依赖**。在 `packages/core` 临时导入 `apps/extension` 中一个可解析的真实模块。`pnpm check:deps` 应报告该来源、目标和规则并退出非零。移除注入后重跑，应恢复通过。

## 5. 复查与交接

- [x] **核对正常 workflow 运行结果**。在干净的实现 PR checkout 检查整条链路。记录 Actions run URL、提交 SHA、runner、工具版本、命令及结果。GitHub run 尚未执行时，保留该项待办，并附本地证据。
- [x] **核对变更和证据**。查看 `git diff`、`git diff --check`，确认包含必要锁文件与配置，临时反例、密钥、缓存和构建产物留在本机。分别记录 CI、浏览器自动化和实机证据。Firebase `ON_DEVICE`、App Check、Android 与 Hub 的设备验收继续由各自任务记录。

| 验收记录 | 实际结果与证据 |
| --- | --- |
| 干净 checkout 的 Web CI | Windows x64；基线 `2f6e71b` 及实现 `1c6de0f`，Node 24.21.0 / pnpm 11.25.0。实现 checkout 的历史扫描、冻结安装、合同生成及差异检查、类型检查、39 项 Vitest、扩展和 demo 构建、Lint、依赖检查均通过。[GitHub Actions](https://github.com/cicikurt/paperbridge/actions/runs/43818497237) 全部成功：PR #47 head `8837976deaed0c54060a7a89b92c8250bdc873c5`；GitHub 托管 ubuntu-24.04（镜像 20261111.370），Node 24.22.2、pnpm 11.25.0、Gitleaks 8.30.1。 |
| 错误 Schema 返回非零 | 临时 checkout 把实际字符串类型改为非法值，`pnpm contracts:generate` 退出 1，Ajv 指向 `properties/facts/items/properties/value/type`。 |
| 历史 canary 返回非零 | Gitleaks 8.30.1（校验官方 Windows 发布包的 SHA-256），同 CI 参数：正常历史退出 0；移除样例后仍以 1 退出，命中本地临时提交 `af496da` 的 `pb004-test-canary.txt`，规则 `github-pat`，报告中的 `Match` 和 `Secret` 均为 `REDACTED`。 |
| 禁止依赖返回非零 | `pnpm check:deps` 报告 `shared-no-products: packages/core/src/pb004-probe.ts → apps/extension/lib/dom.ts`，退出 1；删除探针后退出 0。JSON 依赖图核实了 core、fixtures、extension 的工作区包导入、类型导入和根测试导入。 |
| GitHub PR 模板和证据分栏 | 保留现有模板入口，明确 CI／虚构样例、浏览器自动化、实机／设备端模型及未覆盖项。从 GitHub 的实际新建 PR 表单核对，选中 `main ← codex/pb-004-web-ci` 时描述框自动带出原模板的「改动」「验证」段落。[PR #47](https://github.com/cicikurt/paperbridge/pull/47) 按新版字段填写了证据。 |

- Lint 反例：临时 TypeScript 文件使用显式 `any`，`pnpm lint` 以 `@typescript-eslint/no-explicit-any` 退出 1；删除探针后退出 0。
- 合同差异反例：在临时 checkout 将合法 Schema 的字符串长度上限从 2000 改为 2001，`pnpm contracts:generate` 成功，生成产物差异检查退出 1。
- 浏览器自动化：PR 复审时重新构建并运行 6 项 Playwright 用例，全部通过，包括生产扩展未获授权时拒绝页面访问。默认端口已占用，临时测试配置使用本地端口 5187 和已有的 Chromium 153.0.8010.12。
- 实机：Chrome 工具栏授权、Firebase `ON_DEVICE`、App Check、Android 和 Hub 由各自任务验收。
