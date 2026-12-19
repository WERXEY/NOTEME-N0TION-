# Transformer Atelier Notes en logiciel Windows (`.exe`)

Le projet est déjà prêt pour être empaqueté avec **Electron** (`electron/main.cjs`, `electron/preload.cjs`, `electron-builder.yml`).

Dans la version `.exe`, les requêtes vers **GPT OSS 20B** sur `http://localhost:11434` (Ollama) ou `http://localhost:1234` (LM Studio) fonctionnent **directement sans avoir besoin de configurer CORS**.

## Option 1 — En un clic sur Windows
1. Téléchargez / exportez le projet sur votre ordinateur Windows.
2. Installez **Node.js LTS** si ce n'est pas déjà fait (`https://nodejs.org`).
3. Double-cliquez sur **`build-exe.bat`**.
4. Une fois terminé, le dossier `release/` s'ouvre avec :
   - `Atelier Notes Setup 1.0.0.exe` (installateur Windows classique)
   - `AtelierNotes-Portable-1.0.0.exe` (exécutable portable sans installation)

## Option 2 — En ligne de commande (Windows)
```powershell
npm install
npm install --save-dev electron electron-builder
npm run build:exe
```

## Option 3 — Sans rien installer (GitHub Actions)
Poussez le projet sur GitHub, ouvrez l'onglet **Actions**, sélectionnez **Build Windows EXE**, puis cliquez sur **Run workflow**. Le fichier `.exe` sera disponible en téléchargement dans les artefacts du workflow.
