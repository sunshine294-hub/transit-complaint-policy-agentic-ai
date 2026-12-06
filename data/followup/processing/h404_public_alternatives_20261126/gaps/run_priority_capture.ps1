param(
    [Parameter(Mandatory = $true)]
    [string] $PythonExecutable
)

$ErrorActionPreference = 'Stop'
$log = Join-Path $PSScriptRoot 'priority_capture.log'
$entry = Join-Path $PSScriptRoot 'priority_gap_evidence.py'
$env:PYTHONIOENCODING = 'utf-8'
Add-Content -Encoding UTF8 -LiteralPath $log -Value ('{0:o} priority capture started' -f (Get-Date))
$ErrorActionPreference = 'Continue'
& $PythonExecutable -B $entry --capture-due 2>&1 | Out-File -LiteralPath $log -Encoding utf8 -Append
$code = $LASTEXITCODE
if ($code -eq 75) {
    Add-Content -Encoding UTF8 -LiteralPath $log -Value 'A retryable lookup failed. The next network connection event or scheduled check can resume from saved responses.'
}
Add-Content -Encoding UTF8 -LiteralPath $log -Value ('{0:o} priority capture exit {1}' -f (Get-Date), $code)
exit $code
