$ErrorActionPreference = 'Stop'
$page = '05c2eb9b-90ed-477d-9e72-ebaf3cacb582'
$out = Join-Path (Get-Location) 'data/krihs_ldi'
New-Item -ItemType Directory -Force -Path (Join-Path $out 'screenshots') | Out-Null
$towns = @('우정읍','향남읍','남양읍','마도면','송산면','서신면','팔탄면','장안면','양감면','새솔동')
$expr = 'JSON.stringify({selected:document.querySelector(''#emdSelector'').selectedOptions[0].text,code:document.querySelector(''#emdSelector'').value,text:document.body.innerText,tables:Array.from(document.querySelectorAll(''table'')).map(t=>t.innerText),charts:Object.values(Chart.instances).map(c=>({id:c.canvas.id,labels:c.data.labels,datasets:c.data.datasets.map(d=>({label:d.label,data:d.data}))}))})'
foreach ($town in $towns) {
    $selected = orca select --page $page --element '@e28' --value $town --json | ConvertFrom-Json
    if (-not $selected.ok) { throw ($selected | ConvertTo-Json -Depth 20) }
    $result = orca eval --page $page --expression $expr --json | ConvertFrom-Json
    if (-not $result.ok) { throw ($result | ConvertTo-Json -Depth 20) }
    $result | ConvertTo-Json -Depth 30 | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $out ($town + '_raw.json'))
    foreach ($view in @(@('charts',480),@('population',10000))) {
        $scrollExpr = 'document.querySelector(''.SearchValueZone'').scrollTop=' + $view[1]
        $scrolled = orca eval --page $page --expression $scrollExpr --json | ConvertFrom-Json
        if (-not $scrolled.ok) { throw ($scrolled | ConvertTo-Json -Depth 20) }
        $capture = orca screenshot --page $page --json | ConvertFrom-Json
        if (-not $capture.ok) { throw ($capture | ConvertTo-Json -Depth 20) }
        Copy-Item -LiteralPath $capture.result.path -Destination (Join-Path $out ('screenshots/' + $town + '_' + $view[0] + '.png'))
    }
    Write-Output ($town + ' captured')
}
