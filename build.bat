@echo off
rem SlideFlow release build: checks Rust/Node/MSVC, installs ui packages, runs "npm run tauri build".
rem Output: target\release\slideflow-app.exe and installers in target\release\bundle\ (msi, nsis).
rem The real work (with Korean messages) is in scripts\build.ps1.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build.ps1"
if errorlevel 1 pause
exit /b %errorlevel%
