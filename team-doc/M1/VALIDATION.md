# Chrome M1 验证记录

2026-11-16。Windows；Node 24.11.1、pnpm 11.25.0、WXT 0.21.5、Firebase 13.3.0、Dexie 4.4.7、Chrome for Testing 159.0.8154.6。

## 已验证

初次合入：`pnpm typecheck`、`pnpm test`（33/33）、`pnpm build`、`pnpm test:e2e`（6/6）、`pnpm audit --prod` 均通过。端到端还包括真实 React 受控输入接受/拒绝回读、390px 窄窗口无横向溢出、无配置运行时无外部 HTTP 请求和无页面运行异常。

后续执行前校验修复：先运行新增回归，得到 6 失败 / 33 通过；修复后 `pnpm test` 为 39/39，`pnpm typecheck`、`pnpm build:extension`、`pnpm test:e2e`（6/6）通过。

- 严格共享合同：Memory、Source、Field、Task、SyncOperation、PublicQuery 与 Mapping。JSON Schema 和 Ajv standalone 代码提交到仓库；扩展不运行动态 Schema 编译。
- 单元与存储测试：主体、确认、来源、敏感度、冲突、日期、未知键、幻觉 ID、旧 epoch、变更字段；IndexedDB 事务回滚、重开、v1→v2 升级、投影重建、删除和待发送队列清理。
- 真实打包扩展：五个已知字段填写、一个缺项；首次授权前禁用填写；回读；用户改值保护；条件撤销；独立样表排除隐藏/密码/禁用字段；临时资料不落库且重开消失。
- 生产 manifest 无 host_permissions、无 storage.sync、无远程代码或任意 JS/selector 工具。未获浏览器 action 授权时扫描被拒绝。
- 依赖审查发现 Firebase 的未使用 Firestore 子依赖引入旧 gRPC，已通过 pnpm override 固定 1.14.7，生产依赖审计无已知漏洞。该 override 应在上游修复后移除并重测。

## 测试方法与局限

浏览器插件与桌面控制均因 kernel assets 路径不存在而无法启动。改用 Playwright Chromium、独立临时 profile 和打包 MV3 扩展。测试将侧栏页面作为扩展标签页打开；测试副本仅增添 localhost host permission，生产产物不改权限。不能把它当成真实工具栏点击/侧栏授权已验证。

初次合入时尚无 Firebase 项目和 App Check 配置；该配置阻塞现已解除，但仍没有实际 ON_DEVICE 响应。#5 保持开放，#10/#18 的对应真实接入证据待补。无配置路径与禁止云回退是代码/构建结果，不是设备成功推理证据。

## 架构复查及修复

- 下拉框 label 原先混入所有选项，已移除控件子树再提取标签。
- 永久记忆变更使已保存任务失效；任务恢复总是暂停并丢弃旧提案。
- 临时资料仅在 worker 内存中保留；任务持久化时去掉提案，防止间接落库。
- 每次写入由后台串行重新检查授权、页面身份、字段值/结构、事实和来源版本，再由隔离内容脚本复核 DOM。
- 晚到模型结果还需匹配完整扫描快照，网页/PDF 文字不能创造授权。
- 已知标签和原生 email/date 类型在规划和执行前重新约束事实类型，防止模型把邮箱映射到姓名等错误字段。
- 邮箱、日期范围、pattern、长度等约束在隔离的空白文档中预检，避免先把无效值暴露给网页再回滚；真实控件写入后的受控渲染回读仍保留。下拉/单选的重复选项值拒绝执行。
- 删除清掉旧待发送值；outbox 目前只有未发送本地操作，正式已发送操作和服务器 base revision 仍由 #21/#23 实现，不能直接宣称同步可用。

## 仍需验收

2026-11-16 实机续作：Chrome Person 1 中已打开并观察到六字段样表；工具栏快捷键后，控制接口仍只返回网页内容，原生窗口列表未提供 Chrome 侧栏，因此没有取得真实侧栏填写或模型成功证据。并行源码审核发现缺少 SDK `initializeDeviceModel()`，现新增用户触发的准备入口、下载进度、独立 5 分钟准备/20 秒推理期限、JSON 约束、取消后丢弃迟到结果和防重复推理。52 单元测试、6 浏览器回归、typecheck、lint、check:deps 通过；浏览器回归仍使用前述测试副本，不替代实机验收。依据：[Firebase SDK 初始化接口](https://firebase.google.com/docs/reference/js/ai.generativemodel#generativemodelinitializedevicemodel)。#5/#10/#18 保持开放。

最新进展：用户提供实际 Edge 扩展侧栏截图，显示 `App Check token obtained. Local model inference is not yet verified.`。本机已填写被 Git 忽略的 Firebase Web 配置，带配置的 pb005-debug 构建成功。此证据解除此前配置/debug token 阻塞，但不证明 Chrome 本地模型、正式 attestation 或页面授权闭环。#5/#10/#18 保持开放，#1 总览同步已关闭的七个组件任务。

2026-11-16 配置续作：已同步队友提交 bbcb821，增加 `pb005-debug` 专用构建、侧栏 App Check 检查按钮和 [本机配置步骤](../../docs/JUDGE-TESTING.md#firebase-test-setup)。`pnpm test` 46/46、`pnpm test:e2e` 6/6、typecheck、lint、check:deps、完整 build 与 pb005 构建通过。新增 SDK mock 测试覆盖 token 拒绝、超时、手动重试及生产环境不启用 debug mode；不作为真实 token/模型成功证据。正式 manifest 无 host_permissions，pb005 仅增加 App Check API 主机。当时未提供真实 Firebase 配置，且浏览器控制工具报 kernel assets 路径不存在；这些是历史状态，后续进展见上段。

真实侧栏中工具栏授权；目标电脑本地模型下载/断网/超限/结构输出；扩展 origin 的 App Check；服务 worker 被浏览器回收时的手工恢复检查。未实现 iframe、Shadow DOM、自定义组件、自动提交、Hub 同步或 Android 业务。

独立 Reviewer 尚未审查，不将本轮自查冒充队友审核。
