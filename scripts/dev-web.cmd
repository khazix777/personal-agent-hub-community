@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
set "npm_config_cache=%CD%\.cache\npm"
call npm.cmd --prefix frontend run dev
