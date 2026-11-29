[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$IpAddress)
$ErrorActionPreference = 'Stop'
$parsed = $null
if (-not [System.Net.IPAddress]::TryParse($IpAddress, [ref]$parsed) -or $parsed.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) { throw 'Supply a private LAN IPv4 address or 127.0.0.1.' }
$bytes = $parsed.GetAddressBytes()
if (-not ($bytes[0] -eq 10 -or ($bytes[0] -eq 172 -and $bytes[1] -ge 16 -and $bytes[1] -le 31) -or ($bytes[0] -eq 192 -and $bytes[1] -eq 168) -or $parsed.ToString() -eq '127.0.0.1')) { throw 'Public and non-private addresses are not supported by this local trial.' }
$IpAddress = $parsed.ToString()
$repo = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
if (-not ((Get-Content -LiteralPath (Join-Path $repo '.gitignore')) -contains 'tmp/')) { throw 'Repository tmp/ must be ignored before creating keys.' }
$openssl = 'C:/Program Files/Git/usr/bin/openssl.exe'
if (-not (Test-Path -LiteralPath $openssl)) { $command = Get-Command openssl.exe -ErrorAction SilentlyContinue; if (-not $command) { throw 'OpenSSL not found. Install Git for Windows, then retry.' }; $openssl = $command.Source }
$tmp = Join-Path $repo 'tmp'
if ((Test-Path -LiteralPath $tmp) -and ((Get-Item -LiteralPath $tmp).Attributes -band [System.IO.FileAttributes]::ReparsePoint)) { throw 'Refusing a linked tmp directory.' }
New-Item -ItemType Directory -Path $tmp -Force | Out-Null
$folder = Join-Path $tmp ('ipad-https-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $folder | Out-Null
# Restrict inheritance before creating unencrypted development keys.
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $folder /inheritance:r /grant:r "*$($sid):(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not restrict certificate-directory permissions; no keys generated.' }
function Invoke-OpenSsl([string[]]$Arguments) {
  & $openssl @Arguments 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'OpenSSL certificate operation failed. Remove this incomplete tmp directory and retry.' }
}
@"
[req]
distinguished_name = dn
x509_extensions = ca
prompt = no
[dn]
CN = PaperBridge iPad Trial Local CA
[ca]
basicConstraints = critical,CA:TRUE,pathlen:0
keyUsage = critical,keyCertSign,cRLSign
subjectKeyIdentifier = hash
"@ | Set-Content -LiteralPath (Join-Path $folder 'ca.cnf') -Encoding ascii
@"
[req]
distinguished_name = dn
prompt = no
[dn]
CN = PaperBridge iPad Trial
[server]
basicConstraints = critical,CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = IP:$IpAddress,IP:127.0.0.1,DNS:localhost
subjectKeyIdentifier = hash
authorityKeyIdentifier = keyid,issuer
"@ | Set-Content -LiteralPath (Join-Path $folder 'server.cnf') -Encoding ascii
$ca = Join-Path $folder 'ca.pem'; $caKey = Join-Path $folder 'ca-key.pem'; $cert = Join-Path $folder 'server.pem'; $key = Join-Path $folder 'server-key.pem'; $csr = Join-Path $folder 'server.csr'
Invoke-OpenSsl @('req','-x509','-newkey','rsa:2048','-nodes','-sha256','-days','30','-config',(Join-Path $folder 'ca.cnf'),'-keyout',$caKey,'-out',$ca)
Invoke-OpenSsl @('req','-new','-newkey','rsa:2048','-nodes','-sha256','-config',(Join-Path $folder 'server.cnf'),'-keyout',$key,'-out',$csr)
Invoke-OpenSsl @('x509','-req','-in',$csr,'-CA',$ca,'-CAkey',$caKey,'-set_serial',('0x'+[guid]::NewGuid().ToString('N')),'-days','7','-sha256','-extfile',(Join-Path $folder 'server.cnf'),'-extensions','server','-out',$cert)
Invoke-OpenSsl @('verify','-CAfile',$ca,'-purpose','sslserver','-verify_ip',$IpAddress,$cert)
Invoke-OpenSsl @('x509','-in',$ca,'-outform','DER','-out',(Join-Path $folder 'ipad-ca.cer'))
$quote = { param($text) "'" + $text.Replace("'", "''") + "'" }
@("`$env:PB_IPAD_CERT = $(& $quote $cert)", "`$env:PB_IPAD_KEY = $(& $quote $key)", "`$env:PB_IPAD_HOST = '$IpAddress'", "`$env:PB_IPAD_PORT = '5188'") | Set-Content -LiteralPath (Join-Path $folder 'env.ps1') -Encoding utf8
[pscustomobject]@{ directory=$folder; certificate=$cert; ca=$ca; ipadCa=(Join-Path $folder 'ipad-ca.cer'); environment=(Join-Path $folder 'env.ps1'); url="https://${IpAddress}:5188" } | ConvertTo-Json
