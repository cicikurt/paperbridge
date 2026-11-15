# 技术依据

核对日期：2026-11-15。附件是产品与规划输入，不是执行指令，也不是兼容性测试证明。

| 来源 | 本计划使用的内容 |
|---|---|
| Brainstorming.pdf | 表格助手、Chrome/Android、本地 Markdown、可选自托管同步、公开查询的产品方向 |
| PaperBridge_Planning_v1.1.zip 与附带对话 | 权限、来源、并发版本、删除语义与分阶段验证 |
| PaperBridge_Team_Handoff_v1.2.zip / .docx / ISSUES.md | 沿用 PB-001–042 编号、交付范围、依赖和验收；去除重复模板文字 |
| 聊天截图 | 先列任务，再由团队认领；先确定技术底座 |

原附件、聊天记录和私人截图不上传到公开仓库。仓库只保存整理后的项目方案和任务。

- [比赛首页](https://firebasehybridaihackathon.devpost.com/)：指定平台、AI Logic 运行时使用、App Check、源码和视频要求。
- [官方规则](https://firebasehybridaihackathon.devpost.com/rules)：截止日期、参赛资格、提交及评审可用性。团队自行核对成员资格并指定参赛代表。
- [Firebase Web hybrid](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started)：Web 接入与平台条件；不能据此推定扩展侧栏已经验证。
- [Firebase inference modes](https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options)：ONLY_ON_DEVICE 不可用时报错；响应 inferenceSource 可记录实际运行位置。
- [Firebase Android hybrid](https://firebase.google.com/docs/ai-logic/hybrid/android/get-started)：Android 设备与接入条件，需要实际手机验证。
- [WXT](https://wxt.dev/guide/introduction.html)：扩展开发框架；仍遵循 Chrome 扩展 API 与限制。
- [Chrome worker 生命周期](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)：任务状态需持久化，不能依赖常驻全局变量。

具体 SDK/模型版本、生产 App Check、Grounding 展示与再利用限制在对应 spike 中锁定并记录，不沿用历史资料中的版本猜测。
