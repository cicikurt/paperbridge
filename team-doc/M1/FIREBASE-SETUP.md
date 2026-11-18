# M1 本机配置（开发验收）

## 你需要做的

1. 打开 https://console.firebase.google.com/ ，选择团队开发项目；添加 Web 应用。在 AI Logic 的 Get started 中选择 Gemini Developer API，完成引导。App Check 的 APIs 中确认 Firebase AI Logic 已 Enforced。
2. 项目设置 → 常规 → Web 应用 → SDK 配置，复制三个字段到 `apps/extension/.env.local`：

   ```dotenv
   WXT_FIREBASE_PROJECT_ID=填写projectId
   WXT_FIREBASE_API_KEY=填写apiKey
   WXT_FIREBASE_APP_ID=填写appId
   ```

   这是 Firebase Web 客户端配置，不是 Gemini API 密钥或服务账号。该本地文件已被 Git 忽略。M1 开发包不需要 `WXT_APP_CHECK_SITE_KEY`。
3. 运行 `pnpm build:extension:pb005`。Chrome → `chrome://extensions` → 开发者模式 → 加载已解压扩展，选择 `apps/extension/.output/chrome-mv3-pb005-debug`。不要加载正式包或 PB-007 的不同目录。以后重建需重新加载扩展。
4. 在测试表单页面点扩展工具栏图标打开侧栏。右键侧栏 → 检查，在 Console 保持打开；Settings → **Check M1 App Check**。SDK 输出当前 profile 的 debug token。Firebase Console → App Check → 应用 → 对应 Web App 三点菜单 → 管理调试令牌，登记该 token。再次点击按钮应显示 `App Check token obtained`。token 不要粘贴到聊天、Issue、Git 或截图。
5. Chrome 更新到支持设备端 Prompt API 的版本（官方要求 139+）。重新加载最新调试包，侧栏 Settings → **Prepare local model**；该按钮经 Firebase SDK 初始化模型，并显示首次下载进度。下载单独等待最多 5 分钟，推理另限 20 秒；停止等待会丢弃结果，不能保证 Chrome 底层推理已中止。保持同一 Chrome profile 与扩展目录。随后在样表进入 Memory 加载虚构资料 → Task 扫描 → **Resolve ambiguous fields with local AI**。初始化成功不等于推理成功，出现 `On-device suggestions ready for review` 后才有真实 `ON_DEVICE` 结果。

## 已自动处理 / 验收边界

2026-11-17 重新核对[比赛规则](https://firebasehybridaihackathon.devpost.com/rules)：参赛提交明确接受 App Check debug token。因此正式 attestation 是正式发布的后续要求，不应列为本次比赛的前置阻塞；仍需真实 Firebase 调用证据，并妥善保管调试令牌，不把它放入公开仓库。

- 专用 `pb005-debug` 构建在 SDK 初始化前启用 profile-local debug mode，只申请 App Check API 主机权限；没有云生成权限、页面通配权限或 token 硬编码。
- Check 按钮只交换 App Check token，不传记忆，不执行模型。返回认证成功不等于模型下载成功或 M1 通过。
- 私人匹配仍使用 Firebase AI Logic `ONLY_ON_DEVICE`，拒绝非 `ON_DEVICE` 返回。认证失败先停止；不回退云。
- 正式构建不启用 debug mode。Chrome MV3 正式 App Check attestation 仍需验证，不能将开发包当生产认证方案发布。
- 本地模型首次下载与真实侧栏授权仍需实际 Chrome 测试；自动化中的模拟 SDK 测试只证明错误处理和配置边界。

官方依据：[Firebase 混合推理设置](https://firebase.google.com/docs/ai-logic/hybrid/web/get-started) · [App Check Debug provider](https://firebase.google.com/docs/app-check/web/debug-provider)。队友公共云诊断另见 [PB-007 设置](../PB-007/FIREBASE-SETUP.md)。
