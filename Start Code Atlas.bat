@echo off
setlocal
title Code Atlas
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Code Atlas needs Node.js, which is free. Install the LTS version from https://nodejs.org
  echo and then double-click this file again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo First start: downloading the free parts this app is built from. This needs internet once.
  call npm ci
  if errorlevel 1 goto failed
)
if not exist dist\index.html (
  echo Preparing the app...
  call npm run build
  if errorlevel 1 goto failed
)
echo.
echo Code Atlas is opening in your browser. Keep this window open while you use it.
echo Close this window to stop.
call npm start
if not errorlevel 1 exit /b 0
echo.
echo If it says the port is in use, Code Atlas is already running: open http://localhost:4180
pause
exit /b 1
:failed
echo.
echo Something went wrong. The message above says what.
pause
exit /b 1
