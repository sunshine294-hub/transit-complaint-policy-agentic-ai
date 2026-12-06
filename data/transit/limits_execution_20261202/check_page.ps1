param([Parameter(Mandatory=$true)][string]$PageId,[string]$OutputName='browser_desktop.json')
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new()
$encoded=[Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'check_page.js')))
$expression="eval(new TextDecoder().decode(Uint8Array.from(atob('$encoded'),c=>c.charCodeAt(0))))"
$raw=& orca eval --page $PageId --expression $expression --json
if($LASTEXITCODE -ne 0){throw ($raw -join [Environment]::NewLine)}
$envelope=($raw -join [Environment]::NewLine)|ConvertFrom-Json
if(-not $envelope.ok){throw ($raw -join [Environment]::NewLine)}
$result=$envelope.result.result|ConvertFrom-Json
if(-not $result.passed){throw 'Actual page checks failed.'}
$result|ConvertTo-Json -Depth 10|Set-Content -Encoding utf8 -LiteralPath (Join-Path $PSScriptRoot $OutputName)
$result|ConvertTo-Json -Depth 10
