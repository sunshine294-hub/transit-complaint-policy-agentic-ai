param(
    [Parameter(Mandatory = $true)]
    [string] $PythonExecutable,

    [switch] $Preview
)

$ErrorActionPreference = 'Stop'
if ((Get-TimeZone).Id -ne 'Korea Standard Time') {
    throw 'The capture trigger uses the local Korea Standard Time clock.'
}

$taskName = 'ManseGBIS-PriorityGaps-20261129-20261210'
$taskPath = '\'
$description = 'Collect public GBIS records at the remaining Manse-gu priority points.'
$launcher = Join-Path $PSScriptRoot 'run_priority_capture.ps1'
$python = (Resolve-Path -LiteralPath $PythonExecutable).Path
$shell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$arguments = '-NoProfile -NonInteractive -WindowStyle Hidden -File "{0}" -PythonExecutable "{1}"' -f $launcher, $python
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$existing = Get-ScheduledTask -TaskName $taskName -TaskPath $taskPath -ErrorAction SilentlyContinue
if ($existing) {
    $owner = $existing.Principal.UserId
    $ownerSid = if ($owner -match '^S-1-') { $owner } else {
        ([Security.Principal.NTAccount]::new($owner)).Translate([Security.Principal.SecurityIdentifier]).Value
    }
    if ($ownerSid -ne $identity.User.Value -or $existing.Description -ne $description `
            -or $existing.Principal.LogonType -ne 'Interactive' -or $existing.Principal.RunLevel -ne 'Limited' `
            -or $existing.Actions.Count -ne 1 -or $existing.Actions[0].Execute -ne $shell `
            -or $existing.Actions[0].Arguments -cne $arguments `
            -or $existing.Actions[0].WorkingDirectory -ne $PSScriptRoot) {
        throw "An unrelated task uses the name $taskName. Its properties do not identify this collector."
    }
}

$action = New-ScheduledTaskAction -Execute $shell -Argument $arguments -WorkingDirectory $PSScriptRoot
$start = [datetime]::new(2026, 11, 29, 7, 30, 0)
$end = [datetime]::new(2026, 12, 16, 0, 0, 0)
$repeat = [timespan]::FromMinutes(15)
$poll = New-ScheduledTaskTrigger -Once -At $start -RepetitionInterval $repeat -RepetitionDuration ($end - $start)
$poll.EndBoundary = $end.ToString('s')

$channel = 'Microsoft-Windows-NetworkProfile/Operational'
if (-not (Get-WinEvent -ListLog $channel).IsEnabled) {
    throw "The network connectivity event log is disabled: $channel."
}
$provider = 'Microsoft-Windows-NetworkProfile'
$select = "*[System[Provider[@Name='$provider'] and EventID=10000]]"
$subscription = '<QueryList><Query Id="0" Path="{0}"><Select Path="{0}">{1}</Select></Query></QueryList>' -f $channel, $select
$eventClass = Get-CimClass -Namespace 'Root/Microsoft/Windows/TaskScheduler' -ClassName 'MSFT_TaskEventTrigger'
$network = New-CimInstance -CimClass $eventClass -ClientOnly -Property @{
    Enabled = $true
    StartBoundary = $start.ToString('s')
    EndBoundary = $end.ToString('s')
    Subscription = $subscription
}
$triggers = @($poll, $network)

$principal = New-ScheduledTaskPrincipal -UserId $identity.Name -LogonType Interactive -RunLevel Limited
$options = @{
    StartWhenAvailable = $true
    AllowStartIfOnBatteries = $true
    DontStopIfGoingOnBatteries = $true
    MultipleInstances = 'IgnoreNew'
    ExecutionTimeLimit = New-TimeSpan -Minutes 10
    DeleteExpiredTaskAfter = New-TimeSpan -Days 1
}
$settings = New-ScheduledTaskSettingsSet @options
if ($Preview) {
    [pscustomobject]@{
        TaskName = $taskName
        ExistingCollector = [bool] $existing
        RepetitionInterval = $poll.Repetition.Interval
        RepetitionDuration = $poll.Repetition.Duration
        StartBoundary = $poll.StartBoundary
        EndBoundary = $poll.EndBoundary
        NetworkTriggerStartBoundary = $network.StartBoundary
        NetworkTriggerEndBoundary = $network.EndBoundary
        NetworkSubscription = $network.Subscription
        MultipleInstances = $settings.MultipleInstances
    } | ConvertTo-Json
    return
}

if ($existing) {
    Set-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Action $action -Trigger $triggers `
        -Principal $principal -Settings $settings | Out-Null
} else {
    Register-ScheduledTask -TaskName $taskName -TaskPath $taskPath -Action $action -Trigger $triggers `
        -Principal $principal -Settings $settings -Description $description | Out-Null
}
$stored = Get-ScheduledTask -TaskName $taskName -TaskPath $taskPath
$storedPoll = @($stored.Triggers | Where-Object { $_.CimClass.CimClassName -eq 'MSFT_TaskTimeTrigger' })
$storedNetwork = @($stored.Triggers | Where-Object { $_.CimClass.CimClassName -eq 'MSFT_TaskEventTrigger' })
if ($stored.Actions[0].Arguments -cne $arguments -or $storedPoll.Count -ne 1 -or $storedNetwork.Count -ne 1 `
        -or [datetimeoffset] $storedPoll[0].StartBoundary -ne [datetimeoffset] $poll.StartBoundary `
        -or [datetimeoffset] $storedPoll[0].EndBoundary -ne [datetimeoffset] $poll.EndBoundary `
        -or $storedPoll[0].Repetition.Interval -ne $poll.Repetition.Interval `
        -or $storedPoll[0].Repetition.Duration -ne $poll.Repetition.Duration `
        -or [datetimeoffset] $storedNetwork[0].StartBoundary -ne [datetimeoffset] $network.StartBoundary `
        -or [datetimeoffset] $storedNetwork[0].EndBoundary -ne [datetimeoffset] $network.EndBoundary `
        -or ([xml] $storedNetwork[0].Subscription).QueryList.Query.Select.'#text' -ne $select) {
    throw 'Windows registered a task definition that differs from the requested settings.'
}
$stored | Select-Object TaskName, State
$stored.Triggers | Select-Object StartBoundary, EndBoundary, Repetition, Subscription
Get-ScheduledTaskInfo -TaskName $taskName -TaskPath $taskPath | Select-Object NextRunTime, LastRunTime, LastTaskResult
