# PB-023 带版本与幂等回执的同步 API

实施基线为远程 `main` 的 `79dea5a`，包含 PB-022 PR #66 与 Docker／TLS 补验修正 PR #68。PB-023 对应 Issue #21，已在现有 checkout 的 `codex/pb-023-revisioned-sync` 实现下列协议。验收结果及两端交接见 [实测记录](VALIDATION-2026-11-18.md)，实施项见 [Milestone](MILESTONE.md)。

## 1. 前置 PR 和实际代码

| 前置 | 本轮核对结果 | 对 PB-023 的影响 |
| --- | --- | --- |
| PB-002，PR #45 | 已合入。当前 `packages/contracts` 有严格的 v1 `Memory`、`Source`、`SyncOperation`、预编译校验器和共享样例。 | 复用当前合同，补同步响应和分页样例。源码以本次 main 为准。 |
| PB-021，PR #62 | 已合入，合并提交即 `7d8c0fb`。Hub 使用 Fastify 5.12.8、pg 8.23.1 和 PostgreSQL 17.11，仅注册内部 `/health`。原始迁移、运行角色和 Compose 均已核对。 | 在现有 `createHub()` 和迁移入口接入同步。已有 `hub_state/devices/notes/receipts/change_log/conflicts` 六张表。 |
| PB-022，PR #66 | 已合入 `e4312f8`。提供 002 配对迁移、管理 CLI、一次性短期配对码、摘要设备凭证、撤销与过期检查，以及 Caddy overlay。PB-022 补验修正 PR #68 已合入。 | 直接复用 `app.authenticate(request)` 得到 `{deviceId}`，对照本轮实测记录接入。写事务还需检查认证后发生撤销或到期的情况。 |

[PR #45](https://github.com/cicikurt/paperbridge/pull/45) · [PR #62](https://github.com/cicikurt/paperbridge/pull/62) · [PB-022 #17](https://github.com/cicikurt/paperbridge/issues/17) · [当前 Hub 源码](https://github.com/cicikurt/paperbridge/tree/e4312f89226fb9df8267f61aa5ea68200428f84d/services/memory-hub/src)

PB-022 的管理 CLI 发码、列设备和撤销，网络接口 `POST /v1/pair` 返回 `deviceId/token/tokenExpiresAt`，`GET /v1/device` 使用实际凭证验证身份。配对码为一次性、最多 5 分钟，设备 token 为 30 天。同步路由共享既有认证器和限速器。Caddy 的可信代理 socket IP 由配置指定。[PR #66](https://github.com/cicikurt/paperbridge/pull/66) · [PB-022 接口](https://github.com/cicikurt/paperbridge/blob/e4312f89226fb9df8267f61aa5ea68200428f84d/team-doc/PB-022/README.md)

## 2. 迁移与运行依赖

| 现有代码或约束 | 本次接入方式 |
| --- | --- |
| 001 授权健康查询，002 已授权配对／认证所需表访问 | 同步使用后续编号迁移，003_sync_permissions.sql。`hub_state` 需要 SELECT/UPDATE，`notes` 需要 SELECT/INSERT/UPDATE，回执、变更和冲突需要相应读写。若插入 `conflicts`，还要授权其 identity 序列。保持已应用 001／002 的原校验值。 |
| `hub.receipts.op_id` 全局唯一，保存设备、epoch、摘要和 JSON 结果 | 在全局唯一键上绑定已认证设备、epoch 和完整操作摘要。相同 ID 被另一设备使用或载荷改变时拒绝。回执保存状态码与精简结果，可直接重放。 |
| `change_log` 保存变更元数据，外键引用当前 `notes` | pull 返回所消费事件对应笔记的当前镜像。同笔记可能重复出现，以镜像版本为准。删除留下 tombstone，历史变更无需保留旧正文。 |
| `conflicts` 外键引用已有笔记，要求 `current_revision >= 1` | 对存在的笔记登记版本冲突。笔记不存在但客户端提交非零基线时返回 `STALE` 并记录业务回执，避免伪造版本 0 的冲突行。 |
| pg 当前连接和查询超时为 1 秒，主要服务 `/health` | 同步事务补受控的锁等待与查询超时。任何超时都回滚并归类为可重试服务错误。健康检查继续使用当前入口。 |
| Hub Dockerfile 仅复制 Hub 包，contracts 包只导出 TS 入口 | 新增 workspace 依赖后追踪 Docker 构建上下文、锁文件、TS 编译和运行产物。把需要的 Schema／预编译校验器纳入 Hub 产物，验证实际镜像能启动，复用同一份校验规则。 |

[首版 SQL](https://github.com/cicikurt/paperbridge/blob/7d8c0fb085c8b38d722f173d1f193dc966da3988/services/memory-hub/migrations/001_init.sql) · [迁移器](https://github.com/cicikurt/paperbridge/blob/7d8c0fb085c8b38d722f173d1f193dc966da3988/services/memory-hub/src/migrations.ts) · [Dockerfile](https://github.com/cicikurt/paperbridge/blob/7d8c0fb085c8b38d722f173d1f193dc966da3988/services/memory-hub/Dockerfile)

## 3. 请求、响应与版本含义

接口为一请求一操作的 push，以及有界分页的 pull。回执通过 push 的结果及重复请求读取。以下路径和响应字段已同步到共享类型、严格校验器及 TS/Kotlin 样例。

### Push

`POST /v1/sync/push`，请求体复用现有 `SyncOperation`，内容为 `schemaVersion/opId/deviceId/vaultEpoch/noteId/baseRevision/memory`。认证先取得可信设备 ID，再核对请求中的 `deviceId`。输入应通过原始 JSON 的严格校验、整数安全范围检查和语义检查。

| 字段 | 本次定义 |
| --- | --- |
| `baseRevision` | 客户端最后确认的 Hub 笔记版本。首次发布为 0。 |
| `memory.revision` | 客户端本机快照版本，供冻结请求和后续出队判断使用。Hub 给已接受内容分配独立的服务端版本。 |
| `vaultEpoch` | Hub 当前 vault 的代际。客户端自己清空本地库产生的数字，发送前须与此含义核对。Hub 接受的写入必须匹配当前代际。 |
| `opId` | 一次冻结后的同步意图。网络失败可用同一 ID 与相同载荷重试。用户编辑、重定基线或合并冲突形成新操作。 |

成功回 `200`，示例如下。回执里的 `serverRevision` 供客户端单独记录。

```json
{
  "ok": true,
  "opId": "synthetic-op-a",
  "noteId": "synthetic-note-a",
  "vaultEpoch": 0,
  "serverRevision": 1,
  "changeSeq": "1"
}
```

同步业务错误使用非法输入 `400 INVALID_INPUT`、请求设备身份不符 `403 REJECTED`、版本冲突 `409 CONFLICT`、旧代际或丢失基线 `409 STALE`、存储暂不可用 `503 STORAGE_FAILED`。其响应采用精简的 `{ok:false, code}`。认证层的 `401/403/429` 沿用 PB-022 当前 `{error}` 约定。实施时确保同步业务错误经对应处理器转换，认证错误继续由现有全局处理器返回。已认证的业务冲突可附 `opId/noteId/currentRevision`，旧代际可附当前 `vaultEpoch`。同一次业务决定的回执固定状态码和响应体，重试时原样返回。

`noteId` 必须等于 `memory.id`，事实 ID 唯一。Markdown 的结构化事实块与 `memory.facts` 要逐值一致，对象键顺序可忽略，数组顺序、字符串、前导零和来源字段须保留。删除输入要求 Markdown 和事实均为空。版本和 epoch 是安全非负整数；服务端生成的新版本从 1 开始。SQL 的 text/jsonb 无法保存的 NUL 等输入在 API 边界给出可理解错误。客户端时间仅是输入元数据，写入由基线版本判定。[共享合同](https://github.com/cicikurt/paperbridge/blob/7d8c0fb085c8b38d722f173d1f193dc966da3988/packages/contracts/CONTRACT.md) · [PostgreSQL JSON 类型](https://www.postgresql.org/docs/17/datatype-json.html)

PB-022 现已把全局 body 上限设为 64 KiB，配对路由为 1 KiB。同步请求单独覆盖为 1 MiB，超限返回 `413`。沿用当前 `removeAdditional:false`、`coerceTypes:false` 的严格配置，再核对默认值注入和预编译校验。以真实同步请求测试未知字段和类型错误。统一错误处理仅返回安全字段。[Fastify 校验配置](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/) · [当前应用配置](https://github.com/cicikurt/paperbridge/blob/e4312f89226fb9df8267f61aa5ea68200428f84d/services/memory-hub/src/app.ts)

### Pull

使用 `GET /v1/sync/pull?vaultEpoch=0&after=0&limit=20`。`after` 和响应游标使用十进制字符串，在 SQL 参数侧按 bigint 处理。`vaultEpoch` 使用安全整数。分页初值为 `after=0`，`limit` 为 1–50，默认 20。拒绝重复、未知或无效参数，`after` 超过当前已提交上界时返回 `INVALID_INPUT`。

```json
{
  "vaultEpoch": 0,
  "nextCursor": "2",
  "highWatermark": "2",
  "hasMore": false,
  "changes": [
    {
      "seq": "2",
      "noteId": "synthetic-note-a",
      "updatedBy": "synthetic-device-b",
      "memory": {
        "schemaVersion": 1,
        "id": "synthetic-note-a",
        "revision": 2,
        "markdown": "",
        "facts": [],
        "deleted": true,
        "updatedAt": "2026-11-18T00:00:00.000Z"
      }
    }
  ]
}
```

`updatedBy` 表示最近写入设备。原始材料来源设备目前未进入 v1 操作合同，客户端缺少这份元数据时使用 PB-020 的「来源设备未知」。它应继续保留事实的来源 ID、摘要和版本。PB-024／PB-025 接入时核对展示字段，避免将编辑设备当成材料导入设备。

## 4. Push 的事务顺序

每个操作从连接池取同一客户端，使用 `BEGIN`、`COMMIT` 和失败时的 `ROLLBACK`，最后释放连接。SQL 统一参数化。[node-postgres 事务要求](https://node-postgres.com/features/transactions)

1. 在进入写入事务前完成严格结构校验和确定性请求摘要。建议对校验后的完整操作递归排序对象键后做 SHA-256，保留数组、数字和所有字符串内容。同样的 JSON 键顺序变化可得到同摘要，字符串内容变化必须不同。摘要参与回执匹配，原始正文只保留在当前笔记镜像。
2. 先锁单行 `hub.hub_state FOR UPDATE`，读取当前 epoch。epoch 不符立即拒绝。按同一锁顺序重新核对认证设备仍有效，设备撤销与同步的竞态规则和 PB-022 对齐。即使曾有旧代际的成功回执，也先执行当前代际校验。
3. 查询 `receipts.op_id`。设备、epoch 和摘要相符则返回保存的回执，不推进版本或游标。任一不符则拒绝，响应中不披露另一设备的回执内容。
4. 比较服务端当前笔记与 `baseRevision`。不存在且基线为 0 时可创建。存在且非删除、版本相符时可更新。不存在而基线非零时返回 `STALE`。版本不符时登记 `CONFLICT` 回执及已有表可容纳的冲突元数据。
5. 接受的写入由 Hub 分配 `currentRevision + 1`，首次为 1。更新 `notes`，对 `last_change_seq` 加一，用得到的值写入 `change_log`，再写回执，全部同事务提交。回执写入失败也必须撤销镜像和计数器。业务冲突的回执与冲突元数据一起提交，但不产生笔记变更事件。

现有 `change_log` 不是自增列，继续通过 `hub_state` 锁分配提交顺序。单 Hub 首版采用短事务串行化写入即可。游标约束及并发回归已经记录在 PB-023 Issue 下。[已发布的交接评论](https://github.com/cicikurt/paperbridge/issues/21#issuecomment-6951915813) · [PostgreSQL 行锁](https://www.postgresql.org/docs/17/explicit-locking.html)

同操作并发时，后到者先等待状态行，取得锁后再读回执，得到第一次提交的结果。重放历史冲突仍返回该次决定，用户核对最新镜像后以新操作提交。数据库不可用、锁超时或提交结果不明时，客户端继续用原操作重试，由回执辨认已经提交的结果。

## 5. Pull 的快照和游标

每次 pull 使用短的 `REPEATABLE READ READ ONLY` 事务。第一个查询取得当前 epoch 和 `last_change_seq` 作为本页上界，同一快照读取变更及当前镜像。查询条件为当前 epoch、`change_seq > after` 且 `<= highWatermark`，升序取有界事件和一条 lookahead 判断 `hasMore`。[PostgreSQL 快照与隔离级别](https://www.postgresql.org/docs/17/transaction-iso.html)

- 本页消费的原始事件可以按笔记去重后返回当前镜像。`nextCursor` 总是最后消费的原始事件序号，不能用去重后的项数代替。没有剩余事件时可推进到本页上界。
- `seq` 表示已消费的变更位置，`memory.revision` 表示同一快照中笔记的当前版本。历史事件的旧版本可以已经被后来的编辑覆盖。例如消费较早的 upsert 事件时，返回的当前镜像可能已经是 tombstone。客户端以 `memory.deleted` 和镜像版本应用结果。
- 分页期间同笔记再次出现时，客户端按服务端版本幂等应用。较低或相同版本不会覆盖较新的本机已接收镜像。`hasMore=false` 表示本页快照到上界已读完，之后的新提交由下一次请求读取。
- 客户端提交本机镜像、同步元数据与新游标时要在同一本地事务中完成，脏的本机编辑交给冲突流程保留。分页与内存里直接推进游标的结果需分别验证。

这个方案复用当前镜像和元数据日志，单条删除后历史事件不会再带出旧正文。PB-023 保留 tombstone 和事件用于离线设备追赶。历史清理或压缩需要另行确定 cursor 失效／重建规则。

## 6. 删除、清空与连续离线编辑

| 场景 | 服务端和下游约定 |
| --- | --- |
| 正常单条删除 | 当前版本相符时写下一版本 tombstone，清空 Markdown 和事实，同时产生 delete 事件与回执。相同操作重放返回原回执。 |
| 删除尚未出现在 Hub 的笔记 | 基线为 0 时可创建首版 tombstone，阻止随后旧设备按创建意图复活相同 ID。 |
| tombstone 后提交新 upsert | 默认返回冲突，保留删除状态。显式恢复和解决冲突由 PB-026 定义。 |
| 整库清空 | PB-026 的显式管理动作在同一 `hub_state` 锁下推进 epoch，并清理冲突、事件及笔记等含值数据。当前 FK 要求先处理引用表。设备身份和安全的旧回执元数据可保留，旧 epoch 的 push/pull 统一返回 `STALE`。 |
| 本期的 epoch 验收 | 在隔离测试库以受控 SQL 推进代际和清库，再从真实同步 API 验证旧代际拒绝。完整的跨设备清空交互随 PB-026 验收。 |
| 客户端收到 epoch 失效 | 停止旧队列的自动出队，提示用户处理代际变化。旧操作保持原 epoch，重建基线与本机资料处置随 PB-026 明确确认。只把旧请求换成当前 epoch 重发，会绕过清空边界并重新上传旧资料。 |
| 连续离线编辑 | PB-024／PB-025 为每条笔记记录 Hub 的已确认版本。未发送的多次本机编辑可合并为最新意图，基线仍是已确认的 Hub 版本。已发出而未得到回执的操作冻结载荷；后续编辑另排队，先确认旧结果再确定下一基线。 |

两端当前 outbox 都会用本机 `expectedRevision` 替换尚未发送的记录。例如首次创建后又编辑，本机快照变成版本 2，但服务端还不存在该笔记。发送时应以已确认的 Hub 基线 0 创建，而非拿本机的 1 作为基线。客户端收到回执后，只清理与这次 `opId` 和冻结快照相符的排队项，继续保留随后产生的编辑。本机版本、Hub 版本和 vault 代际需要分别管理。[当前 Web outbox](https://github.com/cicikurt/paperbridge/blob/7d8c0fb085c8b38d722f173d1f193dc966da3988/apps/extension/lib/memory.ts) · [当前 Android outbox](https://github.com/cicikurt/paperbridge/blob/7d8c0fb085c8b38d722f173d1f193dc966da3988/apps/android/app/src/main/java/com/paperbridge/android/MemoryRepository.kt) · [PB-026](https://github.com/cicikurt/paperbridge/blob/7d8c0fb085c8b38d722f173d1f193dc966da3988/issues/PB-026.md)

## 7. 实施顺序与验收

| 顺序 | 做什么 | 用什么验证 |
| --- | --- | --- |
| 1 | 以最终前置提交核对认证上下文和 schema，新增响应合同、权限迁移与镜像运行依赖。 | 从旧版 001 的专用测试卷升级，校验旧迁移记录保持一致，运行角色具有对应权限。 |
| 2 | 严格输入校验、操作摘要和 push 事务。 | 真实 PostgreSQL 下测试同操作相同载荷、不同载荷、另一设备冒用操作 ID、两设备同版本竞争、故障回滚和提交后丢失响应的重试。 |
| 3 | 当前镜像 pull、分页上界与重复应用。 | 两个并发写入间插入 pull，确认无漏读。测试同笔记跨页、消费旧事件时镜像已删除、页内并发更新／删除、最后一页之后的新提交。 |
| 4 | tombstone 与 epoch 拒绝。 | 单条删除后旧创建被拒，旧游标仍能拉到删除。测试库推进 epoch 后，旧 push、pull 和旧成功操作重放均被拒。 |
| 5 | PB-022 的真实认证和 TLS，随后交接两端同步。 | 缺失／错误／撤销凭证、请求设备不符、证书不可信均有对应失败证据。用经配对的两个虚构设备走真正的 HTTPS push/pull，再由 PB-024／PB-025 验证本地版本和游标事务。 |

测试分层沿用 Hub 现有构建与 Node 测试入口，数据库场景补到真实 PostgreSQL 的测试入口，HTTP 层用 Fastify `inject` 核对契约。镜像构建需冻结锁文件安装并跑容器实际启动。凭证通过忽略目录中的文件型 secrets 提供，测试资料保持虚构。日志继续只记阶段、错误分类、状态和耗时，不输出请求体、事实、SQL 明细或连接凭证。

## 8. 实施前调研与正式验收

- 已核对 PR #45、#62 和新合入的 #66。调研起点为 `e4312f8`，PB-022 的本机补验与修正已写入 [实测记录](../PB-022/VALIDATION-2026-11-18.md)。
- 在无外部网络、无宿主发布端口、数据位于内存的 PostgreSQL 17.11 临时容器中执行当前 `001_init.sql`，验证运行角色缺笔记权限、回执外键故障回滚、同操作并发去重、一致快照遇到删除以及不存在笔记的冲突约束。测试容器已清理。
- 使用缓存中的 Fastify 5.12.8 与当前共享 `Source` Schema 验证默认配置会删除额外字段，严格配置返回 `400`。

上述为实施前 SQL 和校验实验。正式实现使用 003 同步权限迁移、独立合同运行产物及实际 push／pull 路由；完整 PostgreSQL、CLI 配对和 HTTPS 结果见 [正式验收](VALIDATION-2026-11-18.md)。客户端联网由 PB-024／PB-025 接入，显式恢复和清库交互由 PB-026 接手。
