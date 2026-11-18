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

## 完成边界

M7 的原生可见侧栏、Chrome 授权弹窗的拒绝／批准和撤销，以及 LAN 补验仍待实测。浏览器夹具用预授予的精确主机模拟允许后的状态，并通过扩展页面加载侧栏内容。真实 Hub 的其他场景按上表记录相应验证层级。Android 联网继续由 PB-025 验收。Issue 的最终验收以 M7 的剩余条件为准。
