# PB-021 Memory Hub 数据库与本地运行实施清单

[GitHub Issue #13](https://github.com/cicikurt/paperbridge/issues/13) · [技术方案](README.md) · [PB-022 配对与认证](https://github.com/cicikurt/paperbridge/issues/17) · [PB-023 同步 API](https://github.com/cicikurt/paperbridge/issues/21)

按第 1 到 4 节实施，每阶段先验证对应结果。第 5 节使用独立 Compose 项目、专用测试卷和虚构资料验收。每项按实测结果勾选，未执行的用例记录 `not run`、原因和补验条件。

## 1. 核对基线并建立 Hub 构建入口

- [x] 记录 `git status` 和实际提交。核对 Issue #13、`services/*` workspace、PB-002 的 `Memory`／`SyncOperation` 及 PB-008 的 Compose 和探针。以技术方案确定首版存储和健康检查范围，配对与同步 API 分别由 PB-022 和 PB-023 接入。
- [x] 在 `services/memory-hub` 建立 Fastify、TypeScript、`pg` 和独立构建／迁移命令。复用根锁文件和 Node 24 基线，用固定的 PostgreSQL 17 镜像版本。新增的配置样例只含占位值。用冻结锁文件安装并验证 Hub 包可单独构建。

## 2. 建立首版表和查询约束

- [x] 在 `001_init.sql` 建立 `hub_state`、`devices`、`notes`、`receipts`、`change_log`、`conflicts`。按技术方案定义主键、唯一约束、必要外键和索引。检查单行状态以 `vault_epoch=0`、`last_change_seq=0` 初始化。
- [x] 使用 PB-002 的合成记忆样例验证 PostgreSQL 可保存并读取规范 Markdown、事实及版本。检查有效设备关联、`revision ≥ 1`、事实数组和删除标记。用重复 `op_id`、无效关联、非法版本和含正文的删除标记验证数据库拒绝写入。
- [x] 用合成记录验证按设备／笔记 ID、按 epoch 与 `change_seq` 分页、按笔记查未解决冲突。核对索引列序与查询条件，保留与访问方式有关的索引。`hub_state` 的游标字段用于 PB-023 的事务内分配，并发回归随 push/pull 落地。[PB-023 游标交接说明](https://github.com/cicikurt/paperbridge/issues/21#issuecomment-6951915813)

## 3. 实现可重跑的迁移

- [x] 用一个 `pg` 客户端在同一事务取得 `pg_advisory_xact_lock`，读取 `schema_migrations`，按序执行待应用 SQL，并记录版本、校验值和时间。使用真实 PostgreSQL 验证空库执行成功，版本和表结构均存在。
- [x] 重跑同样的迁移得到成功退出且记录不增。用独立测试库验证并发启动只应用一次，改动已应用脚本、未知版本或 SQL 故障时退出非零。构造一个先建表后失败的测试迁移，检查表和迁移记录都已回滚。
- [x] 分开迁移角色与 Hub 运行角色。迁移角色能变更 schema，运行角色只读取健康检查所需对象。用运行身份查询和尝试建表，核对前者成功、后者被拒。实际凭证通过文件型 secrets 放在忽略目录，启动输出只保留必要状态。

## 4. 接通 Fastify 健康检查和 Compose 启动

- [x] 建立 `infra/compose.hub.yml`，用独立项目运行 `db → migrate → hub`。`db` 用 TCP `pg_isready` 检查就绪，`migrate` 成功退出后才启动 Hub。PostgreSQL 17 的数据卷挂到 `/var/lib/postgresql/data`。用 `config --quiet` 验证配置，再检查容器实际启动状态。
- [x] 实现容器内 `GET /health`，用有超时的查询确认数据库和预期 schema 已就绪。响应只包含健康状态，正常为 `200`，不可用为 `503`。关闭 Hub 时关闭连接池。用定向测试检查状态码，再从 Compose 内实际调用。
- [x] `db` 和 `hub` 默认留在内部网络，两者均无宿主端口映射。确认 Hub 能通过服务名连库，检查容器端口绑定及 `docker compose port db 5432` 无宿主映射。复查应用和数据库的日志配置，SQL 用参数传值，错误响应使用安全分类。

## 5. 用真实 Compose 和客户端验收

- [x] **空库与失败启动。** 用新测试卷运行 `up -d --build`，检查 `db` 健康、迁移退出 `0`、`/health` 返回 `200`。用另一份隔离测试配置触发迁移失败，确认非零退出，Hub 不进入就绪状态。
- [x] **重复启动与持久性。** 写入合成设备和笔记，记下迁移版本及样例值。执行 `docker compose run --rm migrate`，再 `down`、`up -d` 重建容器并复用命名卷。检查迁移记录数量、笔记和版本保持一致。验收使用保留卷的 `down`。
- [x] **数据库隔离与日志。** 从相同 Compose 网络验证可访问 PostgreSQL，宿主检查该项目无 `5432` 映射。用合成正文标记触发一次受控的数据库约束错误。查看 Hub、迁移和 PostgreSQL 日志，核对日志和响应均无标记、凭证或连接串。
- [x] **健康状态恢复。** 保持 Hub 在运行，仅停止 `db`。从 Hub 容器查询 `/health`，应在配置的时限内返回 `503`。启动数据库并等待就绪，确认健康恢复为 `200`，合成笔记仍能读回。
- [x] **Hub 停机时双端本机资料仍可用。** 先在普通 Chrome 扩展和普通 Android APK 分别准备本机合成资料。停掉验收用 Hub 项目，从两端正常入口查找、编辑并重新打开。记录保存结果和证据，确认本机操作无需健康端点响应。

## 6. 回归与交接

- [x] 开发中按改动跑 Hub 定向测试、类型检查和 lint。代码稳定后走完整 Compose 验收，再确认普通扩展与 demo 能独立构建。记录 Git 差异和 `git diff --check`。文档给出启动、重跑迁移、查看健康和保留卷停机的命令。
- [x] 写下提交、Node／PostgreSQL／Docker／Compose 版本、实测命令、测试结果和未覆盖项。交接 PB-022 的设备表和认证边界，以及 PB-023 的回执唯一性、服务端版本、epoch 和游标提交顺序。分别记录本机停机验证与后续同步验收。

## 实测记录

2026-11-17，在已有检出 `tmp/pb021-main-2cdc454` 从 GitHub 拉取 `origin/main`，基线为 `2cdc454db725f67e5309eac5ab192cf6ff7d6fd7`，切到 `codex/pb-021-hub`。初始 `git status` 只有未跟踪的 PB-021 技术方案和清单，两份均保留。逐项核对了 [Issue #13](https://github.com/cicikurt/paperbridge/issues/13)、PB-002 共享合同和 PB-008 探针。

环境：Windows、Node 24.21.0、pnpm 11.25.0；Docker Engine 29.9.2、Compose 5.6.1；容器使用 Node 24.22.3 / Fastify 5.12.8 / pg 8.23.1 和 PostgreSQL 17.11。验收用独立项目 `pb021-accept` 与 `pb021-fault`、各自的新命名卷和不知道真实身份的合成样例。

| 覆盖 | 实际命令与结果 |
| --- | --- |
| Hub 构建与回归 | `pnpm install --frozen-lockfile`、`pnpm --filter @paperbridge/memory-hub test`（先独立构建，1 项健康测试通过）、`pnpm --filter @paperbridge/memory-hub typecheck`、`pnpm lint`、`pnpm typecheck` 通过。容器编译与运行依赖均按冻结锁文件安装。本机 Docker 到 npm 的直连超时，使用 Docker Desktop 已配置的 HTTPS 代理完成镜像构建。 |
| 空库与角色 | `docker compose config --quiet`、`up -d --build`、`ps -a`：新卷 db 为 healthy、migrate 退出 0、Hub 启动；容器内 `GET /health` 返回 `200 {"ok":true}`。`schema_migrations` 仅 001，SHA-256 长 64 位。运行账号可读迁移记录，查询笔记和建表都返回 PostgreSQL 42501（权限不足）。 |
| SQL 读写与约束 | PostgreSQL 实测完整 Markdown、facts 源信息和 revision 1 与共享合成样例一致；初始 epoch、游标都为 0。重复状态行及 `op_id`、无效设备外键、版本 0、非数组 facts、有正文或事实的删除记录均被拒绝，正文和事实为空的删除标记被接受。验证笔记／设备按 ID、游标按 epoch 分页、未解决冲突按笔记查询，以及分页和部分索引的列序。 |
| 重跑、失败和并发 | `run --rm migrate` 输出 `Schema already up to date`，记录仍 1 条。故障项目给迁移目录额外挂载在建表后执行 `SELECT 1/0` 的 002；migrate 退出 1，Hub 留在 Created，业务表、迁移记录和试验表全部回滚。去掉故障挂载后在该空库并发执行两次 `run --rm --no-deps -T migrate`，仅一次应用 001。已迁移库重试 002 同样回滚。修改已应用文件或插入库内未知版本后重跑均退出 1。 |
| 网络与日志 | `docker network inspect` 显示内部网络。Hub 用服务名 `db` 连库；`docker inspect` 的 db 端口 5432 未绑定宿主，Hub 没有映射；本机 Compose 的 `port db 5432` 输出 `:0`，没有可连接的宿主地址。受控约束错误后检查 db、migrate、Hub 日志，未出现合成正文标记、三份测试密码或连接串；健康响应只有状态。 |
| 恢复与持久性 | `stop db` 后保持 Hub 运行，约 1070 ms 返回 `503 {"ok":false}`；`start db` 后返回 200。保留卷执行 `down` 再 `up -d --build`，健康恢复且同一笔记内容、版本与 1 条迁移记录均保留。 |
| Web 回归 | `pnpm test`：21 个文件 / 257 项测试通过。`pnpm build`：普通 Chrome 扩展和 demo 构建通过，未运行 Hub 构建任务。 |
| 双端本机资料 | 先在普通扩展与普通 APK 保存虚构事实，再对 `pb021-accept` 执行保留卷的 `down` 并确认没有运行容器。Chrome for Testing 153.0.8010.12 加载未经修改权限的普通 MV3 产物：查找原值、编辑、关闭浏览器并用同一测试配置重开，读到新值。API 35 AOSP 模拟器（`emulator-5556`）从桌面打开普通 APK：查找、来源详情、编辑、force-stop 后从桌面重开，读到新值和来源。见 [Chrome 截图](evidence/chrome-offline.png)、[Android 截图](evidence/android-offline.png)。 |

普通 APK 在当前基线源码构建，命令为 `apps/android/gradlew.bat -p apps/android :app:assembleDebug --offline '-Pkotlin.compiler.execution.strategy=in-process'`，附加本机已有的 `pb020-ksp-local.init.gradle` 和 `pb019-ocr.init.gradle` 读取缓存（JDK 17.0.14、Gradle 8.10.2、AGP 8.8.2、Kotlin 2.4.0、SDK 35）。APK SHA-256：`7f484df2c4221aebeb67729d2e5754a31134e36f737f698d816f04dbdcf27565`。开始仅用标准离线入口时，缺 PB-019 的 Google Maven 缓存索引；加原有本机 init script 后构建成功，没有改 Android 源码或依赖。

所有 PB-021 本机验收已执行；最终格式整理后，Hub 构建／测试／类型／lint、镜像重建和健康探查均通过，`pnpm check:deps` 无模块边界违规，`git diff --check` 与暂存差异检查通过。未运行支持手机的实机推理、正式配对／TLS 和同步 push/pull，它们属于 PB-006、PB-022、PB-023 的独立范围。本次停机结果证明当前双端的本机资料路径可用，后续接入同步后仍须再验离线编辑和重试。测试容器已用保留卷的 `down` 停止，验收卷和凭证保留在本机；未上传原始文件或真实资料。

### 复验入口

启动、健康探查、重复迁移和保留卷停机命令见 [Hub 运行文档](../../services/memory-hub/README.md)。复验使用自己的全新项目名和独立测试卷，别指向已有数据。容器内数据库测试入口如下（`$hub` 与运行文档相同，PowerShell 当前目录是仓库根目录）：

```powershell
$mounts = @(
  '-v', "${PWD}/services/memory-hub/test/postgres-check.mjs:/app/services/memory-hub/postgres-check.mjs:ro",
  '-v', "${PWD}/packages/test-fixtures/android-memory.json:/app/services/memory-hub/fixture.json:ro"
)
docker compose @hub run --rm --no-deps -T @mounts migrate node postgres-check.mjs seed
docker compose @hub run --rm --no-deps -T @mounts hub node postgres-check.mjs roles
docker compose @hub run --rm migrate
docker compose @hub down
docker compose @hub up -d
docker compose @hub run --rm --no-deps -T @mounts migrate node postgres-check.mjs verify
```

`seed` 只在空库运行，`verify` 可反复运行。故障库可给 migrate 服务挂载只读的测试迁移目录（目标 `/app/services/memory-hub/migrations`），目录中复制原始 001，再加入建表后出错的 002；用 `ps -a` 和 `psql` 确认退出和回滚。修改 001 或注入未知版本的复验也只用该故障库。

### 下游交接

- **PB-022**：`hub.devices` 提供设备 ID、展示名及撤销时间。新增认证时从验证过的设备凭证取得设备身份。给运行角色补对应的最少权限，保留迁移角色对 schema 的所有权。
- **PB-023**：`hub.receipts.op_id` 全局唯一，重放前核对设备、epoch 和请求摘要；服务端 bigint 版本独立于客户端本机版本。写入先在事务锁定单行 `hub_state`，核对 epoch 并推进游标，然后随镜像、事件、回执一起提交；不使用自增序列作为同步游标。真实同步 API、配对认证与 TLS 留待对应 Issue 验收。
