@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

set "PORT=8080"
set "PHP_BIN="

if exist "%~dp0runtime\php\php.exe" (
    set "PHP_BIN=%~dp0runtime\php\php.exe"
) else (
    where php.exe >nul 2>&1
    if !errorlevel! equ 0 (
        set "PHP_BIN=php.exe"
    ) else if exist "C:\xampp\php\php.exe" (
        set "PHP_BIN=C:\xampp\php\php.exe"
    ) else if exist "C:\xampp1\php\php.exe" (
        set "PHP_BIN=C:\xampp1\php\php.exe"
    )
)

if "%PHP_BIN%"=="" (
    echo [ERROR] PHP executable not found.
    echo Download PHP Zip from https://windows.php.net/download/ and extract it into:
    echo   %~dp0runtime\php\
    pause
    exit /b 1
)

if not exist "%~dp0frontend\dist\index.html" (
    echo [INFO] Production frontend build not found. Building React app...
    pushd "%~dp0frontend"
    call npm install
    call npm run build
    popd
)

if exist "%~dp0backend\data\restore.pending.db" (
    echo [INFO] Applying staged database restore...
    copy /Y "%~dp0backend\data\hospital.db" "%~dp0backend\data\hospital.before-restore.db" >nul
    del /Q "%~dp0backend\data\hospital.db-wal" "%~dp0backend\data\hospital.db-shm" >nul 2>&1
    move /Y "%~dp0backend\data\restore.pending.db" "%~dp0backend\data\hospital.db" >nul
)

echo ========================================================
echo   CareCore Hospital Management System (No-XAMPP Mode)
echo ========================================================
echo PHP Binary : %PHP_BIN%
echo Database   : %~dp0backend\data\hospital.db (SQLite)
echo Local URL  : http://localhost:%PORT%
echo.
echo Network URLs for other PCs on the same LAN:
powershell -NoProfile -Command "Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notmatch 'Loopback' -and $_.IPAddress -notlike '169.254.*' } | ForEach-Object { Write-Host ('  http://' + $_.IPAddress + ':%PORT%  (' + $_.InterfaceAlias + ')') }"
echo.
echo Keep this window open while using the system (Ctrl+C to stop).
echo ========================================================

start "" "http://localhost:%PORT%"
"%PHP_BIN%" -S 0.0.0.0:%PORT% -t "%~dp0frontend\dist" "%~dp0backend\router.php"
