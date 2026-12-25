$ErrorActionPreference = 'Stop'
$bridge = Join-Path $PSScriptRoot 'extension\bridge.cjs'
if (!(Test-Path -LiteralPath $bridge)) { throw 'Run npm ci and npm run build first.' }
& node.exe $bridge --setup dfialnhcenlifjccooncpcobekjkfijb
if ($LASTEXITCODE) { throw 'Wellput setup failed.' }
