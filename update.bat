@echo off
title WA-AKG Update Script
cd /d "%~dp0"

echo ==========================================
echo   WA-AKG - Applying Update (Safe Mode)
echo ==========================================
echo.
echo [1/3] Syncing database schema (existing data and sessions remain safe)...
call npm run db:push
if errorlevel 1 (
    echo.
    echo [ERROR] Database sync failed! Please check your .env DATABASE_URL and PostgreSQL service.
    pause
    exit /b 1
)

echo.
echo [2/3] Building application...
call npm run build
if errorlevel 1 (
    echo.
    echo [ERROR] Build failed! Check the error above.
    pause
    exit /b 1
)

echo.
echo [3/3] Update complete!
echo You can now start the app using your normal start .bat file (or "npm start").
echo.
pause
