@echo off
REM Rogue Soul Collection (RS1 & RS2) - Web Edition One-Click Launcher
REM Author: Duke Nguyen <duc.nguyen@onethesis.com>

setlocal
title Rogue Soul Collection - Web Edition
cd /d "%~dp0"

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0play.ps1" %*
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
    echo.
    echo [Rogue Soul] Launcher exited with error code %EXIT_CODE%.
    pause
)

exit /b %EXIT_CODE%
