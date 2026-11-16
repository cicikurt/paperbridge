# PB-008 Milestone 与 Coding Agent 待办

按 [Issue #8](https://github.com/cicikurt/paperbridge/issues/8) 和 [技术方案](README.md) 执行。本轮顺序为 **Caddy／Compose 回环验证 → 证书与认证 → 限定局域网入口 → Chrome 扩展与 Android 模拟器验收**。真机放到最后。每项以实际入口的可复现证据勾选。此前的 Node 回环实测可作定位参考。

2026-11-16：本轮按用户决定先使用 Android 模拟器。Chrome 和 AVD 均走下文注明的回环路径。第 2、6 节的真实演示网与真机验收继续保留。操作命令见 [复现手册](RUNBOOK.md)。

## 1. 从 Caddy／Compose 打通 Hub 探针

- [x] **核对基线与环境**。查看最新工作树、`git status --short`、`infra/`、`services/memory-hub/` 及两个客户端现有入口。记录 Docker／Compose 版本，核对 `8443/tcp` 是否可用、计划使用的 LAN IP 与测试网段。工作目录、临时配置和证书数据优先放进 D 盘已忽略的 `tmp/pb008-runtime/`。
- [x] **实现只读连接检查和认证**。在 Hub 探针实现 `GET /v1/connection-check`。从本地运行配置读取临时凭证，检查 `Authorization: Bearer`。缺失或错误返回 `401`，有效返回 `200` 和 `{ "ok": true }`。客户端在诊断时手动输入凭证。日志只留状态与耗时，凭证留在源码、构建包和 URL 之外。正式配对和凭证撤销由 PB-022 接手。
- [x] **接通 Compose 与 Caddy**。复用技术方案的服务路径和命令。Caddy 用 `tls internal` 反代 `hub:3000`，持久化 `/data`，关闭自动导入信任和明文重定向。首次只发布主机 `127.0.0.1:8443/tcp`，回环阶段的证书包含 URL 对应的 IP SAN。用 `docker compose config --quiet`、`up -d --build`、`ps` 和 `port caddy 8443` 核对实际运行和端口。Hub 内部端口保持未发布。 [Docker 端口映射](https://docs.docker.com/engine/network/port-publishing/)
- [x] **分别验证 TLS 和认证**。导出公开 `root.crt` 并记录指纹。宿主机 Node HTTPS 客户端和容器中的 `curl --cacert` 均确认无根在 TLS 阶段被拒绝，信任根后空／错／正确凭证为 `401 / 401 / 200`。重启 Caddy 后公开根未变，正确凭证仍为 `200`。

## 2. 限定防火墙与真正的 LAN 入口

- [ ] **准备主机防火墙**。由主机操作者核对活动网络配置、已有放行规则与 Docker 实际发布路径。需要放行时只允许选定接口、本地 LAN IP、`8443/tcp` 与指定测试来源。若现有宽泛规则仍可放行，先处理冲突或把范围外验证留为待办。
- [ ] **切换到演示 LAN 地址并复验**。Compose 改为仅绑定选定的 LAN IP，Caddy 为该 IP 签发匹配 IP SAN 的证书。用最终 LAN URL 验证证书和 `401`／`200`，核对只发布 Caddy 端口。若有独立 LAN 测试来源，分别记录允许和范围外设备的连通结果。主机或模拟器本地网络路径只能提供本环境的证据。

## 3. Chrome 扩展验收

- [x] **构建和加载实际 MV3 包**。在独立诊断模式仅声明指定 Hub 的 HTTPS `host_permissions`。请求由侧栏或其打开的扩展诊断页发起，限定已配置的 HTTPS origin 与连接检查路径。加载实际构建产物，记录 manifest、Chrome 版本和局域网权限状态。
- [x] **证书失败（回环）**。在无该根的独立 Chromium 档案中，DevTools 记录证书错误，界面未进入「已连接」，Hub 未收到应用请求。核对根指纹后，只在同一测试档案信任该根，并把信任约束为 `127.0.0.1/32`。本次没有修改 Windows 系统信任库；专用 Windows 测试账户的操作见 [复现手册](RUNBOOK.md)。
- [x] **未认证与已认证**。信任根就绪后，分别通过扩展诊断页发送无凭证、错误凭证和正确凭证的请求。前两次显示「未认证」并记录实际 `401`，正确凭证返回 `200` 并显示「已连接」。
- [x] **掉线与重连**。授权成功后停止当前 Compose 项目的 Caddy，再从扩展重新检查。确认出现可理解的「不可达／超时」，迟到结果不会覆盖状态。恢复同一服务后，使用原凭证手动重试，确认返回 `200` 并恢复「已连接」。记录前后状态和耗时。

## 4. Android 模拟器验收

- [x] **确定模拟器访问地址**。本轮使用单独的 `avd.env` 配置。宿主机仍只绑定 `127.0.0.1:8443`，AVD 访问 `https://10.0.2.2:8443`，叶证书 SAN 为 `10.0.2.2`。该路径只覆盖本机。 [Android 模拟器网络地址](https://developer.android.com/studio/run/emulator-networking-address)
- [x] **安装实际 Debug APK**。复用现有 Android 工程和 `INTERNET` 权限。准备无该根和带核验过的公开根的两份调试构建，用 `adb devices -l` 选定模拟器后安装。带根构建用 Network Security Config 的 `debug-overrides` 信任该 CA，保留平台对证书链和主机名的校验，禁用明文。记录 AVD 镜像、API level、APK 和访问地址。 [Android 网络安全配置](https://developer.android.com/privacy-and-security/security-config)
- [x] **证书失败**。无该根的 APK 访问已确认可达的同一 TLS 端点。记录握手失败、应用提示及 Hub 端无应用请求，确认测试失败发生在证书校验阶段。
- [x] **未认证与已认证**。换装带根的 APK，在诊断页依次提交无凭证、错误凭证和正确凭证。确认 `401`／`401`／`200`，界面显示对应状态。记录 Android TLS 或 HTTP 结果，省略凭证。
- [x] **掉线与重连**。先取得 `200`，再停止当前测试入口的 Caddy 并触发检查。界面应在有限时间内显示「不可达／超时」。恢复同一服务后手动重试，确认再次返回 `200`、显示「已连接」，旧请求结果不会覆盖新状态。

## 5. 复查与交接

- [x] **保存本轮复现证据**。下表记录命令、版本、路由、证书指纹、`401`／`200`、重连与未覆盖的演示网场景。复查普通扩展、普通 Debug APK 和未签名 Release APK 均无 Hub 诊断入口及临时 CA。测试结束后移除本次 Compose 项目，撤销临时凭证，清理 Caddy CA 数据、隔离浏览器测试档案与临时 APK。Windows 系统信任和防火墙未改动。

## 6. 最后安排 Android 真机验收

- [ ] **保留 Issue #8 的演示网验收**。待真机可用后，在实际演示 Wi-Fi 复测证书拒绝、`401`、`200` 和掉线重连，并补齐真实 LAN 防火墙的证据。记录手机型号、系统与安装路径后更新 Issue 验收状态。

## 实测记录

工作分支 `codex/pb-008-lan-trust`，基于远端 `main` 的 `5ef5f64`。Windows x64，Docker Desktop Linux Engine 29.9.2、Compose 5.6.1、Caddy 2.11.9、Hub Node 24.22.3。公开 CA 的证书 SHA-256 指纹为 `C8:53:BE:C2:C6:8C:F0:10:6E:89:73:91:71:F3:4B:48:62:74:35:18:64:0C:05:2C:BB:2A:5E:01:61:71:02:9B`。

| 验收项 | 实际结果与证据 |
| --- | --- |
| Compose 实际发布、TLS 与认证 | `config --quiet`、`up -d --build`、`ps`、`port caddy 8443` 均通过，仅映射 `127.0.0.1:8443/tcp`，Hub 没有宿主机端口。从宿主机用 Node HTTPS 显式信任导出的 CA，验证空／错／正确凭证分别为 `401 / 401 / 200 {"ok":true}`，非探针路径 `404`；无根及 IP SAN 不匹配均在 TLS 阶段拒绝。Windows 自带 Schannel curl 对私有 CA 吊销和 IP SAN 报错；另在同一 Caddy 容器网络中用 `curlimages/curl:8.23.0` 严格测试，确认无根握手失败、`--cacert` 下的 `401 / 401 / 200`、重启后同指纹及 `200`。 |
| LAN 路径与防火墙范围 | 已核对本机 WLAN 与 Public 配置。本轮没有把端口改绑真实 LAN，也未添加防火墙规则；允许来源、范围外来源及实际局域网权限仍需演示 Wi-Fi 复测。 |
| Chrome 扩展证书失败、`401`、`200`、重连 | `pnpm build:extension:pb008` 的实际 MV3 产物，在 Chromium 153.0.8010.12 独立测试档案加载并打开实际侧栏页面。manifest 仅新增 `https://127.0.0.1:8443/*`；网络权限查询为 `prompt`，回环请求成功路径未被拦截，不能推断真实 Wi-Fi。无根为 `ERR_CERT_AUTHORITY_INVALID`（15 ms），Hub 计数不变；信任指定根后得到 `401 / 401 / 200`（441/8/9 ms）；停 Caddy 后 `ERR_CONNECTION_REFUSED`（3 ms），启动后原凭证重试为 `200`（21 ms）。 |
| Android 模拟器证书失败、`401`、`200`、重连 | `PaperBridge_API_35`，Android 15 API 35、x86_64、Emulator 37.2.13.0、Gradle 8.10.2 / JDK 17.0.14。`:app:assemblePb008` 分别生成无根与有根 APK，ADB 安装并打开独立入口。使用 `https://10.0.2.2:8443`。无根包显示 TLS 校验失败（656 ms），无 Hub 请求；换装有根包显示 `401 / 401 / 200`（692/547/30 ms）。停 Caddy 后显示不可达（2063 ms），恢复后重试 `200`（570 ms）。暂停 Caddy 时切后台，回来保留「本次检查已中止」，重新检查为 `200`。已确认凭证字段遮挡输入。 |
| 产物与回归 | Node 24.21.0、pnpm 11.25.0；冻结安装、类型检查、Lint、模块边界、42 项 Vitest、普通扩展和 demo 构建通过。用独立回环 5188 与本机 Chromium 执行现有 6 项 Playwright 用例，全部通过。普通扩展包没有 Hub 权限和入口；`:app:assembleDebug` 和 `:app:packageRelease` 通过，`aapt` 核对两个普通 APK 都不含 Hub 入口及 CA。Release APK 未签名。 |
| Android 真机与演示 Wi-Fi | 用户要求先使用模拟器，真机及实际演示网访问、范围外拒绝和 Windows 专用账户系统信任路径留待现场验收。 |
