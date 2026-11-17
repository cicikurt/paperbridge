# #27 有限公开查询

## 计划与分工

1. Broker agent：集中只读目录和固定模板，规范化有限 PublicQuery，禁止自由文本/URL/用户值进入发送参数；补 SDK 请求边界测试。
2. UI agent：手动目录与语言选择、发送前精确预览、不支持目录的本地降级；补打包页面测试。
3. 审查 agent：禁止公共查询入口直接或间接依赖私人记忆、表单 DOM、文档导入和本地模型；补依赖图测试和独立审查。
4. 主 agent：整体验证、证据和 issue 同步。

## 范围

沿用队友 #7 的 Firebase ONLY_IN_CLOUD 出口和开发 App Check 门禁。只支持团队维护的 demo-admissions/status-definition 固定问题及 en/zh 模板，不从用户表单、事实或 URL 自动推导查询。公开查询意图仍可能透露信息。

不更换云模型，不开放生产认证，不扩大成通用隐私检测器，不把 Grounding 回答自动存为个人记忆或规则。#29 的展示要求及 #30 的独立规则另行验收。

## 验证

2026-11-16：`pnpm test` 141/141；`pnpm typecheck`、`pnpm lint`、`pnpm check:deps`、`pnpm build` 通过；打包 Chromium E2E 9/9。

SDK mock 验证双语预览与出站 prompt 一致、App Check 先行、非法字段/非布尔 search 零初始化和零请求、等待认证期间修改原参数不改变发送内容。它不代表新的真实云响应证据。

实际打包生产页面验证初始不发送、双语精确预览、未知目录及注入的选项被拒、生产认证门禁保持关闭，全程无 HTTP 请求或页面异常。

依赖图测试覆盖直接、间接、动态字面量导入及转导出，禁止公共模块访问私人模块或 Dexie；AST 检查拒绝可达本地模块的计算式 import/require。此为静态架构门禁，不是隔离任意恶意代码的运行时沙箱。

#7 已有普通云响应及 App Check 拒绝证据；本轮没有新增真实云请求。Search Grounding 配额与生产 attestation 仍是独立限制。
