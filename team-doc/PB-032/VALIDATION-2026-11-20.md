# PB-032 模拟器到 Chrome 验收记录

- 轮次 `PB032-20261120-R01`，北京时间 2026-11-20。
- 来源为远程 `main` 的 `d9c7a0b139e9dd0b005ba3467217d005b4926474`。在已有检出创建 `codex/pb-032-acceptance`，保留既有文档。PB-017、PB-019、PB-026、PB-028、PB-029 的实现提交均是当前 HEAD 的祖先。[Issue #33](https://github.com/cicikurt/paperbridge/issues/33)
- 按用户确认，本轮以 Android API 35 模拟器完成本地链路验收。真机 Wi-Fi 路径和 Search Grounding 留待补验。下表中的通过仅指明示的测试环境。

## 产物和环境

| 项目 | 本轮实测 |
| --- | --- |
| Android | API 35 AOSP `emulator-5570`，`x86_64`，Android Emulator `37.2.13.0`。Debug 包 `com.paperbridge.android`，Room schema v3，打包 ML Kit `text-recognition:16.0.1`。APK SHA-256 `1d300acfe674794989cbb7713fbe9ff8891f46469626a2f405afa4e2506ebb7f`。 |
| Chrome | 正式 Chrome `157.0.8103.79`，Node `24.21.0`，pnpm `11.25.0`，WXT `0.21.5`。`pb007-debug` 产物通过 DevTools 扩展操作打开原生工具栏侧栏。联调副本仅在 manifest 中预授予 `https://localhost/*`，扩展 ID `kjmhbonbbhplckgehihlgehclpoldnpm`。Demo 为 `http://127.0.0.1:5192`。 |
| Hub | Docker Compose `paperbridge-pb032`，Hub 镜像 `sha256:5b3362f8e6a9fed54eda9c394f7940cde29ba308442b8d0e5d59a6dea14cbbea`，Caddy `2.11.9`，PostgreSQL `17.11`。迁移 001–003 已完成，恢复时显示 schema 已是最新。 |
| HTTPS | `https://localhost:19432`，证书 SAN 为 `DNS:localhost`。Caddy 测试根 SHA-256 为 `42:FE:04:3F:7F:32:75:2D:FF:F1:86:CE:5B:13:FA:73:1C:3C:6A:3C:9F:12:BC:DB:2B:18:BB:73:A6:0F:3E:AA`。Android Debug 通过 `pb025TrustRes` 信任该测试根并走 `adb reverse tcp:19432 tcp:19432`。Chrome 独立配置仅固定本轮证书公钥，系统证书存储未变更。 |
| 夹具 | A 为 1200 × 600 的虚构 PNG，SHA-256 `83dc23e434daa28f02b623718f853a58e395377525ad23941d990cddff0d02f5`。B 同时从图片保存，识别值包含虚构标记 `PBO32 LOcal Only Bravo`，未批准。只上传 A 的四事实版，首次少选一项的 A 草稿仍是本机记录。本轮未建立 T。 |

## 逐项结果

| 编号 | 结果 | 实测证据 |
| --- | --- | --- |
| D01 | 模拟器通过 | 系统选图器打开 A，`dumpsys connectivity` 显示 `Active default network: none`。端侧识别 3220 ms，姓名区域高亮并显示原摘录。见 `android-offline-network.log` 和 `android-ocr-highlight.png`。 |
| D02 | 模拟器通过 | 明确勾选四项、主体为本人并保存到本机。Hub 空库为 0 条记忆、0 事件；两端配对后默认关闭。Android 预览 A 的四个值及四个来源摘要，再逐条批准、启用接收并手动同步。见 `hub-empty.log`、`android-sync-preview.png`、`hub-r1.log`。 |
| D03 | 模拟器通过，真机待验 | 两端独立配对且经同一个 HTTPS 实例同步。宿主验证证书链与主机名后，探活 200、未认证拉取 401。模拟器经 ADB 反向转发。Android、PostgreSQL 和 Chrome 都观察到记忆摘要 ID `162f62835cad`，Hub revision 1。 |
| D04 | 模拟器通过 | A 原图仍在模拟器图片目录，设备上 SHA-256 与输入一致。Hub 和 Chrome 仅有一条四事实记忆。原图独有标记、图片字节、URI、B 和三事实草稿均未进入同步数据。来源摘要保留 PNG 尺寸、坐标和原摘录。见 `android-state-r1.json`、`hub-r1.log`、`chrome-evidence.jsonl`。 |
| D05 | 通过，Hub 主机授权为测试预授权 | 同一原生侧栏和同一 Demo tab。第一页授权写入姓名并实际读回，email 留空。手动导航第二页，显示条件栏，用 **Continue on current page** 重扫，旧授权失效。重新授权后，高校、专业 `cs` 和 `Full-time` 全部写入并读回。正式清单的可选主机权限弹窗交互待补验。 |
| D06 | 通过 | `synthetic-admissions` Version 1，适用期 2026-01-01 至 2027-12-31，显示团队来源、专业 `Matched`、入学日期 `Unknown` 及图片来源／记忆 revision 1。真实侧栏证据与本地规则边界回归结果均保留。 |
| D07 | 部分通过 | 从同一次原生侧栏打开 Public lookup，以英文选择 `demo-admissions:status-definition`。实际预览排除私人样例值。App Check HTTP 403，未到达 AI Logic 问题发送阶段。 |
| D08 | 本轮暂缓 | 用户确认暂缺 Grounding 账号。待有测试项目、App Check 登记以及实际搜索额度后验证来源、引用和实际返回时的 Suggestions。 |
| D09 | 通过 | 手工将 Demo 状态改为 `Part-time`，重扫保留三个已有值，任务当前授权为 false，第一页历史仍为读回 1、缺资料 1。原记忆和 Hub 的状态均为 `Full-time`。 |
| D10 | 本地旅程通过 | 轮次由同一摘要 ID、版本、OCR 夹具 SHA-256、Android 数据库、Hub 数据库和 Chrome DOM 串起。云端停在 App Check。 |
| F01 | 通过 | 只停止 `hub` 容器，Caddy 返回 502，数据库保有 revision 1 和单一事件。安卓仍保存学校改值，手动同步提示「Hub 暂不可用」，队列为一个 `FROZEN` push。Chrome 仍可读旧 revision 1。 |
| F02 | 通过 | 启动同一个 Hub 后探活 200，手动重试前仍是 revision 1、1 事件。重试后 Android 和 Hub 为 revision 2、总事件 2、回执 2，Android 队列清空。Chrome 拉到同一摘要 ID 的 revision 2，原任务显示 paused，授权为 false。编辑脚本输入的虚构学校值拼接了旧文本，三端核对使用实际保存的相同值。 |
| F03–F04 | 本轮暂缓 | 缺成功的实际云端基线。待 D08 实测成功后，单独断开 AI Logic 并恢复。 |
| F05 | 模拟器通过 | 在隔离 Hub 停止期间，对测试包 force-stop 后重新打开。四项事实、来源摘要和一个冻结操作均保留。Hub 恢复后先核对数据库无新增，显式手动同步后才推进一次。 |
| F06 | 补验通过 | 完整退出正式 Chrome，重开相同测试 profile。记忆 revision 2 保留，旧授权为 false。重新打开原生侧栏，扫描、授权并读回姓名，email 仍为空。 |

## 模拟器离线文本模型

API 35 `x86_64` 模拟器装入独立的 `com.paperbridge.pb032probe`，用 LiteRT-LM Android `0.19.1` 的 `Backend.CPU()` 加载 Qwen3-0.6B INT4。APK 权限清单没有 `INTERNET`，运行前系统报告 `Active default network: none`。测试用 Gradle Wrapper `assembleDebug` 构建，ADB 安装，通过应用私有文件加载权重。

| 步骤 | 实测结果 |
| --- | --- |
| CPU 初始化 | 6542 ms |
| `The meeting is in Paris.` | `Paris`，5760 ms |
| `The meeting is in Helsinki.` | `Helsinki`，3544 ms |

- 模型发布版本 `01d8620f3233a158edc2aa2c84f5d5e3fa0c02c0`，347251840 字节。发布文件、D 盘文件和 Android 私有文件的 SHA-256 均为 `2df6821ec12702dafd33915e7a1a1adc7c4b053f3672fd9555dfaf3a114c4139`。[模型发布页](https://huggingface.co/litert-community/Qwen3-0.6B-int4/blob/main/qwen3_0.6b_nothink_q4_block32_ekv1280.litertlm)
- LiteRT-LM AAR 下载在连续连接中两次超时，分段续传后校验了 ZIP CRC 和 `x86_64` 原生库。AAR SHA-256 为 `341f66349ac962e0b6733b8da419b045a4834fca2f7db0bd13e049ce1cfcca72`。测试 APK SHA-256 为 `f1446283a521f461103496eb6b46dc14d62e4d418523d1481b1b4fb53123100f`。[LiteRT-LM Android 文档](https://developers.google.com/edge/litert-lm/android)
- `model-results.log` 记录两次真实生成。首次流式传文件的设备端哈希不符，改用 ADB push 和设备内复制后校验通过才启动。该证据覆盖独立 APK 的 CPU 推理，PaperBridge 主应用的模型适配器接入属于后续工作。

## 构建和回归

- `corepack pnpm install --frozen-lockfile`、`corepack pnpm build:extension:pb007` 通过，Demo 两页开发服务器响应 200。Vitest 定向运行 10 个文件，185 项通过。
- Gradle Wrapper `:app:assembleDebug :app:testDebugUnitTest` 通过，单元测试 16 项。安装命令为 `adb -s emulator-5570 install -r <APK>`。离线 Gradle 使用 D 盘已有 OCR 和 KSP Maven 缓存、1 个 worker，Debug 使用本轮测试根资源。
- `corepack pnpm --filter @paperbridge/memory-hub test` 通过，20 项，覆盖真实 HTTP 路由和 TLS 证书边界。首次运行被 Windows 沙箱拦截 Node 子进程，使用相同命令重跑通过。
- 早期出现 Windows 内存提交不足导致 JVM 和模拟器退出，内存释放后以同一源码完成构建和启动。Chrome 配对的第一次可选主机权限交互未完成，后续用仅预授权 localhost 的测试副本。过期配对码导致的拒绝已通过签发新短效码恢复。
- 本机日志、测试脚本、APK 与截图位于 `D:/projects/paperbridge/tmp/pb032-acceptance/`。测试过程使用虚构数据。提交文档中不包含配对码、凭证、App Check 令牌或私钥。

## 环境收尾

本轮 Chrome 测试进程已退出。隔离 Compose 停止并移除容器和网络，D 盘测试数据卷保留。Demo 已停止，宿主的 5192、19432、19433 均没有监听者。撤销 19432 反向转发，结束离线推理后关闭本轮模拟器并确认 ADB 断开。
