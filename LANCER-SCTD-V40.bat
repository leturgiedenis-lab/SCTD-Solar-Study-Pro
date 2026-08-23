@echo off
setlocal
cd /d "%~dp0"

title SCTD Solar Study Pro V40

echo ============================================================
echo   SCTD SOLAR STUDY PRO - BASE OFFICIELLE V40
echo ============================================================
echo.
echo Projet   : %CD%
echo Frontend : %CD%\frontend
echo Backend  : %CD%\backend
echo PDF V2   : %CD%\pdf-server
echo.

REM ============================================================
REM PYTHON
REM ============================================================

if exist ".venv\Scripts\python.exe" (
    set "PYTHON=%CD%\.venv\Scripts\python.exe"
) else (
    set "PYTHON=python"
)

echo Verification de Python...

"%PYTHON%" --version
if errorlevel 1 (
    echo.
    echo ERREUR : Python est introuvable.
    echo.
    pause
    exit /b 1
)

echo Verification de FastAPI et Uvicorn...

"%PYTHON%" -c "import uvicorn, fastapi" >nul 2>&1

if errorlevel 1 goto install_python_deps
goto ensure_pdf_server


:install_python_deps

echo.
echo Installation des dependances Python necessaires...
echo.

"%PYTHON%" -m pip install -r requirements.txt

if errorlevel 1 (
    echo.
    echo ERREUR : echec de l'installation des dependances Python.
    echo.
    pause
    exit /b 1
)


REM ============================================================
REM SERVEUR PDF PORT 4174
REM ============================================================

:ensure_pdf_server

set "PDF_PID="
set "PDF_CMD="

for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$conn = Get-NetTCPConnection -LocalPort 4174 -State Listen -ErrorAction SilentlyContinue ^| Select-Object -First 1; if ($conn) { $conn.OwningProcess }"`) do set "PDF_PID=%%I"

if not defined PDF_PID goto start_pdf_server

powershell -NoProfile -Command "try { $health = Invoke-RestMethod -Uri 'http://127.0.0.1:4174/api/pdf/health' -TimeoutSec 3; if ($health.engine -eq 'chromium-v2') { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1

if not errorlevel 1 goto reuse_pdf_server

for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$p = Get-CimInstance Win32_Process -Filter 'ProcessId = %PDF_PID%'; if ($p) { $p.CommandLine }"`) do set "PDF_CMD=%%I"

echo.
echo Port 4174 occupe par le PID %PDF_PID%.
echo Commande : %PDF_CMD%
echo.

echo %PDF_CMD% | findstr /I /C:"pdf-server\server.js" >nul

if errorlevel 1 (
    echo ERREUR : le processus utilisant le port 4174
    echo n'est pas le serveur PDF SCTD.
    echo.
    pause
    exit /b 1
)

taskkill /PID %PDF_PID% /F >nul 2>&1

if errorlevel 1 (
    echo.
    echo ERREUR : impossible d'arreter l'ancien serveur PDF.
    echo.
    pause
    exit /b 1
)

echo Ancien serveur PDF SCTD arrete.
timeout /t 1 /nobreak >nul


:start_pdf_server

if not exist "%CD%\pdf-server\server.js" (
    echo.
    echo ATTENTION : pdf-server\server.js introuvable.
    echo Le serveur PDF ne sera pas lance.
    echo.
    goto ensure_api_server
)

where node >nul 2>&1

if errorlevel 1 (
    echo.
    echo ATTENTION : Node.js est introuvable.
    echo Le serveur PDF ne sera pas lance.
    echo.
    goto ensure_api_server
)

echo Demarrage du serveur PDF V2 sur le port 4174...

start "SCTD PDF V2" cmd /k "cd /d ""%CD%\pdf-server"" && node server.js"

goto wait_pdf_server_health


:reuse_pdf_server

echo Serveur PDF V2 deja actif sur le port 4174.
echo.

goto ensure_api_server


:wait_pdf_server_health

echo Attente du serveur PDF V2...
set "PDF_READY=0"
set "PDF_HEALTH_TMP=%TEMP%\sctd_pdf_health_%RANDOM%_%RANDOM%.json"

for /L %%A in (1,1,30) do (
    curl -fsS "http://127.0.0.1:4174/api/pdf/health" -o "%PDF_HEALTH_TMP%" >nul 2>&1
    if not errorlevel 1 (
        findstr /C:"\"status\":\"ok\"" "%PDF_HEALTH_TMP%" >nul 2>&1
        if not errorlevel 1 (
            findstr /C:"\"engine\":\"chromium-v2\"" "%PDF_HEALTH_TMP%" >nul 2>&1
        )
    )
    if not errorlevel 1 (
        set "PDF_READY=1"
        goto pdf_server_ready
    )
    timeout /t 1 /nobreak >nul
)

if exist "%PDF_HEALTH_TMP%" del /q "%PDF_HEALTH_TMP%" >nul 2>&1

echo.
echo ============================================================
echo ERREUR : LE SERVEUR PDF N'A PAS DEMARRE CORRECTEMENT
echo ============================================================
echo.
echo Le service PDF V2 attendu sur http://127.0.0.1:4174/api/pdf/health
echo n'a pas repondu avec status=ok et engine=chromium-v2.
echo.
echo Verifie la fenetre "SCTD PDF V2" pour lire l'erreur exacte.
echo.
pause
exit /b 1


:pdf_server_ready

if exist "%PDF_HEALTH_TMP%" del /q "%PDF_HEALTH_TMP%" >nul 2>&1

echo Serveur PDF V2 operationnel sur le port 4174.
echo.


REM ============================================================
REM FASTAPI PORT 8000
REM ============================================================

:ensure_api_server

set "API_PID="
set "API_CMD="

for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$conn = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue ^| Select-Object -First 1; if ($conn) { $conn.OwningProcess }"`) do set "API_PID=%%I"

if not defined API_PID goto start_api_server

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8000/api/health' -TimeoutSec 3; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1

if not errorlevel 1 goto reuse_api_server

for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$p = Get-CimInstance Win32_Process -Filter 'ProcessId = %API_PID%'; if ($p) { $p.CommandLine }"`) do set "API_CMD=%%I"

echo.
echo ERREUR : le port 8000 est deja utilise.
echo PID     : %API_PID%
echo Commande: %API_CMD%
echo.
echo Le serveur SCTD ne peut pas etre demarre tant que
echo ce processus utilise le port 8000.
echo.
pause
exit /b 1


:start_api_server

if not exist "%CD%\backend\app.py" (
    echo.
    echo ERREUR : backend\app.py est introuvable.
    echo.
    echo Dossier courant :
    echo %CD%
    echo.
    pause
    exit /b 1
)

echo.
echo Demarrage de SCTD Solar Study Pro...
echo Serveur FastAPI : http://127.0.0.1:8000
echo.

start "SCTD FastAPI V40" cmd /k "cd /d ""%CD%"" && ""%PYTHON%"" -m uvicorn backend.app:app --host 127.0.0.1 --port 8000"

REM ============================================================
REM ATTENTE DU DEMARRAGE REEL DE FASTAPI
REM ============================================================

echo Attente du serveur SCTD...

set "SERVER_READY=0"

for /L %%A in (1,1,30) do (

    powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8000/' -TimeoutSec 1; exit 0 } catch { if ($_.Exception.Response) { exit 0 } else { exit 1 } }" >nul 2>&1

    if not errorlevel 1 (
        set "SERVER_READY=1"
        goto server_ready
    )

    timeout /t 1 /nobreak >nul
)

echo.
echo ============================================================
echo ERREUR : LE SERVEUR SCTD N'A PAS DEMARRE
echo ============================================================
echo.
echo Regarde la fenetre "SCTD FastAPI V40".
echo L'erreur exacte doit etre affichee dans cette fenetre.
echo.
echo Ne ferme pas cette fenetre avant d'avoir lu l'erreur.
echo.
pause
exit /b 1


:server_ready

echo.
echo Serveur SCTD operationnel sur le port 8000.
goto open_browser


:reuse_api_server

echo FastAPI SCTD est deja actif sur le port 8000.
echo.


REM ============================================================
REM OUVERTURE DU NAVIGATEUR
REM ============================================================

:open_browser

echo Ouverture de SCTD Solar Study Pro...
echo.

start "" "http://127.0.0.1:8000/?v=V40"

echo ============================================================
echo   SCTD SOLAR STUDY PRO EST LANCE
echo ============================================================
echo.
echo Adresse :
echo http://127.0.0.1:8000/?v=V40
echo.
echo Les serveurs restent ouverts dans leurs fenetres.
echo.

exit /b 0