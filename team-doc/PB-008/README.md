# PB-008 Hub 局域网 TLS 与设备信任技术方案

在实现分支上，启动、构建和清理命令见 [复现手册](RUNBOOK.md)，现场覆盖范围和结果见 [Milestone](MILESTONE.md)。下文保留基线调查与技术选型。

调查以远端 [`main`（`5ef5f64`）](https://github.com/cicikurt/paperbridge/commit/5ef5f64438d1dcd9dcdb8dcf85b0337dd3c9d06b) 为准。PB-008 要在演示网络验证实际 Chrome 扩展和 Android App 能通过 HTTPS 访问 Hub，并记录证书、认证、网络权限、防火墙及掉线恢复。先证明一条受认证的只读连接，再把结果交给后续 Hub 任务。 [Issue #8](https://github.com/cicikurt/paperbridge/issues/8)

## 现有代码与任务边界

| 领域 | 当前状态和承接范围 |
| --- | --- |
| Hub 与部署 | `services/memory-hub/` 只有 README 和 `.env.example`，`infra/` 只有 README。PB-008 拟建最小传输探针。正式 Fastify 服务、PostgreSQL、迁移和运行时由 PB-021 接手。 |
| Chrome | 已有 WXT MV3 扩展和实际侧栏。PB-007 已有按构建模式增配指定联网 host 的先例。PB-008 拟另设 LAN 诊断模式。 |
| Android | 已有 PB-006 的 Kotlin 诊断 APK、`INTERNET` 权限、`minSdk 26` 和 `targetSdk 35`。PB-008 拟增加独立的 Hub 连接测试入口，复用现有 Android 工程。 |
| 设备信任与同步 | 临时凭证只用于验证传输。可信初始化、一次性配对码、每设备凭证与撤销由 PB-022 完成。Chrome outbox 与 Android 同步由后续任务承接。 |

[Hub 骨架](../../services/memory-hub/README.md) · [Infra 骨架](../../infra/README.md) · [PB-021](../../issues/PB-021.md) · [PB-022](../../issues/PB-022.md) · [PB-024](../../issues/PB-024.md)

## 1. 演示拓扑与最小接口

```text
Chrome 扩展 ─── HTTPS 8443 ───┐
                             ├── Caddy → Hub 只读探针 :3000（Compose 内部）
Android App ─── HTTPS 8443 ───┘
```

1. 在团队可管理的 Wi-Fi 选定 Hub 主机的稳定 LAN IPv4，优先使用 DHCP 保留地址。Chrome 电脑与 Android 手机均使用同一个 `https://<Hub LAN IP>:8443`。核对接入点隔离、访客网络、VPN 路由以及主机防火墙。PB-008 用手动配置地址即可。
2. 建议在 `infra/` 编写独立的 Compose 探针配置。Caddy 负责本地 CA 和 TLS，`services/memory-hub` 只提供 `GET /v1/connection-check`。Docker 内网将请求从 Caddy 转发至 `hub:3000`，Hub 端口只在容器网络监听。发布端口仅绑定选定的主机 LAN IP、`8443/tcp`。探针只运行这两个服务，数据库内网与迁移在 PB-021 验收。 [Docker 端口发布](https://docs.docker.com/engine/network/port-publishing/) · [Docker Desktop 网络](https://docs.docker.com/desktop/features/networking/)
3. 客户端用 `Authorization: Bearer <临时凭证>` 访问连接检查。有效凭证返回 `200` 与固定的 `{ "ok": true }`，缺失或无效返回 `401`。日志仅记状态和耗时。凭证只在测试端手动输入，服务侧从本地忽略配置读取，保持在 URL、源码、扩展／APK 包和日志之外。用完撤销临时凭证。TLS 验证服务身份，Bearer 验证请求权限。

## 2. 证书与客户端配置

### Caddy 与主机

使用 `tls internal` 为实际 LAN IP 签发包含该 IP 的证书。以下为待落地的 Caddyfile 结构。`PB008_HUB_HOST` 使用实际 LAN IP，`hub` 为 Compose 服务名。将 Caddy `/data` 持久化到受限的本地目录，重启复用同一 CA。停止探针时保留该目录供重试，结束实验后按环境清理。 [Caddy 本地 HTTPS](https://caddyserver.com/docs/automatic-https#local-https) · [Caddy tls internal](https://caddyserver.com/docs/caddyfile/directives/tls) · [Caddy 容器用法](https://caddyserver.com/docs/running#docker-compose)

```caddyfile
{
    admin off
    auto_https disable_redirects
    skip_install_trust
}

https://{$PB008_HUB_HOST}:8443 {
    tls internal
    reverse_proxy hub:3000
}
```

只导出公开的 `/data/caddy/pki/authorities/local/root.crt`，由操作者通过可信渠道核对证书指纹后部署信任。私钥留在 Caddy 数据目录。客户端连接时检查根、完整证书链、有效期和 URL 对应的 IP SAN。改 IP 后更新证书地址与两端配置，再重复验证。如果根证书变化，两端重新核对并部署新根。主机防火墙入站限定实际 LAN 接口、本地 IP、`8443/tcp` 与测试设备 IP 或演示网段，核查现有宽泛规则是否也能放行。用一台允许的设备和一台范围外设备验证可达性。 [Windows 防火墙规则](https://learn.microsoft.com/powershell/module/netsecurity/new-netfirewallrule)

### Chrome 扩展

- 用独立诊断构建模式声明单一 Hub host 的 `host_permissions`，例如 `https://192.168.1.50/*`。扩展侧的 `fetch` 固定到配置的 HTTPS origin（含端口）与连接检查路径，拒绝重定向和由网页传入的任意地址。真实侧栏或其打开的扩展诊断页发起请求。检查最终 manifest 和测试 Chrome 的局域网许可、站点权限或管理策略。 [Chrome 跨域请求](https://developer.chrome.com/docs/extensions/develop/concepts/network-requests) · [Chrome 匹配模式](https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns) · [Chrome Local Network Access](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access)
- 先在专用测试账户中验证未信任时失败，再由操作者把已核对的根证书导入 Windows `CurrentUser\Root`。该证书信任会影响该 Windows 用户下的其他应用，独立 Chrome profile 本身无法限定系统信任范围。报告实验使用的证书标识，结束后按对应指纹移除临时根。用同一份扩展重跑成功用例和无认证用例。 [Windows Import-Certificate](https://learn.microsoft.com/powershell/module/pki/import-certificate) · [Chrome Root Store](https://www.chromium.org/Home/chromium-security/root-ca-policy/)

### Android App

- 在 PB-008 诊断用 Debug 构建内用 Android Network Security Config 的 `debug-overrides` 信任单独的 `@raw` Hub CA，保留平台的证书链和主机名校验，明确关闭明文。经 Debug source set 合并现有 manifest。只把核验过的公开 CA 放入本地调试资源，正式包排除诊断用 CA 与探针入口。保留一个无该 CA 的构建以复现拒绝。 [Android Network Security Config](https://developer.android.com/privacy-and-security/security-config)
- 复用当前的 `INTERNET` 和 `targetSdk 35`。若后续提升到 37 或更高，在 Android 17 重新验证 `ACCESS_LOCAL_NETWORK` 的声明、运行时授权及拒绝。用真实手机连接演示 Wi-Fi 验收。模拟器可以先排查 APK 和页面状态，其 `10.0.2.2` 只是主机回环的特殊地址，若用于独立实验须使用与其匹配的证书。 [Android 局域网权限](https://developer.android.com/privacy-and-security/local-network-permission) · [模拟器网络](https://developer.android.com/studio/run/emulator-networking)

## 3. 实施顺序与验收

先核对地址和端口，再落地探针与 Compose。确认 Docker Desktop 的 Linux 引擎可访问，检查镜像及数据盘实际落点，配置、证书和可控构建产物放在 D 盘已忽略的 `tmp/pb008-runtime/`。共享 Docker Desktop 磁盘设置属于本机运维。 [Docker Desktop 存储设置](https://docs.docker.com/desktop/settings-and-maintenance/settings/)

以计划中的 `infra/compose.pb008.yml` 为例，CLI 从仓库根目录执行。`pb008.env` 保存本机 LAN IP 和相关路径。Hub 凭证使用单独的本地服务配置，避免把完整 Compose 插值输出作为验收日志。以下命令在对应文件落地后使用。

```powershell
$pb008Compose = @('-p', 'paperbridge-pb008', '--env-file', 'tmp/pb008-runtime/pb008.env', '-f', 'infra/compose.pb008.yml')
docker compose @pb008Compose config --quiet
docker compose @pb008Compose up -d --build
docker compose @pb008Compose ps
docker compose @pb008Compose port caddy 8443
docker compose @pb008Compose cp caddy:/data/caddy/pki/authorities/local/root.crt tmp/pb008-runtime/root.crt
```

确认只有 Caddy 发布选定 LAN IP 的 `8443/tcp`。以 `curl.exe --cacert <root.crt> https://<Hub LAN IP>:8443/v1/connection-check` 先核对 `401` 与 TLS，再在应用诊断页手动输入临时凭证完成认证检查。

| 顺序 | 复现动作 | 通过证据 |
| --- | --- | --- |
| 1. 主机准备 | 确认 LAN 地址和子网，核对端口占用、实际 Docker 发布、Caddy 签发证书与防火墙范围。 | 记录地址、端口、测试网段、版本和公开 CA 指纹。应用只需要访问指定 HTTPS 端口。 |
| 2. Chrome 实测 | 从实际扩展入口依次测试无信任、正确 CA 加无效凭证、正确 CA 加有效凭证。 | DevTools 中证书错误止于 TLS，未认证收到 `401`，授权得到 `200` 且页面显示已连接。记录 host permission 与实际 LNA 表现。 |
| 3. Android 真机实测 | 在相同 Wi-Fi 用无该根和有该根的 Debug APK 重跑三种场景。核对包内信任配置与实际访问地址。 | 记录 APK 版本、设备／系统、证书失败、`401` 和 `200`。复制运行路径给下一位测试者。 |
| 4. 网络与身份反例 | 在确认能到达同一 TLS listener 的前提下，用不匹配的名称或 IP 验证拒绝。再从防火墙范围外验证连接受限。 | 名称或 IP 失配止于 TLS，防火墙受限表现为不可达。区分证书失败、权限和网络错误。 |
| 5. 掉线与恢复 | 暂停 Hub 或断开测试端网络，待本次请求超时后恢复网络，再由用户点击「重试」。 | 两端从「连接中」进入明确的「不可达／超时」状态，恢复后凭证仍有效时返回「已连接」。迟到响应不会覆盖当前状态，断线时本地功能可用。 |

Chrome 的 `fetch` 可能只返回通用网络错误。验收时从 DevTools 区分证书、权限和连接问题，界面提示应与可观察信息一致。Android 记录 TLS 异常及 HTTP 状态。保存复现命令、manifest 或 APK 信息、脱敏日志、两端状态和未覆盖项。Docker、curl 和模拟器的结果可作为定位证据，Issue #8 的双端验收以实际扩展和目标手机为准。

## 本次调查实测

- 已拉取 `5ef5f64` 的独立 checkout。本机 Windows x64 可访问 Docker Desktop Linux Engine `29.9.2`，Compose 为 `5.6.1`。检测到 Chrome `157.0.8103.78`、Node `24.21.0` 和 D 盘 ADB `37.0.1`。Docker 引擎报告 `/var/lib/docker`，Windows 侧虚拟盘落点仍待核对。
- 在 D 盘用 OpenSSL 临时 CA、Node HTTPS 探针与 Python TLS 客户端测试 `127.0.0.1`。正确信任根和有效凭证得到 `200`，缺失或错误凭证得到 `401`，缺根和 IP SAN 不匹配均在 TLS 阶段被拒绝。停止探针后连接被拒绝，使用相同证书与端口重启后恢复 `200`。测试证书只传给本次客户端，探针已退出。
- 上述结果是回环链路证据。Caddy 与 Compose 联调、演示 Wi-Fi、防火墙、Chrome 扩展和 Android 真机均待执行。
