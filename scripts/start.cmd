@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0.." || exit /b 1
rem Parse this entire block before Git can replace the running batch file.
if exist ".venv\Scripts\python.exe" if exist "scripts\start.py" (
    ".venv\Scripts\python.exe" -E -s -X utf8 -m scripts.start %*
    if errorlevel 1 exit /b 1
    exit /b 0
)
for /f "tokens=2 delims=:" %%a in ('chcp') do set "oldcp=%%a"
chcp 65001 >nul
echo 缺少 .venv\Scripts\python.exe 或 scripts\start.py，请按 docs\windows-setup.md 核对仓库并运行 npm install。
chcp %oldcp% >nul
exit /b 1
