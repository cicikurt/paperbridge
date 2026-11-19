# PB-025 备份排除与凭证验证

本文件记录备份配置和验收步骤。当前 target／compile SDK 为 35、min SDK 为 26。主 Manifest 引用下列两套备份规则。

## 1. 策略与范围

保留 `allowBackup=false`，并同时提供 Android 11 及以下的 `fullBackupContent`、Android 12+ 的 `dataExtractionRules`。官方说明部分厂商在 `allowBackup=false` 时仍允许设备迁移，新格式须分别配置 cloud-backup 和 device-transfer；不能只检查一项布尔值。[Android 12 行为变化](https://developer.android.com/about/versions/12/behavior-changes-12#backup-restore) · [安全建议](https://developer.android.com/privacy-and-security/risks/backup-best-practices)

本期选择排除应用私有数据整体，避免只列一个数据库文件而遗漏 WAL／SHM、偏好、凭证或新目录。覆盖 Room 记忆／投影／outbox／候选／版本、token 密文和连接身份、可能的应用私有附件、任务／模型临时数据；不备份密钥或原件。原图当前仅预览，不为本任务新增附件持久化。

系统相册及用户在其他应用保存的原件不属于本应用备份规则的管辖范围。Android Keystore 保管 token 密钥，Room 保存密文；这与禁止系统复制记忆是两条不同的保护边界。

## 2. 应用配置

主 Manifest 的 application 节点使用以下属性。Debug 和 Release 的合并结果均须核对。

```xml
<application
    android:allowBackup="false"
    android:fullBackupContent="@xml/pb_backup_rules"
    android:dataExtractionRules="@xml/pb_data_extraction_rules" />
```

`res/xml/pb_backup_rules.xml`，用于旧系统：

```xml
<full-backup-content>
    <exclude domain="root" path="." />
    <exclude domain="file" path="." />
    <exclude domain="database" path="." />
    <exclude domain="sharedpref" path="." />
    <exclude domain="external" path="." />
    <exclude domain="device_root" path="." />
    <exclude domain="device_file" path="." />
    <exclude domain="device_database" path="." />
    <exclude domain="device_sharedpref" path="." />
</full-backup-content>
```

`res/xml/pb_data_extraction_rules.xml`，用于目标 API 35 的新系统规则：

```xml
<data-extraction-rules>
    <cloud-backup>
        <exclude domain="root" path="." />
        <exclude domain="file" path="." />
        <exclude domain="database" path="." />
        <exclude domain="sharedpref" path="." />
        <exclude domain="external" path="." />
        <exclude domain="device_root" path="." />
        <exclude domain="device_file" path="." />
        <exclude domain="device_database" path="." />
        <exclude domain="device_sharedpref" path="." />
    </cloud-backup>
    <device-transfer>
        <exclude domain="root" path="." />
        <exclude domain="file" path="." />
        <exclude domain="database" path="." />
        <exclude domain="sharedpref" path="." />
        <exclude domain="external" path="." />
        <exclude domain="device_root" path="." />
        <exclude domain="device_file" path="." />
        <exclude domain="device_database" path="." />
        <exclude domain="device_sharedpref" path="." />
    </device-transfer>
</data-extraction-rules>
```

这些 domain 与路径对应应用存储区域；root 不替代其他区域，external 指应用自己的 external files。cache、code cache、noBackupFilesDir 本已排除，不能因名称类似而把全部 files 当作 no-backup。配置依据 [Auto Backup 格式与目录](https://developer.android.com/identity/data/autobackup)。

不以“只在设备加密时备份”替代排除；本项目选择不复制这些数据。不要增加自定义 BackupAgent／应用云备份或将所有数据改存另一套数据库来满足本任务。

## 3. 验收分层

| 层级 | 必须记录 | 能证明的范围 |
| --- | --- | --- |
| 产物 | Debug／Release 合并 Manifest、实际打包 XML、APK 中 CA／明文 token 检查 | 发布配置确实进入包，不只是源码有文件。 |
| API 35 系统备份 | 已安装 APK 的包信息、所选 transport、请求／恢复日志及应用内 canary 核对 | 该系统和 transport 实际拒绝／排除本应用资料。 |
| D2D 测试通道 | 具备 D2D transport 的 API 31+ 测试系统，独立执行官方流程 | 该测试通道的迁移行为，不等于所有厂商跨设备实测。 |
| 旧版／真实跨机 | API 26–30 或实际源／目标设备及系统 | 只有运行过才能填写；未运行不继承 API 35 结论。 |

### API 35：系统拒绝与恢复验证

只在专用测试 AVD 中执行可能卸载／清数据的操作，安装与交付配置一致的 APK。提前保存 APK 和 canary 标识到 D 盘忽略目录。不要改用 `allowBackup=true` 来得到备份 Success，也不在持有用户资料的手机上套用清数据脚本。

1. 在应用中创建虚构记忆、已批准的未发意图和已配对连接；用测试夹具在拟覆盖的应用私有文件／偏好目录放可识别的非秘密标记。记录这些资料确实存在，并暂停同步，防止恢复时从 Hub 获取数据干扰判断。
2. 读取 `bmgr enabled`、`bmgr list transports`、当前选定 transport 和有关 secure settings，保留原值。确认目标系统实际提供哪些通道，不假定 AOSP 模拟器一定有 Google 备份组件。
3. 按官方测试流程选可用的 LocalTransport，必要时配置本地加密能力测试参数，发起 `bmgr backupnow com.paperbridge.android`。保存返回及过滤后的 BackupManager 日志。allowBackup=false 下拒绝备份／无资料是预期安全结果；退出码或 Success 字样本身不证明数据已排除。
4. 用该测试数据集执行恢复／卸载重装流程，启动前不导入其他数据、不重新配对、不启用同步。核对 Room 无 canary、无旧 outbox／候选／cursor 和旧连接，应用私有 canary 也未恢复。若系统没有生成可恢复数据集，记录“拒绝备份、无可恢复集”，不要虚构一次成功 restore。
5. 单独制造旧密文但密钥不可用的测试条件，确认应用提示重新配对、无明文回退、无自动发送。这个用例证明应用的失效处理，不等同于系统实际恢复过敏感数据库。
6. 恢复本轮修改的 transport、enabled 状态与测试参数，清理专用数据集／AVD／凭证；不要全局初始化用户备份通道。

基础命令形态如下，serial 必须先用实际设备列表确认；通道切换、参数、数据集 token 和恢复命令以目标系统输出及 [官方测试流程](https://developer.android.com/identity/data/testingbackup)为准，不能照抄未知 token：

```powershell
$pb025Adb = 'D:/projects/paperbridge/tmp/android-sdk/platform-tools/adb.exe'
$pb025Serial = 'emulator-5554' # 替换为专用测试 AVD 的实际 serial
& $pb025Adb -s $pb025Serial shell bmgr enabled
& $pb025Adb -s $pb025Serial shell bmgr list transports
& $pb025Adb -s $pb025Serial shell bmgr backupnow com.paperbridge.android
& $pb025Adb -s $pb025Serial shell bmgr list sets
```

### D2D 与结论限制

官方提供 `backup_enable_d2d_test_mode` 和 GMS `D2dTransport` 的单设备测试流程；只在确有该组件的专用系统使用。AOSP AVD 缺通道时，应另用具备组件的 API 35 测试映像／测试设备补验，或标 `not run` 及补验条件，不能把缺通道视为已禁止 D2D。

本地 transport 测试不证明真实 Google Drive 上传，GMS 单机 D2D 测试也不等于厂商实际两机迁移。生产包被系统拒绝备份可作为该 transport 的有效证据，但不能据此声称 XML 的每个分支、所有 OS／ROM 都已运行。API 35、旧版与真机结果分别列出；有关键通道未验时保留该验收缺口。

不要用 `adb backup` 的输出文件小／空作为完成依据：Android 12+ 对该旧命令另有导出限制，它不能替代本节测试。真实云备份如需账户，由操作者自行在测试系统登录，凭证不进入仓库或脚本。
