param(
    [Parameter(Mandatory = $true)]
    [string] $PythonExecutable
)

$ErrorActionPreference = 'Stop'
$taskName = 'ManseGBIS-20261125-20261207'
$entry = Join-Path $PSScriptRoot 'collect_daily.py'
$launcher = Join-Path $PSScriptRoot 'run_daily_task.ps1'
$python = (Resolve-Path -LiteralPath $PythonExecutable).Path
$legacyArguments = '-B "{0}" --scheduled' -f $entry
$arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -File "{0}" -PythonExecutable "{1}"' -f $launcher, $python
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) {
    $existingAction = @($existing.Actions)
    if ($existingAction.Count -ne 1 -or $existingAction[0].Arguments -notin @($arguments, $legacyArguments)) {
        throw "A different task already uses the name $taskName."
    }
}

$shell = Join-Path $PSHOME 'powershell.exe'
$action = New-ScheduledTaskAction -Execute $shell -Argument $arguments -WorkingDirectory $PSScriptRoot
$firstRun = [datetime]::new(2026, 11, 26, 7, 15, 0)
$trigger = New-ScheduledTaskTrigger -Daily -At $firstRun
# December 8 is the last regular collection. Keep two later mornings for retries.
$trigger.EndBoundary = '2026-12-11T00:00:00'
$account = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$principal = New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive -RunLevel Limited
$settingOptions = @{
    StartWhenAvailable = $true
    AllowStartIfOnBatteries = $true
    DontStopIfGoingOnBatteries = $true
    MultipleInstances = 'IgnoreNew'
    ExecutionTimeLimit = New-TimeSpan -Minutes 25
    RestartCount = 1
    RestartInterval = New-TimeSpan -Minutes 30
}
$settings = New-ScheduledTaskSettingsSet @settingOptions
$registration = @{
    TaskName = $taskName
    Action = $action
    Trigger = $trigger
    Principal = $principal
    Settings = $settings
    Force = $true
    Description = 'Collect public GBIS records for the Manse-gu study, November 25 to December 7, 2026.'
}
Register-ScheduledTask @registration | Out-Null
Get-ScheduledTask -TaskName $taskName | Select-Object TaskName, State
Get-ScheduledTaskInfo -TaskName $taskName | Select-Object NextRunTime, LastRunTime, LastTaskResult
