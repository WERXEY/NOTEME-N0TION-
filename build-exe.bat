@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === Construction de Atelier Notes (.exe) ===
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERREUR] Node.js n'est pas installe. Installez Node.js LTS depuis https://nodejs.org
  pause
  exit /b 1
)

echo 1/3 Installation des dependances web...
call npm install --no-audit --no-fund
if errorlevel 1 goto :error

echo 2/3 Installation d'Electron et electron-builder...
call npm install --no-audit --no-fund --save-dev electron electron-builder
if errorlevel 1 goto :error

echo 3/3 Compilation de l'application et generation des fichiers .exe...
call npm run build && call npx electron-builder --win --publish never
if errorlevel 1 goto :error

echo.
echo === Termine ! Vos fichiers .exe se trouvent dans le dossier "release\" ===
explorer release
pause
exit /b 0

:error
echo.
echo [ERREUR] La construction a echoue. Lisez le message ci-dessus.
pause
exit /b 1
