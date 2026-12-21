@echo off
cd /d "%~dp0"
echo Starting BotForge (Telegram Bot Builder)...
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Please install Node.js 20+ from https://nodejs.org
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing dependencies...
  call npm install
)
echo.
echo Open: http://localhost:3000
echo Press Ctrl+C to stop.
echo.
node server.js
pause
