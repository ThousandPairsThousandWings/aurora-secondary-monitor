@echo off
cd /d "%~dp0"
set "APP=%~dp0dist\AuroraMonitor\AuroraMonitor.exe"
set "ICO=%~dp0dist\AuroraMonitor\resources\app\src\assets\icon.ico"
if not exist "%APP%" (
  echo 未找到便携版，请先运行 node scripts\package.js
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\AURORA 副屏监控.lnk'); $s.TargetPath='%APP%'; $s.IconLocation='%ICO%'; $s.WorkingDirectory='%~dp0dist\AuroraMonitor'; $s.Description='AURORA 副屏硬件监控面板'; $s.Save()"
echo 已创建桌面快捷方式：AURORA 副屏监控
pause
