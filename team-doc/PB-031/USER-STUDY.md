# PB-031 Chrome 试用任务

请两位平时会填申请表的人各独立试一次，预留约 15 分钟。可以边操作边说自己在找什么、看到了什么。所有任务使用虚构的 Alex Example，没有真实申请要提交。[GitHub #32](https://github.com/cicikurt/paperbridge/issues/32)

## 试用者

从组织者打开的两页练习表开始。请至少用键盘完成第一次审阅、勾选授权和暂停。按 `Tab` 或 `Shift+Tab` 移动，按空格勾选，按 `Enter` 或空格按按钮。卡住时先说出你原本想做什么，以及屏幕上有什么提示。

1. **填第一页并撤销。** 用 PaperBridge 自带的演示资料查看姓名和邮箱建议。指出其中一项从哪里来，以及软件目前检查了表格的哪些部分。先勾选授权，再暂停任务。然后继续、重新授权并填写。把网页上的姓名手动改成 `Alex Trial`，再撤销扩展上一次填写，看看网页上的姓名和邮箱各是什么。
2. **继续第二页。** 从网页进入下一页，继续原任务。查看这一页是否要单独授权。勾选网页上的 `Show conditional status field`，重新检查这页。指出现在少了什么资料，以及哪些内容仍未检查。
3. **用一次资料。** 把组织者提供的 `pb031-partial.pdf` 加入 PaperBridge 的导入预览。看两页分别读到了什么，只把 `Student` 保存给这次任务。此处代表虚构角色 Alex 本人在填表。回到任务，查看新建议和来源，并授权填写第二页。结束任务后，去记忆里查刚才那条 `Student` 还在不在。
4. **保存再删除。** 手动把 `Student` 作为 Alex 的 `status` 保存到本地记忆。关掉侧栏再打开，查这条资料是否还在，然后删除它并再查一次。看网页上的身份字段现在是什么，说说删除记忆会怎样影响已经填到网页上的值。

## 组织者

在 D 盘为每人准备干净的 Chrome 测试配置，加载本轮构建中含 `manifest.json` 的扩展目录。记录提交号、Chrome 版本、试用日期和输入方式。启动本机演示服务器，打开 [两页练习表](http://127.0.0.1:5173/step-one.html)，保留空白表单和空白记忆。用离线包时，按 [离线快速上手](../../docs/OFFLINE-QUICKSTART.md) 启动，无需配置 Firebase、Hub 或模型。

试用包附带两页练习 PDF。第一页含 `Current status: Student`，第二页留空。直接从仓库组织时，可在已检出的仓库根目录生成同样的文件。把 D 盘的文件路径交给试用者。

```powershell
New-Item -ItemType Directory -Force tmp | Out-Null
node --input-type=module -e "import { makeTextPdf } from './tests/fixtures/text-pdf.ts'; import { writeFileSync } from 'node:fs'; writeFileSync('./tmp/pb031-partial.pdf', makeTextPdf([['Current status: Student'], []]));"
```

先把「试用者」一节发给参与者。看到犹豫或误操作时记下当时的页面和提示，用「你现在想做什么」了解判断。等参与者明确卡住后再给提示，记录提供的帮助。两人分开试，每次从相同的初始状态开始。

| 任务 | 观察和核对 |
| --- | --- |
| 1 | `Memory` → `Synthetic demonstration data` → `Load synthetic demo facts`。在表单标签页点扩展工具栏图标后，通过 `Task` → `Scan current page` 开始。建议显示 `Source`。暂停后有 `Paused` 文字，旧的填写授权被取消，重新继续后才能审阅和授权。`Undo last fill` 恢复邮箱的空白并保留手动改过的姓名。看键盘焦点是否可见、顺序是否可用，以及提示更新时焦点是否意外跳走。如果试用者走 `Add information` 或 `Back to task`，观察焦点能否跟到目标标题，再按 `Tab` 继续操作。 |
| 2 | 在原标签页通过 `Next step (manual navigation)` 前往下一页，再用 `Continue on current page`。授权复选框初始未选。显示条件字段并重新检查后，`Missing information` 出现一项，`Not inspected` 仍说明后续页面及新显示的字段需要检查。请参与者用自己的话区分「缺资料」和「还没检查」。 |
| 3 | 从 `Memory` 选 `Document or image file`。导入预览列出两页，第二页提示没有内嵌文字。勾选第一页资料，将 `Whose imported information?` 选为 `My information`，`Keep confirmed facts` 选为 `Only this task`，再确认。`Continue on current page` 后检查候选值与页行来源。填写并 `Cancel` 后用 `Search facts or sources` 核对临时资料已清除。观察者记录参与者能否仅凭文字察觉第二页的解析限制。 |
| 4 | `Memory` → `Add a fact` 后焦点应落到 `Value`，可用键盘回到 `Field` 选择 `status`。用 `Confirm and remember` 保存。重开侧栏后还能找到，用 `Forget this note` 删除后找不到。对照网页上的 `Current status`，追问网站原先读到的内容会怎样。 |

## 回传记录

每位参加者每项记「独立完成」「提示后完成」「未完成」或「未测」，附大概耗时和一条具体观察。可复制下表回传。用编号代替姓名，复述时只保留虚构资料。

| 试用者编号 | 任务 | 结果及耗时 | 卡在哪里、看到的提示、如何理解或给了什么帮助 |
| --- | --- | --- | --- |
| 1 / 2 | 1、2、3、4 各填一行 |  |  |

汇总两份记录后，为每个实际阻塞或误解标注处理方式。修复后用同一任务复测并记下结果。真实 Google Search Grounding 和 Android 试用另行记录。
