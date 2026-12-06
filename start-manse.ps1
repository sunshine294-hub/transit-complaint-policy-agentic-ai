param([int]$Port=8765,[switch]$Restart,[switch]$CheckOnly)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new()
if($Port -lt 1 -or $Port -gt 65535){throw 'Port must be between 1 and 65535.'}
$projectRoot=[IO.Path]::GetFullPath($PSScriptRoot)
$baseUrl='http://127.0.0.1:'+ $Port
$healthTool=Join-Path $projectRoot 'dashboard/service/runtime-health.cjs'
$nodePath=(Get-Command node -ErrorAction Stop).Source
$fingerprintCode='const h=require(process.argv[1]);console.log(JSON.stringify({workspace:h.workspaceFingerprint(process.argv[2]),version:h.API_VERSION}));'
$expected=(& $nodePath -e $fingerprintCode $healthTool $projectRoot)|ConvertFrom-Json
$expectedWorkspace=$expected.workspace
function Read-Health{try{return Invoke-RestMethod -Uri ($baseUrl+'/api/health') -TimeoutSec 30}catch{return $null}}
$running=Read-Health
$listener=@(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)
if($running){
 if($running.serviceId -ne 'manse-mobility' -or $running.workspaceFingerprint -ne $expectedWorkspace){throw 'This port belongs to another service or workspace. No process was stopped.'}
 if($CheckOnly){$running|ConvertTo-Json -Depth 10; if($running.status -ne 'ok' -or $running.apiVersion -ne $expected.version){exit 2};exit 0}
 if(-not $Restart){$running|ConvertTo-Json -Depth 6;if($running.restartRequired -or $running.apiVersion -ne $expected.version){Write-Warning 'Code changed: run start-manse.ps1 -Restart.';exit 2};Write-Output ($baseUrl+'/vulnerability_map/');exit 0}
 $process=Get-CimInstance Win32_Process -Filter ('ProcessId='+$running.pid)
 if(-not $process -or $process.CommandLine -notmatch 'dashboard[/\\]service[/\\]server\.cjs' -or -not ($listener.OwningProcess -contains $running.pid)){throw 'Server identity changed. Restart aborted.'}
 Stop-Process -Id $running.pid
}elseif($listener.Count){throw 'Unidentified or old service is using this port. No process was stopped. Inspect it before starting.'}
elseif($CheckOnly){throw 'The service is not running.'}
$logs=Join-Path $projectRoot 'tmp'
New-Item -ItemType Directory -Force -Path $logs|Out-Null
$previousPort=$env:MANSE_PORT
try{
 $env:MANSE_PORT=[string]$Port
 $serverFile=Join-Path $projectRoot 'dashboard/service/server.cjs'
 $started=Start-Process -FilePath $nodePath -ArgumentList ('"'+$serverFile+'"') -WorkingDirectory $projectRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logs 'manse-server.stdout.log') -RedirectStandardError (Join-Path $logs 'manse-server.stderr.log') -PassThru
}finally{$env:MANSE_PORT=$previousPort}
$timer=[Diagnostics.Stopwatch]::StartNew()
while($timer.Elapsed.TotalSeconds -lt 80){
 if($started.HasExited){throw ('Server exited. See '+(Join-Path $logs 'manse-server.stderr.log'))}
 $ready=Read-Health
 if($ready){if($ready.workspaceFingerprint -ne $expectedWorkspace -or $ready.pid -ne $started.Id){throw 'A different process answered. No additional process was stopped.'};$ready|ConvertTo-Json -Depth 7;Write-Output ($baseUrl+'/vulnerability_map/');if($ready.status -ne 'ok'){Write-Warning 'Service started with a failed local dependency check.'};exit 0}
 Start-Sleep -Milliseconds 500
}
throw ('Startup readiness could not be confirmed. The process was left running; inspect pid '+$started.Id+'.')
