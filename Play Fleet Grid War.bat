@echo off
title Fleet Grid War
cd /d "%~dp0"
where node >nul 2>nul || (
  echo Node.js is not installed. Get it from https://nodejs.org and try again.
  pause
  exit /b 1
)
if not exist node_modules call npm install
echo Starting the game. Keep this window open while you play, and close it to stop.
start "" /b cmd /c "ping -n 3 127.0.0.1 >nul & start http://localhost:3000"
node src\server.js
pause
