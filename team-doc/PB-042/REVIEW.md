# PB-042 M6 安全评审材料

2026-11-21 · 分支 `codex/pb-042-protected-memory` · 基线 `668985a`。候选是 Windows Chrome、Android 15 API 35 模拟器和隔离 HTTPS Hub。此记录待评审，真实身份资料暂不开放。 [Issue #40](https://github.com/cicikurt/paperbridge/issues/40) · [验收记录](VALIDATION-2026-11-21.md) · [用户保护与恢复说明](PROTECTION.md)

## 供复核的候选产物

| 组件 | 产物 | 已核对 |
| --- | --- | --- |
| Chrome MV3 `0.1.1` | `tmp/pb042-review/paperbridge-chrome-pb042-0.1.1-local.zip`。ZIP 内 32 个文件与实际验收的 `chrome-mv3-pb042` 目录逐文件比对相同。 | 正式 Chrome 157 验证保存、锁定、恢复访问、临时资料和工具栏授权。无永久网站授权。HTTPS Hub 的授权是可选权限。ZIP 供本机评审，分发渠道及扩展 ID 待定。 |
| Android `0.1.0`（`versionCode=1`） | 用 `-Ppb042` 构建 `app-release-unsigned.apk`。`app-release-emulator-only.apk` 由本机 Android Debug 证书签名。 | 用 `apksigner` 确认测试 APK 的 v2 和 v3 签名。实际冷启动及系统拒绝备份有证据。正式 APK 须用分发证书签名，并复验目标渠道的安装或升级。 |
| HTTPS Hub | 验收镜像 `paperbridge/memory-hub:pb042-acceptance`，镜像 ID `sha256:8861abfacb7bb065c431d7cf1f3d68f80c9605baa6bec9b879b85fc3dce11c4b`。 | 验收镜像以 `node` 用户运行。Hub 与数据库没有直接发布主机端口。独立 Caddy 测过 TLS、审批后双向同步、撤销、恢复及清库。待以计划使用的域名、证书和部署环境复验。 |

本地文件的完整 SHA-256 见工作树下 `tmp/pb042-review/SHA256SUMS.txt`。验收时使用测试证书、专用数据卷和测试恢复材料。

## 安全评审核对项

| 核对项 | 已取得的证据 | 放行前待确认 |
| --- | --- | --- |
| Chrome 旧资料 | 旧 Chrome profile 的 LevelDB 日志曾检出迁移前的虚构标记。新 profile 从加密档案恢复后，扫描未发现所测旧标记。D 盘的 BitLocker 状态见验收记录，作为宿主环境信息。 | 核对旧 profile、导出文件和备份的处置。新资料使用已验证的新 profile 流程。 |
| 密钥丢失及恢复 | Chrome 通过恢复码访问加密记忆，档案恢复还要求可信当前来源的校验码。Android 丢失试验密钥封装后，只有合法恢复码能打开仍存在的加密库。Hub 启动拒绝缺失或错误的数据密钥，档案缺私钥或损坏会在导入前失败。 | 核对实际使用者能取得恢复材料，且材料与备份分开保管。没有可信当前来源时，档案维持隔离。 |
| 删除与设备丢失 | 旧备份不能恢复已删资料，当前备份保留无正文墓碑。旧设备凭证撤销后返回 `401`，替换设备用新配对码可读获准同步的记忆。Hub 清库后旧响应没有让 Android 恢复已删内容。 | 核对说明中的边界。Hub 可读取运行时获准同步的结构化记忆。撤销不删除遗失设备已有的离线副本、用户另存的文件和宿主历史快照。 |
| 生产模型与公开查证 | PB-035 的端侧推理与公开查证成功记录分别来自 `pb005-debug` 和 `pb007-debug`。PB-042 当前包的公开查证按钮禁用，浏览器未发送公开查询。当前配置没有生产 App Check 站点密钥，本机模型按钮也禁用。 | 若拟开放模型，须以正式候选重验。当前 Chrome App Check 的 Web SDK 尝试从外部载入 reCAPTCHA 脚本，候选 MV3 扩展页面仅允许自身脚本。仅提供站点密钥不足以证明正式认证可用。拟启用公开查证时另验正式后端、App Check 和实际发送内容。 [PB-035 验收](../PB-035/VALIDATION-2026-11-21.md) · [Firebase App Check](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider) · [Chrome MV3 远程代码要求](https://developer.chrome.com/docs/extensions/develop/migrate/remote-hosted-code) |

评审人须核对候选产物、实测证据、恢复材料保管和用户说明，再由负责人批准具体版本、分发渠道与支持范围。当前放行状态为待评审，待补证据见上表。
