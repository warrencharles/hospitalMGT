@echo off
setlocal
cd /d "%~dp0"

set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "SHORTCUT=%STARTUP_DIR%\CareCore-HMS.lnk"

powershell -NoProfile -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%SHORTCUT%'); $s.TargetPath = 'wscript.exe'; $s.Arguments = '\"%~dp0start-hospital-background.vbs\"'; $s.WorkingDirectory = '%~dp0'; $s.Description = 'CareCore Hospital Management Server'; $s.Save()"

echo [OK] Added CareCore HMS to Windows Startup:
echo      %SHORTCUT%
echo Starting CareCore HMS in background now...
start "" wscript.exe "%~dp0start-hospital-background.vbs"
echo Done! You can now open http://localhost:8080 in your browser.
pause
