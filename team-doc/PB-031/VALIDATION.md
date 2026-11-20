# PB-001 至 PB-031 验收核对

2026-11-20。主线基线 `d9c7a0b`，本次试用包的离线扩展使用提交 `97122fa`。GitHub 的 31 张任务卡中，初始核对有 26 张关闭和 5 张开放。路线总览 [#1](https://github.com/cicikurt/paperbridge/issues/1) 另有 PB-032 及后续任务。

## 本轮验证

| 项目 | 命令或入口 | 结果 |
| --- | --- | --- |
| Web 构建 | `pnpm install --offline --frozen-lockfile`、`pnpm build`、`pnpm build:extension` | Windows 11、Node `24.21.0`、pnpm `11.25.0`、WXT `0.21.5`。安装和构建通过，保留已有 PDF 分块体积提示。 |
| 类型、Lint、依赖边界 | `pnpm typecheck`、`pnpm lint`、`pnpm check:deps` | 全部通过，依赖边界检查覆盖 139 个模块、316 个依赖。 |
| 单元和模拟 SDK | `node node_modules/vitest/vitest.mjs run --pool=threads --maxWorkers=2` | Vitest `5.1.0`，37 个文件、540 项通过。其中本地模型单测 16 项，覆盖规则已匹配字段不进入模型、空输入回退、格式、来源、取消和超时。 |
| 打包浏览器 | Playwright `1.65.1` 执行 `tests/e2e`，使用仓库的 60 秒用例时限及 D 盘已有 Chromium `153.0.8010.12` | 24 项通过。常规用例在独立测试副本中使用回环权限，正式权限用例使用原 manifest。Google Grounding 响应为合成数据。 |
| 试用包 | `node scripts/package-offline.mjs --offline-deps`、解压后 `node verify-package.mjs .`、`tests/release/offline-package.spec.ts` | 打包通过，解压校验 53 个文件通过。回环服务两页试用表均返回 200，虚构两页 PDF 可读。离线填表和撤销测试通过，外部请求为零。 |

修复 `Memory` 在取消或重新扫描后仍显示已失效临时资料的问题。修复前，打包浏览器测试重新扫描后仍看到 `Student`。修复后，两种任务结束方式均立即移除 `Student`。其他打包测试覆盖键盘快速录入、窄屏、来源显示、暂停和条件撤销、公开结果隔离及本地访问拒绝。

## PB-009 侧栏与任务入口

PB-024 的 Chrome `157.0.8103.78` 实测在新配置中点击工具栏授予当前演示表单临时访问，原生侧栏扫描到 6 个字段。PB-026 的 Chrome `157.0.8103.79` 实测重现了用户点击、侧栏打开与扫描。与 PB-026 合入版本比较，本轮构建的原生工具栏入口和 manifest 配置相同。本轮离线包另验证了无需 Hub 的填表和撤销，打包浏览器验证了键盘焦点和模型未配置提示。[PB-024 实测](../PB-024/VALIDATION-2026-11-18.md#正式-chrome-原生侧栏补测) · [PB-026 实测](../PB-026/VALIDATION-2026-11-19.md#原生工具栏和真实应用决定)

## PB-005、PB-012、PB-030 的 Chrome 端侧实测

Windows 11 24H2（26100）、Intel Core i5-12450H、Chrome `157.0.8103.79`、Firebase Web SDK `13.3.0`，D 盘 Chrome 独立配置的模型组件 `2025.8.8.1141`。用 `pnpm build:extension:pb005` 构建，在正式 Chrome 通过扩展动作打开原生侧栏。测试配置的调试令牌在对应 Firebase Web 应用登记后，`Check M1 App Check` 成功。Chrome 用正常模型启动配置运行，跳过了浏览器测试启动器中会禁用模型相关功能的默认开关。[M1 开发配置](../M1/FIREBASE-SETUP.md)

- 本机回环虚构表单中，规则扫描将空白的 `Full legal name` 列为缺项，保留另一栏已有的 `My existing name`。通过 `Resolve ambiguous fields with local AI` 后，侧栏显示 `Alex Example` 与 `Synthetic enrollment certificate · page 1`。代码仅在 Firebase 返回 `ON_DEVICE`、映射通过 ID 检查、后台复核页面后显示该建议。授权仍未勾选，两栏原值保留。
- 重新扫描，在 `Generating on-device suggestions` 状态点 `Stop waiting for local AI`。立即显示已停止等待，20.5 秒后无晚到建议、无填写授权、网页原值保留。网络观察仅覆盖测试扩展侧栏，使用有效 App Check 缓存时，推理与取消回合未发出 HTTPS 请求。该操作停止等待并丢弃结果，Chrome 仍可能继续底层计算。
- 修订前，八字段样表 `/coverage.html` 曾达到 20 秒推理期限，保留基本匹配及人工路径。当前实现排除规则已生成建议的字段，模型未给出额外可用建议时如实显示状态。新构建再次扫描八个字段，在期限内给出相同的姓名建议，维持未授权、未填写状态。真实 SDK 与打包 DOM、合成 Grounding、模拟 SDK 的覆盖分别记录。[策略回归](../M4/POLICY-REGRESSIONS.md)

## 仍需补验

| Issue | 当前证据和下一项验收 |
| --- | --- |
| [PB-006 #6](https://github.com/cicikurt/paperbridge/issues/6) | 已关闭。Android 15 API 35 AOSP 模拟器上已有基础操作和手动降级证据，当前测试设备未提供可用本地模型。真机和模拟器的本地模型验收延期。 |
| [PB-028 #29](https://github.com/cicikurt/paperbridge/issues/29) | 已回归合成答案、来源、Suggestions 隔离和失败提示。真实 Google Search Grounding 成功响应待具备额度的 Firebase 项目，项目申请期间暂缓。 |
| [PB-031 #32](https://github.com/cicikurt/paperbridge/issues/32) | [两人试用任务](USER-STUDY.md) 已准备。当前暂缓真人试用，待回收两份独立观察记录、处理发现的问题并复测。 |

## PB-028、PB-031 补充的浏览器验证

- PB-028 用合成 Firebase SDK 响应驱动实际 Public lookup 页面。验证了发送前的原文预览、结果时间、来源及 Suggestions。重新打开页面后结果清空，公开结果未写入记忆、任务、投影或同步队列，也未写入本地和会话存储。真实提供方的响应仍待补验。
- PB-031 在打包 Chromium 中复现了键盘激活 `Add information` 后焦点丢失。修复后，用 `Enter` 从任务进入记忆或从记忆返回任务时，目标标题获得可见焦点，`Tab` 继续到该页操作。顶部导航按钮激活后保留自身焦点。真人试用待开展。

## 既有 PB-001 验收记录

GitHub #2 已关闭。原 Windows 本机构建、最新主线 Ubuntu CI 和第二台 Windows 上的预构建扩展均有记录。早期 PB-001 文档单独记载了第二台实体机源码构建的观察范围。[GitHub #2](https://github.com/cicikurt/paperbridge/issues/2) · [PB-001 原始记录](../PB-001/MILESTONE.md) · [Ubuntu CI](https://github.com/cicikurt/paperbridge/actions/runs/44643439168)
