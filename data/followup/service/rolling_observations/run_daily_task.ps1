param(
    [Parameter(Mandatory = $true)]
    [string] $PythonExecutable
)

$ErrorActionPreference = 'Stop'
$logFolder = Join-Path $PSScriptRoot 'daily'
$log = Join-Path $logFolder 'launcher.log'
try {
    New-Item -ItemType Directory -Path $logFolder -Force | Out-Null
    Add-Content -Encoding UTF8 -LiteralPath $log -Value ('{0:o} scheduled launcher started' -f (Get-Date))
    $env:PYTHONIOENCODING = 'utf-8'
    $entry = Join-Path $PSScriptRoot 'collect_daily.py'
    # Capture errors that can occur before Python opens its own scheduler log.
    $ErrorActionPreference = 'Continue'
    & $PythonExecutable -B $entry --scheduled 2>&1 |
        Out-File -LiteralPath $log -Encoding utf8 -Append
    $code = $LASTEXITCODE
    Add-Content -Encoding UTF8 -LiteralPath $log -Value ('{0:o} collector exit {1}' -f (Get-Date), $code)
    exit $code
} catch {
    Add-Content -Encoding UTF8 -LiteralPath $log -Value $_.ToString()
    exit 2
}
