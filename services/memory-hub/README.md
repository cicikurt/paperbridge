# Memory Hub

此目录是可选的本地 Memory Hub 服务入口。[PB-008](../../issues/PB-008.md) 接手局域网和 TLS 验证，[PB-021](../../issues/PB-021.md) 接手服务与持久化。

`.env.example` 预留监听地址、端口和 PostgreSQL 连接串。后续接入服务时在本地 `.env` 填写部署配置。容器和部署配置放在 [infra](../../infra/README.md)。目前没有可启动的 Hub 服务。
