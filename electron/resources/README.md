# Binaires locaux optionnels (empaquetés dans `resources/bin/`)

Pour activer la transcription vocale locale (Phase 3) dans l'application Windows `.exe`, placez ici :

- `whisper-cli.exe` (et les DLL éventuelles fournies dans l'archive officielle `whisper.cpp` pour Windows)
- `ffmpeg.exe` (optionnel : requis uniquement pour importer des fichiers `.mp3`, `.m4a`, `.ogg`, `.flac` ou `.webm` ; l'enregistrement micro en direct fonctionne sans `ffmpeg`).

Les modèles Whisper (`ggml-tiny.bin`, `ggml-base.bin`, `ggml-small.bin`, `ggml-medium.bin`) sont téléchargés automatiquement au premier usage dans `%APPDATA%\Atelier Notes\whisper\models\`.

## Phase 4 — Import documentaire & OCR local

- **Aucune dépendance native Windows requise** : `pdfjs-dist` (worker embarqué dans `dist/`), `mammoth` (DOCX), `jszip` (PPTX), CSV et `tesseract.js` (Web Worker / WebAssembly) fonctionnent directement dans l'exécutable Electron `.exe` et dans le navigateur.
- Les données de langue Tesseract (`.traineddata.gz`, ex. `fra`, `eng`) sont mises en cache localement (IndexedDB) après leur premier chargement.

