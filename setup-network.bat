@echo off
setlocal
cd /d "%~dp0"

:: Request Administrator privileges automatically if not already elevated
net session >nul 2>&1
if %errorlevel% neq 0 (
    echo Requesting Administrator permission to configure Firewall and Dedicated IP...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup-network.ps1" -AutoSetIP
echo.
pause
