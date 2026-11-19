# #36 许可证据补查与新包验证

## 2026-11-19 第二次续查（当前结果）

先 pull 到队友完成 Android 同步和双端冲突处理的 `0e29f44`，开工与提交前检查远程，无其他更新。本轮补到了 tr46 的历史证据，并扩充 native 组件文本；不升级依赖、不用新版本许可掩盖旧版本。

- tr46：原发布提交的直接后继只新增 MIT 许可证；用官方 Unicode 8.0.0 存档按原生成器重建，8,179 行、260,049 字节与安装包逐字一致。附同时代官方 ICU 分发保存的完整 Unicode 条款和转换说明；历史条款来源限定仍写入清单。见 [tr46 证据](TR46-LICENSE.md)。
- native：canvas SBOM 对应本地二进制 SHA256，Skia 的 12 个组件版本与固定 DEPS 相符；18 份完整许可/专利声明合入发布 notice。rolldown 固定 Cargo.lock 等研究材料保留，但锁文件不能充当实际静态链接清单。两 native 完整归属仍未核完。见 [native 审查](NATIVE-LICENSE-AUDIT.md)。

新包源提交 `f1611a6b7ca0f1eca5540b42aeab07157f120d5d`，命令 `pnpm package:offline --offline-deps`。清洁隔离包为 491 个依赖目录、根目录缺文件 63、**无任何已收集文本证据 0**、扫描受限 22；限制记录 3 项（两 native + tr46 历史来源说明）。零文本缺项不等于全部许可义务审查通过。

ZIP：`tmp/releases/paperbridge-offline-f1611a6.zip`，5,023,975 字节，SHA256 `2b6d349a50e933cd1cd76f770738d7246ef43b32b9686990888c63422f5a3316`。53 文件校验及独立解压后校验通过；递归检查未带 `.node/.dll/.exe/.so/.dylib`。包还包含 #39 的有限手动整理功能。研究用的代码、Cargo.lock 和 SBOM 未混充 license notice。

验证：492 项全量单测通过；最后新增仅本次任务终态用例后，相关两组 33 项通过。21 项浏览器回归全部通过；第一次全量遇到既有排版测试在 iframe 替换时抢读空节点，改为等待完整布局后重跑全量通过，未移除原断言。最终离线成品流程 1 项通过，typecheck/lint/依赖边界通过。人工/模型/云端验收未由这些测试替代。

#36 保持开放：人工安装验收按用户安排稍后进行，完整归属与模型/云端条件仍未完成。

## 2026-11-19 第一次续查（历史结果）

先 pull 到队友的 `572441f`（Chrome 同步 #23），提交前再次 fetch，无新增 main 提交。本轮 12 个无文本项中为 11 项补充了精确版本证据；清洁构建清单的 `missingAnyLicenseEvidence` 从 12 降至 **1**：`tr46@0.0.3`。其历史 MIT 全文及 Unicode 表版本归属仍无可靠证据，未借用新版许可填空。

- 同包 README / 源码头全文、固定 npm gitHead 原文、包内明确链接的作者许可快照分别标明来源。README 提取项额外验证已安装源文件 SHA256。
- 两个 native 包补入项目许可及已找到的第三方声明，但 Skia/ICU/Rust 等完整归属尚未核完；清单 JSON 和合并 TXT 均明确记录 `packagesWithReviewLimitations`，不以“有一份文本”代替完整审计。
- 所有补充 `.txt` 保留原始字节，Git 不作换行转换；collector 保持失败即停止的 hash、路径、文件类型检查。

新内部验收包源提交：`e811249a1e3b20b07fa208172754ce4cce108221`。
命令：`pnpm package:offline --offline-deps`。清洁隔离包为 491 个依赖目录、原根目录缺项 63、无任何文本证据 1、嵌套扫描受限 22、明确未完成的 native 审查 2。该清单含构建/开发依赖超集，不是浏览器实际捆绑清单。

ZIP：`tmp/releases/paperbridge-offline-e811249.zip`，4,979,234 字节；SHA256 `a847145df57355aecb6d6fb89bef6599c1613dfed70fd83fcd357254309da1da`。53 文件校验和独立解压后校验通过；成品目录自动化流程通过，无外部请求。正式离线包仍只有三个基础权限，不含 Hub 可选主机授权；普通 Chrome 构建包含 #43 的连接诊断。

20 项完整浏览器回归通过（包括实际构建 UI 的十种合成诊断状态、420px 宽度检查）。许可和诊断共 39 项定向单测通过，typecheck/lint/依赖边界通过。最终全量单测高并发时两项 PDF 测试触发 5 秒超时；未改断言或超时阈值，`pnpm exec vitest run --maxWorkers 2` 全量 440 项通过（33 文件，60.83 秒）。

#36 保持开放：你的人工安装验收稍后进行；历史许可证据、native 完整归属、模型/云端条件也没有冒充完成。#43 的本轮范围及剩余验收见 [连接诊断记录](HUB-DIAGNOSTICS.md)。

以下保留前一轮历史记录，旧包的“12”不是当前结果。

2026-11-18。先 pull，远程仍为 `9b3e67a`，无新的队友合并；#23 认领不变。

## 补充范围

- `vendor/license-supplements/index.json` 收录 51 个精确包名/版本/声明许可对应的上游全文证据：Firebase、WXT、webext。每条记录固定提交 URL、SHA256 和版本来源，不给其他版本套用。
- Firebase 依据 exact-version npm registry 的 gitHead；WXT/webext 依据固定提交的 package.json、发布 tag 或生成发布链。完整许可及例外原文保留。browser 的生成前源码版本与最终发布版本不同，其父子提交/生成工作流链明确记录；不声称独立验证了 provenance 数字签名。
- collector 增加有界嵌套 LICENSE/NOTICE 收集，拒绝链接和越界、声明不一致、hash 不符；深度、条目和字节限制触发会标记。
- 保留 `missingRootLicenseFiles`，新增 `missingAnyLicenseEvidence`；找到嵌套子组件许可证不等于整个包已完成许可审计。

来源与完整证据索引：[上游补充说明](../../vendor/license-supplements/README.md)。7 项新回归测试覆盖版本不匹配、篡改、声明冲突、路径/链接和扫描限制；独立审查核对了上游提交、版本链和 hash。

## 实际交付包

源提交 `51b493cb2c719914db3b3f74225fe2b1942fbcec`，运行 `pnpm package:offline --offline-deps`。本机缓存已齐全，491 个依赖全部复用、下载 0；不据此保证其他机器空缓存可离线构建。

| 指标 | 新隔离包实际结果 |
|---|---|
| 安装包目录数（含开发工具超集） | 491 |
| 原根目录无许可文件 | 63（历史口径保留） |
| 无任何已收集许可文本证据 | 12 |
| 触发嵌套扫描限制 | 22 |
| 分发文件校验 | 53 文件通过 |
| 自动化 | 380 单测、19 浏览器回归、1 个成品目录运行流程通过；typecheck/lint/依赖边界通过 |

Windows 初次 `git archive` 将许可 LF 转为 CRLF，SHA256 校验按预期拒绝发布。通过 `.gitattributes` 将固定 hash 的上游文本设为 `-text` 保留原字节；再次完整隔离构建通过，没有修改上游 hash 或放宽校验。

新内部验收 ZIP：`tmp/releases/paperbridge-offline-51b493c.zip`，4,948,309 字节；SHA256 `c036be3d78d192dc8131334bfdd8f64ef8f1d96c799b181a60f70360bfcee095`。压缩后独立解压，校验再次通过。新包包含 #42 的有限标签适配和 `label-variants.html`。成品新 profile 流程验证读取合成资料、扫描、授权填写、回读、撤销、PDF 入口，无外部 HTTP 请求和页面异常。自动化副本 localhost 授权不等于人工工具栏验收。

## 剩余项

无文本证据的 12 个包：`@humanfs/types@0.15.0`、`@napi-rs/canvas-win32-x64-msvc@1.1.1`、`@rolldown/binding-win32-x64-msvc@1.2.19`、`@webext-core/fake-browser@2.0.1`、`abstract-logging@2.0.1`、`esrecurse@4.3.0`、`imurmurhash@0.1.4`、`natural-compare@1.4.0`、`pg-types@2.2.0`、`pgpass@1.0.5`、`saxes@6.0.0`、`tr46@0.0.3`。它们来自开发/运行/服务依赖超集，尚未做精确捆绑归属审计；不能把 12 直接解释为浏览器运行时缺口数，也不能忽略扫描限制。

#36 继续开放：独立人工安装、剩余许可/捆绑归属和模型/云端评测条件仍未完成。#42 只完成明确别名适配，后台 Dreaming/恢复/耗电验收仍待后续，不关闭整个 issue。
