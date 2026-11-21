# PB-007 Firebase 控制台设置

本手册供开发项目的所有者和后续实施者使用。可先完成第 1、2 步准备配置。第 3 步的浏览器 token 在 PB-007 调试页实现并运行后生成。

## 1. 注册 Web App 并启用 AI Logic

1. 用团队 Google 账号打开 [Firebase Console](https://console.firebase.google.com/)。选择可用于测试的开发项目，或新建一个。Google Analytics 对这条链路是可选项。
2. 从「项目设置 → 常规 → 您的应用」选择已有开发 Web App，或点击「添加应用 → Web `</>` → 注册应用」。给它起一个便于识别的名字，例如 `PaperBridge Chrome Dev`。同一项目可有独立的 Android App 和 Web App，本任务读取 Web App 的配置。
3. 打开「AI Services → AI Logic → Get started」，选择 **Gemini Developer API**。由引导流程启用所需 API。打开「Security → App Check → APIs」，核对 **Firebase AI Logic** 是 `Enforced`。旧项目如果显示未强制，先确认这是否会影响同项目的其他应用，再由项目所有者启用。 [Firebase Web 注册](https://firebase.google.com/docs/web/setup) · [AI Logic 设置](https://firebase.google.com/docs/ai-logic/get-started?platform=web)

本阶段在 Spark 项目使用 `gemini-3.5-flash-lite` 验收不带搜索的普通云调用。该模型的 Google Search Grounding 需要对应额度。比赛额度获批后，先确认它覆盖这项功能，再按 [Milestone 的清单](MILESTONE.md#4-额度获批后的-grounding-复验) 在独立项目复测。 [Firebase 计费](https://firebase.google.com/docs/ai-logic/pricing) · [模型价格](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite) · [配额设置](https://firebase.google.com/docs/ai-logic/quotas)

## 2. 找到 Web App 的三个配置值

打开「项目设置 → 常规 → 您的应用 → 刚才的 Web App → SDK setup and configuration → Config」。从 `firebaseConfig` 取下表三个值，后续放在 **PB-007 checkout** 的 `apps/extension/.env.local`。该文件在 `.gitignore` 范围内。修改后重新构建并在 `chrome://extensions` 重新加载。 [Firebase Web 配置](https://firebase.google.com/docs/web/learn-more#config-object)

| Firebase Config 字段 | 仓库的本地变量 |
| --- | --- |
| `projectId` | `WXT_FIREBASE_PROJECT_ID` |
| `apiKey` | `WXT_FIREBASE_API_KEY` |
| `appId` | `WXT_FIREBASE_APP_ID` |

PB-007 调试包默认使用 Gemini Developer API。开发项目启用的是 Agent Platform Gemini API 时，在同一份 `.env.local` 设置 `WXT_FIREBASE_AI_BACKEND=agent-platform`，重新构建并核对公开页显示 **Agent Platform Gemini API**（`global`）。

这里的 `apiKey` 是 Firebase **Web App 客户端配置**，构建后可从客户端读取。App Check 用于验证调用，项目配额用于限流。AI Logic 引导流程负责提供方授权。`WXT_*` 只放可进入客户端包的配置。现有 `WXT_APP_CHECK_SITE_KEY` 用于项目里的 reCAPTCHA provider，本地 PB-007 调试方案由 Firebase Debug mode 交换 token，按方案无需填写 site key。单独的 Gemini API key、服务账号 JSON 与 App Check debug token 均留在私密存储中。 [Firebase API key 说明](https://firebase.google.com/docs/projects/api-keys) · [AI Logic 安全设置](https://firebase.google.com/docs/ai-logic/app-check)

## 3. 在实际扩展里登记 App Check debug token

1. 在仓库根目录运行 `pnpm build:extension:pb007`，在 D 盘独立 Chrome profile 的 `chrome://extensions` 加载 `apps/extension/.output/chrome-mv3-pb007-debug`。从侧栏进入 **Public lookup**，打开诊断页 DevTools 的 **Console** 后点击 **Check App Check**。SDK 会输出当前 profile 的 debug token。这一步只向 App Check 交换 token。保持同一扩展路径和 profile，便于重现。
2. Firebase Console 中进入「安全性 → App Check → 应用」，在对应 **Web 应用** 的三点菜单选择「管理调试令牌」，添加刚生成的 token。在「API」标签核对 **Firebase AI Logic** 为「已强制执行（Enforced）」。找不到菜单时检查当前项目、Web App 和权限，由项目管理员协助。 [中文步骤及截图](https://firebase.google.com/docs/app-check/web/debug-provider?hl=zh-cn)
3. 重新打开诊断页并点击 **Check App Check**。显示 `App Check token obtained` 后，再点击 **Send public question** 验证普通云回答。用另一个不登记的 profile 对照重跑。只有确认项目计费和配额后才勾选 **Enable Google Search Grounding**。用 Network 检查实际请求时，证据中去掉认证头、token 和完整配置。
4. 评委若要自行复现，可给出相同版本的安装／构建说明及 Web 配置，由其测试 profile 本地生成 token。项目管理员通过私密渠道接收并登记，验证完成后在同一菜单撤销。调试包仅供受控复现。公开发布所用 App Check 路径须单独验证。 [App Check Web Debug provider](https://firebase.google.com/docs/app-check/web/debug-provider)

仅完成本页的控制台准备即可交接实施。交接时告知开发项目已准备、AI Logic 与 enforcement 状态、Grounding 的计费档位是否获准。可直接在本机填 `.env.local`，无需把 key 或 token 发到聊天、Issue 或 PR。
