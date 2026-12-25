@echo off
setlocal
set "HUB_LOCAL_UPDATES=1"
cd /d "%~dp0.." || exit /b 1
".venv\Scripts\python.exe" -m uvicorn backend.app.main:app --no-proxy-headers --no-access-log --host 127.0.0.1 --port 8765 --reload --reload-dir backend\app
