# PB-023 同步 API 实测与交接

2026-11-18，关联 [Issue #21](https://github.com/cicikurt/paperbridge/issues/21)。本次从远程 `main` 的 `79dea5a12bd7e1a68371cc1d9e51b145d845db5c` 创建 `codex/pb-023-revisioned-sync`，复用 `D:/projects/paperbridge/tmp/pb023-main-e4312f8`，未新建工作树。开工时只有已有的 `team-doc/PB-023/` 未跟踪。远程 Issue 正文和游标交接评论已核对。

## 基线和改动

- PB-002 PR #45、PB-021 PR #62、PB-022 PR #66 已在基线中；PB-022 Docker／TLS 补验修正 PR #68 也已合入。
- `001_init.sql`、`002_pairing.sql` 保持原样。追加 `003_sync_permissions.sql`，授予实际同步查询、写入及冲突 identity 序列权限。运行角色仍不能建表、签发配对码或撤销设备；对设备身份列的 UPDATE 权限只用于 PostgreSQL 行锁所要求的权限检查。
- Hub 注册 `POST /v1/sync/push` 和 `GET /v1/sync/pull`，复用进程级 `app.authenticate`、TLS 判断和限速。认证后由服务端身份匹配请求设备，写事务内再次锁定和检查设备、凭证与有效期。
- push 先锁 `hub_state`，随后检查 epoch、身份、全局操作回执和 Hub 基线。镜像、单调游标、事件、回执与冲突决定均在同一客户端事务内提交。回执只保存精简结果及完整操作摘要，不保存原正文。初次响应及重放均按确定的 JSON 键序列输出。
- pull 使用 `REPEATABLE READ READ ONLY`，从同一快照读取代际、上界、事件与当前镜像。原始事件决定游标，当前镜像可去重；删除后旧事件只返回空值 tombstone。
- 共享包增加严格请求、响应和分页合同，提供可在 Node 运行的 ESM 产物。Docker 上下文、workspace 依赖和锁文件同步更新。TS／Kotlin 共用 `packages/test-fixtures/sync.json`，测试本机快照 7、Hub 基线 0、回执 Hub 版本 1，以及超过 JS 安全整数的字符串游标 `9007199254740993`。

## 环境与命令

| 项目 | 实际环境 |
| --- | --- |
| 宿主 | Windows；Node 24.21.0；pnpm 11.25.0；Python 3.13.2 |
| Docker | Linux engine 29.9.2；Compose 5.6.1；linux/amd64 |
| 服务 | PostgreSQL 17.11；Caddy 2.11.9；镜像内 Node 24.22.3 |
| Android 合同单测 | JDK 17.0.14；Gradle 8.10.2；AGP 8.8.2；Kotlin 2.4.0；SDK 35 |
| 专用项目 | `pb023-sync-check`，仅 Caddy 发布 `127.0.0.1:18443` |
| 专用镜像 | `paperbridge/memory-hub:pb023-acceptance` |
| 实测镜像 ID | `sha256:e6a1e6482b602bf06012c4a6ee854b534a40a9c53ec32c11ecee104ad39d76f0` |

从上述 Git checkout 根目录执行：

```powershell
pnpm install --frozen-lockfile --store-dir D:/projects/paperbridge/tmp/cache/pnpm-store
pnpm contracts:generate
pnpm --filter @paperbridge/memory-hub typecheck
pnpm --filter @paperbridge/memory-hub test
pnpm typecheck
pnpm exec vitest run --pool=threads
pnpm build
pnpm lint
pnpm check:deps

docker build --progress=plain --build-arg HTTPS_PROXY=http://http.docker.internal:3128 `
  -f services/memory-hub/Dockerfile -t paperbridge/memory-hub:pb023-acceptance .
python services/memory-hub/test/compose-sync-check.py
git diff --check
```

冻结安装、合同生成、Hub 类型检查和构建通过；Hub 官方测试入口 **20/20** 通过，其中 4 项为新增同步定向测试。Web **27 个文件、319 项** 通过；扩展及 demo 构建、lint、模块边界检查通过。新生成的校验器直接在 Node ESM 下加载，保留 Unicode 长度语义，无运行时 Ajv 依赖。

本机原有依赖目录是指向另一 checkout 的 junction；安装前只移除了当前 checkout 的链接，再按锁文件安装独立依赖。普通沙箱不能启动 Node 测试子进程和访问 Docker，相关测试在授权的宿主环境执行。Web Vitest 使用 threads 进程池。

Kotlin 单测命令如下，**13 项通过，0 失败／错误**，其中 MemoryContract 4 项包含本次同步样例。没有修改工程的依赖仓库或版本；两个临时 init script 仅指向此前已下载的本机依赖：

```powershell
$env:JAVA_HOME = 'C:/Program Files/Java/jdk-17.0.14+7'
$env:ANDROID_HOME = 'D:/projects/paperbridge/tmp/android-sdk'
$env:ANDROID_USER_HOME = 'D:/projects/paperbridge/tmp/android-user'
$env:GRADLE_USER_HOME = 'D:/projects/paperbridge/tmp/cache/gradle'
apps/android/gradlew.bat -p apps/android '-Pkotlin.compiler.execution.strategy=in-process' `
  --console=plain --max-workers=4 --offline `
  -I D:/projects/paperbridge/tmp/pb020-ksp-local.init.gradle `
  -I D:/projects/paperbridge/tmp/pb019-ocr.init.gradle :app:testDebugUnitTest
```

## 真实 PostgreSQL 与 HTTPS

`test/compose-sync-check.py` 启动专用空卷，先从 001／002 建库，再升级 003。`test/sync-postgres-check.mjs` 使用真实运行角色、真实认证器和同步 HTTP 路由；仅在测试侧控制事务暂停点。随后启动正式 Hub 镜像，通过实际 Caddy HTTPS 和管理 CLI 配对两台合成设备。测试不挂载本机 `dist`、合同运行目录或迁移文件，不依赖替身数据库。

| 场景 | 结果 |
| --- | --- |
| 旧库升级 | 001／002 校验值不变，升级仅执行 003，再次迁移为空；运行角色可同步且无 DDL、撤销权限。 |
| 并发及回放 | 同操作并发恰好一个版本、事件和回执；重复请求及丢失响应后的重试返回相同结果。嵌套键序不改变摘要；载荷或设备不符返回 REJECTED，不泄露其他设备回执。 |
| 版本冲突 | 同一 Hub 基线的两个操作只接受一个，另一操作形成可重放 CONFLICT；不存在笔记且基线非零形成 STALE 回执，不插入违反外键的冲突行。 |
| 原子回滚 | 最后写回执时用测试触发器注入失败，镜像、计数器、事件和回执一起回滚；移除故障后原操作可成功。 |
| 认证竞态 | 真实认证通过后、进入写事务前撤销或使凭证到期，返回原有 401 契约，镜像与事件不增加。 |
| 提交顺序 | 两个实际并发 push 在提交前／两次提交间插入 pull；推进游标后仍能完整读到第二次提交。 |
| 分页与快照 | 初读、空页、1／50 limit、最后一页、后续新提交、去重后游标、同笔记跨页均通过；页内并发更新／删除时，上界和镜像来自同一快照。协议模拟按版本应用，迟到的较低版本不会覆盖高版本。 |
| 删除 | 删除清空 Markdown／facts；旧游标能拉到 tombstone；删除可重放；从未发布的删除可产生首版 tombstone；后到 upsert 被拒。 |
| 代际 | 测试库以相同状态行锁推进 epoch 并依 FK 顺序清理值数据；旧 push、pull、成功回执重放均 STALE。只修改旧成功操作的 epoch 会被 REJECTED，新代际的新意图可同步。 |
| 协议离线模拟 | 首次创建前多次编辑使用 Hub 基线 0；在途快照冻结，收到回执只清理对应排队项；后续编辑、响应丢失重试、两端冲突候选及删除后的旧客户端均保留正确处理路径。 |
| 实际 HTTPS | 管理 CLI 发码，两个合成设备配对成功，经 HTTPS 推拉及并发回放；Hub／数据库没有宿主端口。 |
| 拒绝路径 | 无／错／过期／撤销凭证为 401；伪造转发协议为 403；未知字段 400；超过同步 1 MiB 上限为 413；不可信 CA 与错误证书身份在 TLS 阶段拒绝。已过期证书的独立真实 TLS socket 回归在 Hub 测试中通过。 |
| 停库与重建 | 停库后同步在 5 秒内受控返回 503；恢复后原操作重试成功；重建数据库与 Hub 容器并复用卷，回执、镜像、tombstone、游标及撤销仍有效。 |
| 限速与日志 | 重启 Hub 后同一代理来源 121 次真实 HTTPS 同步请求得到 120 次 200、1 次 429；日志不含合成事实正文、token、配对码、密码或注入的 SQL 错误。 |

正式镜像的最终脚本退出码为 **0**，共 **17 组** PASS。测试专用容器、数据卷、网络、私密密码／配对码文件和公有 CA 已删除。仅不含秘密的 `tmp/pb023-acceptance/RESULTS.txt` 与临时配置保留，便于核对命令。

## PB-024／PB-025／PB-026 交接

1. 两端现有 outbox 保存的 `expectedRevision` 是本机版本，设备 ID 仍为 `local`，本机清库 epoch 也不是 Hub 代际；它们目前不发送网络请求。联网前必须记录配对身份、已确认 Hub 版本与 Hub epoch。首次本机多次编辑之后发布，仍以 Hub 基线 0 创建。
2. 已发送操作冻结完整载荷，失败重试沿用原 `opId`。后续本机编辑另排队；回执只确认对应 ID 和快照，并更新独立的 Hub 基线。已发送载荷或基线改变须产生新操作，不能沿用旧 ID。
3. pull 应按镜像的 Hub revision 应用，`seq` 仅用于消费位置。镜像、投影／来源信息、同步元数据与游标在同一本地事务提交，脏编辑进入冲突流程；低版本或重复镜像不得覆盖更高版本。来源设备名称未知时保留 `updatedBy` 身份并显示“其他设备（名称未知）”，不能误显示为本机来源。
4. 收到 epoch STALE 停止旧队列自动发送；保留其原 epoch，等待 PB-026 定义的显式重建／资料处置。PB-026 接手单条显式恢复、冲突解决与整库清空交互；本期没有提供清库管理 API。

本次完成范围为 Hub API、共享合同、协议合成客户端和回环 HTTPS。Chrome／Android 的联网同步、真实手机 LAN 同步及对应界面由 PB-024／PB-025 继续验收；本次 Kotlin 是 JVM 合同单测，不视为设备同步验收。[node-postgres 事务文档](https://node-postgres.com/features/transactions)用于核对同一客户端的事务边界；[PostgreSQL 隔离级别](https://www.postgresql.org/docs/17/transaction-iso.html)解释 pull 的一致快照。
