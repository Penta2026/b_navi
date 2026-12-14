@echo off
setlocal
cd /d "%~dp0"
if "%~1"=="" (
 echo Drag the turn-lane-output folder onto this BAT.
 pause
 exit /b 1
)
set "PBF=%~2"
if not defined PBF (
 echo Enter the full path of the original eight-region PBF folder.
 set /p "PBF=PBF folder: "
)
set "PBF=%PBF:"=%"
if not defined PBF exit /b 1
py -3 -c "import osmium" >nul 2>&1
if errorlevel 1 (
 py -3 -m pip install "osmium>=4.3,<5"
 if errorlevel 1 goto failed
)
py -3 -u "%~dp0tools\verify_turn_lane_topology.py" "%~1" "%PBF%" "%~dp0turn-lane-stage2-output"
if errorlevel 1 goto failed
explorer "%~dp0turn-lane-stage2-output"
echo Done. Send summary.json from turn-lane-stage2-output.
pause
exit /b 0
:failed
echo Stage 2 failed. Check paths, PBF timestamps and output folder.
pause
exit /b 1
