@echo off
setlocal
cd /d "%~dp0"
if "%~1"=="" (
 echo Drag the folder containing all eight regional PBF files onto this BAT file.
 echo A single Japan PBF is also accepted.
 pause
 exit /b 1
)
if exist "%~dp0fuel-upload" (
 echo fuel-upload already exists. Rename it first.
 pause
 exit /b 1
)
py -3 -c "import osmium" >nul 2>&1
if errorlevel 1 (
 py -3 -m pip install "osmium>=4.3,<5"
 if errorlevel 1 goto failed
)
py -3 -u "%~dp0tools\build_fuel_local.py" "%~1" "%~dp0fuel-upload"
if errorlevel 1 goto failed
explorer "%~dp0fuel-upload"
echo Done. Upload only files inside fuel-upload, not the PBF.
pause
exit /b 0
:failed
echo Build failed. Do not upload partial output.
pause
exit /b 1
