# PB-024 调查依据

调查日期：2026-11-18。Git checkout：`D:/projects/paperbridge/tmp/pb024-main-42e10ce`，分支 `docs/pb-024-investigation`。远程实际默认分支是 `main`，不是 Master；已拉取到 `42e10ceebbbbad2c4b93c57b321080f1537dd9fe`。

## 前提 PR 与源码核对

| 前提 | PR／基线 | 当前代码核对结论 |
| --- | --- | --- |
| PB-010 #11、PB-016 #15 | [PR #45](https://github.com/cicikurt/paperbridge/pull/45)，合入 `da9330e`；[PR #54](https://github.com/cicikurt/paperbridge/pull/54) 后续修改任务失效行为。 | `MemoryStore` v2 已有多表事务、投影、删除、旧库升级和可选 outbox；controller 实际仍以本机保存调用；未连网。 |
| PB-022 #17 | [PR #66](https://github.com/cicikurt/paperbridge/pull/66)、[PR #68](https://github.com/cicikurt/paperbridge/pull/68)。 | `auth.ts` 提供短期单次码、设备 token 和逐请求认证；CLI 是本地管理入口；pairing overlay 的 Caddy 已有 gateway。 |
| PB-023 #21 | [PR #69](https://github.com/cicikurt/paperbridge/pull/69)，提交 `35afb72`，合入 `42e10ce`。 | `src/sync.ts`、`003_sync.sql`、共享合同和实际 Compose 验收脚本在 main；客户端不能把本机 revision／epoch 当 Hub 状态。 |
| TLS／浏览器先例 | [PB-008](../PB-008/README.md) 与 [RUNBOOK](../PB-008/RUNBOOK.md)。 | Chrome 已有独立诊断组件，但其 `/v1/connection-check`、临时 token 和专用构建模式不等于正式同步。 |

Git ancestry 已核对 `da9330e`、`35afb72` 和 `ea12350` 均在此基线。GitHub 单个 PR 详情确认 #45／#54／#69 已合并；远端 main 的合并提交也包含 #68。不能根据列表工具的缺省 `merged` 字段代替实际 ancestry 判断。

### 当前协议事实

| 请求 | 实际代码约束 |
| --- | --- |
| `POST /v1/pair` | 仅 `code/displayName`；配对 body 1 KiB；响应 `deviceId/token/tokenExpiresAt`，没有 Hub epoch。 |
| `GET /v1/device` | Bearer 验证并返回 deviceId；没有公开的设备名称列表或撤销 endpoint。 |
| `POST /v1/sync/push` | 单操作，1 MiB；完整冻结请求参与幂等摘要；设备身份须匹配；返回独立 serverRevision。 |
| `GET /v1/sync/pull` | `vaultEpoch` 必填，after 字符串、limit 1–50 默认 20；按事件推进游标，返回当前笔记镜像。 |
| 失败体 | 认证错误可能是 `{error}`；同步业务失败为 `{ok:false,code,...}`。STALE 既可代表 Hub 代际变化，也可代表单笔基线丢失。 |

源码：`apps/extension/lib/{memory,controller,api}.ts`、`entrypoints/background.ts`、`entrypoints/sidepanel/{App,HubDiagnostic}.tsx`、`wxt.config.ts`；`packages/contracts/{CONTRACT.md,src/index.ts,src/sync.ts,schemas.json}`；`services/memory-hub/src/{auth,pairing-admin,sync}.ts`；`services/memory-hub/test/{sync.test.mjs,sync-postgres-check.mjs,compose-sync-check.py}`。

## 官方资料与落实到方案的结论

| 资料 | 核实内容／采用方式 |
| --- | --- |
| [Chrome 跨域网络](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests) | worker／扩展页使用 host 权限访问跨域服务；content script 不是同步出口。固定 origin 和动作由本项目额外约束。 |
| [运行时权限](https://developer.chrome.com/docs/extensions/reference/api/permissions)、[匹配模式](https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns) | 可选 host 范围与实际用户手势申请分开；路径不是 API 隔离手段，完整 origin 和固定路由仍需程序校验。 |
| [worker 生命周期](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)、[alarms](https://developer.chrome.com/docs/extensions/reference/api/alarms) | worker 内存状态不可靠；启动复核 alarm。当前文档新增 Chrome 150 的持久性选项，方案不依赖它或精确唤醒时刻。 |
| [Chrome storage](https://developer.chrome.com/docs/extensions/reference/api/storage) | session 在浏览器重启等情况下清空，不适合作为唯一持久凭证来源；本期复用既有扩展 IndexedDB。 |
| [Dexie transaction](https://dexie.org/docs/Dexie/Dexie.transaction())、[PrematureCommitError](https://dexie.org/docs/DexieErrors/Dexie.PrematureCommitError) | 多表原子提交；网络放事务外。Context7 解析 `/websites/dexie` 后读取相关官方段落。 |
| [Local Network Access](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access)、[sidePanel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel) | 不从网页指南推断扩展一定豁免 LNA；正式侧栏、权限和网络行为留真实 Chrome 验收。 |

调研使用 GitHub 连接器读取 Issue／PR、Git 抓取源码、Context7 查询 Dexie、Firecrawl 读取官方页面。GitHub 语义搜索没有准确定位 PB-024，另一搜索连接器返回权限／索引错误；最终从主路线定位 #23 并成功读取，未把搜索失败当作 Issue 不存在。

## 本轮已验证与未运行

本轮完成远程主分支抓取、干净工作树核对、前提 ancestry、Issue #23 与相关评论读取、上述源码路径审查及官方资料核对。文档交付时检查相对链接和 `git diff --check`。

PB-022 的完整 Docker／真实 TLS 证据见 [其验收记录](../PB-022/VALIDATION-2026-11-18.md)；PB-023 的 20 Hub、319 Web、13 Kotlin 和 17 组 Compose 结果是 [既有验收记录](../PB-023/VALIDATION-2026-11-18.md)，本次没有重跑或把它们计为 PB-024 通过。

本轮未修改产品代码、安装项目依赖、构建扩展或执行 Chrome 联网同步。PB-024 尚未实现；不存在本期运行截图或真实设备通过结论。
