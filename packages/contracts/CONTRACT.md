# v1 合同

`schemas.json` 是可供 Kotlin 共用的 JSON Schema；`src/index.ts` 是 TS 类型；`generate.mjs` 生成预编译校验器。更改 Schema 后运行根目录 `pnpm contracts:generate`，提交三者及 fixtures。Kotlin 映射验收在 #16。

Memory 的规范 Markdown 内含 JSON facts 块；facts 和 projections 是同事务更新的可重建表示，不允许独立编辑投影。revision 从 1 递增，写入须提交期望版本；冲突拒绝。

Fact 的 subject/confirmed/conflict/sensitive/context/validUntil/source 分别检查。source.available 只说明本地来源是否可用，不证明材料真实。source.revision 或 note.revision 变化会使旧建议失效。日期为日历日期，字符串保留前导零。

Task 的 epoch 在授权、暂停、取消、恢复时更新。恢复后必须重扫；模型只给出 Mapping，不授予授权。仅本次资料不持久化，其提案值也不进入任务表。

SyncOperation 是未来同步合同；当前 outbox 不发送网络请求。服务器版本与 vault epoch 需在 #21/#23 实现。删除保留无私人事实的 tombstone；清空增加本地 vault epoch，不能擦掉离线副本。

PublicQuery 是封闭目录引用，不接受自由文本、私人值或 URL。此阶段只有合同，云查询运行时属于 #7/#27。

默认错误码：INVALID_INPUT、STALE、UNAVAILABLE、REJECTED、CONFLICT、STORAGE_FAILED。错误与日志不得包含原始 prompt、凭证或事实内容。
