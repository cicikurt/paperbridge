# #36 许可证据补查与新包验证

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
