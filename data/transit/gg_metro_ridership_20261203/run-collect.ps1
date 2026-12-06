# Metro bus ridership collector window (close = stop; rerun resumes)
Set-Location (Resolve-Path "$PSScriptRoot\..\..\..")
while ($true) {
  node data/transit/gg_metro_ridership_20261203/collect.cjs 20251215 20251221 3
  if ($LASTEXITCODE -eq 0) { break }
  Write-Host 'restart in 10s (resume)'; Start-Sleep 10
}
