param([Parameter(Mandatory=$true)][string]$PythonExecutable)
$ErrorActionPreference='Stop'
$projectRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$log=Join-Path $PSScriptRoot 'weekend_scheduler.log'
$env:PYTHONUTF8='1'
$env:PYTHONIOENCODING='utf-8'
Set-Location -LiteralPath $projectRoot
Add-Content -Encoding UTF8 -LiteralPath $log -Value ('{0:o} weekend pipeline started' -f (Get-Date))
& $PythonExecutable -B -X utf8 (Join-Path $PSScriptRoot 'run_refresh.py') --through 2026-12-06 --future-evaluation --restart-server 2>&1 | Out-File -Encoding utf8 -Append -LiteralPath $log
$code=$LASTEXITCODE
Add-Content -Encoding UTF8 -LiteralPath $log -Value ('{0:o} pipeline exit {1}' -f (Get-Date), $code)
exit $code
