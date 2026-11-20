param (
    [Parameter(Mandatory)][string]$Sdk,
    [Parameter(Mandatory)][string]$Output,
    [Parameter(Mandatory)][string]$Keystore,
    [ValidateSet('framework', 'pdfbox')][string[]]$Engine = @('framework', 'pdfbox')
)

$ErrorActionPreference = 'Stop'
$java = Join-Path $env:JAVA_HOME 'bin/java.exe'
$javac = Join-Path $env:JAVA_HOME 'bin/javac.exe'
$jar = Join-Path $env:JAVA_HOME 'bin/jar.exe'
$tools = Join-Path $Sdk 'build-tools/35.0.0'
$api = Join-Path $Sdk 'platforms/android-35/android.jar'
$deps = Join-Path $Output 'deps'
Add-Type -AssemblyName System.IO.Compression.FileSystem

function Invoke-Checked($Executable, [string[]]$Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Exit $LASTEXITCODE from $Executable" }
}

foreach ($name in $Engine) {
    $build = Join-Path $Output "build-$name"
    $samples = Join-Path $build 'assets/samples'
    $classes = Join-Path $build 'classes'
    $dex = Join-Path $build 'dex'
    New-Item -ItemType Directory -Force $samples,$classes,$dex | Out-Null
    Copy-Item (Join-Path $Output 'fixtures/*.pdf') -Destination $samples
    $package = "com.paperbridge.pb038.$name"
    $runner = if ($name -eq 'framework') { 'FrameworkProbe' } else { 'PdfBoxProbe' }
    $activity = if ($name -eq 'framework') {
        '<activity android:name="com.paperbridge.pb038.PickerActivity" android:exported="true" android:theme="@android:style/Theme.Material.Light.NoActionBar"/>'
    } else { '' }
    $manifest = Join-Path $build 'AndroidManifest.xml'
    @"
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="$package">
    <application android:label="PaperBridge PDF probe ($name)" android:debuggable="true" android:allowBackup="false">
        $activity
    </application>
    <instrumentation android:name="com.paperbridge.pb038.$runner" android:targetPackage="$package"/>
</manifest>
"@ | Set-Content -LiteralPath $manifest -Encoding utf8

    $libraries = @()
    $sources = @("$PSScriptRoot/Probe.java", "$PSScriptRoot/$runner.java")
    if ($name -eq 'framework') { $sources += "$PSScriptRoot/PickerActivity.java" }
    if ($name -eq 'pdfbox') {
        $aar = [IO.Compression.ZipFile]::OpenRead((Join-Path $deps 'pdfbox-android-2.0.27.0.aar'))
        try {
            foreach ($entry in $aar.Entries) {
                if (!$entry.Name) { continue }
                if ($entry.FullName -eq 'classes.jar' -or $entry.FullName.StartsWith('assets/')) {
                    $target = Join-Path $build $entry.FullName
                    New-Item -ItemType Directory -Force (Split-Path $target) | Out-Null
                    [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $true)
                }
            }
        } finally { $aar.Dispose() }
        $libraries = @("$build/classes.jar") + @(foreach ($artifact in 'bcprov','bcpkix','bcutil') {
            Join-Path $deps "$artifact-jdk15to18-1.72.jar"
        })
    }
    $classpath = (@($api) + $libraries) -join [IO.Path]::PathSeparator
    Invoke-Checked $javac (@('-encoding','UTF-8','--release','17','-classpath',$classpath,'-d',$classes) + $sources)
    $code = Join-Path $build 'probe.jar'
    Invoke-Checked $jar @('--create','--file',$code,'-C',$classes,'.')
    Invoke-Checked $java (@('-Xmx1g','-cp',"$tools/lib/d8.jar",'com.android.tools.r8.D8','--min-api','35',
        '--lib',$api,'--output',$dex,$code) + $libraries)

    $unsigned = Join-Path $build 'unsigned.apk'
    $assetRoot = (Resolve-Path "$build/assets").Path
    Invoke-Checked "$tools/aapt2.exe" @('link','-I',$api,'--manifest',$manifest,'--min-sdk-version','35',
        '--target-sdk-version','35','-o',$unsigned)
    $apk = [IO.Compression.ZipFile]::Open($unsigned, [IO.Compression.ZipArchiveMode]::Update)
    try {
        foreach ($file in (Get-ChildItem $dex -Filter 'classes*.dex')) {
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($apk, $file.FullName, $file.Name) | Out-Null
        }
        foreach ($file in (Get-ChildItem -LiteralPath $assetRoot -File -Recurse)) {
            $relative = [IO.Path]::GetRelativePath($assetRoot, $file.FullName).Replace('\', '/')
            [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($apk, $file.FullName, "assets/$relative") | Out-Null
        }
    } finally { $apk.Dispose() }
    $aligned = Join-Path $build 'aligned.apk'
    Invoke-Checked "$tools/zipalign.exe" @('-f','4',$unsigned,$aligned)
    $signed = Join-Path $Output "$name.apk"
    Invoke-Checked $java @('-jar',"$tools/lib/apksigner.jar",'sign','--ks',$Keystore,'--ks-key-alias','androiddebugkey',
        '--ks-pass','pass:android','--key-pass','pass:android','--out',$signed,$aligned)
    Invoke-Checked $java @('-jar',"$tools/lib/apksigner.jar",'verify',$signed)
    Get-FileHash -Algorithm SHA256 -LiteralPath $signed
}
