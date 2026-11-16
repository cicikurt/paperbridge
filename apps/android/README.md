# PaperBridge Android

独立的 Gradle 工程。使用 JDK 17，设置 `JAVA_HOME` 指向 JDK；Gradle Wrapper 固定为 8.10.2（`-all` 发行包），首次在空缓存运行会下载并校验 Gradle。

从仓库根目录检查：

| 平台 | 命令 |
| --- | --- |
| Windows | `apps\android\gradlew.bat -p apps/android projects` |
| macOS / Linux | `sh apps/android/gradlew -p apps/android projects` |

预期显示根项目 `paperbridge-android` 和 `BUILD SUCCESSFUL`。当前入口无需 Android SDK。应用模块、构建版本组合、APK 和真机验证由 [PB-006](../../issues/PB-006.md) 接手。
