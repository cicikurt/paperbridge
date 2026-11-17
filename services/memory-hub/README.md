# Memory Hub

PB-021 提供可选的本地 Hub。它使用 PostgreSQL 保存结构化记忆所需的表，目前仅开放内部 `GET /health`。普通 Chrome 扩展、demo 和 Android 的本机保存可独立运行。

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

配对与认证由 PB-022 接入，同步 API 由 PB-023 接入。原有的 [PB-008 独立连接探针](../../team-doc/PB-008/RUNBOOK.md) 仍单独运行。
