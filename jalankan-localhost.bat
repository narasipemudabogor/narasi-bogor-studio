@echo off
title Narasi Bogor - Gen-Z Newsroom Studio
cd /d "%~dp0"
echo Menutup sesi server lama (3000-3005) agar selalu memakai versi terbaru...
powershell -NoProfile -Command "3000..3005 | ForEach-Object { try { Invoke-RestMethod -Method Post -Uri ('http://127.0.0.1:' + $_ + '/api/shutdown') -TimeoutSec 1 | Out-Null } catch {} }; Get-NetTCPConnection -LocalPort 3000,3001,3002 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"
timeout /t 1 /nobreak >nul
node server.js --open
pause