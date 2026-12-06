# 정류소별 시간대 승차(STCIS 공개 지표) 자동 수집. 예약 작업 ManseStopHourly가 30분마다 실행한다.
# 차단을 피하려고 한 번 실행에 60곳(기간 조회라 곳당 14일치)만 받는다. 이미 받은 정류소는 건너뛰고(이어받기), 날짜 하나가 끝날 때마다 시간대 프로필을 다시 만든다. 동시에 두 개가 돌지 않도록 잠금 파일을 쓴다.
$ErrorActionPreference = 'Continue'
$root = (Resolve-Path "$PSScriptRoot\..\..\..").Path
Set-Location $root
$log = Join-Path $PSScriptRoot 'collector.log'
$lock = Join-Path $PSScriptRoot 'collector.lock'
if (Test-Path $lock) { if ((Get-Item $lock).LastWriteTime -gt (Get-Date).AddHours(-2)) { exit 0 } }
# STCIS가 응답하지 않으면(차단·점검) 요청을 보내지 않고 다음 실행(30분 뒤)까지 기다린다.
try { Invoke-WebRequest -Uri 'https://stcis.go.kr/' -UseBasicParsing -TimeoutSec 20 | Out-Null } catch { Add-Content -Encoding utf8 $log ("[{0}] STCIS 응답 없음 - 다음 실행에서 다시 시도" -f (Get-Date -Format s)); exit 0 }
Set-Content $lock (Get-Date -Format o)
try {
  # 기간 조회(11-09 월 ~ 11-22 일, 14일 = 평일 10일·토·일 각 2일)로 정류소당 요청 1번. 2026-12-05 기준 STCIS 공개 자료는 11-22까지다. build.cjs가 요일 종류별 평균을 만든다.
  Add-Content -Encoding utf8 $log ("[{0}] collect range 2026-11-09..2026-11-22" -f (Get-Date -Format s))
  & python -X utf8 data/collect_manse_stop_hourly.py --collect --run range_20261109_20261122 --day 2026-11-09 --to-day 2026-11-22 --workers 1 --interval 6 --batch-size 60 2>&1 | Out-File -Append -Encoding utf8 $log
  & node data/ridership/hourly_profile_20261204/build.cjs 2>&1 | Out-File -Append -Encoding utf8 $log
} finally { Remove-Item $lock -ErrorAction SilentlyContinue }
