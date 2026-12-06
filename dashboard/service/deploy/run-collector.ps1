# 감시 루프: 수집기가 어떤 이유로든 종료되면 30초 뒤 다시 실행합니다.
Set-Location (Join-Path $PSScriptRoot '..')
$node = 'C:\Program Files\nodejs\node.exe'
$log = Join-Path (Get-Location) 'collector.log'
function Write-Log($line) { [IO.File]::AppendAllText($log, "$line`r`n", [Text.Encoding]::UTF8) }  # 줄마다 열고 닫아 잠그지 않음
while ($true) {
  Write-Log "$(Get-Date -Format s) start"
  & $node collect-predictions.cjs --minutes 0 --interval 60 --every 3 2>&1 | ForEach-Object { Write-Log "$_" }
  Write-Log "$(Get-Date -Format s) exited $LASTEXITCODE"
  Start-Sleep -Seconds 30
}
