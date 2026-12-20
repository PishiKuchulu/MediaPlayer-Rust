@echo off
setlocal
if exist "%USERPROFILE%\.cargo\bin" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
if exist "%USERPROFILE%\.w64devkit\dlltool-only" set "PATH=%USERPROFILE%\.w64devkit\dlltool-only;%PATH%"
cd /d "%~dp0"
call npx.cmd tauri dev
