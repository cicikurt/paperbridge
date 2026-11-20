# PB-032 真机到 Chrome 验收操作手册

状态为待执行。先阅读 [技术方案](README.md)，再按 [验收矩阵](ACCEPTANCE.md) 记录每个阶段。以下命令是复现入口，本次调查未执行构建、部署或真机验收。

## 1. 环境与准备

| 资源 | 准备方式 |
| --- | --- |
| Android 设备 | Android 真机，确认型号、API、ABI 及设备侧 Wi-Fi 状态。以 `adb devices -l` 选定设备，可用 USB 安装和取证。局域网验收前用 `adb -s <serial> reverse --list` 确认路径没有 USB 反向转发。记录是否使用独立测试安装和正确的包名。 |
| Chrome | 使用正式安装的 Chrome，记录版本和扩展 ID。独立 profile 放在 D 盘。测试环境只加载一个目标扩展，使用工具栏打开原生侧栏。 |
| Hub | 使用同一提交的正式 Dockerfile 构建，独立 Compose 项目 `paperbridge-pb032` 和空数据库。记录镜像 ID、迁移结果、Caddy／PostgreSQL 版本、TLS 根指纹和暴露端口。禁止使用历史数据卷作故障注入。 |
| LAN | Windows 和手机处于同一受控 Wi-Fi。Caddy 绑定指定宿主 LAN 地址，防火墙允许手机来源和必要宿主访问。数据库、Fastify 留在 Compose 网络。若使用 DNS 名称，确认两端都解析正确；若使用 LAN IP，验收证书 SAN 与实际 URL 一致。 |
| Firebase | 使用已有授权且有效期覆盖本轮的测试项目。核对 Web App、Gemini Developer API、App Check enforcement、模型和 Search Grounding 功能额度。调试令牌只登记在本轮测试项目，结束按团队约定撤销本轮令牌。 |
| 暂存目录 | `D:/projects/paperbridge/tmp/pb032-acceptance/` 放 profile、模拟器补测文件、缓存、产物副本和受控证据。密码、配对码、调试令牌和 CA 私钥单独放访问受限目录。 |

Android 主要路径是打包的 OCR。普通 Android 构建可以缺 Firebase 配置。要接内网 CA 时，复用 `-Ppb025TrustRes=<绝对路径>` 指向隔离 Debug 资源，使用 `debug-overrides` 信任本轮公开根。通常的安装方式是沿用测试设备及自己的测试安装。已有真实用户安装、签名冲突或需要修改包名时，先保留该安装并使用独立测试构建，记录实际包名和差异。Chrome 需要让本机证书验证信任正确的测试根或使用系统已信任的证书，放行方式和实际信任范围单独记录。测试结束撤销本轮新增信任。 [Android 网络安全配置](https://developer.android.com/privacy-and-security/security-config) · [现有 Debug 信任方式](https://github.com/cicikurt/paperbridge/blob/d9c7a0b139e9dd0b005ba3467217d005b4926474/team-doc/PB-025/README.md#网络与证书)

从实际 Git 检出根目录，用锁定版本的 Node／pnpm 和 JDK 17、Android SDK 35、Gradle Wrapper。工具的临时目录和依赖缓存沿用 D 盘约定。具体验收时记录实际输出路径和哈希。构建前按 [PB-007 配置](https://github.com/cicikurt/paperbridge/blob/d9c7a0b139e9dd0b005ba3467217d005b4926474/team-doc/PB-007/FIREBASE-SETUP.md) 提供对应三项 `WXT_FIREBASE_*` 构建变量。

```powershell
pnpm install --frozen-lockfile
pnpm build:extension:pb007
pnpm dev:demo
```

在目标 profile 通过 `chrome://extensions` 加载 `apps/extension/.output/chrome-mv3-pb007-debug` 的未打包扩展。通过原生侧栏到达查证页，沿用同一路径和 profile 给该构建登记 App Check。记录 demo 实际监听端口，后续两个页面保持同 origin。

另开终端构建 Android 与 Hub。`$pb032Trust` 为本轮生成的 Debug 资源目录，`$pb032Env` 为隔离 Compose 的本地配置文件，预先按现有手册配置 `PB_HUB_SECRET_DIR`、`PB_HUB_HOST`、`PB_HUB_BIND` 与必要的网段覆盖。

```powershell
& ./apps/android/gradlew.bat -p apps/android "-Ppb025TrustRes=$pb032Trust" :app:assembleDebug
$pb032Compose = @('-p', 'paperbridge-pb032', '-f', 'infra/compose.hub.yml', '-f', 'infra/compose.pairing.yml', '--env-file', $pb032Env)
docker compose @pb032Compose config --quiet
docker compose @pb032Compose up -d --build
docker compose @pb032Compose ps -a
```

Android APK 默认在 `apps/android/app/build/outputs/apk/debug/app-debug.apk`。记录实际包名与哈希后，用 `adb -s <serial> install -r <APK 路径>` 更新本轮选定的测试安装。

先在隔离回环环境以真实 TLS 探活，并确认未认证请求受拒。切到 LAN 后重新核验证书主机名及来源限制。Caddy 默认仅在 `PB_HUB_BIND` 发布 TCP 8443，默认绑回环。若宿主端口冲突，显式改本轮映射及双方 URL。按现有管理 CLI 各签发一枚短效一次性码，码在私有文件中读取；Chrome 和手机独立配对。完成配对后检查同步默认未启用。 [配对部署手册](https://github.com/cicikurt/paperbridge/blob/d9c7a0b139e9dd0b005ba3467217d005b4926474/team-doc/PB-022/README.md)

## 2. 一次贯穿全程的测试夹具

复用 PB-019 夹具的版式，用单张虚构 PNG **A**，生成一份本轮图像后复制到手机供系统选择器导入。若由电脑生成，需在证据中注明 D 盘原始夹具是预先放置的输入，随后 Chrome 无须打开原图、路径或电脑副本。以推拉载荷、库结构和 Chrome 无图像副本三个方面核对业务数据边界。

| 图中文字 | 设计用途 |
| --- | --- |
| `Name: Alex Example` | 第 1 页唯一可匹配字段。 |
| `School: Example University` | 第 2 页高校字段。 |
| `Major: Computer Science` | 第 2 页选项及本地规则命中。控件值预期是 `cs`，显示文本为 `Computer Science`。 |
| `Current status: Full-time` | 第 2 页条件字段，手工纠正为 `Part-time`。 |
| `Notes: PB032-ORIGINAL-ONLY-<run>` | 原图独有标记，用于在解码后的 Hub／Chrome 数据与公网请求中核对未出现。 |

夹具不含 email 和 enrollmentDate。第 1 页有可观察的缺资料项，本地规则的日期条件显示 Unknown。可以另保存未批准的虚构记忆 **B**，用唯一值标记，检查它只留在手机。若覆盖「仅本次」，单独准备记录 **T** 并通过当前手动任务确认后结束任务。选择器可能使原手动任务失效，此时验证有提示和重新选范围的路径。只有按实际入口生成了 T，才记为已验证其不会发送。字段标签和值未正确 OCR 时，通过现有预览修正并记录原值、修正后值及保留下来的来源摘录。

## 3. 正向路径

1. **真机导入。** 先禁用手机网络。从「记忆」打开图片导入，经系统选图器选 A，查看方向和候选区域。主体选本人，勾选四条事实，选择「保存到本机」。核对保存值和来源摘要。恢复 Wi-Fi 后先检查 Hub 仍无 A，再逐条选择同步批准。
2. **批准与传输。** 手机经 Wi-Fi 配对，在「记忆」预览 A 实际发送内容，批准并启用接收。在「设置」手动开始同步，等待追上本轮更新。隔离 Hub 核对配对设备、note ID、revision、事件数及 `updated_by`。检查 `notes.markdown/facts` 只有预览范围和对应来源摘要，只有 A 被上传。B、T、原图标记、文件字节、URI 和任何图像载荷均不出现。
3. **Chrome 引入。** 在同一扩展实例下批准 Hub 主机权限，配对并显式启用接收。使用 **Sync now** 或等待界面显示追上。核对 Memory ID 和 Hub revision，检查记忆与来源摘要中四条值。最近更新设备与原始来源设备分别陈述；应用显示未知时按未知记录。页面可使用的是结构化记忆。
4. **本地规则与两页填写。** 打开本机 demo `/step-one.html`，从 Chrome 原生工具栏打开侧栏。选择团队自建规则 `synthetic-admissions`，查看专业匹配及日期未知的依据。回到 Task 扫描、预览并授权当前页，填姓名并读回，保留缺失 email。用户在同一 tab 点 **Next step**，先观察第 2 页旧授权不可写。显示条件字段，点击 **Continue on current page**，核对重扫后出现高校、专业、状态候选。重新授权并逐项写入／读回；记录实际 DOM 和侧栏计数。可额外记录条件栏显示前后的一次重扫，说明刚显示的字段此前未检查。
5. **公开查证。** 从同侧栏打开 **Public lookup**。如尚未完成本轮认证预检，先核验 App Check，发一条不开 Search 的固定请求，记录 `IN_CLOUD` 和「未查证」表现。主旅程从目录中选择在读身份的通用问题，查看 **Exact text to send**，开启 Google Search，人工触发。核对实际 AI Logic 请求的 `contents` 仅为预览文本，并检查 Search 工具字段。检查响应状态、`groundingMetadata` 是否包含有效来源、正文引用、独立来源列表、接收时间及返回时显示的 Search Suggestions。核对窄屏、焦点和链接打开，避免记录具体点击轨迹。认证或配置失败用对应状态标注，额度不足时停止自动重试，完整路径留待补验。
6. **纠正与摘要。** 回原表单 tab，把状态从 `Full-time` 手动改为 `Part-time`，继续当前页或重新核对。在新一轮中该字段应被归为保留，仍显示用户值。核对另一页的记录是历史读回，仍有缺资料及未检查提醒。检查仅改变测试 DOM 时，手机和 Hub 中批准的原始事实仍为 `Full-time`，公开结果未入记忆或规则。最终摘要要能区分已填且读回、待确认、缺资料、保留和未检查。没有任何真实网站或最终提交操作。

全程使用同一轮次 ID。可同时录手机与桌面，或在同一轮连续采集时间戳、版本、网关和库观察。发生失败或需要重录时记录哪个阶段、为什么和恢复后的新时间；不能用不同环境的候选值拼成同一次成功传输。公开交付物按供应商约束控制可展示内容，默认使用脱敏状态和平台允许的演示材料。

## 4. 三类故障分别验收

### Hub 停止与恢复

在上面成功收到 A 后，仅停止本轮 Compose 的 `hub` 服务，Caddy 和数据库仍可供定位。尝试从手机手动同步一次并记录错误／退避。可在手机把 A 的一项改为另一虚构值，保存后看本机状态和队列；确认 Chrome 能继续本地表单操作并沿用已收到的版本，同时如实提示同步不可达、待发送或退避。恢复同一 Hub，等待退避后手动继续，Chrome 收到新版本；验证单次变更没有产生重复事件。同步后若 Chrome 的任务预览已过期，必须重扫并重新授权。停止任何容器前先检查 Compose 项目和服务 ID。

### 云请求不可达

使用本轮 Chrome profile 的 DevTools 针对 **公开查证页** 阻断已观察到的 AI Logic URL，例如 `https://firebasevertexai.googleapis.com/*`。先完成有效的 App Check 预检，以便定位到云请求中断；也可另记录 App Check 在离线状态下的真实失败提示。保持 Hub、demo、本机记忆可用，发同一固定问题并观察失败。错误可能按路径显示超时、网络失败或 App Check 失败，以实际为准。界面不能延用上一轮成功结果或自动把失败标为已查证。恢复联网后人工重试，记录实际状态；若恢复后仍因额度失败，归到额度问题。DevTools 阻断属于控制输入，Firebase 响应状态与路径仍应来自本轮真实构建。合成成功响应只用于组件回归。

### 进程重启

在 A 已持久化时，用 `adb -s <serial> shell am force-stop <本轮测试包名>` 停止 Android 应用，再从启动器打开同一包。核对记忆、来源、同步队列或已确认版本保持，未继续的任务／临时资料依既有生命周期退出。回前台先观察未自动发起同步，再显式手动继续。Chrome 可增加同一 profile 的完整退出和重开，或以关闭扩展 worker 作为补测；两者分别记录。复原到 demo tab 后通过工具栏重新获得访问，重扫并重新授权。观察既有记忆可读、旧提案不写入、已发布修改在两端数量一致。浏览器重开后页面 DOM 值是否由浏览器或网站保留属于另一个观察项，不能当作恢复任务授权的依据。

最后记录并停止本轮隔离服务，恢复所加的防火墙、代理、网络阻断及测试信任。私有证据沿用用户的留存约定，清理时先核对目标资源归属。若仅真机或 Search 条件未到位，继续执行独立可做的步骤，按验收矩阵留明确的 `not run` 或 `partial`。
