@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js 24.2 or newer is required.
  pause
  exit /b 1
)
node.exe --disable-warning=ExperimentalWarning server\local.mjs --open
if errorlevel 1 pause
