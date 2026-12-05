@echo off
setlocal
title TrenchDesk Quant — Windows Desktop Installer
echo ========================================================
echo   TrenchDesk Quant Terminal — Installateur Windows
echo ========================================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0TrenchDesk-Installer.ps1"
if errorlevel 1 (
  echo.
  echo [ERREUR] L'installation a rencontre un probleme. Consultez le message ci-dessus.
  pause
  exit /b 1
)
exit /b 0
