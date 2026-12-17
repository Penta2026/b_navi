@echo off
cd /d "%~dp0"
where py >nul 2>&1
if errorlevel 1 (
  python tools\private_brouter.py %*
) else (
  py -3 tools\private_brouter.py %*
)
pause
