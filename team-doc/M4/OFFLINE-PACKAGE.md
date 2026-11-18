# #36 离线演示包

目标：提供不额外下载生成式模型、不需要 Firebase 凭证的安装包，包含正式扩展、静态虚构样表、合成规则、许可证、安装说明和完整性检查。英文 OCR 识别数据随包提供，不能称为“完全无模型资产”。评委说明源文件为 `docs/OFFLINE-QUICKSTART.md`，打包时复制为包根目录的 `README.md`。

## 产物与复现

使用已安装的 Node.js 24、pnpm `11.25.0`、Git 和 `tar`。维护者从已提交、tracked 文件干净的源码检出执行；脚本自行导出独立 Git archive、安装锁定依赖并构建。允许下载普通开发依赖，不需要下载浏览器或生成式模型：

```sh
node scripts/package-offline.mjs
```

等价入口为 `pnpm package:offline`。对产物运行自动化验证时，在已有开发依赖及 Playwright Chromium 的源码环境中设置 `PB_PACKAGE_DIR` 为成品目录，再执行 `pnpm test:offline-package`。例如 PowerShell：

```powershell
$env:PB_PACKAGE_DIR = 'C:\path\to\release-folder'
pnpm test:offline-package
```

该测试命令不是评委使用成品的前提，也不能替代独立人员安装验收。

输出目录：`tmp/releases/<完整commit ID>/`，已有目录不覆盖；可用 `--commit <完整commit ID>` 指定源码版本。不会使用当前工作目录的旧构建产物或未追踪 `.env`。包内约定：

| 路径                                    | 用途                                                         |
| --------------------------------------- | ------------------------------------------------------------ |
| `extension/`                            | Chrome 加载已解压扩展的目标；含本地 PDF/OCR 资源和第三方声明 |
| `demo/`                                 | 已构建静态样表，无开发服务器依赖                             |
| `rules/`                                | 团队编写的虚构规则及来源说明                                 |
| `README.md`、`LICENSE`                  | 安装、支持范围和许可证                                       |
| `SHA256SUMS.json`、`verify-package.mjs` | 文件清单与完整性检查                                         |
| `serve-demo.mjs`                        | 仅监听 `127.0.0.1:5173` 的静态服务器                         |

安装者只需已安装的 Chrome 和 Node.js 24，不必运行 pnpm。先 `node verify-package.mjs .`，再 `node serve-demo.mjs`；Chrome 加载 `extension/`，打开本地样表后点击工具栏图标授予当前页访问。不能把自动化测试副本的 localhost 权限放入正式包。

默认打包允许获取开发依赖。`--offline-deps` 只尝试使用已有缓存；缺少依赖或 pnpm 元数据时会明确失败，不能承诺本机缓存足以复现。不得把“成品可离线运行”写成“空机器断网也能安装构建工具和依赖”。

## 边界

- 可演示：确定性表单匹配、来源审阅和披露授权、填写回读、条件撤销、同站同标签页继续任务、本地资料、文本 PDF/受限英文图片导入、合成规则比较、受支持可填写 PDF 导出副本。OCR 使用已打包识别数据，不在运行时下载。
- PDF 导出保留已有/未选择字段；字体编码、文本容纳、字段类型及文件结构仍有限制。源仓库详细记录为 `team-doc/M4/FILLABLE-PDF.md`。不是任意 PDF 都兼容。
- 独立覆盖表保留真实未命中的标签，不修改测试以宣称满分。源仓库基线为 `team-doc/M4/FORM-COVERAGE.md`。
- 不配置或宣称验收：实际设备模型、Firebase/App Check、真实云端 Grounding、Android/Hub 同步。Chrome 安装成功不等于本地模型可用；Edge 也需单独验证。
- 包不得夹带 `.env`、凭证、debug token、浏览器 profile、IndexedDB、用户文件或含个人资料的日志。运行时输入和下载的个人副本不应放回发布目录。

## 验收状态必须分开记录

此文档定义离线交付步骤，不替代验证结果。#36 的独立人工清洁安装与云端评测可用性仍待验收，不据此宣称 M4 全部完成。

依赖声明补充：`licenses/DEPENDENCIES.json` 和 `DEPENDENCY-LICENSES.txt` 扫描已安装 pnpm 实际包根，包含开发/构建工具超集，并非运行时捆绑代码的精确清单。部分包没有根目录 LICENSE/LICENCE/COPYING/NOTICE 文件，原根目录缺项保留在 `missingRootLicenseFiles`；新增有界嵌套扫描和精确版本、hash 校验的上游补充，无任何已收集文本证据的缺项另列 `missingAnyLicenseEvidence`，不能根据 package.json 声明推断许可证材料完整。后续仍需核对上游或嵌套 notice；本次内部离线验收包可以记录这一限制继续验证功能，但不因此关闭 #36 或宣称发布许可证审计完成。

`SHA256SUMS.json` 记录文件 SHA-256 与构建来源；校验可以发现文件变动，不等于发布者签名或跨平台逐字节可复现声明。

发布时记录：源 commit、打包命令、包内校验结果、正式 manifest、静态服务器绑定地址，以及使用该产物的自动化结果。另由独立人员在新浏览器 profile 中按包内 README 完成安装、工具栏授权、填写/手改/撤销和 PDF 下载，记录浏览器、平台、成功项与失败原因。真实云端或模型验证单独记载，不用离线结果代替。
