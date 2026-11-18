# PB-022 配对与设备认证

先做可信本地初始化，再开放 TLS 配对；不依赖模型下载。本实现是 Hub 接口与管理 CLI，尚不是 Chrome/Android 的消费级配对界面。

## 接口与秘密

- 本地管理员用 `paperbridge_migrate` 数据库角色运行 `pairing-admin issue-code <新的私有文件路径>`。文件含一次性配对码，有效最多 5 分钟；不输出到终端或日志。已有文件不会覆盖。POSIX 使用 0600；Windows 必须由操作者选择仅本人可访问的目录，0600 不等于 Windows ACL 隔离。
- 客户端在可信 TLS 下 `POST /v1/pair`，JSON 仅接受 `{code, displayName}`。成功返回 `{deviceId, token, tokenExpiresAt}`，客户端只能私密保管；响应 `Cache-Control: no-store`。没有自动保存到浏览器同步或页面。
- 配对码与 token 均为 32 个安全随机字节的 base64url 字符串。数据库仅保留 SHA-256 摘要。每设备 token 有效 30 天，过期重新配对；本实现没有 refresh endpoint。
- `GET /v1/device` 使用 `Authorization: Bearer <token>`，返回认证得到的 `{deviceId}`。错误、撤销或过期凭证统一 401；明文或不可信代理 403；限速 429；超限 body 413；服务错误不输出 SQL 或凭证。
- 管理 CLI `list` 仅列设备信息；`revoke <deviceId>` 标记撤销，下次认证拒绝。撤销无法擦除设备已有副本，也不撤回已开始的请求。

在服务目录执行（PG 环境与密码文件沿用 PB-021 配置）：

```text
pnpm build
pnpm migrate
pnpm pairing-admin issue-code <new-private-output-path>
pnpm pairing-admin list
pnpm pairing-admin revoke <device-id>
```

`PGUSER=paperbridge_migrate` 只用于迁移和本地管理，不交给网络服务。网络服务保持 `paperbridge_hub`。CLI 不是匿名初始化网页。文件写入与 DB commit 不是跨资源崩溃原子事务：中断或结果不确定时先撤销/核实并签发新码，不假定旧文件必定可用。不要将秘密文件放进仓库、共享目录、聊天或截图。

## 事务与 #21 集成

新增 `002_pairing.sql`，不修改 `001` 或同步业务表。配对在同一事务中有条件消费码、创建设备和摘要凭证；任一步失败 rollback。坏连接不回池。

`createHub()` 返回带 `authenticate(request)` 的 app：#21 的所有同步路由应调用它取得身份，不能信任 payload 的 deviceId。它与 `/v1/device` 共享同一限速器。独立 `createAuthenticator(pool, options)` 仅在进程初始化时创建，不能每请求重建以绕过限速。写事务内还应检查撤销状态，处理认证后、提交前的竞态。

运行角色可以消费已有码并创建凭证，但不能签发码或撤销设备。管理角色拥有这些本地管理权限。固定窗限速在单进程内生效；代理后的请求共享该代理 IP 配额，多实例分布式限速不在本实现保证中。

## TLS 配置

`infra/compose.pairing.yml` 与 `compose.hub.yml` 叠加：只发布 Caddy 的 8443，默认绑定 127.0.0.1；Caddy 同时连接 gateway 与内部网络，以便宿主访问发布端口。Hub/DB 不发布端口，只连接内部网络。Caddy 覆盖转发协议为 HTTPS，Hub 仅信任明确配置的 Caddy socket IP。不要设置 Fastify 全局 trustProxy 或把任意 X-Forwarded-Proto 当认证。

```text
docker compose -f infra/compose.hub.yml -f infra/compose.pairing.yml config --quiet
docker compose -f infra/compose.hub.yml -f infra/compose.pairing.yml up -d --build
```

环境变量：`PB_HUB_SECRET_DIR` 见 PB-021；`PB_HUB_HOST=localhost`、`PB_HUB_BIND=127.0.0.1` 为默认值。默认私网 `172.30.22.0/24`、Caddy 地址 `172.30.22.10`；如果冲突，成对调整 `PB_HUB_SUBNET` / `PB_HUB_PROXY_IP`。`PB_TRUSTED_PROXY_ADDRESSES` 由 overlay 设置，普通 standalone 默认不信任任何代理。

先在回环验收后再评估 LAN。Caddy 使用内部 CA，不自动安装系统信任；客户端必须通过已验证的私密渠道取得正确 CA 并核对证书身份，不能关闭证书校验。不要暴露 CA 私钥或数据库密码。现有 PB-008 的真实 LAN 证据只属于当时探针，不自动继承为本模块验收。

参考：[Fastify HTTPS 与 trustProxy](https://fastify.dev/docs/latest/Reference/Server/)、[Node HTTPS 证书校验](https://nodejs.org/api/https.html)。

## 验收记录与后续接入

实施与验收完成项见 [MILESTONE.md](MILESTONE.md)；2026-11-18 已补齐完整 Docker 镜像重建、真实 PostgreSQL 并发／回滚／权限／重启和 Caddy 回环 HTTPS 的证据，详见 [验收记录](VALIDATION-2026-11-18.md)。Chrome/Android 配对界面和安全凭证保存属于后续客户端接入，真实 LAN 与设备验收单独记录。
