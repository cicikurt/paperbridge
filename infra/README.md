# Infra

此目录用于存放 [Memory Hub](../services/memory-hub/README.md) 的 Compose 和部署配置，由 [PB-008](../issues/PB-008.md) 和后续 Hub 任务接手。当前 Web 构建不依赖这里的内容。

`compose.pb008.yml` 启动本机 Caddy 和只读探针，默认只发布 `127.0.0.1:8443/tcp`。配置、证书、认证与两个客户端的复现步骤见 [PB-008 复现手册](../team-doc/PB-008/RUNBOOK.md)。
