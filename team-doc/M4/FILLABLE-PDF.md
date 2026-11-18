# #37 标准可填写 PDF

不需要模型、Firebase、联网或额外下载。Task / Memory → **Fill a PDF** → 选择文件 → 手动输入或选择已确认资料 → 逐字段勾选 **Include** → **Create filled PDF copy** → **Download filled PDF copy**。下载后请在 PDF 阅读器中复核并自行提交。

## 支持边界

- AcroForm 文本、多行文本、下拉、单选和复选框；保留交互字段，不扁平化。不做自动语义映射，资料来源由用户选择。
- 原值与新值并列展示。默认没有字段获准导出；改值或换来源会取消该字段的勾选。未选字段保留原值。
- 已确认资料排除冲突、撤销、过期等不合格来源；导出前后重新读取资料并核对 revision / value。手动改值后标为手动输入。
- 文件最大 5 MiB、20 页、60 个字段，独立 worker 最长 30 秒；取消、换文件、离开页面会终止或丢弃旧结果。原文件不覆盖，PDF 不保存到资料库、不上传。
- 使用 Helvetica 可编码字符；8–12 pt 范围按每个控件宽高检查。不支持的中文字形、emoji、无法容纳的长文本明确拒绝，不能静默截断。当前不是多语言字体方案。
- 加密、签名、XFA、扫描件/无表单、活动脚本或外部引用、重复/孤立控件拒绝。只读、密码、富文本、梳状、隐藏/旋转/页外控件不允许修改。显示值与导出值不同的下拉暂不编辑。
- 这不是通用 PDF 净化器，也不保证所有第三方 PDF 兼容；支持范围以检查结果为准。

## 验证证据

2026-11-17，美东：22 项真实 pdf-lib 单测；完整项目 319 项单元测试、18 项浏览器回归通过，typecheck / lint / check:deps / build 通过。实际生产打包扩展在独立 Chromium profile 中上传、填写、导出并下载合成 PDF，不使用模型或假的导出函数。最终窄屏修复后 PDF E2E 再次通过，另覆盖第二窗口修改来源后拒绝旧草稿导出。

浏览器测试验证：7 个显式选择字段、日期、前导零、多行、下拉、单选、复选框、只读原值、源字节不变、修改后撤销下载与勾选、Discard、390px 无横向溢出、无外部 HTTP 请求、无页面异常、worker 不泄露 PDF 数字 canary 到控制台。

独立 Python pypdf 重读 8 个 canonical 字段和 9 个 page widgets，检查父字段、值及 `/AP /N`。Poppler 渲染导出文件后人工检查：文字清晰、长文本换行、前导零、勾选/单选正确，未见裁切或内容丢失。Poppler 本机提示 Symbol / ArialUnicode 替代字体不可用；本例实际可见控件与文本均正常，不据此声称任意字体兼容。

可复跑：`pnpm build:extension`、`pnpm exec vitest run tests/fillable-pdf.test.ts`、`pnpm exec playwright test tests/e2e/fillable-pdf.spec.ts`。输出证据在忽略目录 `tmp/pdfs/`，不包含用户数据。第三方许可证随扩展打包为 `PDF-THIRD-PARTY-NOTICES.txt`。

此验证不等于用户当前 Chrome 工具栏/侧栏验收；M1 实际设备模型与其他未完成的 issue 不因此关闭。
