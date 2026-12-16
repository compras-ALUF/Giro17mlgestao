@echo off
setlocal
cd /d "%~dp0"

echo.
echo ==========================================
echo   Giro de Estoque
echo ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo O Node.js nao foi encontrado neste computador.
  echo Instale o Node.js LTS em https://nodejs.org/
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Instalando os arquivos necessarios. Isso pode demorar na primeira vez...
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo Nao foi possivel instalar os arquivos necessarios.
    echo Verifique sua internet e tente novamente.
    echo.
    pause
    exit /b 1
  )
)

echo Abrindo o Giro de Estoque em http://localhost:3001
start "" "http://localhost:3001"
call npm run dev -- --port 3001

pause
