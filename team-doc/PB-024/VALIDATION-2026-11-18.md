# PB-024 实测与交接

2026-11-18。从远程 `origin/main` 的 `abf960ffbfd414310ebd245b29754b03b1da3748` 创建 `codex/pb-024-chrome-sync`。外层目录没有 Git 元数据，本次复用已有调查 checkout `D:/projects/paperbridge/tmp/pb024-main-42e10ce`，保留原有 PB-024 方案文件。远程 [Issue #23](https://github.com/cicikurt/paperbridge/issues/23) 开工时为 open，正文与本期范围一致，无评论。PB-022 PR #66／#68 和 PB-023 PR #69 均在基线历史中。

## 实现

- 扩展设置提供 HTTPS 配对、独立的接收授权、暂停和手动同步。记忆列表提供逐笔批准及发送预览。生产包声明可选 HTTPS 范围，默认安装无网站授权。离线评估包沿用原有隔离权限，并跳过同步调度。
- IndexedDB 升级为 v3。旧 outbox 迁为未绑定意图。普通保存先写本机，已批准记忆在同一事务里更新文档、投影、任务授权和待发记录。发起网络请求前持久化完整操作。同笔记的后续编辑合并到独立意图。
- 回执只确认匹配的冻结请求。Hub revision、笔记本机 revision、候选 revision、Hub epoch、本机清库 generation 和 pull cursor 分别保存。接收页在一个事务更新镜像、候选、投影、任务和游标。
- 网页规划、模型输入与提案、执行前复验、规则计算与 PDF 来源复验共用可填写视图。冲突仍可在 Memory 审查。清本机时同时停同步、推进本机 generation 并清空游标和队列。来自旧代际或身份的响应无法提交。
- PB-025 与 PB-026 接手时可沿用已有 v1 合同。Android 对应实现需独立保存版本和游标。冲突候选与发送基线分别保存，候选的版本不会替换基线。整库清除由本机 generation 与 Hub epoch 分别管理。

## 本地验证

| 命令 | 观察结果 |
| --- | --- |
| `pnpm install --frozen-lockfile --store-dir D:/projects/paperbridge/tmp/cache/pnpm-store` | 退出码 0。首次离线尝试缺少 registry 元数据，随后按锁文件安装和供应链检查通过。 |
| `pnpm contracts:generate` | 退出码 0。三份生成物与 Git 基线内容一致。 |
| `pnpm typecheck` | 退出码 0。 |
| `pnpm exec vitest run --pool=threads` | 32 个文件，408 项通过。覆盖升级回滚、冻结重试、回执落盘失败、分页原子性、大字符串游标、冲突、清库晚到结果及鉴权与权限错误。 |
| `pnpm lint` / `pnpm check:deps` | 均退出 0。公共查证模块不可依赖 Hub 凭证、同步实现或私人记忆模块。 |
| `pnpm build` | 扩展和 demo 均成功。Chrome 产物为 `apps/extension/.output/chrome-mv3`，manifest 没有永久 host 或 storage 权限。Vite 保留 PDF 相关大 chunk 的打包提示。 |
| `pnpm test:e2e` 与定向重跑 | 完整运行 18 项通过，PDF 用例超时。修复同步关闭时仍发送空状态通知的问题后，重新打包，PDF、隐私出口和生产权限三项定向重跑均通过。两轮合计覆盖 19 项。 |
| 离线分发模式 | 在 `NODE_ENV=production` 下构建 `chrome-mv3-offline`，manifest 通过现有离线分发校验器。生产产物仍在原路径。 |

环境为 Windows，Node 24.21.0，pnpm 11.25.0，WXT 0.21.5，Vite 8.3.8，Playwright 1.65.1。浏览器回归使用 D 盘既有 Chrome for Testing 153.0.8010.12。锁定的浏览器下载未用于该轮运行。Playwright 在普通执行沙箱遇到 `spawn EPERM`，通过批准后的独立浏览器进程和回环 demo 运行。

## 回环 HTTPS

```powershell
docker build --progress=plain --build-arg HTTPS_PROXY=http://http.docker.internal:3128 -f services/memory-hub/Dockerfile -t paperbridge/memory-hub:pb024-acceptance .
```

Docker Desktop Engine 29.9.2，Compose 5.6.1，PostgreSQL 17.11 与 Caddy 2.11.9。正式镜像构建退出 0，镜像 ID 为 `sha256:8dbd94b33dd9ccbbdc57a5ec7def0b261a5deaf3f7a0f72d331cd48a794b96e2`。Compose 项目 `pb024-chrome-check` 使用专属卷和三份测试密码，Hub 和迁移进程在镜像内以 `node` 运行。数据库记录有 001／002／003。Caddy 只发布 `127.0.0.1:19443`，Hub 和 PostgreSQL 无宿主端口。

| 层级 | 实测 |
| --- | --- |
| 正式 Chrome 包、空白 profile | Chrome 报告默认 origins 为空。回环 HTTPS 在未受信时返回 `ERR_CERT_AUTHORITY_INVALID`。在隔离 profile 写入对应公开根证书后，正确主机返回 200，错误主机仍拒绝。所有证书验证均启用。 |
| Chrome＋正式 Hub，限定 host 的夹具 | 两个独立 profile 加载同一构建的业务代码，夹具 manifest 预先授予 `https://localhost/*`。运行真实侧栏页面、后台 worker 和浏览器 IndexedDB。通过显式配对、只批准 A、往返同步、浏览器重开后继续接收、真实撤销返回 401。状态消息没有 token。 |
| Chrome 晚到响应夹具 | 在测试 worker 拦截 fetch，先完整接收正式 Hub 的响应字节，暂缓交付。等待侧栏清本机完成后交还原状态和字节，等待该轮 worker 完成。push 回执和包含记忆的 pull 页均未回填所清资料。读取浏览器 IndexedDB 核实六张资料表清空、游标为字符串 0、本机 generation 为 1 且连接禁用。重新打开一个 profile 后，状态一致。 |
| 客户端源码＋正式 Hub，Node 与 fake-indexeddb | 通过 TLS 实际配对两台虚构设备。验证只发送批准项、双向同步、真实停服和未发编辑合并、读取实际成功回执后丢弃再以完全相同请求重试、冲突候选、无正文墓碑、清除后的迟到页与回执、设备撤销。该层使用真实网络与服务端，IndexedDB 为替身。 |

同一 Caddy 实例的公开根证书 SHA-256 指纹为 `24:E1:5A:EF:53:DA:A1:28:AE:2A:C8:D0:8C:C2:70:37:A1:97:6B:18:49:74:BE:C3:8F:FB:7F:15:8C:D7:FB:1C`。Chrome 信任限制在一次性浏览器 profile。验收后已删除该项目的容器、卷、网络、明文凭证、浏览器 profile 和临时 CA。测试端的夹具脚本和合成截图存放在忽略的 `tmp/pb024-acceptance`。发布源码无故障注入入口。

## 正式 Chrome 原生侧栏补测

在同一工作树先用 `4bd66c9` 构建补测，再重新构建有侧栏入口修复的版本。使用 Windows 上的正式 Chrome 157.0.8103.78 和独立 profile，通过工具栏 PaperBridge 图标打开右侧原生侧栏。Chrome 原生弹窗只请求 localhost。操作者亲自点拒绝与允许，DevTools 观察器只保留请求方法、接口和状态。

| 场景 | 实测 |
| --- | --- |
| 原生允许，profile 未信任测试 CA | 发出 `POST /v1/pair`，Chrome 以 `net::ERR_CERT_AUTHORITY_INVALID` 拒绝，未进入 Hub HTTP 应用层。 |
| 新的隔离 profile 点拒绝 | 侧栏显示 `Access to the selected Hub host was declined.`，网络记录的 Hub 请求数为 0。 |
| 同一隔离 profile 改点允许 | 核对公开根后只写入该 profile 的证书信任。正式 Hub 返回 `POST /v1/pair 201`，侧栏显示配对成功且同步关闭，观察窗口内没有记忆推拉。 |
| 错误主机 | 已受信 profile 访问 `https://127.0.0.1:19443/health`，正式 Chrome 显示 `ERR_SSL_PROTOCOL_ERROR`。同一监听端口为 localhost 证书，不匹配该 IP。 |
| 同主机另一端口的 DOM 隔离 | 配对后的原生侧栏打开 `https://localhost:19444/health`，页面可读到健康响应。在侧栏扫描时显示 `Page access unavailable`，没有产生字段提案。 |
| 普通表单的临时授权 | 修复前，工具栏和快捷键能打开侧栏，但 Chrome 未授予当前页临时访问，操作者手点也遇到 `Page access unavailable`。最终生产包改由扩展处理工具栏点击并打开原生侧栏。用新 profile 点击工具栏后，Chrome 显示可访问当前网站，侧栏成功扫描演示表单的 6 个字段。扩展未增加站点权限。 |

补测 Caddy 回环端口为 `19443`。本轮根证书 SHA-256 为 `05:9B:2E:0E:C2:52:34:A3:C5:D4:09:21:81:80:C0:FA:BD:17:4B:7F:6C:4F:4A:DD:87:84:AE:A2:6A:EC:6C:00`。未改动系统证书库。

原生入口修改位于 `apps/extension/entrypoints/background.ts`。支持 `sidePanel.open()` 时，通过 `action.onClicked` 打开侧栏，让 Chrome 用同一次点击授予当前页的 `activeTab`。Chrome 114、115 继续使用已有侧栏入口，此轮未实测这两个版本。最终构建、类型检查和 lint 均通过，Vitest 32 个文件、408 项通过。使用相同最终生产包和隔离 Chrome for Testing 重跑完整浏览器回归，19 项通过。[Chrome activeTab 文档](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)

### 撤销可选主机权限

2026-11-18，在正式 Chrome 157.0.8103.78 的新隔离 profile 加载最终生产包。沿用同一正式 Hub 镜像，Caddy 只发布 `127.0.0.1:19443`。本轮新测试根证书的 SHA-256 为 `C4:9A:A5:75:5B:98:40:10:B6:D2:8E:1A:58:91:02:3D:32:C6:92:ED:4E:35:4A:0D:14:2D:B2:07:0F:F6:CE:7B`，信任只写入测试 profile。

| 阶段 | 实测 |
| --- | --- |
| 授权并建立联网基线 | 操作者在 Chrome 原生弹窗允许 localhost。短期码配对返回 201，扩展唯一已授予的主机范围为 `https://localhost/*`。启用同步后首次拉取和点击 Sync now 触发的拉取均返回 200。 |
| 撤销权限 | 对该测试扩展调用 Chrome 的 `permissions.remove`，返回 `true`，已授予的主机列表变为 `[]`。侧栏显示 `Hub access removed. Authorize the host to resume.`，同步入口要求重新授权。 |
| 复查联网与表单访问 | 撤权后在原生侧栏保存虚构资料，侧栏确认保存。跨过一个完整的一分钟同步间隔，约 119 秒内扩展到 Hub 的累计请求仍为 3 次，新增请求为 0。独立 HTTPS 健康检查仍返回 200。已获临时权限的演示表单仍可执行 DOM 检查。 |

脱敏网络记录为 `tmp/pb024-acceptance/native-final.jsonl`，记录接口、状态和权限范围。

## Windows 10 局域网补测

宿主机 WLAN 为 `192.168.1.11`，指定测试电脑为 `192.168.1.12`。宿主机保留原 VPN，第二台电脑走同一 Wi-Fi。正式 Hub 和 PostgreSQL 无宿主端口，Caddy 仍只发布 `127.0.0.1:19443`。测试 TCP 网关在 WLAN 地址的 `19445` 端口转发 TLS，并在转发前检查 TCP 来源是指定电脑。宿主机从范围外地址实测连接被拒绝。本轮使用网关限源，未修改 Windows 防火墙规则。

第二台电脑下载了生产包及对应公开根证书，在独立 Chrome profile 中信任该根。操作者确认访问 `https://192.168.1.11:19445/health` 得到 `{"ok":true}`，网关日志吻合。配对首次未确认时，Hub 核对旧码已过期、未消费，且没有对应的设备记录。更新短期码后，Hub 创建了 `M7-LAN-Win10` 设备。操作者启用接收后，在第二台 Chrome 的侧栏看到了从正式 Hub 拉取的虚构资料。

| 阶段 | 实测 |
| --- | --- |
| 停止专属 Hub | Caddy 返回 HTTP 502。侧栏显示等待 Hub。操作者分两次改写同一条已同步笔记，界面没有单独弹出保存提示，最上方字段已更新。关闭并重新打开侧栏后，最终值 `PB024 LAN reconnect final` 仍在。 |
| 恢复 Hub 前 | PostgreSQL 中该笔记为 revision 1，保留原值，只有创建事件。Windows 10 测试设备没有写入回执。 |
| 恢复 Hub 后 | 健康检查恢复 HTTP 200。该笔记变为 revision 2，值为 `PB024 LAN reconnect final`，写入方为 `M7-LAN-Win10`。数据库只有 revision 1、2 各一条事件，测试设备只有一张回执。第一次离线编辑没有单独写入。操作者点过 `Sync now` 并确认侧栏显示 `Caught up with the last Hub check.`。 |

局域网连接、拉取、离线合并上传和恢复后追平已验证。Chrome 是否另外弹出本地网络许可尚未确认。

## 正式 Hub 与浏览器故障夹具补测

使用 Chrome for Testing 153.0.8010.12 的两个独立 profile、真实 worker 和浏览器 IndexedDB，运行 `node tmp/pb024-acceptance/browser-resilience.mjs`，退出码 0。夹具从生产包复制构建，在副本提前授予回环 Hub 和演示表单的 host 权限。通过 worker 观察实际请求，并在指定响应已从正式 Hub 完整接收后控制交付。配对码和授权头未写入验证记录。

| 场景 | 实测 |
| --- | --- |
| 批准范围 | A 有两条持久笔记和一条仅当前任务的笔记。配对后同步关闭，无记忆推拉。打开批准预览后只批准一条，检查实际 push 的操作和记忆字段、完整事实及来源。Hub 只收到批准笔记，B 只拉到这一条。 |
| 已提交、丢失回执 | 第一次写入的正式响应为 200，数据库已推进到 revision 2。丢弃响应前再次编辑，本机有冻结和待发各一条。重试的 opId 和完整请求体逐字节一致，Hub 没有增加版本、事件或回执。交付旧回执后，新编辑另行上传为 revision 3，队列清空，侧栏显示追平。 |
| 冲突 | A、B 从 revision 3 暂停同步并各自编辑。A 先恢复并写入，B 恢复后显示需要审查，同时保留本地值和来自 A 的候选。重新启动 B 后冲突仍在，另一条无冲突记忆仍能上传并让 A 拉取。实际演示表单扫描、模型输入消息及可填写 PDF 来源列表均未使用冲突笔记。PDF 来源列表仍包含可用的无冲突资料。 |
| 冻结写入后再删除 | Hub 收到 upsert 后，夹具暂缓交付回执。删除先在本机完成，交付旧回执后才发送删除。Hub 保留两个 upsert 和一个 delete，最终墓碑的正文和事实均为空。原端未恢复被删内容，另一端拉取后重开仍无该笔记。 |

在同一 Hub 另运行 `node tmp/pb024-acceptance/browser-late-responses.mjs`，退出码 0。A、B 双向收发，A 重开 Chrome 后仍使用同一配对，并收到 B 的修改。夹具分别暂缓已完整收到的 HTTPS push 回执和包含目标笔记的 pull 页。清库后交还原始响应并等待本轮结束。两边浏览器未新增请求，六张资料表为空，游标为 `0`，generation 为 `1`，连接禁用。重开两边后状态一样。重新明确允许 B 下载后，第一个请求从 `after=0` 拉取，重新收到 Hub 中已经提交的写入，未自动发起 push。管理 CLI 撤销 B 后，Chrome 实际收到 401，连接进入认证失败状态。

`node tmp/pb024-acceptance/browser-worker.mjs` 退出码 0。收到 Hub 已经提交的 200 响应后，夹具暂缓交付，关闭侧栏并经 Chrome 内置 worker 页面停止实际进程。确认 `STOPPED` 后重新打开侧栏，浏览器补发一次并清空队列，笔记仍在。数据库最终仍为一个版本、一条事件和一张回执。

`node tmp/pb024-acceptance/browser-paging.mjs` 退出码 0。正式 Hub 的专属测试库将事件水位推进到大于 JavaScript 安全整数上限的范围，再通过真实 HTTPS 写入 22 条事件。首次拉取时故意中止浏览器 IndexedDB 事务，六张资料表和旧游标保持原值。重试从旧游标重拉，第二页使用完整十进制字符串。在夹具内回退游标重放，同一 revision 没有重复应用。随后写入下一版并拉取，镜像只更新一次。下载记录的 UI 显示原来源设备未知。

同一夹具对浏览器网络层注入 429、503、请求超时和 413。429 显示限流等待，点击 Sync now 也遵守 Retry-After。在夹具内模拟等待期结束后恢复。503 和超时显示等待 Hub，下一次真实请求恢复。413 显示不受支持的响应并停止同步。

`node tmp/pb024-acceptance/browser-auth.mjs` 退出码 0。给隔离浏览器换入错误测试凭证，正式 Hub 返回实际 401。模拟凭证到期后从侧栏点击 Sync now，显示重新配对提示，浏览器没有发请求。专属 PostgreSQL 提升 epoch 后，原冻结操作收到实际 409，侧栏提示保留旧操作供审查。分别用原地址和另一回环 origin 重新配对并允许下载，核对旧操作的内容和连接归属未变。新连接没有发送旧操作。

## 完成边界

M7 完成 13/13 项。原生侧栏、权限弹窗拒绝／允许、撤销主机权限后停止联网、证书路径和 Windows 10 LAN 的双向传输已实测。Windows 10 Chrome 是否另弹本地网络许可仍未确认。Android 联网继续由 PB-025 验收。

已清理本轮宿主机专用的 Chrome profile、下载包、临时 CA、凭证、容器、卷和网络。确认测试端口 `5173`、`19333`、`19443` 至 `19446` 均已关闭。宿主机的 VPN、防火墙规则和系统证书库未改动。保留脱敏观察记录和可重跑夹具。

撤权复测结束后，已清理新建的隔离 Chrome profile、专属 Compose 资源、配对凭证和测试根证书，并确认本轮使用的 `5173`、`19443` 已关闭。
