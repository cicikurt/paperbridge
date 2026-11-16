# PaperBridge

个人记忆驱动的表格与文件助手。先做 Chrome 单页填写闭环，再接 Android 和可选的本地 Memory Hub。

当前可构建 Chrome 扩展侧栏和本地 demo。Android 有独立的 Gradle 入口，可选的 Memory Hub 有接手说明。填表功能在后续任务实现。

## 本地运行

安装 Node.js 24 LTS 和 pnpm `11.25.0`。如果还没有这个版本的 pnpm，可以运行 `npm install --global pnpm@11.25.0`。从仓库根目录执行：

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm dev:demo
```

- **Chrome 侧栏**：在 Chrome 114 或更新版本打开 `chrome://extensions`，开启开发者模式，点「加载已解压的扩展程序」，选择 `apps/extension/.output/chrome-mv3`。从工具栏的扩展菜单找到 PaperBridge，可先固定到工具栏，再点击图标。未设置本地环境变量时，侧栏显示「Firebase 尚未配置」。
- **Demo**：访问终端打印的回环地址，默认是 `http://127.0.0.1:5173/`。页面显示「PaperBridge Demo」，构建产物是 `apps/demo-forms/dist/index.html`。

开发时可单独执行 `pnpm dev:extension`、`pnpm build:extension` 或 `pnpm build:demo`。Web 安装和构建无需 Android SDK、JDK、Docker 或 Firebase 凭证。Firebase 客户端配置示例见 [扩展示例](apps/extension/.env.example)，当前侧栏只展示配置状态。

- [Android 入口](apps/android/README.md)：用 JDK 17 和 Gradle Wrapper 检查独立工程。
- [Memory Hub 目录](services/memory-hub/README.md)：预留环境配置与部署说明。
- [PB-001 里程碑](team-doc/PB-001/MILESTONE.md)：实际验收结果和待复核项。

## 项目导航

- [开发计划](PLAN.md)：技术栈、最小范围、排期与接口。
- [任务认领表](ISSUES.md)：42 项任务，依赖与独立卡片。
- [技术依据](docs/SOURCES.md)：比赛和官方文档。
- [验证状态](docs/VALIDATION.md)：哪些检查已做、哪些仍需实机。
- [Google Docs 团队简版](https://docs.google.com/document/d/12-hbxsz3Do45xaO_vjnoVCRyFhv_AlzwlzDgaVe8Jdc/edit?tab=t.1ejx3cb0v1qh)：开发计划与待认领任务。

认领方式：选 PB 编号，在卡片中填写 Owner 和 Reviewer，再开始实现。可以一人认领多项，但不按预设人数分组。PB 编号是规划编号，不是 GitHub Issue 编号。

比赛提交需要可运行源码、开源许可证、安装说明与英文演示；当前骨架尚不满足最终参赛交付条件。
