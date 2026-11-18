# PB-022 Docker 与真实服务验收

2026-11-18，基于最新 `main` 的 `e1b514bd70c2aa887b7998fe8be7f129e0f8985d`，对已合入的 [PR #66](https://github.com/cicikurt/paperbridge/pull/66) 补齐完整镜像重建、真实数据库与 TLS 部署验收。关联 [PB-022 #17](https://github.com/cicikurt/paperbridge/issues/17)。

## 修正范围

| 文件 | 原因与改动 | 验证 |
| --- | --- | --- |
| `infra/compose.pairing.yml` | 仅连接 `internal` 网络的 Caddy 在本机 Docker 上没有实际宿主端口绑定，8443 不可达。给 Caddy 增加 `gateway` 网络，同时保留私网固定代理地址；Hub 和 PostgreSQL 仅连接私网。 | 经 Caddy 的回环 HTTPS 可达，Hub／数据库无宿主端口绑定；直连 Hub 伪造转发协议返回 403。 |
| `services/memory-hub/test/tls.test.mjs` | OpenSSL 3.5.7 拒绝 `-days -1`。改用临时 CA 配置及明确的过去起止日期生成已过期测试证书；测试结束清理临时密钥。 | 16 项 Hub 测试通过；真实 TLS socket 验证未知 CA、错误主机身份和过期证书拒绝。 |

## 环境与完整镜像

| 项目 | 实际值 |
| --- | --- |
| 宿主 | Windows；Node v24.21.0；OpenSSL 3.5.7；Python 3.13.2 |
| 容器环境 | Docker Desktop Linux engine 29.9.2；Compose v5.6.1；linux/amd64 |
| 服务 | PostgreSQL 17.11；Caddy 2.11.9；镜像内 Node v24.22.3 / OpenSSL 3.5.9 |
| 构建工具 | 正式 `services/memory-hub/Dockerfile`；锁定 pnpm 11.25.0 |
| 专用镜像 | `paperbridge/memory-hub:pb022-acceptance` |
| 镜像 ID | `sha256:2d97822352947b88230e9106ea558591396501e156d284234bfd6130d133e511` |
| 独立 Compose 项目 | `pb022-full-image-check` |

从仓库根目录执行，使用 Docker Desktop 当前的本地代理地址：

```powershell
docker build --no-cache --progress=plain `
  --build-arg HTTPS_PROXY=http://http.docker.internal:3128 `
  -f services/memory-hub/Dockerfile `
  -t paperbridge/memory-hub:pb022-acceptance .
```

构建退出码 0：按锁文件重新安装依赖、编译 Hub、离线安装生产依赖、复制编译产物和迁移文件至最终镜像均通过。Node 基础镜像使用本机已有摘要 `sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5`；各安装与编译步骤未复用构建缓存。

验收叠加正式 `compose.hub.yml`、修正后的 `compose.pairing.yml` 与临时测试 override。override 将 Hub／migrate 指向上述新镜像，只给临时管理容器挂载验收脚本及私密输出目录。两个服务的实际镜像 ID 均一致、运行用户均为 `node`，**没有挂载本机 `dist` 或迁移目录**。

## 实测结果

| 场景 | 结果 |
| --- | --- |
| 001／002 实际迁移与校验和 | 新卷启动成功，健康检查 200；重复迁移返回空列表；传入被篡改的校验和被拒，原迁移记录保持有效。 |
| 同码并发兑换 | 实际数据库函数的并发请求恰好一个成功、另一个 401；真实 HTTPS 并发再测为一份 201、一份 401。 |
| 错误、过期和重放的配对码 | 实际 SQL 路径均拒绝；HTTPS 已消费码重放返回 401。 |
| 运行与管理角色 | 运行角色签发码和撤销设备的 SQL 均因权限不足被拒；实际管理入口可以发码、列设备和撤销。 |
| 配对事务回滚 | 测试库触发器故意让创建设备失败，码的消费标记仍为空；移除触发器后，同一码兑换成功。 |
| 凭证持久化与认证 | 数据库存 token 摘要；真实 HTTPS 下无／错误／撤销／过期凭证为 401，有效凭证为 200。 |
| Caddy 与证书 | 不信任本轮 CA 时客户端拒绝握手；错误服务名被 Caddy 在 TLS 阶段拒绝；使用正确 CA 和 `localhost` 可访问。未修改系统证书库。 |
| 证书身份与过期 | 独立真实 TLS socket 测试断言主机名不符为 `ERR_TLS_CERT_ALTNAME_INVALID`，过期证书为 `CERT_HAS_EXPIRED`；该项的数据库为模拟。 |
| 真实容器 CLI | `node dist/pairing-admin.js issue-code /evidence/cli-code.json` 发码后经 HTTPS 配对成功；`list` 可见设备名称且不含 token／码；`revoke <deviceId>` 后，其 token 立即返回 401。 |
| 输入与限速 | 额外字段 400，超限 body 413；重启 Hub 后，同一来源连续 11 次错误配对为前 10 次 401、最后一次 429。 |
| 代理与网络边界 | 直连 Hub 伪造 `X-Forwarded-Proto: https` 返回 403；Hub／数据库没有宿主端口绑定；Caddy 仅发布 `127.0.0.1:8443`。 |
| 重启数据库与 Hub | 有效凭证继续通过；已撤销／过期凭证及已消费码仍拒绝；实际 CLI 撤销的设备在重启后仍为 401。 |
| 日志及清理 | 服务日志未发现本轮生成的配对码、token 或密码；专用容器、卷、网络、密码与凭证文件、导出的 CA 均已清理。 |

## 命令与复核步骤

本机 Git checkout 为 `D:/projects/paperbridge/tmp/pb023-main-e4312f8`。临时脚本与输出留在已忽略的 `D:/projects/paperbridge/tmp/pb022-full-image-check/`，其中 `RESULTS.txt` 仅记录不含秘密的通过结果。密码和凭证仅在受限 ACL 的临时目录生成并于验收后删除。

```powershell
# 在当前 checkout 编译并运行定向回归；复用本机已有同版本依赖
node D:/projects/paperbridge/tmp/pb021-main-2cdc454/node_modules/typescript/bin/tsc --project services/memory-hub/tsconfig.json
node D:/projects/paperbridge/tmp/pb021-main-2cdc454/node_modules/eslint/bin/eslint.js services/memory-hub/test/tls.test.mjs
node --test services/memory-hub/test/*.test.mjs

# 新镜像的真实服务验收，退出码 0
python D:/projects/paperbridge/tmp/pb022-full-image-check/run_check.py
git diff --check
```

换环境复核时，按以下顺序执行表中场景：

1. 准备独立项目名、新测试卷及三个不同的随机密码文件；用正式 Dockerfile 构建独立标签，在两个服务中使用同一新镜像。
2. 启动正式 Compose 与 pairing overlay，导出 Caddy 公有根证书，仅供该测试客户端信任；核对镜像 ID、用户、挂载和端口。
3. 用迁移角色运行管理 CLI；用运行角色执行并发兑换、错误／过期／重放、权限和回滚场景。只在专用测试库注入故障与过期数据。
4. 经实际 HTTPS 验证配对、设备认证、输入拒绝与撤销；重启数据库／Hub 后复验，再验限速。
5. 扫描日志后对专用项目执行 `down --volumes --remove-orphans`，删除本轮秘密与公有 CA，检查没有遗留的专用容器／卷／网络。

PB-022 的 Hub 接口、管理 CLI、真实 SQL 和回环 TLS 部署验收已完成。Chrome／Android 配对界面和安全凭证保存属于后续客户端接入；LAN、真机与同步 push／pull 不由本记录证明。同步写事务内的撤销竞态检查仍由 PB-023 负责。
