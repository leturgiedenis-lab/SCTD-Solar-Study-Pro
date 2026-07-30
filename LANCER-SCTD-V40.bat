@echo off
setlocal
cd /d "%~dp0"
title SCTD Solar Study Pro V40

echo ============================================================
echo   SCTD SOLAR STUDY PRO - BASE OFFICIELLE V40
echo ============================================================
echo Projet : %CD%
echo Frontend : %CD%\frontend
echo Backend  : %CD%\backend
echo.

netstat -ano | findstr /R /C:":8000 .*LISTENING" >nul
if not errorlevel 1 (
  echo ERREUR : le port 8000 est deja utilise.
  echo Fermez l'ancien serveur avant de lancer la V40.
  echo.
  netstat -ano | findstr /R /C:":8000 .*LISTENING"
  pause
  exit /b 1
)

if exist ".venv\Scripts\python.exe" (
  set "PYTHON=.venv\Scripts\python.exe"
) else (
  set "PYTHON=python"
)

%PYTHON% -c "import uvicorn, fastapi" >nul 2>&1
if errorlevel 1 (
  echo Installation des dependances necessaires...
  %PYTHON% -m pip install -r requirements.txt
  if errorlevel 1 (
    echo Echec de l'installation des dependances.
    pause
    exit /b 1
  )
)

start "" http://127.0.0.1:8000/?v=V40
%PYTHON% -m uvicorn backend.app:app --host 127.0.0.1 --port 8000 --reload

pause
