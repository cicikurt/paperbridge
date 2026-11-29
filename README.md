# PaperBridge

PaperBridge 用有来源的本机记忆辅助填写网页和 PDF。Chrome 负责网页任务，Android 支持在设备上导入资料和填写 PDF 副本。Memory Hub 可选，只同步逐条批准的结构化记忆。

| 组件 | 当前可用 | 开发版可用 | 计划中或待验 |
| --- | --- | --- | --- |
| Chrome 扩展 | 本机记忆、手动导入 PNG/JPEG 或文本 PDF、网页扫描与填写回读、多页准备度、合成规则对照、支持的 PDF 副本 | `pnpm build:extension:pb005` 配置 Firebase 后，通过支持设备的 Chrome 端侧模型提取本人资料。`pnpm build:extension:pb007` 使用独立的 App Check 调试配置和受控公开问题目录。 | 常规包的生产 App Check、第三方表单只读覆盖和评委环境仍待验证。 [PB-035 构建与实测](team-doc/PB-035/VALIDATION-2026-11-21.md) |
| Android | 普通 APK 有本机记忆、图片审核。Android 15 及以上支持文本 PDF 导入与受支持的单行 AcroForm 副本 | `-PqwenDocuments` 在 API 35 x86_64 模拟器上用本机 Qwen3-0.6B INT4 提取本人图片及文本 PDF。Firebase 路径需要单独配置和支持设备。 | Android Firebase 端侧模型与目标真机按构建和型号继续验收。 [Android 构建与配置](apps/android/README.md) · [Qwen 断网实测](team-doc/PB-034/VALIDATION-2026-11-23-ANDROID-QWEN.md) · [PDF 实测](team-doc/PB-038/VALIDATION-2026-11-20.md) |
| iPad Web App | 在 Library 手填字段，或导入文件、核对原文并保存到本机。 | 导入时可选用浏览器端模型补找字段。 | iPad 真机模型验收待完成。 [iPad 快速开始（English）](experiments/ipad-intake/README.md) |
| Memory Hub | PostgreSQL、HTTPS 配对、按条授权同步、撤销设备和删除。原件留在导入设备。 | PB-042 使用独立的保护候选。Chrome 运行 `pnpm build:extension:pb042`，Android 使用 `-Ppb042`，Hub 按部署说明配置独立加密密钥。 | 真实资料内测放行及双端完整业务联调继续跟踪。 [Hub 部署](services/memory-hub/README.md) · [PB-042 虚构资料验证](team-doc/PB-042/VALIDATION-2026-11-21.md) |

[PB-043 里程碑](team-doc/PB-043/MILESTONE.md)记录本次候选的实测与待测项目。历史产品设计见 Word V1.0。

## 试用 iPad Web App

从代码启动独立预览后，用同一 Wi‑Fi 上的 iPad Safari 打开电脑提供的 HTTPS 地址。进入 **Library**，点 **New record** 可直接手填，也可点 **Import a document** 从文件开始。 [构建、连接和首次使用步骤](experiments/ipad-intake/README.md)

## 本地运行

安装 Node.js 24 LTS 和 pnpm `11.25.0`。如果还没有这个版本的 pnpm，可以运行 `npm install --global pnpm@11.25.0`。从仓库根目录执行：

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm dev:demo
```

- **Chrome 侧栏**：在 Chrome 114 或更新版本打开 `chrome://extensions`，开启开发者模式，点「加载已解压的扩展程序」，选择 `apps/extension/.output/chrome-mv3`。从工具栏的扩展菜单找到 PaperBridge，可先固定到工具栏，再点击图标。点 **Check this page** 开始检查当前页。
- **Demo**：访问终端打印的回环地址，默认是 `http://127.0.0.1:5173/`。页面显示 **Practice filling a form**，构建产物是 `apps/demo-forms/dist/index.html`。

开发时可单独执行 `pnpm dev:extension`、`pnpm build:extension` 或 `pnpm build:demo`。Web 安装和构建无需 Android SDK、JDK、Docker 或 Firebase 凭证。Firebase 客户端配置示例见 [扩展示例](apps/extension/.env.example)。私密内容固定 ONLY_ON_DEVICE；模型不可用时提示，不回退云。

## 运行单页闭环

1. 打开本地 demo，从 Chrome 工具栏点击 PaperBridge（或 Ctrl+Shift+Y），授予当前标签页的临时访问权。
2. 在 **Saved info** → **Manage saved info** → **Practice data**，加载虚构资料。只在本地测试表格使用。
3. 回到 **Fill**，点 **Check this page**。核对五项建议，在 **Needs your attention** 中查看缺失的 Current status。
4. 用 **View source** 查看来源，勾选网站披露授权，点 **Fill this page**。
5. 手工修改姓名，再点 Undo last fill：保留手工姓名，恢复其他未改字段。

在 Demo 的两页样表中，手动点击网页上的下一步，再用 **Check the next page** 重扫。侧栏汇总已检查页的「已填／待补／待查」，新页面仍需单独授权。遇到待查的学生身份，可在任务内比较本机事实与合成规则。公开目录入口先显示将要发送的原文，只有已配置的调试构建可手动发送。

在 Chrome 的 **Saved info** 中通过 **Add information** → **Add from a file** 导入资料。自动提取成功会保存有原文定位的无冲突资料。导入后回 **Fill** 重新检查表单。在 Android 的 **Add information**中选照片或 PDF，导入完成后可点击本次资料查看来源，再点**Fill a PDF**。

表单覆盖与 [PB-036 第三方公开表单只读验证](https://github.com/cicikurt/paperbridge/issues/35)单独跟踪。固定虚构样表首轮为 3/3 正确／尝试、3/5 正确／有资料目标，补充别名后的同样表复测为 4/4、4/5。第三方公开表单验证待执行。 [覆盖测量](team-doc/M4/FORM-COVERAGE.md) · [别名复测](team-doc/M4/FIELD-ADAPTATION.md)

新增事实可选仅本次任务；先扫描再添加，重扫后使用。临时事实不会写入 IndexedDB，重开侧栏、worker 重启或取消后消失。浏览器保留本地普通记忆；删除使旧建议失效。编辑网页不会自动写回长期记忆。

## 测试

从仓库根目录运行与 Web CI 相同的检查：

```sh
gitleaks git --redact=100 --log-opts=HEAD .
pnpm install --frozen-lockfile
pnpm contracts:generate
git diff --exit-code HEAD -- packages/contracts/schemas.json packages/contracts/src/validators.js packages/contracts/src/validators.d.ts
pnpm typecheck
pnpm test
pnpm build
pnpm lint
pnpm check:deps
```

密钥扫描使用 Gitleaks 8.30.1 和完整 Git 历史。类型检查先生成 WXT 配置，测试和依赖检查会用到它。

另行执行浏览器自动化和生产依赖审计：

```sh
pnpm exec playwright install chromium
pnpm test:e2e
pnpm audit --prod
```

端到端测试运行真实打包扩展。自动化测试副本仅额外允许本机 demo origin，生产包仍只有 activeTab、scripting、sidePanel；另有生产包未获授权拒绝访问的测试。真实工具栏授权、实际侧栏与 Firebase 设备模型仍需人工/设备验收，不能把这些自动化结果当成全部完成。详见 [M1 验证记录](team-doc/M1/VALIDATION.md)。

- [Android 入口](apps/android/README.md)：用 JDK 17 和 Gradle Wrapper 检查独立工程。
- [Memory Hub](services/memory-hub/README.md)：可选的本地 PostgreSQL、迁移和内部健康检查。
- [PB-001 里程碑](team-doc/PB-001/MILESTONE.md)：实际验收结果和待复核项。

## 项目导航

项目原创代码采用 [Apache-2.0](LICENSE)（按 PLAN.md 的既定选型）；第三方库和 OCR 资产保留各自许可证及 notices，不因本项目许可证改变。

- [离线演示包安装](docs/OFFLINE-QUICKSTART.md)：无需额外下载生成式模型的扩展、静态样表与合成规则安装步骤及验证边界。
- [离线填写 PDF](team-doc/M4/FILLABLE-PDF.md)：无需模型，手动或从已确认资料选择字段，审核后导出新副本及支持范围。

- [开发计划](PLAN.md)：技术栈、最小范围、排期与接口。
- [任务认领表](ISSUES.md)：42 项任务，依赖与独立卡片。
- [技术依据](docs/SOURCES.md)：比赛和官方文档。
- [验证状态](docs/VALIDATION.md)：哪些检查已做、哪些仍需实机。
- [PB-034 比赛演示与验收](team-doc/PB-034/VALIDATION-2026-11-22.md)记录真实推理和 Devpost 对 Chrome Nano v3、Gemma 4 配置的答复。
- [Google Docs 团队简版](https://docs.google.com/document/d/12-hbxsz3Do45xaO_vjnoVCRyFhv_AlzwlzDgaVe8Jdc/edit?tab=t.1ejx3cb0v1qh)：开发计划与待认领任务。

认领方式：选 PB 编号，在卡片中填写 Owner 和 Reviewer，再开始实现。可以一人认领多项，但不按预设人数分组。PB 编号是规划编号，不是 GitHub Issue 编号。

比赛交付及评委环境的独立验收状态见 [PB-034](team-doc/PB-034/MILESTONE.md)。
