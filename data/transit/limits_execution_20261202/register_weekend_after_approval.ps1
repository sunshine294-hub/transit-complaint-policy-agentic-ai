# Prepared reviewable change. Do not run until the user explicitly approves
# changing the existing scheduled task, including future server restarts.
$ErrorActionPreference='Stop'
$taskName='ManseRefreshWeekendDays'
$projectRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$launchFile=Join-Path $PSScriptRoot 'run_weekend.ps1'
$pythonPath='C:\Users\gangg\AppData\Local\Programs\Python\Python313\python.exe'
Get-ScheduledTask -TaskName $taskName -ErrorAction Stop | Out-Null
Export-ScheduledTask -TaskName $taskName | Out-File -LiteralPath (Join-Path $PSScriptRoot 'weekend_task_before_update.xml') -Encoding utf8
$taskArguments='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}" -PythonExecutable "{1}"' -f $launchFile,$pythonPath
$taskAction=New-ScheduledTaskAction -Execute (Join-Path $PSHOME 'powershell.exe') -Argument $taskArguments -WorkingDirectory $projectRoot
$taskSettings=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 3) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 30)
Set-ScheduledTask -TaskName $taskName -Action $taskAction -Settings $taskSettings | Out-Null
$task=Get-ScheduledTask -TaskName $taskName
$info=Get-ScheduledTaskInfo -InputObject $task
[pscustomobject]@{name=$task.TaskName;state=[string]$task.State;execute=$task.Actions.Execute;arguments=$task.Actions.Arguments;nextRun=[string]$info.NextRunTime;status='registered_not_yet_executed'}|ConvertTo-Json|Set-Content -Encoding utf8 -LiteralPath (Join-Path $PSScriptRoot 'weekend_task_verified.json')
