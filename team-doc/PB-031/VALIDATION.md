# PB-001 至 PB-031 验收核对

2026-11-20。主线基线 `d9c7a0b`，回归及试用包使用提交 `6e52e24`。GitHub 的 31 张任务卡中，初始核对有 26 张关闭和 5 张开放。路线总览 [#1](https://github.com/cicikurt/paperbridge/issues/1) 另有 PB-032 及后续任务。

## 本轮验证

| 项目 | 命令或入口 | 结果 |
| --- | --- | --- |
| Web 构建 | `pnpm install --offline --frozen-lockfile`、`pnpm build`、`pnpm build:extension` | Windows 11、Node `24.21.0`、pnpm `11.25.0`、WXT `0.21.5`。安装和构建通过，保留已有 PDF 分块体积提示。 |
| 类型、Lint、依赖边界 | `pnpm typecheck`、`pnpm lint`、`pnpm check:deps` | 全部通过，依赖边界检查覆盖 139 个模块、316 个依赖。 |
| 单元和模拟 SDK | `node node_modules/vitest/vitest.mjs run --pool=threads --maxWorkers=2` | Vitest `5.1.0`，37 个文件、538 项通过。 |
| 打包浏览器 | Playwright `1.65.1` 执行 `tests/e2e`，指定 D 盘已有 Chromium `153.0.8010.12` | 23 项通过。常规用例在独立测试副本中使用回环权限，正式权限用例使用原 manifest。Google Grounding 响应为合成数据。 |
| 试用包 | `node scripts/package-offline.mjs --offline-deps`、解压后 `node verify-package.mjs .`、`tests/release/offline-package.spec.ts` | 打包通过，解压校验 53 个文件通过。回环服务两页试用表均返回 200，虚构两页 PDF 可读。离线填表和撤销测试通过，外部请求为零。 |

修复 `Memory` 在取消或重新扫描后仍显示已失效临时资料的问题。修复前，打包浏览器测试重新扫描后仍看到 `Student`。修复后，两种任务结束方式均立即移除 `Student`。其他打包测试覆盖键盘快速录入、窄屏、来源显示、暂停和条件撤销、公开结果隔离及本地访问拒绝。

## PB-009 侧栏与任务入口

PB-024 的 Chrome `157.0.8103.78` 实测在新配置中点击工具栏授予当前演示表单临时访问，原生侧栏扫描到 6 个字段。PB-026 的 Chrome `157.0.8103.79` 实测重现了用户点击、侧栏打开与扫描。与 PB-026 合入版本比较，本轮构建的原生工具栏入口和 manifest 配置相同。本轮离线包另验证了无需 Hub 的填表和撤销，打包浏览器验证了键盘焦点和模型未配置提示。[PB-024 实测](../PB-024/VALIDATION-2026-11-18.md#正式-chrome-原生侧栏补测) · [PB-026 实测](../PB-026/VALIDATION-2026-11-19.md#原生工具栏和真实应用决定)

## 仍需补验

| Issue | 当前证据和下一项验收 |
| --- | --- |
| [PB-001 #2](https://github.com/cicikurt/paperbridge/issues/2) | 已关闭。原 Windows 本机构建、最新主线 [Ubuntu CI](https://github.com/cicikurt/paperbridge/actions/runs/44643439168) 和第二台 Windows 上的预构建扩展均有记录。待在另一台实体机完成一次干净源码检出、构建和 Chrome 打开侧栏与 demo。 |
| [PB-005 #5](https://github.com/cicikurt/paperbridge/issues/5) | 已关闭。D 盘独立配置的 Chrome `157.0.8103.79` 可运行原生 `LanguageModel` 并返回测试答案。本轮用户打开调试扩展原生侧栏，`Check M1 App Check` 显示 `App Check unavailable`。需登记该配置的调试令牌并确认认证成功，再经 Firebase Web SDK `13.3.0` 验证 `ON_DEVICE`。 |
| [PB-006 #6](https://github.com/cicikurt/paperbridge/issues/6) | 已关闭。Android 15 API 35 AOSP 模拟器上已有基础操作和手动降级证据，当前测试设备未提供可用本地模型。真机和模拟器的本地模型验收延期。 |
| [PB-012 #18](https://github.com/cicikurt/paperbridge/issues/18) | 已覆盖候选来源检查、格式拒绝和手动路径。App Check 通过后，待运行真实设备模型并审阅返回的匹配。 |
| [PB-028 #29](https://github.com/cicikurt/paperbridge/issues/29) | 已回归合成答案、来源、Suggestions 隔离和失败提示。真实 Google Search Grounding 成功响应待具备额度的 Firebase 项目，项目申请期间暂缓。 |
| [PB-030 #31](https://github.com/cicikurt/paperbridge/issues/31) | 实际 Chromium DOM 与已构建扩展回归通过，模型响应及迟到竞态使用独立单元和模拟 SDK 覆盖。待在真实模型生成中停止，确认稍后无建议写入且手动表单值保留。 |
| [PB-031 #32](https://github.com/cicikurt/paperbridge/issues/32) | [两人试用任务](USER-STUDY.md) 已准备，待回收两份独立观察记录、处理发现的问题并复测。 |
