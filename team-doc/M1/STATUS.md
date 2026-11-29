# M1 执行状态

最新续作：已认领 #32，首用资料入口、继续任务优先级与 AI 不可用时的基础路径指引已改进；补设备 availability 检查，防 SDK 空初始化误报 ready。265 单测、14 打包浏览器测试通过；真实 Chrome 侧栏/推理仍待验收。C 盘约 6.8 GiB 的空间不足是新增环境线索。完整边界及操作见 [体验复核](USER-EXPERIENCE.md)。以下保留历史记录。

2026-11-16，PR #45 已合入 main，代码提交 da9330e。

已在队友 PB-004/006/007/008 合入版本上补充 M1 专用 `pb005-debug` App Check 配置入口；操作见 [本机配置](../../docs/JUDGE-TESTING.md#firebase-test-setup)。开发 token 认证不替代真实模型推理与正式认证验收，#5/#10/#18 仍保留开放。

| GitHub Issue | 状态 | 结果 |
|---|---|---|
| #3 | Closed | 严格合同与预编译校验器；Kotlin 映射仍归 #16 |
| #4 | Closed | 六字段、独立、React 受控样表与虚构反例 |
| #11 | Closed | 事务存储、迁移、重建、版本、删除 |
| #14 | Closed | 原生字段识别与动态重扫 |
| #15 | Closed | 记忆来源/搜索/编辑/删除、仅本次资料不落库 |
| #22 | Closed | 状态、授权、epoch、执行前校验 |
| #25 | Closed | 授权填写、受控输入回读、暂停、条件撤销 |
| #5 | Closed（远端状态） | 已配置 Firebase；最新 Chrome 截图为模型准备中，正文尚缺 ON_DEVICE 成功证据；不以关闭代替实测 |
| #10 | Open | 侧栏实现与扩展页面测试通过；生产侧栏实际授权流程待验收 |
| #18 | Open | 确定性匹配与严格模型输出检查已实现；真实本地模型匹配待验收 |

组件关闭不等于 M1 总体验收通过。完整命令、测试方法和局限见 [验证记录](VALIDATION.md)。续作已有独立 agent 代码审查，不等于人工 Reviewer 或真实 Chrome 验收签字。

再次刷新远端：队友的 #2/#9 已关闭，公共诊断及 CI 工作已保留合入。你此前认领的 #12/#17/#24 不混入 Chrome M1。

按后续继续执行授权，在 M1 实机控制阻塞期间推进依赖已满足的 M2：#19 文本 PDF 路径合入 PR #53，OCR 未完成；#28 多页继续合入 PR #54 并关闭；#27 有限公开查询合入 PR #55 并关闭；#29 展示与隔离合入 PR #56，真实 Grounding 429 尚未解除，保持开放；#30 独立本地演示规则已实现并通过单元及打包浏览器测试。各项证据见 `team-doc/M2/`。

## 2026-11-17 续作

执行前已 pull/fetch，基于 PR #57 后的 main（3d85d56），按以下分工推进：parser agent 负责 #19 PNG/JPEG 本地 OCR、资源与取消边界；UI agent 负责候选/来源预览、显式确认与保存范围；reviewer agent 独立审查安全和测试；主 agent 负责真实 Chrome/Firebase 检查、整合、回归与 push/issue 同步。

Chrome 侧栏现在可以通过原生界面读取，已观察到 `App Check token obtained`，但已加载的旧版本没有 `Prepare local model` 按钮。已提供重新加载最新 `chrome-mv3-pb005-debug` 的步骤，等待更新后继续真实 SDK 初始化/推理及工具栏授权验证。不能把旧包的认证成功或自动化合成测试当作 #5/#10/#18 完成。

Edge Firebase 控制台已确认 Spark 方案、普通查询成功与 Grounding 额度失败记录。当前模型的 Google Search 功能不支持免费方案；具体证据和后续动作见 [429 排查](../M2/GROUNDED-RESULTS.md#2026-11-17429-排查)。未升级计费、未修改认证设置；该公开搜索阻塞不阻止本地 OCR 实现。

## 远端进度复核（2026-11-17，基线 7d8c0fb）

已再次 `git pull --ff-only`，合入队友 PR #59–#62：Android 任务、图片导入、本机记忆与 Hub 数据库/运行基础；GitHub 对应 #12/#20/#16/#13 已关闭。队友已认领 #21 同步 API 和 #23 Chrome outbox，避免重复开发。

用户最新截图已出现 `Prepare local model`，状态为准备中，旧包阻塞已经解决；该截图仍不证明推理完成。GitHub #5 于 11 月 17 日被 rhit-huangw5 关闭，但正文/评论尚未补真实 ON_DEVICE 成功证据，保留该关闭状态，不把它作为已验证的事实。#10/#18 的真实 Chrome 任务闭环仍待验收。

复核 #19 自身验收标准：本地 PDF/图片解析与确认已独立通过，Firebase 推理不是此实现的调用路径。此前把它继续开放至 #5 验收是过度绑定；按自身交付证据关闭，M1 推理待验继续在 #10/#18 跟踪。

比赛规则明确接受 App Check debug token，正式 attestation 不作为参赛前置阻塞。Google Account Quota 申请渠道、截止时间与 Search 支持尚未明确的限制已补入 M2/GROUNDED-RESULTS.md。

本轮不声称全项目测试完成：Android 真机推理、双端同步端到端、真实搜索、最终权限/并发专项、无障碍和发布验收仍有独立待办；队友的模拟器/Compose 记录与本轮实际执行的检查分开记录。

在 7d8c0fb 上实际复跑：冻结依赖安装、257 单测、13 打包 Chromium E2E、typecheck、lint、check:deps、普通扩展/demo 构建、Hub 健康测试 1 项、生产依赖审计全部通过。新增第 257 项是队友的 Android 共享记忆样例与 Web 存储合同检查。本轮没有重新执行 Android instrumentation 或整套 Docker/PostgreSQL 故障验收，相关结果只引用队友记录。构建仍有 PDF 大 chunk 的体积提示。
