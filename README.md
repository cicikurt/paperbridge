# PaperBridge

个人记忆驱动的表格与文件助手。先做 Chrome 单页填写闭环，再接 Android 和可选的本地 Memory Hub。

当前可构建 Chrome 扩展，运行本地记忆、单页识别、预览授权、填写回读与条件撤销。默认无配置时使用确定性字段匹配。PB-034 的调试构建已取得 Chrome 端侧推理和 App Check 实测记录。Android 和 Hub 仍为骨架。

## 本地运行

安装 Node.js 24 LTS 和 pnpm `11.25.0`。如果还没有这个版本的 pnpm，可以运行 `npm install --global pnpm@11.25.0`。从仓库根目录执行：

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm dev:demo
```

- **Chrome 侧栏**：在 Chrome 114 或更新版本打开 `chrome://extensions`，开启开发者模式，点「加载已解压的扩展程序」，选择 `apps/extension/.output/chrome-mv3`。从工具栏的扩展菜单找到 PaperBridge，可先固定到工具栏，再点击图标。未设置本地环境变量时，侧栏显示「Firebase 尚未配置」。
- **Demo**：访问终端打印的回环地址，默认是 `http://127.0.0.1:5173/`。页面显示「PaperBridge Demo」，构建产物是 `apps/demo-forms/dist/index.html`。

开发时可单独执行 `pnpm dev:extension`、`pnpm build:extension` 或 `pnpm build:demo`。Web 安装和构建无需 Android SDK、JDK、Docker 或 Firebase 凭证。Firebase 客户端配置示例见 [扩展示例](apps/extension/.env.example)。私密内容固定 ONLY_ON_DEVICE；模型不可用时提示，不回退云。

## 运行单页闭环

1. 打开本地 demo，从 Chrome 工具栏点击 PaperBridge（或 Ctrl+Shift+Y），授予当前标签页的临时访问权。
2. 在 Memory 展开 Synthetic demonstration data，加载虚构事实。只在本地测试表格使用。
3. 回到 Task，点 Scan current page。应有五项建议、一项 Current status 缺失。
4. 查看每项值和来源，勾选网站披露授权，点 Fill approved fields。
5. 手工修改姓名，再点 Undo last fill：保留手工姓名，恢复其他未改字段。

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

比赛提交需要可运行源码、开源许可证、安装说明与英文演示；当前骨架尚不满足最终参赛交付条件。
