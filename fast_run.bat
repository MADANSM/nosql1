@echo off
title Crime Network Analysis (Fast Run)
cd /d "%~dp0backend"

rem Check if port 8000 is already in use
netstat -ano | findstr ":8000 " | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 (
    echo Server is already running on http://127.0.0.1:8000
    echo Opening browser...
    start "" "http://127.0.0.1:8000"
    exit /b 0
)

echo Starting Crime Network Analysis at http://127.0.0.1:8000 ...
echo API docs: http://127.0.0.1:8000/docs
echo Press Ctrl+C to stop.
echo.
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
echo.
pause

