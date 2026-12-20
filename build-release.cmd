@echo off
setlocal
if exist "%USERPROFILE%\.cargo\bin" set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
if exist "%USERPROFILE%\.w64devkit\dlltool-only" set "PATH=%USERPROFILE%\.w64devkit\dlltool-only;%PATH%"
cd /d "%~dp0"
call npx.cmd tauri build --no-bundle
if errorlevel 1 exit /b %errorlevel%

set "PORTABLE=%~dp0dist-portable\MPR"
if not exist "%PORTABLE%" mkdir "%PORTABLE%"
copy /Y "%~dp0src-tauri\target\release\mpr.exe" "%PORTABLE%\MPR.exe" >nul
if exist "%~dp0src-tauri\target\release\WebView2Loader.dll" (
    copy /Y "%~dp0src-tauri\target\release\WebView2Loader.dll" "%PORTABLE%\WebView2Loader.dll" >nul
)
echo Portable package ready at: %PORTABLE%
