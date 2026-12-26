@echo off
setlocal
title Crime Network Analysis Server
cd /d "%~dp0"

set "PORT=8000"
set "LOAD_DATA=0"
set "RESET_DATA=0"

:parse_args
if "%~1"=="" goto after_args
if /i "%~1"=="--load" set "LOAD_DATA=1"
if /i "%~1"=="--reset" (
    set "LOAD_DATA=1"
    set "RESET_DATA=1"
)
if /i "%~1"=="--port" (
    set "PORT=%~2"
    shift
)
shift
goto parse_args
:after_args

echo ========================================================
echo   Crime Network Relationship Analysis
echo ========================================================
echo.

rem 1. Check Python
where python >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Python was not found in PATH.
    echo         Install Python 3.10+ and re-run this script.
    goto fail
)

rem 2. Ensure .env exists
if not exist ".env" (
    if exist ".env.example" (
        copy ".env.example" ".env" >nul
        echo [SETUP] Created .env from .env.example.
        echo         Edit .env with your Neo4j URI and password, then run run.bat again.
        start "" notepad ".env"
        goto fail
    ) else (
        echo [ERROR] Neither .env nor .env.example was found.
        goto fail
    )
)

rem 3. Warn if .env still has placeholder Neo4j values
findstr /c:"NEO4J_URI=neo4j+s://xxxxxxxx.databases.neo4j.io" ".env" >nul 2>&1
if not errorlevel 1 (
    echo [WARNING] .env still has the placeholder NEO4J_URI.
    echo           Update NEO4J_URI and NEO4J_PASSWORD in .env, then run run.bat again.
    start "" notepad ".env"
    goto fail
)
findstr /c:"NEO4J_PASSWORD=change-me" ".env" >nul 2>&1
if not errorlevel 1 (
    echo [WARNING] .env still has NEO4J_PASSWORD=change-me.
    echo           Update NEO4J_PASSWORD in .env if your database uses a different password.
    echo.
)

rem 4. Install backend dependencies only if missing (keeps restarts fast)
python -c "import fastapi, uvicorn, pydantic_settings, neo4j, jwt, networkx, reportlab, dotenv" >nul 2>&1
if errorlevel 1 (
    echo [SETUP] Missing Python packages detected. Installing backend\requirements.txt...
    python -m pip install -r "backend\requirements.txt"
    if errorlevel 1 (
        echo [ERROR] Package installation failed.
        goto fail
    )
    echo.
)

rem 5. Optional: load (or reset + load) synthetic sample data
if "%LOAD_DATA%"=="1" (
    echo [DATA] Loading schema and sample dataset into Neo4j...
    if "%RESET_DATA%"=="1" (
        python "database\load_sample_data.py" --reset
    ) else (
        python "database\load_sample_data.py"
    )
    if errorlevel 1 (
        echo [ERROR] Failed to load sample data. Check NEO4J_URI and credentials in .env.
        goto fail
    )
    echo.
)

rem 6. Open browser automatically once /api/health responds (does not block server)
set "APP_URL=http://127.0.0.1:%PORT%"
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 30; $i++) { try { $r = Invoke-WebRequest -Uri '%APP_URL%/api/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { Start-Process '%APP_URL%'; break } } catch {} Start-Sleep -Milliseconds 500 }"

rem 7. Start FastAPI (serves API + built frontend from frontend\dist)
echo [START] Starting server at %APP_URL%
echo         API docs: %APP_URL%/docs
echo         Tip: use "run.bat --load" on first run to load sample data.
echo         Press Ctrl+C to stop.
echo.
pushd "backend"
python -m uvicorn app.main:app --host 127.0.0.1 --port %PORT%
set "EXIT_CODE=%ERRORLEVEL%"
popd

if not "%EXIT_CODE%"=="0" (
    echo.
    echo [ERROR] Server exited with code %EXIT_CODE%.
    echo         If Neo4j could not be reached, verify NEO4J_URI and NEO4J_PASSWORD in .env.
    goto fail
)
exit /b 0

:fail
echo.
pause
exit /b 1
