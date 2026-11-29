# Memory Hub 连接诊断

生产和开发的 Hub 部署见 [Memory Hub](../services/memory-hub/README.md)。下文使用独立的只读诊断探针。

在仓库根目录使用 PowerShell 7。产物和测试配置保存在已忽略的 `tmp/pb008-runtime/`。演示用凭证仅用于本次只读检查。请通过文件或标准输入使用凭证，避免将其写入命令行参数、构建配置或实测报告。

复测前先查本仓库下的 `tmp/pb008-runtime/LOCAL-ARTIFACTS.md`。这份本机清单随缓存一起忽略，记录实际文件、来源提交、Chrome 目标地址和测试 CA 指纹。其他机器或新克隆没有这份文件时，按下面的步骤在本机生成。Chrome 目标地址变更时重建扩展，测试根变更时重建带根 APK。

## 1. 启动回环探针

```powershell
$pbRoot = (New-Item -ItemType Directory -Force tmp/pb008-runtime).FullName.Replace('\', '/')
$pbTokenPath = "$pbRoot/token"
if (!(Test-Path $pbTokenPath)) {
    $pbTokenBytes = [Security.Cryptography.RandomNumberGenerator]::GetBytes(32)
    [IO.File]::WriteAllText($pbTokenPath, [Convert]::ToHexString($pbTokenBytes).ToLowerInvariant())
}
"PB008_RUNTIME_DIR=$pbRoot`nPB008_BIND_IP=127.0.0.1`nPB008_HUB_HOST=127.0.0.1" |
    Set-Content "$pbRoot/pb008.env" -Encoding ascii
$pbCompose = @('-p','paperbridge-pb008','--env-file',"$pbRoot/pb008.env",'-f','infra/compose.pb008.yml')

docker compose @pbCompose config --quiet
docker compose @pbCompose up -d --build
docker compose @pbCompose ps
docker compose @pbCompose port caddy 8443
docker compose @pbCompose cp caddy:/data/caddy/pki/authorities/local/root.crt "$pbRoot/root.crt"
node -e 'console.log(new (require("node:crypto").X509Certificate)(require("node:fs").readFileSync(process.argv[1])).fingerprint256)' "$pbRoot/root.crt"
```

只有 Caddy 发布 `127.0.0.1:8443/tcp`。Hub 的 `3000` 留在容器网络。Caddy 用 `PB008_HUB_HOST` 确定证书 IP SAN；`PB008_BIND_IP` 控制宿主机监听地址。这两个值通常相同，只有 AVD 回环别名不同。

用支持 IP SAN 的 curl（OpenSSL 或 LibreSSL 后端）验证。先不传根证书，确认在 TLS 校验阶段拒绝。然后为同一地址传入经核对的根，验证缺失凭证、错误凭证和正确凭证。

```powershell
$pbUrl = 'https://127.0.0.1:8443/v1/connection-check'
curl.exe --noproxy '*' -sS --max-time 5 $pbUrl
$pbCurl = @('--noproxy','*','--cacert',"$pbRoot/root.crt",'-sS','--max-time','5','-w',' HTTP %{http_code}', $pbUrl)
curl.exe @pbCurl
'header = "Authorization: Bearer wrong"' | curl.exe --config - @pbCurl
('header = "Authorization: Bearer ' + [IO.File]::ReadAllText($pbTokenPath) + '"') | curl.exe --config - @pbCurl
docker compose @pbCompose logs --no-log-prefix hub
```

身份正确时返回 `200 {"ok":true}`，空或错误凭证返回 `401`。`curl.exe -V` 若显示 Schannel，可能因私有 CA 吊销查询或 IP SAN 处理报错；使用 OpenSSL 版 curl，或使用 Node 的 HTTPS 客户端显式传入该 CA 并保留默认的主机名检查。重启 Caddy 后重新导出根，复核指纹和 `200`。

## 2. Chrome 扩展

```powershell
$env:PB008_HUB_HOST = '127.0.0.1'
pnpm build:extension:pb008
Remove-Item Env:PB008_HUB_HOST
```

在 `chrome://extensions` 开启开发者模式，加载 `apps/extension/.output/chrome-mv3-pb008-debug`。确认 manifest 只为诊断增加指定 IP 的 HTTPS 权限。点击工具栏的 PaperBridge，侧栏里有「Hub 连接诊断」。正式的 `pnpm build:extension` 产物没有这项入口和权限。

1. 在没有该 CA 的专用测试环境先检查。DevTools 中证书应被拒绝，界面显示无法连接，Hub 日志不增加应用请求。
2. 核对公开根的 SHA-256 指纹后，由操作者在专用 Windows 账户导入 `CurrentUser\Root`，或在支持此能力的 Chrome 测试档案中通过 `chrome://certificate-manager/localcerts/usercerts` 添加该根，只信任对应的测试 IP。系统证书库影响该 Windows 用户下的其他应用。不要忽略证书错误。
3. 依次用空、错误、正确凭证点击「检查 Hub 连接」。查看网络状态码和页面：应分别为 `401`、`401` 和 `200`。
4. `docker compose @pbCompose stop caddy` 后再点检查，应提示无法连接或超时。运行 `docker compose @pbCompose start caddy`，用原凭证重试，应恢复 `200`。

## 3. Android 调试 APK 和 AVD

回环替代方案与 Chrome 分阶段使用同一端口，宿主机仍绑定 `127.0.0.1`。把 `pb008.env` 复制为 `avd.env`，仅把 `PB008_HUB_HOST` 改成 `10.0.2.2`。将 `$pbCompose` 的 `--env-file` 改指 `avd.env`，再次 `up -d` 并导出当前根。AVD 使用 `https://10.0.2.2:8443`，不要用宿主机的 `127.0.0.1` 证书替代。该路径只验证模拟器到宿主机，不能验证演示网防火墙。

确认 [Android 工程环境](../apps/android/README.md)，分别构建无根和有根的 APK：

```powershell
apps/android/gradlew.bat -p apps/android -Ppb008 :app:assemblePb008
Copy-Item apps/android/app/build/outputs/apk/pb008/app-pb008.apk "$pbRoot/pb008-untrusted.apk"

$pbRes = "$pbRoot/android-res"
New-Item -ItemType Directory -Force "$pbRes/xml", "$pbRes/raw" | Out-Null
Copy-Item infra/pb008/android/res/xml/pb008_network_security.xml "$pbRes/xml/"
Copy-Item "$pbRoot/root.crt" "$pbRes/raw/pb008_ca.crt"
apps/android/gradlew.bat -p apps/android -Ppb008 "-Ppb008TrustRes=$pbRes" :app:assemblePb008
Copy-Item apps/android/app/build/outputs/apk/pb008/app-pb008.apk "$pbRoot/pb008-trusted.apk"
```

用 `adb devices -l` 选定设备。先用 `adb -s <serial> install -r <apk>` 安装无根包并打开「PaperBridge Hub」。输入目标 HTTPS 地址，预期显示 TLS 校验失败，Hub 日志无应用请求。换装有根包，按 Chrome 同样的顺序验证 `401 / 401 / 200`、停止 Caddy 后失败和恢复后 `200`。原来的 `:app:assembleDebug` 不带 Hub 诊断入口及根证书。`pb008` 构建使用独立的包名 `com.paperbridge.android.pb008`。

## 4. 演示 Wi-Fi 与清理

- 由主机操作者确认实际 WLAN 接口、目标 LAN IP、测试设备来源和活动入站策略。核查 Docker 后端现有规则，放行只限选定接口、LAN IP、来源和 `8443/tcp`。记下测试规则，避免覆盖其他项目。未核对范围前使用回环。
- 新建一份 LAN 配置，将 `PB008_BIND_IP` 和 `PB008_HUB_HOST` 均设置为选定 LAN IP。确认发布映射，重新为该 IP 构建 Chrome 包。用相同 LAN HTTPS 地址从允许的设备和范围外设备验证，最后在演示 Wi-Fi 用 Android 真机重复证书、认证和重连步骤。
- 结束后运行 `docker compose @pbCompose down`，删除本轮凭证文件，按指纹移除测试档案或系统中的信任条目，撤掉防火墙规则并卸载手机测试包。
- 复测需要的本机 APK、扩展、公开根和构建信息可保留在 `tmp/pb008-runtime/`。为复用带根 APK，可一并保留匹配的 Caddy 测试 CA 数据，目录权限应限于当前操作者和本机管理账户。后续按第 1 节重新生成凭证，再启动复测。
