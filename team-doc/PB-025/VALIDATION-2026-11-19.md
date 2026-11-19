# PB-025 补测记录

2026-11-19。现有 `codex/pb-025-android-sync` 检出，基线 `572441f`。补测只改测试代码和隔离夹具。独立真机测试包为 `com.paperbridge.android.pb025verify`，使用同一份 Android 产品源码，测试根仅用于 Debug。设备为 OnePlus PJD110、Android 16／API 36。

## 首轮回归

| 层级 | 结果 |
| --- | --- |
| Android JVM | `:app:testDebugUnitTest --rerun`，15 项通过。 |
| 共享和 Chrome | `pnpm exec vitest run --pool=threads tests/chrome-sync.test.ts tests/fixtures.test.ts tests/memory.test.ts`，34 项通过。 |
| Hub | `pnpm --filter @paperbridge/memory-hub build` 后，在服务目录执行 `node --test test/*.test.mjs`，20 项通过。覆盖实际 TLS、401、403、413、429、503 及共享协议验证。其中 HTTP 边界测试的数据库由夹具提供。沙箱的首次尝试因子进程 `spawn EPERM` 未执行测试。 |
| API 35 AOSP | 通过 `:app:connectedDebugAndroidTest` 执行现有套件。共 20 项，18 通过、1 失败、1 跳过。失败为既有 `TaskScreenTest.cancelAndBackgroundDiscardLateResultsUntilExplicitRestart` 第 41 行的控件可见性断言。跳过为需要显式开启 Hub 的新增真机测试。 |
| API 36 OnePlus 定向复跑 | 对同一个 `TaskScreenTest` 使用 `adb shell am instrument -w -r -e class com.paperbridge.android.TaskScreenTest` 复跑，`OK (1 test)`，47.942 s。API 35 结果维持原记录。 |

## 正式 Hub 晚到响应

在受信测试 CA 下，测试夹具向正式 HTTPS Hub 发出真实请求，读完实际响应的全部字节，通过同一个 Android 合同解码后延迟返回。测试用 Compose 主界面执行「清空本机记忆」，随后释放真实响应。两种情形均确认资料、事实投影、outbox、映射和冲突为空，cursor 为字符串 `0`，接收禁用，generation／fence 增加。释放响应后无新增请求，重新打开 Room 文件后状态一致。

| 正式 Hub 响应 | HTTP 状态 | 字节数 | SHA-256 |
| --- | --- | --- | --- |
| 含已同步记忆的 pull | 200 | 5204 | `f492023f6baae11134d3ae90077a89ca0039a0252feda54f990aafb34896af30` |
| 已提交 push 回执 | 200 | 161 | `e7fc303d482872ca88485a6835679466a79abef14146a2d87eea6e7b64b997ed` |

OnePlus 采用单独安装的测试运行器。初次尝试 Gradle 真机入口时，UTP 安装提交返回 `-99`，未运行用例。随后使用独立包的 `adb shell am instrument -w -r -e class com.paperbridge.android.SyncLiveResponseTest -e pb025Live true` 直接运行，报告 `OK (1 test)`，耗时 7.142 s。API 35 的 Gradle 报告单列于上方。USB reverse 仅用于这个回环用例，结束后撤销。

在保留相同 Room 文件的情况下，用 `adb shell am force-stop com.paperbridge.android.pb025verify` 结束测试应用进程。用 `adb shell am instrument -w -r -e class com.paperbridge.android.SyncLivePersistedStateTest -e pb025VerifyDb <本轮文件名>` 启动独立进程，确认资料全空、连接禁用、cursor 为 `0`、generation 为 `2`、fence 至少为 `4`。结果为 `OK (1 test)`，耗时 0.093 s。两次命令的 runner 均为 `com.paperbridge.android.pb025verify.test/androidx.test.runner.AndroidJUnitRunner`。

用最终测试 APK 复跑，两条命令再次各报告 `OK (1 test)`，耗时 48.802 s 和 0.054 s。复跑 pull 为 8,343 字节，SHA-256 为 `53b91cb200dd0f9cb4af0f8d0dfc4f2a66d39e5b230a8afa5615fb47f93982f6`。push 回执为 161 字节，SHA-256 为 `f373054ba1a799f53fa422286a89879981b722ff808eaf9912a839c8f50abafe`。

复用时使用专用 Hub 和空库，将经 Debug 信任的回环 HTTPS 映射到设备的 `localhost:19447`，并在设备的 `127.0.0.1:19448` 通过回环转发依次提供两枚一次性配对码。码服务每个连接只发送一行，第一枚供应用，第二枚供种子设备。用 `run-as <测试包名> ls -1t databases` 找到本轮 `pb025-live-<UUID>` 文件，再结束进程并运行复查用例。两个用例均需显式传参。测试资料、一次性码和测试 CA 在以后复用时重新生成。

## OnePlus LAN

手机走 `wlan0`，来源 `192.168.1.5`，访问 `https://192.168.1.11:19449`。开测前确认没有 ADB reverse。专用 Hub、数据库和 Caddy 运行于独立 Compose 项目 `paperbridge-pb025`。Caddy 的宿主发布地址限于 `127.0.0.1:19447`，额外的 LAN 转发进程和 Windows 防火墙规则都只接受该手机 IP。另一次从宿主的非手机来源访问没有到达 Hub。

用独立 Debug 测试包完成实际 HTTPS 配对、批准一条虚构记忆、启用接收、手动同步。App 显示「已追上本轮 Hub 更新」，Hub 数据库在该设备名下查到一条存活记录。证书由隔离 Caddy 测试根签发，包含 LAN IP 的证书身份，未关闭 Android TLS 或主机名校验。通过配对前的 TLS 探测同时验证回环主机名及 LAN IP 的身份。测试根的 SHA-256 指纹为 `1820FB7733ABFA8AC04DBE1E4D78400B1EA2F3E471802AB9EA6AC769EB41A873`。[Caddy IP 默认证书选择](https://caddyserver.com/docs/caddyfile/options#default-sni)

仅暂停该项目的 Hub 容器，App 显示「连接 Hub 超时」。恢复容器后，等退避结束并点击「继续同步」，App 显示已追上，Caddy 记录新 pull 为 HTTP 200。再次暂停容器，在 App 显示「正在连接或同步」时按 Home，恢复容器后重回 App，Caddy 的同步请求计数未增加。用户点击手动同步后出现新的 HTTP 200，App 再次追上更新。

## 真机 HTTP 故障

| 状态 | 响应来源 | App 与持久状态 |
| --- | --- | --- |
| 429 | 隔离 Caddy 对 pull 返回 429 和 `Retry-After: 15`。 | App 显示「Hub 请求太频繁」。设备 Room 记录 `RATE`，退避截止距点击约 15.36 秒。还原网关并等到手动同步可用后，真实 pull 返回 200。 |
| 503 | 隔离 Caddy 对 pull 返回 503。 | App 显示「Hub 暂不可用」。还原网关，等到可手动同步后，真实 pull 返回 200。 |
| 401 | 先用正式 `pairing-admin.js list` 核对唯一测试身份，再用 `revoke` 撤销这台测试设备。 | 下一次真实 pull 返回 401。App 显示「设备凭证不可用」和「同步已停止」。 |

按独立 App UID 过滤 Logcat，并扫描复核时的测试 Caddy 和 Hub 日志。抽查 340 条应用、25 条网关、2 条 Hub 日志，未匹配测试码、Bearer 凭证模式或选取的虚构私人值。服务端的 403、413 已在组件层验证。Android 的完整到期、403、两类 STALE、413、非法响应矩阵和全链路秘密检查仍待验。

## OnePlus D2D

测试包实际 Manifest 包含 `allowBackup=false`、两套备份策略资源和禁止明文。先在真机上保存一条虚构记忆，确认有一条 note 和一条投影。应用私有 files 和 shared_prefs 各有一个标记。系统原先启用备份，选定 Google 默认通道，D2D 测试开关未设置。

临时启用 D2D 测试模式并选中 `com.google.android.gms/.backup.migrate.service.D2dTransport`。运行 `bmgr backupnow com.paperbridge.android.pb025verify` 后，该包返回 `Transport rejected package because it wasn't able to process it at the time`。系统仍列出一个 D2D 镜像。卸载并重装同一测试包后，按该镜像执行只限该包的 `bmgr restore`，返回 `restoreStarting: 0 packages` 和 `restoreFinished: -1000`。应用六张相关表均为空，两项标记均未恢复。没有初始化或擦除整条通道，原通道、备份开关和 D2D 测试设置已复核恢复。[Android 单机 D2D 测试](https://developer.android.com/identity/data/testingbackup#prepare-your-device-for-d2d-testing)

以上是该手机的 D2D 测试通道结果。真机厂商两台设备迁移、Google Drive 及旧系统仍待单独验证。

## 清理和剩余验收

- OnePlus 已卸载独立测试应用和测试运行器，原 PaperBridge 仍已安装。备份仍启用，选中的系统通道恢复为 `com.google.android.gms/.backup.BackupTransportService`，`backup_enable_d2d_test_mode` 恢复为未设置。
- 专用 AVD、ADB reverse、LAN 转发、防火墙规则、隔离 Compose 容器／卷／网络和专用镜像标签均已清理。删除 D 盘的临时 APK、证书、配对资料、测试数据库快照和本轮临时脚本。已恢复隔离 Caddy 配置。清除本轮 Windows 提权辅助进程生成在 C 盘的 `pwsh.exe.20072.dmp`（8,718,760 字节），并复核不存在。
- 用 `:app:assembleDebug :app:assembleDebugAndroidTest` 恢复普通产物，包名分别为 `com.paperbridge.android` 和 `com.paperbridge.android.test`。普通 Debug APK 中未发现临时信任根资源，APK SHA-256 为 `4FD15E4D0603C8FAEDF4C37F6A60CFB08B523AEE78F9296BB086A3E8D7308978`。
- 保留两个需要显式开启的晚到响应测试，供 PB-026 验证旧设备或旧缓存不会恢复已删除资料。首轮补测结束时 Milestone 为 42/53。

## API 35 后续补测

沿用基线 `572441f` 的检出和 `codex/pb-025-android-sync`。专用 Android 35 AOSP x86_64、Android Emulator 37.2.13，ADB 目标为 `emulator-5560`。应用使用专用 Debug 信任根，启动时显示 Firebase 尚未配置。设备套件中的模型生命周期用例使用已有的测试适配器。真机未参与本轮。

首次模拟器开机后 ADB 命令挂起。关闭本轮专用模拟器和上一轮空闲 Gradle daemon 后，以 `-gpu off -feature -Vulkan -memory 1408` 重启同一个测试 AVD，ADB 恢复。Windows 为两次测试 ADB 崩溃生成的转储 `adb.exe.23348.dmp` 和 `adb.exe.8376.dmp` 已核对并删除，共 2,072,941 字节。测试目录、缓存、Chrome 配置和 Gradle JVM 临时目录放在 D 盘。

| 运行 | 结果 |
| --- | --- |
| `:app:testDebugUnitTest` | 15 项通过。 |
| `ANDROID_SERIAL=emulator-5560 :app:connectedDebugAndroidTest` | XML 有 22 项，20 通过、2 跳过、0 失败。两项跳过是需显式开启的正式 Hub 晚到及进程复查用例。 |
| `TaskScreenTest.cancelAndBackgroundDiscardLateResultsUntilExplicitRestart` | 本次 API 35 完整套件通过，3.123 s。 |
| 真实 Room | 文件迁移、文件重开、冻结后编辑及删除、回执本地失败及恢复、初始对账门禁通过。新增 projection、版本映射、冲突候选和 cursor 四处写入失败，整页均回滚；重复页和较低版本均无副作用。 |
| 手动同步预算 | 使用受控 transport 和真实 Room／Keystore，12 次请求后保留下一页进度。下一轮挂起请求受 35 秒整轮限制，结果为持久化 TIMEOUT，新 cursor 未推进。用例耗时 35.136 s。 |

实际 Chrome for Testing 153 使用 D 盘隔离 profile。通过 Chrome 自己的证书数据库信任限定为 `localhost` 的本轮公开根。无头窗口无法从初始化响应取得站点许可，改为在有界面的独立窗口点击扩展入口，由用户在浏览器提示中批准 localhost。初始化随后成功关闭窗口。重开同一 profile 后走真实扩展设置入口，网关记录 `/v1/sync/pull` 返回 200。[Chromium 证书限制测试](https://chromium.googlesource.com/chromium/src/+/HEAD/chrome/browser/net/cert_verifier_service_browsertest.cc)

### 断网编辑与跨端冲突

Android 端从主界面配对、预览、批准并显式启用同步，首次 push 获真实 Hub 503。本机留存一条 FROZEN 意图，Hub 的笔记、回执和事件均为 0。退避结束后手动继续，实际 push 返回 HTTP 200，Hub 记为 revision 1。随后只停专用 Hub，在 Android 上连续保存两次，结束 App 进程并重新打开。界面显示最新值及「待手动同步」，Room 只有一条合并后的 PENDING 意图。恢复 Hub 并手动同步后，真实 Hub 只增加一个版本，Chrome 从正式扩展界面收到 revision 2 对应的最新内容。

从同一 revision 2 出发，两端分别在 Hub 停止时编辑。恢复后先让 Chrome 同步，Hub 成为 revision 3。Android 随后显示「待复核」，Room 存有 Chrome 的候选值，Android 的原本机值还在。再从 Android 发布另一条经过批准的记忆，Chrome 已收到，原冲突在 Hub 上仍为 revision 3。

针对另一条已同步记忆，先在 Android 输入未保存的草稿，再从 Chrome 提交新版本。Hub 存有该笔记 revision 2。Android 从设置完成实际 pull 后返回编辑页，草稿仍在。点击「确认保存到本机」提示版本变更，之后通过「重新加载已保存版本」才显示 Chrome 的值。

### 双向删除

Chrome 发布两条已批准记录，Android 接收后通过主界面删除第一条并发送。Chrome 确认该条从其记忆列表移除，再删除第二条并同步。Android pull、进程重启后搜索第二条，显示「未找到匹配事实」。按删除前两条 note ID 查询 Hub，二者的 `deleted=true`、`markdown=''` 且 `facts=[]`。在重建用于丢回执的 Caddy 前，网关采样有 9 次 push 200、1 次真实跨端 push 409，以及初次写入的 push 503。

第三条记录用测试 Caddy 丢弃正式 Hub 已提交的 upsert 回执。Android 显示连接暂不可用，随后从界面删除并结束进程。结束前后，DB 中的原 `opId` 和 FROZEN 请求字节完全一致，同时还有一条 PENDING 删除。恢复正常网关后，App 手动重试，Hub 事件仅为一次 upsert 和一次 delete，最终 revision 2 是无正文、无事实的墓碑。再重启 App 后旧正文仍未出现。用独立虚构客户端持删除前的版本对三个墓碑提交新操作，正式 Hub 均返回 409 CONFLICT。

### 正式 Hub HTTP 边界

独立虚构身份通过真实、证书受信的 HTTPS 网关发请求。错误凭证、实际过期均获 401，同 opId 改变载荷获 403。不存在的笔记配非零基础版获带 `opId`、`noteId` 和 `currentRevision=0` 的 409 STALE。错误库代际获带 `vaultEpoch` 的另一类 409 STALE。另确认非法请求返回 400、不支持的媒体类型返回 415、超过 1 MiB 体积返回 413。413 提前拒绝，本机客户端尚未写完请求体时套接字关闭，状态由实际 Caddy 日志确认。已被 Fastify 解析的 `text/plain` 内容返回 400。

API 35 主应用使用同一 TLS origin。专用 Caddy 注入 429 和 25 秒 Retry-After 后，UI 出现限流提示，Room 保存期限，在窗口内点击继续没有新请求，进程结束后期限仍在。注入 403 后显示设备被拒绝并持久化 FORBIDDEN。非法 200 和 307 都令应用停止同步，网关没有记录 307 的目标请求。对独立获批笔记的 400、413、415 保留原 FROZEN 操作并记录 INVALID 待复核。对匹配该操作和笔记的 409 STALE，保留 REVIEW 记录。阻断场景之间只在隔离夹具中重置连接错误状态。

在专用数据库暂时提高 Hub 代际后，真实 pull 返回 409，主应用持久化 EPOCH，原代际和 cursor 不变。仅暂停专用 Hub 容器时，正在等待响应的 App 显示「连接 Hub 超时」，Room 记录 TIMEOUT。再次制造慢请求，在「正在连接或同步」时按 Home，真实 Room fence 推进。恢复 Hub、重回 App 后没有新增请求，手动继续才出现新请求。

分别让专用 Hub 上的模拟器凭证过期和替换测试摘要，真实 Android pull 都获 401 并持久化 AUTH。恢复夹具后再用正式管理 CLI 撤销该设备，Android 的真实 pull 返回 401，设置显示「设备凭证不可用」和「同步已停止」。所测应用 UID 日志和 Activity Intent dump 未匹配该轮用过的配对码、错误正文标记及选取的虚构私人值。

### API 35 正式晚到响应与凭证

通过 `adb -s emulator-5560 shell am instrument` 分别开启 `SyncLiveResponseTest` 和 `SyncLivePersistedStateTest`，都报告 `OK (1 test)`，用时 6.709 s 和 0.103 s。正式 pull 返回 200、9,196 字节，SHA-256 为 `d20d65dc1901d3e685b284f2ffd10a31401e5c632d8cb650ccc5fdf2ee97d35a`。正式 push 回执返回 200、162 字节，SHA-256 为 `23dcfcc90aeec81580a03f5ffd2260d74381ed9e3bb2c0e18189c6bd9508ffc7`。实际 UI 清库后释放旧响应，库仍为空，未新增请求。结束应用进程并复查同一数据库，cursor 为 `0`，连接仍禁用，代际和 fence 持久化。任务状态保持 IDLE，未启动端侧任务。

真实测试凭证已用于配对和请求。按该值检查 Room 文件及 WAL、Activity Intent、任务 SavedStateHandle、Settings 语义树和应用 UID Logcat，均未发现明文。常规 API 35 套件另验证了 Keystore 重开、换连接信息、篡改密文及删除密钥的拒绝行为。本轮另对 1,692 条应用、31 条网关和 4 条 Hub 日志筛查已用测试码、凭证格式和选定的虚构资料值，均无匹配。

### 建连期限

只在专用 AOSP 模拟器内丢弃去往未开放回环端口的 TCP 包。走实际 App 配对入口，内核规则的丢包计数增加，TLS 尚未建立，应用显示「连接 Hub 超时」。从点击到界面可读提示含自动化等待约 13.0 秒。临时规则随用例删除。该结果、暂停正式 Hub 的读取超时、受控 transport 的 35 秒整轮期限分别验证三个边界。

### 交付状态

Milestone 原有 53 个验收项全部有实测记录。保留 Room 回滚、请求预算、正式晚到响应和凭证边界测试，供 PB-026 的删除与旧操作验证及后续配对／同步回归复用。本轮改动范围为设备测试和验收文档。真实本地模型推理、Google Drive 备份及厂商两手机迁移仍未运行。

已移除专用模拟器、ADB reverse、隔离 Compose 项目和镜像标签、Chrome profile、证书、一次性码及测试脚本和临时日志。最后两份模拟器日志由本轮启动的本机 ADB 进程持有。释放后已删除这两份日志，并复核 ADB 服务恢复和 USB 设备仍可识别。用 `:app:assembleDebug :app:assembleDebugAndroidTest` 恢复普通产物，主包仍为 `com.paperbridge.android`，资源表无本轮测试信任根。普通 Debug APK SHA-256 为 `FBD3BB3FC382B8E35B8EDEADE324BD0A4C424542E41E4D343DF503A9A42357C3`。
