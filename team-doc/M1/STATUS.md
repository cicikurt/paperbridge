# M1 执行状态

2026-11-16，PR #45 已合入 main，代码提交 da9330e。

已在队友 PB-004/006/007/008 合入版本上补充 M1 专用 `pb005-debug` App Check 配置入口；操作见 [本机配置](FIREBASE-SETUP.md)。开发 token 认证不替代真实模型推理与正式认证验收，#5/#10/#18 仍保留开放。

| GitHub Issue | 状态 | 结果 |
|---|---|---|
| #3 | Closed | 严格合同与预编译校验器；Kotlin 映射仍归 #16 |
| #4 | Closed | 六字段、独立、React 受控样表与虚构反例 |
| #11 | Closed | 事务存储、迁移、重建、版本、删除 |
| #14 | Closed | 原生字段识别与动态重扫 |
| #15 | Closed | 记忆来源/搜索/编辑/删除、仅本次资料不落库 |
| #22 | Closed | 状态、授权、epoch、执行前校验 |
| #25 | Closed | 授权填写、受控输入回读、暂停、条件撤销 |
| #5 | Open | 已配置 Firebase；用户 Edge 实机截图显示 App Check token obtained；Chrome ON_DEVICE 仍待验收 |
| #10 | Open | 侧栏实现与扩展页面测试通过；生产侧栏实际授权流程待验收 |
| #18 | Open | 确定性匹配与严格模型输出检查已实现；真实本地模型匹配待验收 |

组件关闭不等于 M1 总体验收通过。完整命令、测试方法和局限见 [验证记录](VALIDATION.md)。续作已有独立 agent 代码审查，不等于人工 Reviewer 或真实 Chrome 验收签字。

再次刷新远端：队友的 #2/#9 已关闭，公共诊断及 CI 工作已保留合入。你此前认领的 #12/#17/#24 不混入 Chrome M1。

按后续继续执行授权，在 M1 实机控制阻塞期间推进依赖已满足的 M2：#19 文本 PDF 路径合入 PR #53，OCR 未完成；#28 多页继续合入 PR #54 并关闭；#27 有限公开查询合入 PR #55 并关闭；#29 展示与隔离合入 PR #56，真实 Grounding 429 尚未解除，保持开放；#30 独立本地演示规则已实现并通过单元及打包浏览器测试。各项证据见 `team-doc/M2/`。

## 2026-11-17 续作

执行前已 pull/fetch，基于 PR #57 后的 main（3d85d56），按以下分工推进：parser agent 负责 #19 PNG/JPEG 本地 OCR、资源与取消边界；UI agent 负责候选/来源预览、显式确认与保存范围；reviewer agent 独立审查安全和测试；主 agent 负责真实 Chrome/Firebase 检查、整合、回归与 push/issue 同步。

Chrome 侧栏现在可以通过原生界面读取，已观察到 `App Check token obtained`，但已加载的旧版本没有 `Prepare local model` 按钮。已提供重新加载最新 `chrome-mv3-pb005-debug` 的步骤，等待更新后继续真实 SDK 初始化/推理及工具栏授权验证。不能把旧包的认证成功或自动化合成测试当作 #5/#10/#18 完成。

Edge Firebase 控制台已确认 Spark 方案、普通查询成功与 Grounding 额度失败记录。当前模型的 Google Search 功能不支持免费方案；具体证据和后续动作见 [429 排查](../M2/GROUNDED-RESULTS.md#2026-11-17：429-排查)。未升级计费、未修改认证设置；该公开搜索阻塞不阻止本地 OCR 实现。
