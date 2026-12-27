@echo off
chcp 65001 >nul
title 山河之旅 - 中国地理多人策略桌游
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel% neq 0 (
    if exist "%~dp0public\index.html" ( start "" "%~dp0public\index.html" ) else ( start "" "%~dp0index.html" )
    exit /b 0
)
start "" "http://localhost:3088"
node "%~dp0server.js"
pause