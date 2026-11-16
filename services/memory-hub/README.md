# Memory Hub

此目录是可选的本地 Memory Hub 服务入口。[PB-008](../../issues/PB-008.md) 接手局域网和 TLS 验证，[PB-021](../../issues/PB-021.md) 接手服务与持久化。

`Dockerfile.pb008` 构建单一的 `GET /v1/connection-check` 探针。它通过 Compose 挂载的临时凭证文件验证 Bearer 请求，仅返回连接状态，不处理记忆或数据库。启动与清理见 [PB-008 复现手册](../../team-doc/PB-008/RUNBOOK.md)。

`.env.example` 为后续正式 Hub 预留监听地址、端口和 PostgreSQL 连接串。
