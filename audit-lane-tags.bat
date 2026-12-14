@echo off
setlocal
cd /d "%~dp0"
if "%~1"=="" (
 echo Drag the folder containing eight regional PBF files onto this BAT.
 pause
 exit /b 1
)
if exist "%~dp0lane-audit-output" (
 echo lane-audit-output already exists. Rename it first.
 pause
 exit /b 1
)
py -3 -c "import osmium" >nul 2>&1
if errorlevel 1 (
 py -3 -m pip install "osmium>=4.3,<5"
 if errorlevel 1 goto failed
)
py -3 -u "%~dp0tools\audit_lane_tags.py" "%~1" "%~dp0lane-audit-output"
if errorlevel 1 goto failed
explorer "%~dp0lane-audit-output"
echo Done. Send summary.json or summary.csv for analysis.
pause
exit /b 0
:failed
echo Audit failed. No complete output published.
pause
exit /b 1
