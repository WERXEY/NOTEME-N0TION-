@echo off
chcp 65001 >nul
echo === Construction de Atelier Notes (.exe) ===
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERREUR] Node.js n'est pas installe. Installez Node.js LTS depuis https://nodejs.org
  pause
  exit /b 1
)

echo 1/3 Installation des dependances web...
call npm install
if errorlevel 1 exit /b 1

echo 2/3 Installation d'Electron et electron-builder...
call npm install --save-dev electron electron-builder
if errorlevel 1 exit /b 1

echo 3/3 Compilation de l'application et generation des fichiers .exe...
call npm run build && call npx electron-builder --win
if errorlevel 1 exit /b 1

echo.
echo === Termine ! Vos fichiers .exe se trouvent dans le dossier "release\" ===
explorer release
pause
