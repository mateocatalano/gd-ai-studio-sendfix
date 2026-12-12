@echo off
rem apply.cmd [ruta-a-resources-app]
setlocal
if "%~1"=="" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\apply-patches.ps1"
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\apply-patches.ps1" -AppDir "%~1"
)
endlocal