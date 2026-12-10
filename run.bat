@echo off
rem SlideFlow dev launcher: checks Rust/Node/MSVC, installs ui packages, runs "npm run tauri dev".
rem The real work (with Korean messages) is in scripts\run.ps1.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run.ps1"
if errorlevel 1 pause
exit /b %errorlevel%
