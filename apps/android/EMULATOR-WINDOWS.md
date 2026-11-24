# Windows 11 复现 PaperBridge Android 模拟器

适用于 Windows 11 x64（Intel／AMD）。先联网下载 SDK、构建依赖和权重，再在 Android 来宾系统断网验证无标签图片和文本 PDF 的提取、带来源保存与填写预览。命令使用 PowerShell，示例将 SDK、AVD、模型、缓存和证据放在 D 盘的独立目录。可以按目标机调整盘符。

## 复现基线

| 组件 | 本机版本或配置 |
| --- | --- |
| Android Emulator | `37.2.13.0`，build `16740729`，Windows Hypervisor Platform（WHPX） |
| Android 系统镜像 | `system-images;android-35;default;x86_64` rev 2，Android 15 AOSP，build `12368160`，无 Play Store |
| SDK | Command-line Tools `23.0`、Platform Tools `37.0.1`、Platform 35 rev 2（Extension 13）、Build Tools `35.0.0` |
| 构建 | Temurin JDK `17.0.14+7`、Gradle Wrapper `8.10.2`、AGP `8.8.2`、Kotlin `2.4.0` |
| 主 AVD | `PaperBridge_API_35`，Pixel 6 模板，4 核，配置 RAM 2 GiB（此 Emulator 启动时提高到 2560 MB），数据区 10 GiB，SD 卡 512 MB |
| 显示与输入 | 1080 × 2400，420 dpi，竖屏，无硬件键盘，后摄模拟、前摄关闭。实测以 `-gpu swiftshader_indirect -no-snapshot` 启动 |
| AI 与 PDF | Qwen3-0.6B INT4 no-think，LiteRT-LM Android `0.19.1` CPU。ML Kit `text-recognition:16.0.1` 随 APK 打包。文本 PDF 使用 API 35 `PdfRenderer`，PDF 副本使用 PdfBox-Android `2.0.27.0` |

SwiftShader 用于画面渲染，Qwen 计算走 CPU。磁盘需容纳 SDK 压缩包和解包文件、可增长的 AVD 数据区、宿主与来宾中的模型及 Gradle 缓存。重建使用公开安装包、项目源码和虚构样例。ADB 密钥、应用数据、系统快照和 Firebase 凭证由各台电脑各自管理。 [Android 硬件加速](https://developer.android.com/studio/run/emulator-acceleration) · [LiteRT-LM Kotlin](https://github.com/google-ai-edge/LiteRT-LM/blob/main/docs/api/kotlin/getting_started.md)

## 1. 准备 Windows 和源码

在 UEFI 启用 CPU 虚拟化，在「启用或关闭 Windows 功能」勾选 **Windows Hypervisor Platform**，按系统提示重启。下载 Temurin JDK 的 Windows x64 ZIP，SHA-256 应为 `dddb108e0bf8c3e3a9c5c782fee5874a6a86d5323189969f17094260cf3a1125`。将 ZIP 解包到实验目录的 `jdk` 下。 [WHPX 设置](https://developer.android.com/studio/run/emulator-acceleration#vm-windows) · [Temurin 17.0.14+7 ZIP](https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17.0.14%2B7/OpenJDK17U-jdk_x64_windows_hotspot_17.0.14_7.zip) · [官方校验值](https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17.0.14%2B7/OpenJDK17U-jdk_x64_windows_hotspot_17.0.14_7.zip.sha256.txt)

用已有 GitHub 读权限检出 PaperBridge。`4ef3c10` 对应最初的 Qwen 离线验收。需要复现「本次导入结果 → 来源 → 填写 PDF 副本」时，使用包含 PR #91 的 `49f89c4`，或锁定其验收候选 `fd55a4b`。已有工作树上可用独立 Git worktree 检出旧候选。 [Qwen 接入提交](https://github.com/cicikurt/paperbridge/commit/4ef3c10b6799d3557907dedf9008022ebffe451a) · [PB-043 验收](https://github.com/cicikurt/paperbridge/blob/49f89c4/team-doc/PB-043/VALIDATION-2026-11-23.md)

在同一个 PowerShell 会话执行下文，路径按目标机改一次。变量只影响此会话。

```powershell
$ErrorActionPreference = 'Stop'
$repo = 'D:\projects\paperbridge'  # 实际 Git 检出根目录
$lab = 'D:\PaperBridge-Android'
$downloads = Join-Path $lab 'downloads'
$env:JAVA_HOME = Join-Path $lab 'jdk\jdk-17.0.14+7'
$env:ANDROID_HOME = Join-Path $lab 'sdk'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:ANDROID_USER_HOME = Join-Path $lab 'android-user'
$env:ANDROID_EMULATOR_HOME = $env:ANDROID_USER_HOME
$env:ANDROID_AVD_HOME = Join-Path $env:ANDROID_USER_HOME 'avd'
$env:GRADLE_USER_HOME = Join-Path $lab 'gradle'
$env:TEMP = $env:TMP = Join-Path $lab 'temp'
foreach ($dir in $downloads, $env:ANDROID_HOME, $env:ANDROID_AVD_HOME, $env:GRADLE_USER_HOME, $env:TEMP) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
}
& "$env:JAVA_HOME\bin\java.exe" -version
git -C $repo rev-parse HEAD
```

已有 `apps/android/local.properties` 时，核对其 `sdk.dir` 指向此 SDK。新检出可用 `ANDROID_HOME` 定位。 [Android 环境变量](https://developer.android.com/tools/variables)

## 2. 下载并安装固定版本 SDK

下面的地址和 SHA-256 对应已核对的完整 Google ZIP。按包内许可条款使用。命令适用于新建的独立 SDK，遇到已存在的目标目录会停止，便于先核对版本。固定版 Emulator 的 ZIP 只包含程序和版本属性，解包后补写本地包描述供 `avdmanager` 识别。

```powershell
function Get-PinnedFile($url, $path, $sha256) {
    if (!(Test-Path -LiteralPath $path)) {
        $partial = "$path.part"
        & curl.exe --fail --location --retry 3 --output $partial $url
        if ($LASTEXITCODE -ne 0) { throw "Download failed: $url" }
        if ((Get-FileHash -LiteralPath $partial).Hash -ne $sha256) { throw "Hash mismatch: $partial" }
        Move-Item -LiteralPath $partial -Destination $path
    }
    if ((Get-FileHash -LiteralPath $path).Hash -ne $sha256) { throw "Hash mismatch: $path" }
}

$google = 'https://dl.google.com/android/repository'
$pins = @'
archive|target|sha256
commandlinetools-win-16111833_latest.zip|cmdline-tools\latest|e5885e2e59038c0778a85fc19f01de7ce7c567c105553f7617b936b1e0e87b2b
platform-35_r02.zip|platforms\android-35|0988cacad01b38a18a47bac14a0695f246bc76c1b06c0eeb8eb0dc825ab0c8e0
build-tools_r35_windows.zip|build-tools\35.0.0|5753c679a1b90bcf6fbc9945a2ce39dfb9e74f1df0831a1e1866ae5b594326f0
platform-tools_r37.0.1-win.zip|platform-tools|45f4d63113e895ebde0c90f194099a4676b6ac653bd28d54314a9e022bbc1a99
emulator-windows_x64-16740729.zip|emulator|625276a1d3ac6b15d00f8aad5e233e7dc3a7cb71435f97d64e3be298399e171d
sys-img/android/x86_64-35_r02.zip|system-images\android-35\default\x86_64|6dd7de33e63ef105cf2fabea6badda1dbe7665c96d8908e5f6e1407e63ff4556
'@ | ConvertFrom-Csv -Delimiter '|'

foreach ($pin in $pins) {
    $destination = Join-Path $env:ANDROID_HOME $pin.target
    if (Test-Path -LiteralPath $destination) { throw "SDK directory exists: $destination" }
    $zip = Join-Path $downloads (($pin.archive -split '/')[-1])
    Get-PinnedFile "$google/$($pin.archive)" $zip $pin.sha256
    New-Item -ItemType Directory -Path $destination -Force | Out-Null
    & tar.exe -xf $zip --strip-components 1 -C $destination
    if ($LASTEXITCODE -ne 0) { throw "Extraction failed: $zip" }
}

@'
<?xml version="1.0" encoding="UTF-8"?>
<repo:repository xmlns:repo="http://schemas.android.com/repository/android/common/02"
                 xmlns:generic="http://schemas.android.com/repository/android/generic/02"
                 xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <localPackage path="emulator" obsolete="false">
    <type-details xsi:type="generic:genericDetailsType" />
    <revision><major>37</major><minor>2</minor><micro>13</micro></revision>
    <display-name>Android Emulator</display-name>
  </localPackage>
</repo:repository>
'@ | Set-Content -Encoding utf8 -LiteralPath (Join-Path $env:ANDROID_HOME 'emulator\package.xml')

$adb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
$emulator = Join-Path $env:ANDROID_HOME 'emulator\emulator.exe'
$avdmanager = Join-Path $env:ANDROID_HOME 'cmdline-tools\latest\bin\avdmanager.bat'
& $adb version
& $emulator -version
& $emulator -accel-check
Get-Content "$env:ANDROID_HOME\system-images\android-35\default\x86_64\source.properties"
```

应看到 WHPX 可用，镜像 `Pkg.Revision=2`、`SystemImage.Abi=x86_64`、`SystemImage.TagId=default`。大文件下载被截断时，保留正确的缓存文件，从官方地址重新获取失败的文件并核对 SHA-256。 [SDK 包索引](https://dl.google.com/android/repository/repository2-3.xml) · [AOSP 镜像索引](https://dl.google.com/android/repository/sys-img/android/sys-img2-3.xml) · [模拟器归档](https://developer.android.com/studio/emulator_archive)

如允许工具版本不同，可用 Android Studio SDK Manager 或 `sdkmanager` 安装 `platform-tools`、`emulator`、`platforms;android-35`、`build-tools;35.0.0` 和 `system-images;android-35;default;x86_64`，按工具提示核对许可。记录实际版本。Command-line Tools 23 的 `sdkmanager` 转发给 Android CLI，首次调用可能联网下载该工具。 [SDK Manager](https://developer.android.com/tools/sdkmanager)

## 3. 创建和启动 AVD

同版本 `avdmanager` 生成的 Pixel 6 `config.ini` 与本机主 AVD 逐行一致，`.ini` 的本地路径由工具生成。

```powershell
$avdName = 'PaperBridge_API_35'
$avdDir = Join-Path $env:ANDROID_AVD_HOME "$avdName.avd"
if (Test-Path -LiteralPath $avdDir) { throw "AVD already exists: $avdDir" }
$package = 'system-images;android-35;default;x86_64'
'no' | & $avdmanager create avd -n $avdName -k $package -d pixel_6 -p $avdDir
if ($LASTEXITCODE -ne 0) { throw 'AVD creation failed' }
& $emulator -list-avds

& $adb devices -l  # 核对 5580 未被占用，或选另一个空闲偶数端口
$port = 5580
$serial = "emulator-$port"
$launch = @('-avd', $avdName, '-port', "$port", '-no-snapshot', '-gpu', 'swiftshader_indirect')
$stdout = Join-Path $lab 'emulator.stdout.log'
$stderr = Join-Path $lab 'emulator.stderr.log'
Start-Process -FilePath $emulator -ArgumentList $launch -RedirectStandardOutput $stdout -RedirectStandardError $stderr
```

上面打开可见模拟器窗口供手工验收。纯 ADB 自动化可在启动参数加 `-no-window`，同时给后台进程指定 `-WindowStyle Hidden`。测试模型和资料可留在可写 AVD 中供下次启动。本机有些历史验收使用 `-read-only` 或独立 Android 测试用户，临时写入需要为新一轮重新布置。 [avdmanager](https://developer.android.com/tools/avdmanager) · [模拟器启动参数](https://developer.android.com/studio/run/emulator-commandline)

```powershell
& $adb -s $serial shell getprop sys.boot_completed
& $adb -s $serial shell getprop ro.build.version.sdk
& $adb -s $serial shell getprop ro.product.cpu.abi
& $adb -s $serial shell getprop ro.build.fingerprint
& $adb -s $serial shell wm size
& $adb -s $serial shell wm density
```

`sys.boot_completed` 为 `1` 后继续。预期 SDK `35`、ABI `x86_64`、`1080x2400`、密度 `420`，镜像指纹为 `Android/sdk_phone64_x86_64/emu64x:15/AE3A.240806.019/12368160:userdebug/test-keys`。

### PB-038 的精简 PDF AVD

`PaperBridge_PB038_API35` 也用同一 AOSP 镜像，采用通用硬件配置。创建时指定不同名称与路径，省略 `-d pixel_6` 并接受默认硬件。关闭 AVD 时按表核对和补齐 `config.ini` 的主要差异。

| 配置项 | PB-038 值 |
| --- | --- |
| `hw.cpu.ncore` / `hw.ramSize` | `4` / `2G` |
| `disk.dataPartition.size` / `sdcard.size` | `10G` / `512 MB` |
| `hw.lcd.width` / `hw.lcd.height` / `hw.lcd.density` | `320` / `640` / `160` |
| `vm.heapSize` | `32M` |
| `hw.initialOrientation` / `hw.keyboard` | `portrait` / `no` |
| `hw.camera.back` / `hw.camera.front` | `emulated` / `none` |
| `hw.gpu.enabled` / `hw.gpu.mode` | `no` / `auto` |

Qwen 离线结果使用主 AVD，精简 AVD 用于对齐历史 PDF 界面。若另做历史 Hub TLS 验收，按 Runbook 在目标机重建测试服务、证书和转发。 [PB-038 实测](../../team-doc/PB-038/VALIDATION-2026-11-20.md) · [PB-032 Runbook](../../team-doc/PB-032/RUNBOOK.md)

## 4. 在线构建 APK 并准备 Qwen

Wrapper 自动下载 Gradle 8.10.2，并核对仓库固定的分发哈希。首次构建需要访问 Gradle 分发站、Gradle Plugin Portal、Google Maven 和 Maven Central。`-PqwenDocuments` 为本人图片 OCR 正文和文本 PDF 的自动提取选择 LiteRT-LM CPU。该离线路径只需 Debug APK 和本地权重，OCR 随 APK 打包。 [Gradle 固定版本与校验值](gradle/wrapper/gradle-wrapper.properties)

```powershell
Set-Location -LiteralPath $repo
& .\apps\android\gradlew.bat -p apps/android -PqwenDocuments :app:assembleDebug :app:testDebugUnitTest
if ($LASTEXITCODE -ne 0) { throw 'Android build failed' }
$apk = Join-Path $repo 'apps\android\app\build\outputs\apk\debug\app-debug.apk'
Get-FileHash -LiteralPath $apk
& $adb -s $serial install -r $apk
if ($LASTEXITCODE -ne 0) { throw 'APK install failed' }
```

LiteRT-LM 依赖为 `com.google.ai.edge.litertlm:litertlm-android:0.19.1`，由 Gradle 解析 AAR 及传递依赖。若需独立检查，AAR 为 21,200,360 字节，SHA-256 `341f66349ac962e0b6733b8da419b045a4834fca2f7db0bd13e049ce1cfcca72`。 [Google Maven POM](https://dl.google.com/dl/android/maven2/com/google/ai/edge/litertlm/litertlm-android/0.19.1/litertlm-android-0.19.1.pom) · [AAR](https://dl.google.com/dl/android/maven2/com/google/ai/edge/litertlm/litertlm-android/0.19.1/litertlm-android-0.19.1.aar)

选择发布页对应的 **no-think** 权重。在宿主下载后先校验，再经 ADB 复制到应用私有目录并再次校验。 [Qwen3-0.6B INT4 发布与许可](https://huggingface.co/litert-community/Qwen3-0.6B-int4)

```powershell
$weightsName = 'qwen3_0.6b_nothink_q4_block32_ekv1280.litertlm'
$weightsPath = Join-Path $downloads $weightsName
$weightsSha = '2df6821ec12702dafd33915e7a1a1adc7c4b053f3672fd9555dfaf3a114c4139'
$revision = '01d8620f3233a158edc2aa2c84f5d5e3fa0c02c0'
$url = "https://huggingface.co/litert-community/Qwen3-0.6B-int4/resolve/$revision/$weightsName"
Get-PinnedFile $url $weightsPath $weightsSha
if ((Get-Item -LiteralPath $weightsPath).Length -ne 347251840) { throw 'Incorrect model size' }
& $adb -s $serial push $weightsPath /data/local/tmp/pb-qwen-document.litertlm
if ($LASTEXITCODE -ne 0) { throw 'Model push failed' }
& $adb -s $serial shell "cat /data/local/tmp/pb-qwen-document.litertlm | run-as com.paperbridge.android sh -c 'mkdir -p files && cat > files/document-model.litertlm'"
if ($LASTEXITCODE -ne 0) { throw 'Model copy failed' }
$deviceHash = ((& $adb -s $serial shell run-as com.paperbridge.android sha256sum files/document-model.litertlm) -split '\s+')[0]
if ($deviceHash -ne $weightsSha) { throw 'Device model SHA-256 mismatch' }
& $adb -s $serial shell rm /data/local/tmp/pb-qwen-document.litertlm
```

以上使用新 AOSP AVD 的主用户。若创建了独立测试用户，安装和 `run-as` 均指定同一用户，例如 `install -r --user 10` 和 `run-as com.paperbridge.android --user 10`。清除应用数据或换用户后需重新放入 `files/document-model.litertlm`。 [ADB 官方指南](https://developer.android.com/tools/adb)

## 5. 准备虚构验收样例

原样例若随检出提供，在 `team-doc/PB-034/fixtures/android/` 取以下文件。若该提交未收录样例，可从已有测试资料取得原件，或按内容制作等效样例。

| 文件 | 内容与预期 | 原件 SHA-256 |
| --- | --- | --- |
| `narrative.pdf` | 含文本层的一页 PDF，正文 `Alex Example is currently enrolled at Example University.`，预期姓名和学校 | `fe06e18cd7e26e5e051f52a2e124a6c6644f757ddacb0731302e42298bda2856` |
| `android-narrative.png` | 白底黑字 1150 × 160，正文 `I am majoring in Computer Science.`，预期专业 | `bb1a6837ba897d5623960ba6e3ae3f717551f8fd59beb94fd178fb4ad08bcd40` |
| `preview-form.pdf` | 一页标准 AcroForm，三个空白单行文本字段 `Name`、`School`、`Major` | `1e2cc454f4834f1296148c1d7016ed920daa85d35932bf81d7a3426f961f5930` |

需要生成等效样例时，下面的命令使用 Windows 自带绘图组件和仓库的 `pdf-lib`。在仓库根目录使用 Node.js 24。若尚未安装项目依赖，先执行 `corepack pnpm install --frozen-lockfile`。生成物的哈希和 OCR 区域会随字节和排版变化，预期事实相同。 [Node.js 下载](https://nodejs.org/en/download)

```powershell
Set-Location -LiteralPath $repo
$fixtures = Join-Path $lab 'fixtures'
New-Item -ItemType Directory -Path $fixtures -Force | Out-Null
Add-Type -AssemblyName System.Drawing
$bitmap = [Drawing.Bitmap]::new(1150, 160)
$canvas = [Drawing.Graphics]::FromImage($bitmap)
$font = [Drawing.Font]::new('Arial', 46, [Drawing.FontStyle]::Regular, [Drawing.GraphicsUnit]::Pixel)
try {
    $canvas.Clear([Drawing.Color]::White)
    $canvas.DrawString('I am majoring in Computer Science.', $font, [Drawing.Brushes]::Black, 58, 36)
    $bitmap.Save((Join-Path $fixtures 'android-narrative.png'), [Drawing.Imaging.ImageFormat]::Png)
} finally {
    $font.Dispose()
    $canvas.Dispose()
    $bitmap.Dispose()
}

@'
import { PDFDocument, StandardFonts } from "pdf-lib";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

const out = process.argv[2];
const narrative = await PDFDocument.create();
const body = narrative.addPage();
const font = await narrative.embedFont(StandardFonts.Helvetica);
body.drawText("Alex Example is currently enrolled at Example University.", {
  x: 50, y: 740, size: 14, font,
});
await writeFile(join(out, "narrative.pdf"), await narrative.save());

const preview = await PDFDocument.create();
const page = preview.addPage();
const form = preview.getForm();
for (const [i, name] of ["Name", "School", "Major"].entries()) {
  const y = 730 - i * 65;
  page.drawText(name, { x: 50, y: y + 29, size: 12 });
  form.createTextField(name).addToPage(page, { x: 50, y, width: 270, height: 23 });
}
await writeFile(join(out, "preview-form.pdf"), await preview.save());
'@ | node --input-type=module - $fixtures
if ($LASTEXITCODE -ne 0) { throw 'PDF fixture generation failed' }
```

将 `$fixtures` 指向原样例或等效样例目录。从空测试媒体库开始，下面的方法在 AOSP 主用户 `0` 登记图片和 PDF，并读回核对。每次按设备序列号操作。

```powershell
function Add-TestMedia($file, $name, $collection, $mime, $folder) {
    $base = "content://media/external/$collection"
    & $adb -s $serial shell content insert --user 0 --uri $base `
        --bind "_display_name:s:$name" --bind "mime_type:s:$mime" --bind "relative_path:s:$folder"
    if ($LASTEXITCODE -ne 0) { throw "Media insert failed: $name" }
    $rows = & $adb -s $serial shell content query --user 0 --uri $base --projection _id:_display_name
    $pattern = '_id=(\d+), _display_name=' + [regex]::Escape($name) + '$'
    if (!(($rows -join "`n") -match "(?m)$pattern")) { throw "Media item not found: $name" }
    $uri = "$base/$($Matches[1])"
    $temp = '/data/local/tmp/pb-repro-fixture'
    & $adb -s $serial push $file $temp
    if ($LASTEXITCODE -ne 0) { throw "Media push failed: $name" }
    & $adb -s $serial shell "cat $temp | content write --user 0 --uri $uri"
    if ($LASTEXITCODE -ne 0) { throw "Media write failed: $name" }
    $actual = (& $adb -s $serial shell "content read --user 0 --uri $uri | sha256sum") -split '\s+'
    if ($actual[0] -ne (Get-FileHash -LiteralPath $file).Hash) { throw "Media hash mismatch: $name" }
    & $adb -s $serial shell rm $temp
}

Add-TestMedia (Join-Path $fixtures 'narrative.pdf') 'Qwen-narrative.pdf' 'downloads' 'application/pdf' 'Download/'
Add-TestMedia (Join-Path $fixtures 'android-narrative.png') 'Qwen-narrative.png' 'images/media' 'image/png' 'Pictures/'
Add-TestMedia (Join-Path $fixtures 'preview-form.pdf') 'Qwen-preview.pdf' 'downloads' 'application/pdf' 'Download/'
```

## 6. 断网运行与验收

```powershell
& $adb -s $serial shell cmd connectivity airplane-mode enable
& $adb -s $serial shell svc wifi disable
& $adb -s $serial shell svc data disable
& $adb -s $serial shell settings get global airplane_mode_on
& $adb -s $serial shell settings get global wifi_on
& $adb -s $serial shell settings get global mobile_data
& $adb -s $serial shell dumpsys connectivity | Select-String 'Active default network'
& $adb -s $serial shell am start -W -n com.paperbridge.android/.MainActivity
```

三项设置应分别返回 `1`、`0`、`0`。每次导入前后核对 `Active default network: none`。如果 `svc data disable` 提示电话服务未就绪，待 `adb shell service check phone` 报告已找到该服务后重试。首次启动时服务初始化可能改变网络状态，连接状态不符合预期时先恢复断网条件再验收。

1. 打开「记忆」，分别进入「从本人 PDF 提取并保存到本机」和「从本人图片提取并保存到本机」。PDF 应直接保存姓名和学校，图片应直接保存专业。
2. 查看「来源详情」，核对 PDF 页行及摘录、图片 OCR 区域及摘录。关闭并重新打开应用，三条事实应仍能查到。
3. 打开「填写 PDF 副本」，选择 `Qwen-preview.pdf`。从本机记忆把三条事实分别选入 `Name`、`School`、`Major` 预览。若验证导出，只批准一个字段并另存，重开核对未批准的字段以及原件。
4. 记录源码提交、APK 和权重哈希、SDK 与 ABI、两份样例正确条数、原文来源和预览结果。日志中两次生成均应有 `source=ON_DEVICE`、`loadMs` 和 `generateMs`。

```powershell
& $adb -s $serial logcat -d -s PaperBridgeQwen
& $adb -s $serial shell dumpsys connectivity | Select-String 'Active default network'
```

正确提取的实测基准为 PDF `2/2`、图片 `1/1`。模型计时包括加载与生成，界面耗时还包括读取、OCR 和写入。测速时等 SDK 解包、构建等后台作业结束，再分别记录首轮及重复运行。 [Qwen 专项验收](../../team-doc/PB-034/VALIDATION-2026-11-23-ANDROID-QWEN.md) · [PB-043 验收](https://github.com/cicikurt/paperbridge/blob/49f89c4/team-doc/PB-043/VALIDATION-2026-11-23.md)

2026-11-24 在本机用六个已缓存且校验通过的 ZIP 重建了空 SDK，确认 `avdmanager` 生成的主 AVD 配置与原配置一致。另在新建 AVD 上复用 `4ef3c10` 的验收 APK，校验设备内权重和三份媒体样例，断网复测提取 `3/3`，重启应用后确认三个 PDF 预览字段都可带入。首次联网下载与 Gradle 依赖解析仍按目标电脑的网络环境执行。

| 现象 | 核对步骤 |
| --- | --- |
| 设置页显示 `UNAVAILABLE` | 「当前任务」的地点提取及设置诊断仍使用 Firebase／AICore。AOSP 镜像无 `com.google.android.aicore`，可用 `adb -s $serial shell pm path com.google.android.aicore` 核对。Qwen 从「记忆」的文档提取入口运行。Firebase Gemini Nano 由支持的真机通过 AICore 获取。 [AICore 设备前提](https://developers.google.com/ml-kit/genai/aicore-dev-preview#prerequisites) |
| 找不到 Qwen 文件或没有 Qwen 日志 | 核对 `-PqwenDocuments` Debug APK、当前 Android 用户、包名及 `files/document-model.litertlm` 的 SHA-256。 |
| 安装或启动异常 | 检查 `adb devices -l`、`sys.boot_completed`、WHPX、可用磁盘和 `emulator.stderr.log`。若使用了新版 Emulator，查询该版本的 `-help-gpu` 并记录参数差异。 |
| 系统选图器没有图片 | 确认当前用户的 `images/media` 中有可读条目。两份 PDF 在系统文件选择器的「下载」中。 |
| 构建首次下载失败 | 核对网络能访问 Gradle、Google Maven 与 Maven Central。确认下载完整并按仓库固定版本重试。 |

退出这台实验 AVD 可运行 `& $adb -s $serial emu kill`。可写 AVD 的模型和测试资料会保留供下次启动。
