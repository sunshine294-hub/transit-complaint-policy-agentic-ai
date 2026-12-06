@echo off
rem Supervisor: restarts the collector 30 s after it exits for any reason (crash, DB lock, etc.).
cd /d "%~dp0.."
:loop
echo %date% %time% start>> collector.log
node collect-predictions.cjs --minutes 0 --interval 60 --every 3 >> collector.log 2>&1
echo %date% %time% exited %errorlevel%>> collector.log
timeout /t 30 /nobreak >nul
goto loop
