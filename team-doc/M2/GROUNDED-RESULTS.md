# #29 公开查询结果展示

## 计划

- Parser agent：校验不可信 grounding metadata，按 UTF-8 字节位置对应正文引用，区分无结果/未验证/拒绝显示/有来源；补有限错误映射。
- UI agent：正文与汇总来源、Search Suggestions 原样展示、同宽尺寸验证，安全测量失败时不显示整段 grounded answer。
- Reviewer agent：恶意 HTML、脚本、链接和异常元数据回归，真实 Chromium iframe 隔离验证。
- 主 agent：整合、测试、供应商要求记录和 issue 更新。

## 供应商要求与本项目选择

核对日期：2026-11-16；Firebase AI Logic / Gemini Developer API。

[Firebase Grounding 文档](https://firebase.google.com/docs/ai-logic/grounding-google-search)要求展示关联 Search Suggestions，并在正文及汇总处展示来源。实现保留返回的建议 HTML/CSS；不支持的内容拒绝显示，不自行改造成另一套建议。正文引用位置按 [Segment 文档](https://firebase.google.com/docs/reference/js/ai.segment)中的 UTF-8 字节偏移验证，不能用 JavaScript 字符索引直接替代。

[Gemini 附加条款](https://aistudio.google.com/docs/terms#grounding-with-google-search)限制自动收集、建库及具体链接跟踪；存储存在限定例外，不是普遍缓存许可。本项目选择仅页面内存展示，不写 IndexedDB、Wiki 或规则库，不跟踪具体来源点击。供应商侧对 Grounding 输入和输出存在 30 天保留，前端不存储不等于端到端零保留；项目控制台日志设置还需单独核查。

安全展示使用严格白名单和禁止网络/脚本的 CSP。尺寸测量 iframe 只允许同源读取尺寸，禁脚本和用户交互，测完移除；最终展示 iframe 无 same-origin、无脚本权限。不能验证尺寸或 HTML 安全时隐藏整个 grounded answer。

## 验证与剩余

`pnpm test` 212/212、`pnpm typecheck`、`pnpm lint`、`pnpm check:deps`、`pnpm build` 通过；完整打包 Chromium E2E 11/11 通过。

实际 Chromium 合成展示测试覆盖 600/240 像素宽度、超过旧 9rem 高度的完整建议、正文与汇总引用、过高/横向溢出/高度媒体查询/缺建议拒绝、缩小视窗重测，以及 error 后迟到 load 不恢复答案。隔离测试使用临时扩展副本：两类 iframe 脚本均不能运行，最终 iframe 不能访问父文档、localStorage 或扩展 runtime；测试注入的四次外部 CSS/图片请求被 CSP 拒绝且无响应。临时测试入口不进入生产构建。

合成元数据用于验证代码边界；#7 的真实 Grounding 请求曾返回 429，真实返回样式、来源和链接验收仍待可用额度。本轮不改变计费、配额或生产认证设置，不因此关闭 #29。

尺寸收敛和动画拒绝只覆盖受测静态布局，不是任意 HTML/CSS 的完整可见性保证。例如交互伪类可改变布局；真实 provider 返回还需检查窄屏、深色模式和交互后的展示。此限制不改变 iframe 禁脚本及最终不透明来源的存储隔离。
