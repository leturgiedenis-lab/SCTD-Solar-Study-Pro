@echo off
setlocal
cd /d "%~dp0"
title Verification SCTD V40

echo ============================================================
echo   VERIFICATION DE LA BASE SERVIE
 echo ============================================================
echo Dossier courant : %CD%
echo Frontend attendu: %CD%\frontend
echo Backend attendu : %CD%\backend
echo.

if exist "frontend\index.html" (
  echo [OK] frontend\index.html
) else (
  echo [ERREUR] frontend\index.html absent
)
if exist "frontend\js\app.js" (
  echo [OK] frontend\js\app.js
) else (
  echo [ERREUR] frontend\js\app.js absent
)
if exist "frontend\css\style.css" (
  echo [OK] frontend\css\style.css
) else (
  echo [ERREUR] frontend\css\style.css absent
)
if exist "backend\app.py" (
  echo [OK] backend\app.py
) else (
  echo [ERREUR] backend\app.py absent
)

echo.
netstat -ano | findstr /R /C:":8000 .*LISTENING" >nul
if errorlevel 1 (
  echo [INFO] Aucun serveur n'ecoute actuellement sur le port 8000.
) else (
  echo [ATTENTION] Un serveur utilise deja le port 8000 :
  netstat -ano | findstr /R /C:":8000 .*LISTENING"
)

echo.
pause
