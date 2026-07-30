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
echo PDF V2   : %CD%\pdf-server
echo.

if exist ".venv\Scripts\python.exe" (
  set "PYTHON=.venv\Scripts\python.exe"
) else (
  set "PYTHON=python"
)

%PYTHON% -c "import uvicorn, fastapi" >nul 2>&1
if errorlevel 1 goto install_python_deps
goto ensure_pdf_server

:install_python_deps
echo Installation des dependances necessaires...
%PYTHON% -m pip install -r requirements.txt
if errorlevel 1 (
  echo Echec de l'installation des dependances.
  pause
  exit /b 1
)

:ensure_pdf_server
set "PDF_PID="
set "PDF_CMD="
for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$conn = Get-NetTCPConnection -LocalPort 4174 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($conn) { $conn.OwningProcess }"`) do set "PDF_PID=%%I"
if not defined PDF_PID goto start_pdf_server

powershell -NoProfile -Command "try { $health = Invoke-WebRequest -UseBasicParsing http://127.0.0.1:4174/api/pdf/health -TimeoutSec 3 | Select-Object -ExpandProperty Content | ConvertFrom-Json; if ($health.engine -eq 'chromium-v2') { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if not errorlevel 1 goto reuse_pdf_server

for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$p = Get-CimInstance Win32_Process -Filter 'ProcessId = %PDF_PID%'; if ($p) { $p.CommandLine }"`) do set "PDF_CMD=%%I"
echo Port 4174 occupe par le PID %PDF_PID%.
echo Commande : %PDF_CMD%
echo %PDF_CMD% | findstr /I /C:"pdf-server\\server.js" >nul
if errorlevel 1 (
  echo ERREUR : le processus occupant 4174 n'est pas le serveur PDF du projet.
  pause
  exit /b 1
)
taskkill /PID %PDF_PID% /F >nul 2>&1
if errorlevel 1 (
  echo ERREUR : impossible d'arreter l'ancien serveur PDF du projet (PID %PDF_PID%).
  pause
  exit /b 1
)
echo Ancien serveur PDF du projet arrete (PID %PDF_PID%).

:start_pdf_server
start "SCTD PDF V2" cmd /k "cd /d ""%CD%\pdf-server"" && node server.js"
goto ensure_api_server

:reuse_pdf_server
echo Serveur PDF V2 deja actif sur 4174. Reutilisation.

:ensure_api_server
set "API_PID="
for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$conn = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if ($conn) { $conn.OwningProcess }"`) do set "API_PID=%%I"
if not defined API_PID goto start_api_server

powershell -NoProfile -Command "try { $health = Invoke-WebRequest -UseBasicParsing http://127.0.0.1:8000/api/health -TimeoutSec 3 | Select-Object -ExpandProperty Content | ConvertFrom-Json; if ($health.service -eq 'sctd-solar-study-pro') { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if not errorlevel 1 goto reuse_api_server

echo ERREUR : le port 8000 est occupe par le PID %API_PID%.
pause
exit /b 1

:start_api_server
start "SCTD FastAPI" cmd /k "cd /d ""%CD%"" && ""%PYTHON%"" -m uvicorn backend.app:app --host 127.0.0.1 --port 8000"
goto open_browser

:reuse_api_server
echo FastAPI deja actif sur 8000. Reutilisation.

:open_browser
start "" http://127.0.0.1:8000/?v=V40
echo Lanceur termine. Les serveurs restent ouverts dans leurs fenetres respectives.
exit /b 0
