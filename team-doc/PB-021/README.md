# PB-021 Memory Hub 数据库、迁移与本地运行

基于远程 `main` 的 `2cdc454` 调研。PB-021 对应 GitHub Issue #13，交付 Fastify 服务、PostgreSQL、Compose、版本化迁移和健康检查。前置的 PB-001、PB-002、PB-008 均已关闭。PB-021 可以开工。[本次基线](https://github.com/cicikurt/paperbridge/commit/2cdc454db725f67e5309eac5ab192cf6ff7d6fd7) · [PB-021 Issue #13](https://github.com/cicikurt/paperbridge/issues/13)

运行命令见 [Hub 运行文档](../../services/memory-hub/README.md)，实现与验收结果见 [里程碑实测记录](MILESTONE.md#实测记录)。下文保留调研时的设计和依据。

## 1. 当前代码与交接边界

| 前置 | `2cdc454` 中核对到的代码 | PB-021 的做法 |
| --- | --- | --- |
| PB-001 | 根 `pnpm-workspace.yaml` 已包含 `services/*`。根 `package.json` 使用 Node ≥ 24、pnpm 11.25.0，Web 构建只调用扩展和 demo。`services/memory-hub` 已有目录、说明及 `.env.example`。 | 在现有 Hub 目录新增一个 workspace 包，复用根锁文件。Hub 构建、启动与测试有独立入口。 |
| PB-002 | `packages/contracts` 提供 `Memory`、`Fact`、`Source` 和 `SyncOperation` 的 v1 Schema、TS 类型及预编译校验器。`SyncOperation` 带 `opId`、`deviceId`、`vaultEpoch`、`noteId`、`baseRevision` 和 `memory`。 | 以现有合同和合成 fixtures 验证 Hub 存储样例。数据库约束保护版本、关联和删除语义，PB-023 在 API 边界负责共享 Schema 校验和业务校验。 |
| PB-008 | 主线已有 `infra/compose.pb008.yml`、Caddy 配置和 `services/memory-hub/probe.mjs`。默认仅 Caddy 发布 `127.0.0.1:8443`，探针监听容器内 `3000`，只处理带临时 Bearer 的 `GET /v1/connection-check`。 | 原型仍可独立复现。正式 Hub 用独立的 Compose 入口，后续 PB-022 在同一正式服务上接正式设备认证与 TLS。临时探针凭证只用于 PB-008。 |
| 本地数据路径 | 扩展的 `MemoryStore` 写 IndexedDB，Android 的 `MemoryRepository` 写 Room。两端当前保存与 outbox 操作均在本机，连接检查属于独立诊断。 | Hub 停止后仍应能读取、搜索和编辑已有本机资料。用普通 APK 和普通扩展复验；下游同步接入后还需复验离线编辑和重试。 |

[PB-001 #2](https://github.com/cicikurt/paperbridge/issues/2) · [PB-002 #3](https://github.com/cicikurt/paperbridge/issues/3) · [PB-008 #8](https://github.com/cicikurt/paperbridge/issues/8) · [PB-008 实际 Compose](https://github.com/cicikurt/paperbridge/blob/2cdc454db725f67e5309eac5ab192cf6ff7d6fd7/infra/compose.pb008.yml) · [共享合同](https://github.com/cicikurt/paperbridge/blob/2cdc454db725f67e5309eac5ab192cf6ff7d6fd7/packages/contracts/CONTRACT.md)

PB-021 建表、迁移和内部健康检查，用合成 SQL 样例验证读写。配对码、每设备凭证和撤销由 PB-022 实现。幂等 push/pull、服务端版本和 epoch 校验、分页、冲突处理由 PB-023 实现。原件保留在导入设备，Hub 只接收经用户批准同步的结构化记忆，其中的事实和来源摘要可由 Hub 读取。[PB-022 #17](https://github.com/cicikurt/paperbridge/issues/17) · [PB-023 #21](https://github.com/cicikurt/paperbridge/issues/21)

## 2. 本地服务与启动顺序

在 `services/memory-hub` 使用 Fastify 5、TypeScript 和 `pg`。保留 Node 24 基线，把依赖写进 workspace 锁文件。建议明确固定 PostgreSQL 17 的受支持补丁镜像，本机现有缓存可用于验证 17.11。示例配置提供名称、监听端口和凭证文件参数，实际凭证放在忽略目录，通过 Compose 文件型 secrets 分配。应用启动和错误日志只输出阶段、状态、耗时及必要错误分类。[Fastify v5 迁移说明](https://fastify.dev/docs/latest/Guides/Migration-Guide-V5/) · [node-postgres 事务](https://node-postgres.com/features/transactions)

| Compose 单元 | 职责与退出行为 |
| --- | --- |
| `db` | 官方 PostgreSQL 17 镜像，命名卷挂到 `/var/lib/postgresql/data`。用 TCP `pg_isready -h 127.0.0.1` 检查服务器接受连接，迁移步骤再验证实际凭证与目标库。 |
| `migrate` | 和 Hub 可共用构建产物，执行独立迁移命令。依赖 `db` 的 `service_healthy`。成功退出 `0`，SQL、配置或迁移版本异常时非零退出。 |
| `hub` | 依赖 `migrate` 的 `service_completed_successfully`。容器内监听 `0.0.0.0:3000`。`GET /health` 以受超时限制的查询验证数据库可达且预期 schema 已就绪，成功回 `200 {"ok":true}`，不可用回 `503 {"ok":false}`。关闭服务时结束连接池。 |

建议入口为 `infra/compose.hub.yml`。三个服务在一个独立的 Compose 私有网络中运行。PostgreSQL 与 Hub 默认均无宿主端口映射，先用 `docker compose exec hub` 请求健康端点。后续接 Caddy 时让 Caddy 和 Hub 共享网关网络，Hub 继续连接私有网络，数据库只加入私有网络。`down` 保留命名卷。同一 Compose 项目重建容器后复用该卷。Windows 上项目文件、日志和本机配置按约定放 D 盘，命名卷实际所在驱动器取决于 Docker Desktop 的磁盘映像位置。[Compose 启动顺序](https://docs.docker.com/compose/how-tos/startup-order/) · [Compose 内部网络](https://docs.docker.com/reference/compose-file/networks/#internal) · [PostgreSQL Docker 卷路径](https://github.com/docker-library/docs/blob/master/postgres/content.md#pgdata)

数据库迁移与运行分开授权。启动配置中只给迁移执行者建表权限。运行进程使用独立的普通角色，本期只需验证健康所用的对象，后续再授予路由实际需要的 DML 权限。迁移输出版本与失败分类，应用日志和响应不带连接串、凭证、请求正文或数据库错误明细。SQL 带值参数化。验收时同时查 Hub 和 PostgreSQL 日志，用合成正文标记触发一次受控失败，验证参数及约束错误明细未泄露正文。[Fastify 日志](https://fastify.dev/docs/latest/Reference/Logging/) · [PostgreSQL 日志参数](https://www.postgresql.org/docs/17/runtime-config-logging.html)

## 3. 首版表、约束和查询

建议先按一个自托管 Hub 对应一个 vault 建模。协议 ID 仍为有界字符串，兼容现有样例，服务端版本和游标使用 PostgreSQL `bigint`。版本映射回 v1 JSON 数字前确认在 JS 安全整数范围内，分页游标的编码由 PB-023 决定，避免直接转换成不精确的数字。`updated_at` 供展示，写入胜负由版本判断。

| 表 | 存什么 | 支撑的访问与约束 |
| --- | --- | --- |
| `hub_state` | 单行状态，当前 `vault_epoch` 和 `last_change_seq`，初始均为 0。 | 固定主键防止重复建状态行。支持同一事务内判断 epoch 和推进游标。 |
| `devices` | `device_id`、展示名、创建与撤销时间。 | `device_id` 主键用于认证后的设备归属和直接查询。撤销保留标识供历史引用，凭证存储随 PB-022 落地。 |
| `notes` | 当前 `note_id`、`revision`、`deleted`、规范 Markdown、结构化 `facts`、最近写入设备及更新时间。 | `note_id` 主键支持按 ID 查找和版本更新。`revision ≥ 1`，`facts` 必须是数组。删除记录保留版本但 Markdown 和 `facts` 为空。最近写入设备不等于原始材料来源设备。 |
| `receipts` | `op_id`、认证设备、epoch、请求摘要和可重放的结果元数据。 | `op_id` 唯一。PB-023 检查所属设备、epoch 和请求摘要，同操作同载荷返回同一结果，拒绝不同载荷。回执只需保留结果信息，无需复制正文。 |
| `change_log` | `change_seq`、epoch、`note_id`、笔记版本、变更类型、时间。 | 游标按 epoch 和 `change_seq` 升序翻页。用主键、与分页条件匹配的索引，以及 `(vault_epoch, note_id, note_revision)` 唯一约束防止重复事件。事件保留元数据，PB-023 定义如何返回当前镜像并处理同笔记多事件。 |
| `conflicts` | 冲突 ID、触发操作及设备、epoch、`note_id`、提交的 `base_revision`、当前版本、时间与解决状态。 | 一次操作最多保留一条冲突。按笔记查待处理冲突时可用 `resolved_at IS NULL` 的部分索引。只有后续冲突处理确实需要时才保留经批准的结构化候选值，并与删除、清空策略一起设计。 |

生成式内容和客户端提供的设备身份都不直接入库。PB-023 应检验 `noteId == memory.id`、认证设备与操作所属一致、当前 epoch 及待比较的服务端版本。使用 PB-002 校验器验证形状，另核对 Markdown 事实块和 `facts` 一致、事实 ID 不重复。`source.available` 和来源标签保留合同语义，校验通过只表示结构有效。Android 和 Web 现有 outbox 的 `baseRevision` 是本机写入版本，发送前需要下游建立与已知服务端版本的映射。[共享 `SyncOperation`](https://github.com/cicikurt/paperbridge/blob/2cdc454db725f67e5309eac5ab192cf6ff7d6fd7/packages/contracts/src/index.ts) · [PostgreSQL 数据约束](https://www.postgresql.org/docs/17/ddl-constraints.html)

### 下游分页要以提交顺序分配游标

只使用自增列可能漏读。事务 A 拿到 `1` 后未提交，B 拿到 `2` 并先提交。客户端只能看到 `2`，将游标推进到 `2` 后，A 提交的 `1` 再也不会出现在 `> 2` 的查询中。本轮已在真实 PostgreSQL 17.11 复现。

建议 PB-023 的每条同步写入路径先锁定 `hub_state` 单行，在同一事务内核对 epoch、分配变更顺序并提交笔记、事件和回执。冲突按同样的锁顺序登记。单 Hub 的写入量适合先用这条短事务，锁持有期间只做数据库工作。对照实验中，后来的写入等待前一笔提交，游标和事件一起回滚。清空时对 epoch 的推进也要经过同一把锁，由 PB-023 定义旧客户端如何恢复和避免删除复活。[PostgreSQL 序列](https://www.postgresql.org/docs/17/functions-sequence.html) · [PostgreSQL 行锁](https://www.postgresql.org/docs/17/explicit-locking.html)

## 4. 版本化迁移

1. 在 Hub 包内维护有序 SQL 迁移，如 `migrations/001_init.sql`。在库里维护 `schema_migrations(version, checksum, applied_at)`。Docker 的初始化目录只在新数据目录执行，数据库角色等首次引导可用它，业务表升级统一由 `migrate` 命令处理。[PostgreSQL 官方镜像初始化](https://github.com/docker-library/docs/blob/master/postgres/content.md#initialization-scripts)
2. 迁移器在同一个 `pg` 客户端连接开启事务，取 `pg_advisory_xact_lock`，再读迁移记录。只应用未登记的脚本，在同一事务记版本与校验值。锁保证同时启动两个迁移器时，后启动者看到前一笔结果。首版只需支持可事务化 SQL。
3. 重跑已应用的相同文件为成功且无写入。遇到已应用文件被修改、未知版本或 SQL 失败时退出非零。验证故障时同时检查表结构与迁移记录的回滚。错误时保留原卷供修复，正常重启走现有迁移记录。[事务级 advisory lock](https://www.postgresql.org/docs/17/explicit-locking.html#ADVISORY-LOCKS)

## 5. 实施与验收顺序

| 顺序 | 操作 | 通过条件 |
| --- | --- | --- |
| 1. 先跑通空库 | 独立 Compose 项目 `config --quiet` 后启动，检查 `ps -a`，用 `exec hub` 请求 `/health`。 | `db` 健康，`migrate` 退出 `0`，Hub 返回 `200`。在数据库容器内用 `psql` 验证表、迁移记录、主键和索引。 |
| 2. 真实约束与重复启动 | 插入合成设备和笔记，验证重复操作 ID、非法版本、删除标记约束。主动重跑迁移，执行 `down` 后重新启动。 | 无新增迁移记录，合成数据仍在，按 ID 和按游标的查询有效。用独立试验库同时跑两次迁移和一次故障脚本，验证无部分 schema 残留。 |
| 3. 网络与日志 | 核对 Compose 发布端口和实际 Docker 容器绑定，再从宿主检查项目没有发布 `5432`。用合成标记触发约束错误并检查日志。 | 容器内部能连库，宿主没有此项目的数据库映射，Hub 与 PostgreSQL 日志里均无合成正文或凭证。 |
| 4. 停机与恢复 | 保持 Hub 运行时停止 `db`，测 `/health`，再恢复数据库。随后停掉整个 Hub 项目，用普通 Chrome 扩展和 Android APK 查找并编辑事先放好的本机合成资料。 | Hub 停库期间在时限内返回 `503`，恢复后返回 `200`。服务停止期间两端已有本机资料仍可访问并独立保存。 |

实现后从仓库根目录用独立项目名运行下列命令。`.env` 和该文件引用的凭证文件使用本次测试专用配置。

```powershell
$pb021Compose = @('--project-name', 'pb021-check', '--file', 'infra/compose.hub.yml', '--env-file', 'services/memory-hub/.env')
docker compose @pb021Compose config --quiet
docker compose @pb021Compose up -d --build
docker compose @pb021Compose ps -a
docker compose @pb021Compose exec -T hub node -e "fetch('http://127.0.0.1:3000/health').then(async r => console.log(r.status, await r.text())).catch(() => process.exit(1))"
docker compose @pb021Compose run --rm migrate
docker compose @pb021Compose port db 5432
```

**本轮调研证据。** 已核对 Docker Engine `29.9.2`、Compose `5.6.1` 和镜像缓存。用已缓存的 PostgreSQL `17.11` 启动了临时容器，关闭外部网络、无宿主端口、使用内存数据目录。两会话实测自增游标漏读与单行计数器对照，计数器与事件也通过回滚检查。临时容器已清理。这一结果只验证并发游标设计，正式 Compose、迁移、健康端点和双端停机验收仍待实施。
