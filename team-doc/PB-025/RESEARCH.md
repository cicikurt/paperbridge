# PB-025 调查依据与证据边界

2026-11-18。远程默认分支为 `main`，已拉取到 `572441f32ea588d32463219dbe09185d3f9d7eba`。调查 checkout 在 `D:/projects/paperbridge/tmp/pb025-main-572441f`，分支 `docs/pb-025-investigation`；未切换 PB-024 agent 的工作分支。

## 1. Issue 与前提 PR

已读取 [PB-025 #24](https://github.com/cicikurt/paperbridge/issues/24) 最新正文：Android SyncClient、前台手动／可恢复重试、备份排除；验收要求共享 fixtures 语义往返、网络／撤销／证书失败反馈以及实际目标系统备份测试。Issue 开放，无评论。

| 前提 | PR／提交 | 代码核对 |
| --- | --- | --- |
| PB-020 | [PR #60](https://github.com/cicikurt/paperbridge/pull/60)，合入 `44caceb` | Room v1、KSP schema、存储事务、来源设备映射和 API 35 测试已在 main；当前 UI 保存不启用 enqueue。 |
| PB-022 | [PR #66](https://github.com/cicikurt/paperbridge/pull/66)，合入 `e4312f8`；[修正 #68](https://github.com/cicikurt/paperbridge/pull/68)，合入 `79dea5a` | 短期码、设备 token／撤销、管理 CLI、Caddy gateway、TLS 认证行为均已存在。 |
| PB-023 | [PR #69](https://github.com/cicikurt/paperbridge/pull/69)，提交 `35afb72`，合入 `42e10ce` | 正式同步路由、003 迁移、TS／Kotlin 成功响应及 sync.json 样例已存在；Kotlin 失败 DTO 和 pull 语义应用仍需客户端接入。 |
| 跨端参照 | [PR #72](https://github.com/cicikurt/paperbridge/pull/72)，最终提交 `9d21ada`，合入 `572441f` | Chrome 已有实际 transport／SyncClient、冻结请求、版本映射、generation／fence、原子 pull 和权限／真实侧栏验收。 |

GitHub 连接器返回 404 后，使用本机已登录 Git 的凭证只读访问 GitHub API，确认上述 PR 均 merged；未暴露凭证。Git ancestry 核对 PB-020、PB-023、PB-024 提交均为本基线祖先；其余实现也通过 main 的历史与源码核对。

## 2. 已检查代码与具体缺口

- `apps/android/app/src/main/java/com/paperbridge/android/MemoryDatabase.kt`：Room version 1，outbox 主键为 noteId；`MemoryRepository.kt` 在每次写入删除同笔记队列，payload 中 deviceId 为 local、baseRevision 为 expectedRevision。
- `MemoryViewModel.kt` 和 `MainActivity.kt`：编辑、导入均默认本机保存；没有同步设置或后台任务依赖。`TaskViewModel` 与图片导入有单独的前台／取消规则，不能作为同步任务管理器。
- `MemoryContract.kt`：已有 `decodeSync/decodePushResult/decodePullResult`，操作校验较完整，pull 仍需跨字段语义检查；`MemoryContractTest.kt` 已覆盖本机 7、Hub 1、Unicode／前导零与大游标。
- `MemoryRepositoryTest.kt`、`MemoryScreenTest.kt`：已有实际 Room 回滚、重开、删除、并发版本、来源与编辑草稿测试；新实现需延续这些入口。
- `app/src/main/AndroidManifest.xml`：只有 allowBackup=false，无 fullBackupContent／dataExtractionRules；PB-008 变体才有专用网络策略，main 尚无正式同步信任设置。
- Chrome `lib/sync-types.ts`、`sync-client.ts`、`hub-transport.ts` 及 [PB-024 实测](../PB-024/VALIDATION-2026-11-18.md)：用于核对跨端语义，不能把浏览器通过结果记成 Android 已验。

## 3. 官方资料与采用结论

| 资料 | 结论如何进入本方案 |
| --- | --- |
| [Room 迁移](https://developer.android.com/training/data-storage/room/migrating-db-versions) | 显式迁移、导出 schema 和 MigrationTestHelper；不用破坏性重建解决升级。 |
| [Network Security Config](https://developer.android.com/privacy-and-security/security-config) | target 35 默认系统信任；调试 CA 按 Debug 隔离，Release 还须检查实际资源。 |
| [Keystore](https://developer.android.com/privacy-and-security/keystore)、[加密建议](https://developer.android.com/privacy-and-security/cryptography)、[GCM API 示例](https://developer.android.com/reference/android/security/keystore/KeyGenParameterSpec#example:-aes-key-for-encryptiondecryption-in-gcm-mode) | token 用平台 Keystore AES-GCM 保存；硬件级别和密钥失效行为需设备实测。 |
| [Auto Backup](https://developer.android.com/identity/data/autobackup)、[Android 12 备份变化](https://developer.android.com/about/versions/12/behavior-changes-12#backup-restore)、[备份安全建议](https://developer.android.com/privacy-and-security/risks/backup-best-practices) | allowBackup=false 外还配置旧格式、新格式 cloud／device-transfer 排除；缺少 D2D 节不能等同于已禁止迁移。 |
| [备份与恢复测试](https://developer.android.com/identity/data/testingbackup) | 区分本地 transport、GMS D2D 测试和真实厂商跨设备迁移，不能用旧 adb backup 文件大小证明规则有效。 |
| [WorkManager](https://developer.android.com/topic/libraries/architecture/workmanager) | 它用于持久后台工作；本期选前台手动会话，不为未要求的后台能力新增调度依赖。 |
| [ADB reverse](https://developer.android.com/develop/ui/views/layout/webapps/access-local-server#set-up-reverse-port-forwarding-with-adb) | 回环开发通道保留 localhost 证书身份；与真实 LAN 路径分别验收。 |

Context7 的 `ctx7@latest` 下载执行被自动审批拒绝，理由为执行未固定版本第三方代码的供应链风险。已改为只读官方文档，没有下载或执行替代 CLI。部分网页 query 摘要遗漏内容，关键备份和证书结论进一步对照官方 Markdown 原文核对。

## 4. 本轮实际完成

完成主分支拉取、工作树检查、Issue／PR 读取、上述代码审查与官方资料核对；交付时检查 Markdown、相对链接、镜像文件一致性和 Git 差异。

未修改产品代码，未安装 Android 依赖、构建 APK、启动模拟器、执行备份／恢复或真实同步。既有 PB-020／PB-023／PB-024 的测试结果只作为前提记录，没有复跑，也不计入 PB-025 通过。当前没有需要用户先决定才能形成方案的未解协议问题。
