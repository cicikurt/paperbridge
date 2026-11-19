# Memory Hub

可选的本地 Hub 使用 PostgreSQL 保存结构化记忆。内部 `GET /health` 提供就绪检查；PB-022 提供 HTTPS 配对和设备认证；PB-023 提供带版本、幂等回执和分页的同步 API。普通 Chrome 扩展、demo 和 Android 的本机保存可独立运行。

从仓库根目录执行。为这个实例在已忽略的 `secrets/memory-hub/` 准备三个非空、单行的密码文件：`db-password`（数据库引导）、`migrate-password`（建表迁移）和 `hub-password`（运行）。每份使用不同的随机值。Linux 本机可用私有目录权限限制宿主访问；Docker Compose 文件挂载须允许各容器用户读取分配给它的文件。不要在日志、命令参数或版本库中粘贴密码。首次创建数据卷时建立角色；复用卷时继续用同一套凭证。

```powershell
Copy-Item services/memory-hub/.env.example services/memory-hub/.env
$hub = @('-p', 'paperbridge-hub', '-f', 'infra/compose.hub.yml', '--env-file', 'services/memory-hub/.env')
docker compose @hub config --quiet
docker compose @hub up -d --build
docker compose @hub ps -a
docker compose @hub exec -T hub node -e "fetch('http://127.0.0.1:3000/health').then(async r => console.log(r.status, await r.text())).catch(() => process.exit(1))"
docker compose @hub run --rm migrate
docker compose @hub down
```

样例中的相对 secrets 路径以 `infra/` 为基准，也可在本地 `.env` 中指定绝对路径。Linux 或 macOS 可直接将同一组参数传给 `docker compose`。如果构建环境需要代理，先运行 `docker compose @hub build --build-arg HTTPS_PROXY=<代理> hub`，再运行 `docker compose @hub up -d --no-build`。数据库和 Hub 均无宿主端口。`down` 保留命名卷，复用项目名可重新打开原库。

`/health` 返回 `200 {"ok":true}` 或 `503 {"ok":false}`；检查数据库连接、应用所需表及迁移记录。每次连接或查询的超时为 1 秒。迁移记录不匹配时，请检查镜像、原卷和 SQL 版本；保留原卷，修正后重新执行迁移。已执行的 SQL 文件保持原样，新增迁移使用后续编号。

开发命令：`pnpm install --frozen-lockfile`、`pnpm --filter @paperbridge/memory-hub build`、`pnpm --filter @paperbridge/memory-hub test`。直接运行 `start` 或 `migrate` 时，按角色提供 `PGHOST`、`PGDATABASE`、`PGUSER`、`PG_PASSWORD_FILE`，可另设 `PGPORT`。

## 清空同步库

在 Hub 宿主机使用目标实例的 Compose 项目与环境文件，先确认项目名和数据库，再用管理角色查看库状态。

```powershell
docker compose @hub run --rm --no-deps -T migrate node dist/pairing-admin.js vault-status
docker compose @hub run --rm --no-deps -T migrate node dist/pairing-admin.js clear-vault --expected-epoch <E> --confirm-clear-vault
docker compose @hub run --rm --no-deps -T migrate node dist/pairing-admin.js vault-status
```

把 `<E>` 替换为状态命令返回的当前 `vaultEpoch`。成功后旧代际的镜像、事件、回执和冲突均被清空，代际加一，游标计数与配对身份保留。若未收到命令结果，先查状态。再次使用原代际会被拒绝，避免清掉新代际后来写入的数据。

设备在收到新代际后停止旧同步，用户确认清理本机关联副本后可重新启用接收。仍离线的设备可能保留旧值，导出文件和备份由其持有者管理。

HTTPS 部署、配对码与设备撤销见 [PB-022](../../team-doc/PB-022/README.md)。同步使用相同的 `Bearer` 认证：

- `POST /v1/sync/push` 接收共享 `SyncOperation`，成功返回 Hub 版本及字符串游标。一次请求最多 1 MiB。
- `GET /v1/sync/pull?vaultEpoch=0&after=0&limit=20` 返回一致快照中的当前镜像。`limit` 为 1–50，默认 20；`after` 默认 `0`。
- 已发送操作的 ID、设备、epoch 和载荷必须冻结。网络失败使用原操作重试；修改载荷须新建操作。旧 Hub 版本产生可重放冲突，删除保留空值 tombstone。
- 所有同步路由复用认证器及每分钟每代理地址 120 次、进程共 1000 次的限速。认证错误沿用 `{error}`；同步业务错误为 `{ok:false,code}`，存储失败为 `503 STORAGE_FAILED`。

详细接口、版本含义和客户端事务要求见 [PB-023](../../team-doc/PB-023/README.md) 及 [验收记录](../../team-doc/PB-023/VALIDATION-2026-11-18.md)。Chrome／Android 的联网出队与本地游标事务由 PB-024／PB-025 接入。原有的 [PB-008 独立连接探针](../../team-doc/PB-008/RUNBOOK.md) 仍单独运行。

从仓库根目录复核真实 PostgreSQL／HTTPS（使用专用 Compose 项目、合成资料与临时密码，结束时删除专用卷）：

```powershell
docker build -f services/memory-hub/Dockerfile -t paperbridge/memory-hub:pb023-acceptance .
python services/memory-hub/test/compose-sync-check.py
```

需预先具备 `postgres:17.11`、`caddy:2.11.9-alpine` 和支持 `!override` 的 Docker Compose；HTTPS 仅绑定回环端口 `18443`，客户端只信任本次导出的 CA，不修改系统证书库。
