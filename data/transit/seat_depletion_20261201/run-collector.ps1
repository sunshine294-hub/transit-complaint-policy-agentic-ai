# 수집기를 감시하며 비정상 종료(네트워크 예외·오류 등) 시 10초 뒤 다시 실행한다. 마감 시각이 지나면 끝난다.
#   powershell -ExecutionPolicy Bypass -File data/transit/seat_depletion_20261201/run-collector.ps1 [수집기 옵션...]
param([Parameter(ValueFromRemainingArguments=$true)][string[]]$CollectorArgs)
$ErrorActionPreference = 'Continue'
$script = Join-Path $PSScriptRoot 'collect-seats.cjs'
$until = [DateTimeOffset]::Parse('2026-12-05T12:00:00+09:00')
for ($i = 0; $i -lt $CollectorArgs.Count - 1; $i++) { if ($CollectorArgs[$i] -eq '--until') { $until = [DateTimeOffset]::Parse($CollectorArgs[$i + 1]) } }
while ([DateTimeOffset]::Now -lt $until) {
  & node $script @CollectorArgs
  $code = $LASTEXITCODE
  if ([DateTimeOffset]::Now -ge $until) { break }
  Write-Host "$(Get-Date -Format s) collector exited (code $code); restarting in 10s"
  Start-Sleep -Seconds 10
}
Write-Host "$(Get-Date -Format s) collection window over"
