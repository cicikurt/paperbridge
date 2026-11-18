# v1 合同

`schemas.json` 是可供 Kotlin 共用的 JSON Schema；`src/index.ts` 是 TS 类型；`generate.mjs` 生成预编译校验器。更改 Schema 后运行根目录 `pnpm contracts:generate`，提交三者及 fixtures。Kotlin 映射验收在 #16。

Memory 的规范 Markdown 内含 JSON facts 块；facts 和 projections 是同事务更新的可重建表示，不允许独立编辑投影。revision 从 1 递增，写入须提交期望版本；冲突拒绝。

Fact 的 subject/confirmed/conflict/sensitive/context/validUntil/source 分别检查。source.available 只说明本地来源是否可用，不证明材料真实。source.revision 或 note.revision 变化会使旧建议失效。日期为日历日期，字符串保留前导零。

Task 的 epoch 在授权、暂停、取消、恢复时更新。恢复后必须重扫；模型只给出 Mapping，不授予授权。仅本次资料不持久化，其提案值也不进入任务表。

SyncOperation 由 PB-023 的 Hub push 接收；当前两端 outbox 的联网出队由 PB-024／PB-025 接入。`baseRevision` 是最后确认的 Hub 版本，`memory.revision` 是冻结的本机快照版本，`vaultEpoch` 是 Hub 代际，三者分别记录。本机清库增加的 epoch 不能直接当作 Hub epoch。首次发布用 Hub 基线 0；删除保留无私人事实的 tombstone。Hub 清库后的旧代际操作保持原样并停止自动重传，不能只替换 epoch 后重发。

SyncPushResult 返回 `serverRevision` 和十进制字符串 `changeSeq`；SyncPullResult 返回当前镜像、`nextCursor/highWatermark/hasMore`。游标按原始事件推进，返回的镜像可比事件版本更新，也可能已删除。客户端按 Hub 版本幂等应用，低版本不能覆盖高版本，镜像、同步元数据和游标必须在同一本地事务提交。

所有共享非负整数不得超过 `Number.MAX_SAFE_INTEGER`。`validateSyncOperation` 在结构校验后检查笔记 ID、唯一事实 ID、Markdown JSON 块与 facts 一致、删除空值以及 PostgreSQL 无法保存的 NUL／孤立代理字符。`parseSyncPullQuery` 拒绝未知或重复参数，游标保持字符串，最大为 PostgreSQL bigint。共享往返样例为 `packages/test-fixtures/sync.json`。

Hub 通过 `@paperbridge/contracts/runtime` 使用编译后的 ESM 与声明；构建脚本同时复制预编译校验器。生成器内联 Ajv 的 Unicode 长度函数，运行产物无需 Ajv 或动态代码生成。

PublicQuery 是封闭目录引用，不接受自由文本、私人值或 URL。此阶段只有合同，云查询运行时属于 #7/#27。

默认错误码：INVALID_INPUT、STALE、UNAVAILABLE、REJECTED、CONFLICT、STORAGE_FAILED。错误与日志不得包含原始 prompt、凭证或事实内容。
