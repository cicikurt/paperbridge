# PB-020 Android 本地记忆实施清单

[GitHub Issue #16](https://github.com/cicikurt/paperbridge/issues/16) · [技术方案](README.md) · [共享合同](https://github.com/cicikurt/paperbridge/blob/86fb102191e1613f83f5479741a6ea245625b96a/packages/contracts/CONTRACT.md) · [Android 构建入口](../../apps/android/README.md)

按第 1 到 4 节实施，每步用对应检查确认后再往下走。第 5 节在 API 35 AOSP 模拟器上验收。使用虚构资料，每个待办按实测结果勾选。环境缺失或用例未执行时，记录 `not run`、原因和补验条件。

## 1. 先验证 Room 和 KSP 能构建

- [x] 开工先记录 `git status` 和实际提交，核对 Issue #16、PB-018 的 Compose「记忆」入口、Android Gradle 配置及 Web `MemoryStore` 的保存行为。在现有工具链上跑一次 `:app:assembleDebug`，留下基线结果。
- [x] 先试技术方案中的 Room 2.8.5 与 KSP2 2.3.11。在现有 `apps/android` 工程用一个实体、DAO 和 `@Database` 验证代码生成及 schema 导出。运行 `:app:checkDebugAarMetadata` 和 `:app:assembleDebug`，核对生成的数据库实现、schema 文件和普通 Debug APK。用实际构建结果确定依赖版本，遇到不兼容先定位具体依赖。

## 2. 对齐共享合同和样例

- [x] 用 `packages/contracts/schemas.json` 和 `CONTRACT.md` 对齐 Kotlin 的 `Memory`、`Fact`、`Source`、`SyncOperation` 与既有错误语义。从 Web 保存逻辑得到规范 Markdown 样例，包括 `# Memory`、JSON 事实围栏和末尾换行。将对照用的合成 JSON 放入 `packages/test-fixtures/`，让 TS 和 Kotlin 两端读取同一文件。
- [x] 跑 TS 与 Kotlin 定向测试。两端往返后事实顺序和字段一致，`00123` 保持字符串，Unicode 与转义可无损还原。分别检查边界拒绝错误类型、未知键、非法枚举、重复事实 ID 和损坏的 Markdown 事实块。按层记录结果，结构校验用共享 Schema，重复 ID 和规范 Markdown 用仓库规则。

## 3. 实现 Room 仓库和待发队列事务

- [x] 定义 `notes`、`fact_projections`、`outbox` 和 `vault_meta`，把正式 v1 schema 导出到仓库。规范 Markdown 是事实来源，投影按笔记与事实 ID 重建。用 Android 上的 Room 测试从同一份 Markdown 写入并重建投影，比较内容和顺序。
- [x] 保存时在 `withTransaction` 内比较当前版本和调用者的期望版本，新建从 `0` 写为 `1`，编辑每次递增。笔记、投影和需要变更的待发项一起提交。普通保存仅写本机，有排队请求或已有未发项时，替换为一条最新快照。用合成样例查验每次保存的版本、快照和待发项数量。本期 outbox 只在本机处理，服务端版本和发送边界交给 PB-023／PB-025。
- [x] 删除按期望版本写入无正文的删除标记，移除对应投影和旧待发值。有排队需要时，事务内换成删除快照。清空本机记忆按合同清除相关数据并推进 `vaultEpoch`。让事务中的写入异常传播到事务边界，再映射为 `STORAGE_FAILED`。第 5 节验收回滚、删除、并发与重开结果。

## 4. 接通原生记忆界面和任务范围

- [x] 从已有「记忆」页接通确认保存、按事实键／值／来源搜索、编辑、来源详情和删除。提交编辑时携带界面读取的版本。`CONFLICT` 时保留未提交的输入，提示重新加载核对。按 Web 的规则派生跨来源事实冲突，冲突提示与已保存事实分别处理。
- [x] 从「当前任务」的手动入口建立任务范围。仅本次资料随活动任务保存在进程内，用户可以返回任务查阅该资料。结束、取消、切到新任务、任务后台中断或进程退出时清理。调用链检查 Room、outbox、`SavedStateHandle` 与日志都不持有临时事实。
- [x] 用本机来源状态与来源设备元数据生成来源详情。手动事实显示确认来源。远端事实显示来源设备或「来源设备未知」，只有本机持有可用原件时才提供打开入口。共享来源字段保留原结构，路径、`content://` URI 和附件留在导入设备。

## 5. API 35 AOSP 模拟器验收

安装无 Firebase 配置的普通 Debug APK，从系统桌面打开。用 `adb devices -l` 选定模拟器，以 `adb -s <serial> install -r apps/android/app/build/outputs/apk/debug/app-debug.apk` 安装。事务用例通过 `connectedDebugAndroidTest` 运行真实 Room 和 SQLite，使用独立测试库。界面用例从应用的「记忆」和「当前任务」操作。

- [x] **重启持久性。** 在普通 APK 保存事实 `00123`，按来源或值查找，改为 `00456` 并保存。记录 PID，然后 `adb -s <serial> shell am force-stop com.paperbridge.android`，从桌面重新打开并确认新进程。检查仍可查到 `00456` 及原来源。另用文件型测试库提交带待发项的版本，关闭 Room 后重开同一文件，核对笔记、投影、版本和 outbox 的 ID、数量及快照。
- [x] **事务回滚。** 在测试库先写入一条带待发项的旧版本。仅在测试库通过 SQLite 触发器等方式让下一次 outbox 写入失败，调用正式仓库保存入口尝试改值。预期收到 `STORAGE_FAILED`，原文、版本、投影和旧快照都仍在，待发项数量与操作 ID 不变。撤销测试故障后用相同期望版本重试，三处一起更新。
- [x] **删除。** 在 UI 删除一条已保存事实，确认列表和搜索结果移除该事实，结束进程后重新打开仍找不到。用事务测试把带待发项的笔记删除，核对版本递增、Markdown 为空、事实为空、投影为零、队列里仅剩不含旧值的删除快照。旧版本编辑应返回 `CONFLICT`，笔记保持删除状态。对清空用例检查数据移除与 `vaultEpoch` 同次更新。
- [x] **版本冲突。** 从同一版本取两个编辑快照，先提交一个，再提交携带旧版本的另一个。仓库测试查验旧提交返回 `CONFLICT`，胜出的正文、版本、投影和待发项保持一致。界面测试通过测试侧提交第一个编辑，再保存用户手中的旧副本，观察冲突提示、未提交输入及重新加载后的已提交值。另用同键、不同值的有效本人事实核对「需复核」提示。
- [x] **仅本次。** 在模型不可用的普通 APK 从「当前任务」开始手动任务，在「记忆」以「仅本次」添加虚构资料。回到同一任务时能查阅。在独立用例中分别结束或取消任务、开始新任务、结束应用进程并重新打开，确认临时资料消失而普通记忆仍在。检查 Room 笔记、投影、outbox、进程恢复状态与测试日志中均无临时资料标记。
- [x] **来源设备显示。** 用测试数据送入一条带来源设备「演示手机」但没有本机原件的记忆，在真实 Compose 页面打开来源详情。预期显示「演示手机」且无打开原件入口，UI 和共享负载都没有路径或 URI。补一条缺来源设备的样例验证「来源设备未知」。记录为本地界面和数据映射用例，跨设备同步验收见 PB-025。

## 6. 回归与交接

- [x] 开发中按改动跑定向测试和 lint，代码稳定后从仓库根目录执行 Android 回归。运行连接测试前确认只选用了目标模拟器。若改了共享样例，重新运行 Web 的 fixtures、memory 和 import-conflicts 测试。检查 `git diff` 与 `git diff --check`。`:app:connectedDebugAndroidTest` 已在 API 35 模拟器通过 7 项。

  ```powershell
  apps\android\gradlew.bat -p apps/android :app:checkDebugAarMetadata :app:testDebugUnitTest :app:lintDebug :app:assembleDebug
  apps\android\gradlew.bat -p apps/android :app:connectedDebugAndroidTest
  pnpm exec vitest run tests/fixtures.test.ts tests/memory.test.ts tests/import-conflicts.test.ts
  ```

- [x] 记录提交、实际命令、构建变体、Room／KSP／Android 版本、模拟器及每个场景的实测结果。区分双端样例、真实 SQLite、正式 APK 界面和带虚构来源的界面证据。交接 PB-019 所需保存入口，以及 PB-025 对 outbox 与来源设备元数据的接入点。

### 实测记录

- 2026-11-17 从 GitHub 拉取 `main`，`FETCH_HEAD` 与 `origin/main` 均为 `86fb102191e1613f83f5479741a6ea245625b96a`。使用已有检出 `tmp/pb020-main-86fb102`，当时只有 `team-doc/PB-020/` 是未跟踪文件。创建本地分支 `codex/pb-020-android-memory`，沿用该检出。Issue #16 为开放状态，验收项与任务卡一致，评论数为 0。
- 基线普通 Debug APK 在 JDK 17.0.14、Gradle 8.10.2、AGP 8.8.2、Kotlin 2.4.0 和 Android SDK 35 下构建成功。Windows 沙箱拒绝默认签名文件锁后，将 `ANDROID_HOME`、`ANDROID_USER_HOME` 和 `GRADLE_USER_HOME` 设为工作区缓存，执行 `apps\android\gradlew.bat -p apps/android :app:assembleDebug --offline`。
- Room 2.8.5 配 KSP 2.3.11 的单实体探针，以及随后使用 2.3.10 的尝试，均在配置阶段缺少 AGP 的 `AndroidComponentsExtension.addKspConfigurations(boolean)` 接口。最终组合为 Room 2.8.5 与 KSP 2.3.4，保留原 AGP、Gradle 和 Kotlin 版本。正式构建生成了 `MemoryDatabase_Impl.kt` 和 [Room v1 schema](../../apps/android/app/schemas/com.paperbridge.android.MemoryDatabase/1.json)。
- Android 普通 Debug 通过 `:app:checkDebugAarMetadata :app:testDebugUnitTest :app:lintDebug :app:assembleDebug :app:assembleDebugAndroidTest`。本机使用 `-Pkotlin.compiler.execution.strategy=in-process`，通过 Gradle init script 从工作区缓存读取 Maven Central KSP 编译器包和 Google Maven Lint 编译器包。KSP 下载包与上游 SHA-1 一致。工程依赖仍由原 Maven 仓库配置解析。
- Web 使用 Node 24.21.0 和 pnpm 11.25.0，安装锁定依赖后 `pnpm typecheck` 通过。沙箱中的 Vitest 进程池遇到 `spawn EPERM`，改用 `pnpm exec vitest run --pool=threads tests/fixtures.test.ts tests/memory.test.ts tests/import-conflicts.test.ts`，3 个文件、19 项通过。共享样例使用虚构资料。
- Kotlin 单测 10 项通过，其中 3 项覆盖共享样例的规范 Markdown、完整字段往返、非法输入与冲突资格。两端都读取 [android-memory.json](../../packages/test-fixtures/android-memory.json)。
- 设备为 Android 15 API 35 AOSP `sdk_phone64_x86_64`、构建号 `12368160`、序列号 `emulator-5556`。安装了普通 Debug 与 Debug 测试 APK，执行 `adb -s emulator-5556 shell am instrument -w -r com.paperbridge.android.test/androidx.test.runner.AndroidJUnitRunner`，7 项通过。
- 真实 Room / SQLite 的 3 项用例通过。验证文件库关闭重开后数据及操作 ID 一致、投影可按原顺序重建、outbox 插入故障回滚及重试、并发编辑只接受一个版本、删除标记和清空时的 `vaultEpoch`。
- Compose 的 4 项用例通过。验证版本冲突保留未提交值并可重载、有效的跨来源事实显示「需复核」、「仅本次」在结束／取消／新任务／后台时清理，以及虚构的已知／未知来源设备均无打开原件的入口。共享负载保留原有来源字段，设备名保存在本机元数据里。
- 在同一模拟器用 `adb -s emulator-5556 install -r apps/android/app/build/outputs/apk/debug/app-debug.apk` 安装无 Firebase 配置的普通 APK，从系统桌面启动。保存并查找 `00123`、查看手动来源、编辑成 `00456`。用 `am force-stop com.paperbridge.android` 停止并从桌面重开，PID `3910 → 4376`，仍可查到 `00456` 与原确认来源。
- 在普通 APK 的手动任务中加入虚构的「仅本次」事实并返回当前任务查看。应用主数据库、WAL 和最近 4000 行 logcat 未检出临时标记。强制停止并从桌面重开后，PID `4376 → 4789`，临时事实消失，普通记忆仍在。独立 Compose 用例核对 Room 的各表，以及 `SavedStateHandle` 仅保存页面和中断标记。
- 在普通 APK 删除验收用的 `00456` 后，搜索结果为空。再次强制停止并从桌面重开，PID `4789 → 5023`，该事实仍找不到。

### Gradle 联机复验

- 2026-11-17 在 `f09feae` 复现 Gradle 的 `Failed to receive the UTP test results`。给 Java 日志格式加上异常字段后，UTP 堆栈显示 `Cannot generate directories for path: /tmp`，底层为 `AccessDeniedException: D:\tmp`。UTP `0.0.9-alpha02` 初始化时固定创建 `/tmp`，从本机 D 盘检出运行时解析为不存在的 `D:\tmp`。在宿主机预先创建该目录后，用原 Gradle 任务复验通过。
- 只连接 Android 15 API 35 模拟器 `emulator-5556`（`PaperBridge_API_35`）。Gradle 日志记录 `BUILD SUCCESSFUL in 1m 21s`，JUnit XML 记录 7 项通过、0 失败、0 错误、0 跳过。其中 3 项是真实 Room 测试，4 项是 Compose 测试。报告位于 `apps/android/app/build/reports/androidTests/connected/debug/index.html`。
- 本机复验从既有检出根目录使用已校验的离线依赖执行以下 PowerShell 命令。预先创建 `D:\tmp` 只需一次。

  ```powershell
  $env:ANDROID_HOME = 'D:/projects/paperbridge/tmp/android-sdk'
  $env:ANDROID_USER_HOME = 'D:/projects/paperbridge/tmp/android-user'
  $env:GRADLE_USER_HOME = 'D:/projects/paperbridge/tmp/cache/gradle'
  $env:ANDROID_SERIAL = 'emulator-5556'
  apps\android\gradlew.bat -p apps/android '-Pkotlin.compiler.execution.strategy=in-process' `
    --console=plain --max-workers=4 --offline `
    -I D:/projects/paperbridge/tmp/pb020-ksp-local.init.gradle `
    -I D:/projects/paperbridge/tmp/pb020-utp-local.init.gradle `
    :app:connectedDebugAndroidTest
  ```

### 接入点

- PB-019 将用户确认过的候选组装成共享 `Fact`，用 `MemoryRepository.save` 提交事实列表及期望版本。原件通过 `Source.id` 关联导入设备自己的文件记录。
- PB-025 从 `MemoryDao.pending` 读取待发记录，并以 `MemoryContract.decodeSync` 提取共享快照。来源设备元数据按 `sourceId` 传入 `MemoryRepository.save` 的 `sourceDevices`，已知远端来源而设备名缺失时用空设备名或 `null`。接入真实发送时按 PB-023 合同补齐配对身份与服务端版本。
