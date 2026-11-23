@echo off
REM Shim so `mc` runs as a bare command from any shell and any directory.
REM %~dp0 is this file's own folder, so the repo is found with no hardcoded path.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0mc.ps1" %*
