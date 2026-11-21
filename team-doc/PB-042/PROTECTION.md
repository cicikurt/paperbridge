# PB-042 三端保护与恢复手册

本轮候选范围为 Windows Chrome、Android 15 API 35 模拟器与本地 HTTPS Memory Hub。三端通过同一隔离环境使用虚构资料。目标 Android 真机、实际部署和使用真实身份资料另行审批。应用中原有的同步批准、冲突比较、墓碑和清库代际继续适用。 [实施清单](MILESTONE.md) · [Issue #40](https://github.com/cicikurt/paperbridge/issues/40)

## 数据落点与保护范围

| 位置 | 内容 | 拷贝或失窃边界 |
| --- | --- | --- |
| Chrome `paperbridge` IndexedDB | 规范 Markdown、事实与来源、投影、任务、Hub 连接凭证、待发及冻结队列、冲突和游标。 | PB-042 包在 IndexedDB 写入前加密值。记录 ID、版本和用于现有查询的关系键仍可见。新库冷启动需用户口令或恢复码。浏览器活跃会话、OS 交换文件、页面已读取的值和用户另存的 PDF 在此范围之外。 |
| Chrome 内存和操作系统 | 仅本次资料、尚未批准的导入、原件预览、模型输入、撤销草稿及待下载 PDF。 | 应用用进程内暂存和对象 URL。锁定后侧栏重新挂载，任务与撤销草稿清空，同步取消，随后解锁重新核对旧任务。用户确认导出的文件由用户保管。 |
| Android Room | 规范正文、投影、来源、同步状态、队列、冲突、Hub token 封装和凭证关联。 | PB-042 APK 在 `paperbridge-memory.secure.db` 与其 journal/WAL 使用 SQLCipher。独立的 Keystore AES 密钥保护 `no_backup` 下的数据库口令。Android 系统锁与应用 UID 提供访问边界。已解锁且拥有应用权限的进程、系统管理员或模拟器管理者可能读到运行时资料。 |
| Android 附件和任务 | 原件由用户给出读取授权。图片及识别预览、手动任务和 PDF 核对保存在内存。PDF 管道输入和填好的副本在内存中暂存。 | 用户选择保存位置才写入 PDF 副本。应用数据库、文件、偏好和缓存继续以 PB-035 的 Android 备份策略排除。目标系统及厂商设备迁移需实际复验。 |
| Hub PostgreSQL 数据卷及 WAL | 获批记忆的正文与来源、版本、墓碑、变更流、回执、冲突标识和设备管理记录。 | 保护模式在 SQL 写入前加密 Markdown 和事实。历史操作摘要从普通 SHA-256 改为带密钥的摘要。数据库仍可看到 ID、版本、时间与设备显名等运行元数据，设备名请使用代号。Hub 运行时能读取有权同步的结构化内容，TLS 仅保护传输。 |
| Hub 配置、日志、备份 | Compose 认证文件及数据密钥在独立受限路径，数据卷装载 PostgreSQL 数据与 WAL。 | 权限限制适用于数据密钥、TLS 密钥和备份。复制包含密钥的完整 Docker 宿主机可能同时得到密文及解密能力。旧卷、WAL 段、浏览器 LevelDB 旧文件和操作系统快照可能保留迁移前或删除前的数据。需要按介质保留策略管理。 |

Chrome 环境按既有发布回归检查权限。候选构建入口是 `pnpm build:extension:pb042`，产物在 `apps/extension/.output/chrome-mv3-pb042`。Android 通过 Gradle 的 `-Ppb042` 打开保护。Hub 在现有 `compose.hub.yml` 与 `compose.pairing.yml` 之上叠加 `compose.protected-storage.yml`，给迁移进程和 Hub 指定独立的 `PB_HUB_DATA_KEY_FILE`。未启用该配置的普通分发沿用原存储行为。真实资料放行只对经审核的候选渠道生效。

## 密钥和旧库迁移

- Chrome 候选首次设置会生成随机数据密钥。记录采用 AES-256-GCM，浏览器 Web Crypto 以 PBKDF2-SHA-256 的 60 万轮和随机盐派生 AES-KW 包装密钥。独立随机恢复码包住同一数据密钥。口令和恢复码由用户持有，复制 IndexedDB 只能得到密文、必要索引和包装后的密钥。口令应为长且独立的随机口令。密钥留在扩展服务工作线程的本次会话内，关闭 Chrome 或锁定后需重新打开。 [Web Crypto](https://www.w3.org/TR/webcrypto/) · [noble-ciphers 2.4.0，MIT](https://github.com/paulmillr/noble-ciphers)
- Chrome 使用上一支持版本的 IndexedDB 数据执行一个事务。表、索引、ID、版本和同步待发意图保持。逐表回读后写入完成标记。错误或中断使事务回滚。迁移资料是此前可能落盘的明文，正式候选应在经过检查的新 profile 使用。对原 profile 的文件、卷快照与备份，负责人另行清理或按期销毁。
- Android 从 Room 旧库用 SQLCipher 的 `sqlcipher_export` 写到临时加密库，检查完整性及 Room 打开后替换到使用位置，再移除旧库的应用可见文件。口令由系统随机数生成，首次显示恢复码并可从已解锁应用查看。仅保留 Keystore 包装后的值。恢复码可用于仍有同一加密库文件但设备密钥封装丢失的情况。先只读验证恢复码，再重新封装。 [Android Keystore](https://developer.android.com/privacy-and-security/keystore) · [SQLCipher Android 4.17.0](https://github.com/sqlcipher/sqlcipher-android/releases/tag/v4.17.0)
- Hub 管理员生成随机 32 字节密钥，文件内容为 64 个十六进制字符。迁移在独占事务中校验各条加密数据、保留版本和回执后写入保护标记。启动读取既有标记并核对密钥，避免混合保护状态。Hub 生产候选应从新卷起步。若迁移旧卷，旧 WAL、快照、旧逻辑备份和底层文件剩余明文均需由部署负责人处置。
- 本版本采用 v1 密钥和文件格式。计划更换密钥时，在停写窗口核对当前数据及可信恢复来源，重建新 profile、安装或 Hub 卷，生成新密钥并重新配对。旧密钥从运行环境撤销，旧副本按其保留策略退役。运行时没有原地轮换入口。怀疑密钥泄露时，先停止资料访问和同步，并由负责人评估旧副本暴露范围。

## 备份与安全恢复

1. Chrome 或 Android 忘记本机口令或设备级封装但仍持有原来的加密资料时，可用恢复码打开。Chrome 的「Encrypted backup」另外支持导出带墓碑的加密记忆档案。需要恢复时，从仍可信且暂停修改的原 profile 获取当前校验码，在空白新 profile 输入该校验码和原恢复码。恢复会重建投影，保留记忆 ID、版本与来源，配对资料和旧队列留在原设备。缺少当前校验码时，留在隔离状态。没有可信本机来源时，仍存在于当前 Hub 且经批准同步的部分，可用新安装重新配对后接收。仅本机且没有可用加密档案的内容无法找回。原样复制 Chrome profile 或 Android 应用目录只用于隔离核查，旧设备同步凭证不能用作恢复码。
2. Hub 管理员在停写窗口对保护库使用 PostgreSQL 17 `pg_dump -Fc`，排除 `hub.device_credentials` 和 `hub.pairing_codes` 的数据。备份含加密正文和运行元数据。归档使用 OpenSSL CMS 的 AES-256-GCM `AuthEnvelopedData`，用独立恢复证书和 RSA-OAEP-SHA-256 加密。Hub 数据密钥、备份恢复私钥、数据库密码和档案分开保管。验收用临时密钥和库只含虚构资料。 [pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html) · [OpenSSL CMS](https://docs.openssl.org/3.5/man1/openssl-cms/)
3. 恢复由操作者验证归档来源，完整解密 CMS 档案到受控临时目录。解密成功后用 `pg_restore --single-transaction --exit-on-error` 导入没有 Hub 或代理接入的新隔离数据库。从仍可信的当前源库取得 `pairing-admin.js backup-checkpoint` 的三项值并留证。源库在比对和切换期间保持停写。无法得到当前的、独立确认的删除状态时，保持隔离，禁止重新开放同步。 [pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html)
4. 在**隔离目标**的迁移容器运行 `node dist/pairing-admin.js activate-restored-vault <当前源代际> <当前源高水位> <当前源库指纹> --confirm-isolated-copy`。命令核对当前源提供的三项值、Hub 数据密钥和活动正文完整性，再在同一事务中撤销已有设备、清除令牌、配对码和回执、推进代际。停用旧源后，操作员才将新 Hub 接通，并为替换设备签发新配对码。仅能从备份本身读取水位时不执行激活命令。
5. 备份负责人登记备份日期、源代际、高水位、归档保管者、到期日和销毁结果。受控旧备份在完成复核后立即退役。旧隔离库、恢复临时文件以及停用卷同步清理。受强制保留规则约束的副本限制访问，由保管人到期销毁。本次不启用 WAL 归档或宿主快照做恢复。

## 删除与设备遗失

Chrome 的单笔忘记和本机清除、Android 的删除与清除沿用原入口。仅本机清除停止本机使用，已同步资料的远端删除要继续按已有墓碑或由 Hub 管理员执行清库。管理员在现有 `pairing-admin.js revoke <device-id>` 撤销遗失设备，然后验证旧凭证拒绝同步。替换设备使用新身份配对和重新审批。

已解锁的遗失设备、长期离线客户端、原始文件、另存的 PDF、已经填入的网页及自行制作的快照可能继续持有资料。Hub 撤销可以阻止该设备后续访问 Hub。需要清除这些副本时，由设备或文件的持有人执行操作；负责人记录无法接触的设备及剩余风险。旧备份需要在可复核的隔离环境核对，不通过源码检查以外的人工覆盖路径恢复。

## 虚构标记

| 标记用途 | 允许出现的位置 | 检查方法 |
| --- | --- | --- |
| 已批准正文、来源和编辑值 | 用户核对界面、解锁后的应用内存、获批后在 Hub 经过授权的 HTTPS 返回。 | 从原入口导入、检索、编辑，检查实际 IndexedDB 行、SQLite 文件、PostgreSQL 行及服务日志。 |
| 未选中的来源或仅本次资料 | 导入或当前任务会话内存。 | 关闭任务或重开后检索并查持久层。 |
| 已删记录、旧备份 | 当前库仅可保留墓碑；旧备份只在隔离存放位置。 | 用删除前后备份比较当前水位，核对激活失败或当前恢复后的墓碑。 |
| 冲突候选、待发及冻结操作 | 本机加密库。获准的结构化值按现有队列规则同步。 | 迁移和重试时比较原意图，包括 ID、版本及确认状态。 |
