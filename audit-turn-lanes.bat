@echo off
setlocal
cd /d "%~dp0"
if "%~1"=="" (
 echo Drag the completed lane-audit-output folder onto this BAT.
 pause
 exit /b 1
)
py -3 -u "%~dp0tools\audit_exclusive_turn_lanes.py" "%~1" "%~dp0turn-lane-output"
if errorlevel 1 goto failed
explorer "%~dp0turn-lane-output"
echo Done. Send turn-lane-output\summary.json.
pause
exit /b 0
:failed
echo Audit failed. No complete output published.
pause
exit /b 1
