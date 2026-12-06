# 로그온 시 자동 시작 + 5분마다 살아 있는지 확인(죽었으면 재시작)하는 예약 작업을 등록합니다.
# 실행: powershell -ExecutionPolicy Bypass -File dashboard\service\deploy\install-collector-task.ps1
# 제거: Unregister-ScheduledTask -TaskName ManseGbisCollector -Confirm:$false
$script = Join-Path $PSScriptRoot 'run-collector.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ("-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File """ + $script + """")
$logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$watch = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'ManseGbisCollector' -Action $action -Trigger @($logon,$watch) -Settings $settings -Description 'GBIS 도착예측 수집기' -Force | Out-Null
Start-ScheduledTask -TaskName 'ManseGbisCollector'
Write-Host '등록 완료. 로그: dashboard\service\collector.log'
