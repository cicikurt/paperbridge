# PB-025 验收方案

这是后续实施的验证设计；本轮没有运行下列测试。技术实现见 [README](README.md)，备份的专门步骤见 [BACKUP](BACKUP.md)。模型推理、普通同步、系统备份分别记录，不用一个成功替代另一个。

## 1. 本地测试与构建

| 层级 | 行为及预期 |
| --- | --- |
| JVM 合同 | 共用 sync.json 与 android-memory.json：Unicode、前导零、数组、来源语义往返；本机 7、Hub 1、大字符串游标；额外字段、类型错误、非法规范内容／墓碑／响应拒绝。 |
| Room 迁移 | 使用已导出的 v1 建实际旧库，验证 v2 保留笔记／投影／来源／墓碑；旧 outbox 只成为未绑定意图，升级失败不清库。 |
| Room 事务 | outbox、投影、候选或 cursor 后段失败时文档、版本、队列和游标整体回滚；本机保存不等待网络。重复页／低版本不重复加版本或生成上行。 |
| 冻结与回执 | 未发合并、冻结后编辑／删除、响应未知、回执本地写失败、同 opId 重试，保留后续意图。客户端测试与实际 Hub 幂等结果分开。 |
| 身份与生命周期 | 暂停、退出前台、进程恢复、换连接、密钥失效和清库均保留或阻断正确状态；让受控 transport 忽略取消后返回，旧页／回执仍不能落盘。 |
| 界面 | 默认本机、逐笔批准、完整发送预览、冲突／退避／需认证可见；远端更新不覆盖未保存草稿，显式重载恢复；仅本次不入持久队列。 |
| Keystore／包 | 真设备环境中重开可解密、密钥缺失时需配对；Room 无明文 token；Debug 的外部 CA 与 Release 实际资源分离；新旧备份规则均打包。 |

继续使用项目现有 Gradle 入口，按改动先执行定向测试／lint；稳定后集中构建及设备回归。环境和缓存尽量留 D 盘：

```powershell
$env:JAVA_HOME = 'C:/Program Files/Java/jdk-17.0.14+7' # 以实际 JDK 17 路径为准
$env:ANDROID_HOME = 'D:/projects/paperbridge/tmp/android-sdk'
$env:ANDROID_USER_HOME = 'D:/projects/paperbridge/tmp/android-user'
$env:GRADLE_USER_HOME = 'D:/projects/paperbridge/tmp/cache/gradle'
apps/android/gradlew.bat -p apps/android :app:testDebugUnitTest
apps/android/gradlew.bat -p apps/android :app:lintDebug :app:assembleDebug
apps/android/gradlew.bat -p apps/android :app:connectedDebugAndroidTest
apps/android/gradlew.bat -p apps/android :app:lintRelease :app:packageRelease
git diff --check
```

新迁移测试如需 `room-testing`，与当前 Room 2.8.5 对齐，不升级整个工具链。新增测试应覆盖行为和事务结果，不只检查 helper 调用。main 新增网络配置后，检查已有 pb008 变体的 Manifest 合并与外部信任资源参数仍自洽；普通包不因此带入旧诊断入口。共享合同未改时不重复构建无关 Web／Android 模型；若共享内容改变，补两端 fixture 与生成产物检查。

`connectedDebugAndroidTest` 才是既有设备入口，手动 ADB instrumentation 不能静默替代。Gradle UTP 若失败先看 runner／设备 setup 日志，区分未启动测试与断言失败；不得把旧轮通过计数记为本轮结果。

## 2. API 35 模拟器＋正式 Hub

使用 AOSP API 35 专用测试 AVD、本轮主应用 Debug APK、真实 PostgreSQL／Caddy 和已合入的 Chrome 客户端。应用无 Firebase 配置时也要完成这些流程。APK 可通过仅 Debug 的测试信任参数加载已核验的公有根，不包含私钥。

1. 用独立 Compose 项目构建正式 Hub 镜像，应用 001／002／003，Caddy 仅绑定回环，Hub／数据库无宿主端口。新密码文件、短期码、APK、截图和脱敏日志放 D 盘忽略目录；不复用其他任务的数据卷。
2. 选择实际模拟器 serial，反向映射所选端口，让 App 与宿主 Chrome 均访问同一 localhost origin。示例为 `adb -s <serial> reverse tcp:8443 tcp:8443`；端口变更时两端及设置同步调整。它不证明手机 LAN／防火墙。
3. 不含测试 CA 的 APK 访问时应 TLS 失败且没有记忆上传。加入经核对的 Debug 测试 CA 后用正确主机连接；另用证书不匹配的地址验证仍失败，不能以禁用校验获得成功。记录构建参数和公开 CA 指纹。
4. 主应用 Settings 用短期码配对，之后仍未启用同步，记录 deviceId。保存 A、B 及仅本次 C；只批准 A。用户明确启用接收并点击同步后，Hub 可见 A，B／C／模型文本／原图／任务状态均不在请求中。
5. Android→Hub→Chrome，再 Chrome→Hub→Android，双方独立设备凭证。对照相同 fixture，核对本机／Hub 版本、字符串游标、来源未知展示和值语义；不将浏览器或 Python 成功当 Android 通过。
6. 停 Hub 或断测试网络，连续编辑 A 后重启应用，本机新值仍在、状态待同步。恢复服务并手动继续，合并后的未发意图正确发布；在途冻结后再次编辑的版本按先后确认，不丢后续值。
7. 让真实 Hub 已提交 push，但在测试侧丢弃交给 App 的回执；继续时核对同 opId／同载荷，服务器仅产生一个版本／事件／回执。重开进程后也能重试原操作。
8. Chrome 与 Android 从同一基线离线修改，先后联网；一端成功、另一端形成可持久审查的冲突，保留本机值与远端候选，不自动强写。Android 编辑草稿不会被 pull 静默替换；来源 unknown 不显示成已知导入设备。
9. Android 删除已同步笔记，Chrome 拉到无正文墓碑；再反向删除验证 Android 应用。覆盖已冻结 upsert 后删除、重启不复活和旧客户端仍被拒；强制恢复留 PB-026。
10. 延迟真实 pull 页到业务层的交付，App 从界面清库后再释放；检查笔记、投影、队列、候选和映射仍空，cursor 为 0、连接禁用、generation／fence 已推进。再覆盖真实已提交 push 的晚到回执，不能重建映射或自动拉回。测试侧可模拟取消未阻止已完成响应，生产代码不能靠专用调试方法过关。
11. 同步进行时返回 Home／切换应用，检查前台会话停止，不触发模型；回到应用可见原待处理状态，用户继续时沿用持久意图。进程死亡／重启保持相同恢复语义，不宣称后台随时执行。
12. 管理 CLI 撤销 Android 设备，实际请求 401 并停止发送。再验到期、错误凭证、403、两类 STALE、429、413、503 和协议错误，核对安全提示与退避，禁止原操作改绑新身份或换 epoch 绕过拒绝。
13. 抓取并过滤 Logcat、Hub 日志和实际网络状态，核对无配对码、token、私人正文、SQL 错误或原始文件；请求预览与真实字段一致。记录 API／镜像／APK／Chrome 版本和提交及结果，再清理独占资源与测试信任。

时序夹具需要保留正式服务实际状态和响应字节，区分“真实接口＋受控延迟”与“伪响应”。只证明 cancel／timeout 不足以勾选清库后的晚到提交拒绝。先在可控 transport 验证事务 guard，再补真实网络与 UI 顺序。

## 3. 目标系统备份验收

单独执行 [BACKUP.md](BACKUP.md) 的产物检查、API 35 transport、恢复／密钥失效与可用的 D2D 通道流程。检查 Release 包而不仅是 Debug。AOSP AVD 缺少 GMS D2D 时写未运行及补验系统；XML 检查和本地 transport 不能代替实际 D2D 结果。

## 4. 真机与 LAN 补验

模拟器回环完成后，用选定测试手机与同一演示网络验证实际 LAN origin、匹配证书、仅 Debug CA、限源防火墙、掉线恢复和前后台切换；不使用 adb reverse 冒充 LAN。备份／迁移另记录该 ROM／transport，真实跨机仅在明确的测试设备上做。没有手机时保留待验，不为完成文档假定已通过。

交付时分列 JVM、Room／Compose 模拟器、实际 HTTPS／Chrome 往返、目标系统备份、真机／LAN。保存命令、退出码、故障夹具、截图和清理记录，只有实际运行的项写通过；本目录此阶段不包含 Milestone 勾选结果。
