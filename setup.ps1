$ErrorActionPreference="Stop"
$node=(Get-Command node.exe).Source
$codex=(Get-Command codex.exe).Source
$hostDir=Join-Path $PSScriptRoot "host"
@"
@echo off
set "WELLPUT_CODEX=$codex"
"$node" "%~dp0main.js"
"@ | Set-Content -Encoding ascii "$hostDir\launch.cmd"
@{
 name="local.wellput.writer"
 description="Wellput writing assistant"
 path="$hostDir\launch.cmd"
 type="stdio"
 allowed_origins=@("chrome-extension://dfialnhcenlifjccooncpcobekjkfijb/")
} | ConvertTo-Json | Set-Content -Encoding ascii "$hostDir\native.json"
$key="HKCU:\Software\Google\Chrome\NativeMessagingHosts\local.wellput.writer"
New-Item -Path $key -Force | Out-Null
Set-Item -Path $key -Value "$hostDir\native.json"
Write-Output "In chrome://extensions enable Developer mode and Load unpacked from $PSScriptRoot\extension"
