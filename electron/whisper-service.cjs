const { app, dialog, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const https = require('https');
const { spawn } = require('child_process');

const ALLOWED_MODELS = {
  tiny: {
    id: 'tiny',
    filename: 'ggml-tiny.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin',
    expectedBytes: 77_704_715,
  },
  base: {
    id: 'base',
    filename: 'ggml-base.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin',
    expectedBytes: 147_964_211,
  },
  small: {
    id: 'small',
    filename: 'ggml-small.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin',
    expectedBytes: 487_614_201,
  },
  medium: {
    id: 'medium',
    filename: 'ggml-medium.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium.bin',
    expectedBytes: 1_533_774_781,
  },
};

const ALLOWED_AUDIO_EXTS = new Set(['.wav', '.mp3', '.m4a', '.ogg', '.flac', '.webm', '.aac']);
const ALLOWED_LANGUAGES = new Set([
  'auto',
  'fr',
  'en',
  'es',
  'de',
  'it',
  'pt',
  'nl',
  'ja',
  'zh',
]);

let activeDownloadReq = null;
let activeDownloadModel = null;
let activeChildProc = null;

function getWhisperDirs() {
  const userBase = path.join(app.getPath('userData'), 'whisper');
  const modelsDir = path.join(userBase, 'models');
  const userBinDir = path.join(userBase, 'bin');
  const bundledBinDir = process.resourcesPath
    ? path.join(process.resourcesPath, 'bin')
    : path.join(__dirname, 'resources');
  return { userBase, modelsDir, userBinDir, bundledBinDir };
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function findInPath(exeNames) {
  const pathEnv = process.env.PATH || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of exeNames) {
      const candidate = path.join(dir, name);
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    }
  }
  return null;
}

function findBinary(candidates) {
  const { bundledBinDir, userBinDir } = getWhisperDirs();
  for (const name of candidates) {
    const bundled = path.join(bundledBinDir, name);
    if (fs.existsSync(bundled) && fs.statSync(bundled).isFile()) return bundled;
    const userLocal = path.join(userBinDir, name);
    if (fs.existsSync(userLocal) && fs.statSync(userLocal).isFile()) return userLocal;
  }
  return findInPath(candidates);
}

function findWhisperBinary() {
  const isWin = process.platform === 'win32';
  const names = isWin
    ? ['whisper-cli.exe', 'whisper-cpp.exe', 'main.exe', 'whisper.exe']
    : ['whisper-cli', 'whisper-cpp', 'whisper'];
  return findBinary(names);
}

function findFfmpegBinary() {
  const isWin = process.platform === 'win32';
  return findBinary(isWin ? ['ffmpeg.exe'] : ['ffmpeg']);
}

function getDownloadedModels() {
  const { modelsDir } = getWhisperDirs();
  const downloaded = [];
  for (const [id, meta] of Object.entries(ALLOWED_MODELS)) {
    const fullPath = path.join(modelsDir, meta.filename);
    if (fs.existsSync(fullPath)) {
      try {
        const stat = fs.statSync(fullPath);
        if (stat.size > 1_000_000) downloaded.push(id);
      } catch {
        // ignore stat errors
      }
    }
  }
  return downloaded;
}

function parseProgressPercent(text) {
  const match = String(text).match(/(?:progress\s*=\s*|\[\s*)(\d{1,3})\s*%/i);
  if (!match) return null;
  const val = Number(match[1]);
  if (!Number.isFinite(val)) return null;
  return Math.max(0, Math.min(100, val));
}

function getStatus() {
  const { modelsDir, userBinDir } = getWhisperDirs();
  const binaryPath = findWhisperBinary();
  const ffmpegPath = findFfmpegBinary();
  return {
    available: Boolean(binaryPath),
    binaryPath: binaryPath || null,
    ffmpegAvailable: Boolean(ffmpegPath),
    modelsDir,
    userBinDir,
    downloadedModels: getDownloadedModels(),
    downloadingModel: activeDownloadModel,
    busy: Boolean(activeChildProc),
  };
}

function downloadWithRedirects(url, destPartPath, modelId, totalHint, sendProgress, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 6) {
      reject(new Error('Trop de redirections lors du téléchargement du modèle.'));
      return;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(url);
    } catch {
      reject(new Error('URL de téléchargement invalide.'));
      return;
    }
    if (parsedUrl.protocol !== 'https:') {
      reject(new Error('Seul HTTPS est autorisé pour le téléchargement des modèles Whisper.'));
      return;
    }

    const req = https.get(parsedUrl.toString(), { headers: { 'User-Agent': 'AtelierNotes-Desktop/1.0' } }, (res) => {
      if (
        res.statusCode >= 300 &&
        res.statusCode < 400 &&
        res.headers.location
      ) {
        res.resume();
        const nextUrl = new URL(res.headers.location, url).toString();
        downloadWithRedirects(
          nextUrl,
          destPartPath,
          modelId,
          totalHint,
          sendProgress,
          redirects + 1
        )
          .then(resolve)
          .catch(reject);
        return;
      }

      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`Erreur HTTP ${res.statusCode} lors du téléchargement du modèle.`));
        return;
      }

      const contentLen = Number(res.headers['content-length'] || 0);
      const totalBytes = contentLen > 0 ? contentLen : totalHint;
      let receivedBytes = 0;
      let lastEmit = 0;
      const out = fs.createWriteStream(destPartPath);

      res.on('data', (chunk) => {
        receivedBytes += chunk.length;
        const now = Date.now();
        if (now - lastEmit > 120 || receivedBytes === totalBytes) {
          lastEmit = now;
          const percent = totalBytes > 0 ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100)) : 0;
          sendProgress({ modelId, receivedBytes, totalBytes, percent, done: false });
        }
      });

      res.pipe(out);

      out.on('finish', () => {
        out.close(() => {
          resolve({ receivedBytes, totalBytes });
        });
      });

      out.on('error', (err) => {
        fs.unlink(destPartPath, () => {});
        reject(err);
      });
      res.on('error', (err) => {
        out.destroy();
        fs.unlink(destPartPath, () => {});
        reject(err);
      });
    });

    activeDownloadReq = req;
    req.on('error', (err) => {
      fs.unlink(destPartPath, () => {});
      reject(err);
    });
  });
}

function runProcess(exe, args, onOutput) {
  return new Promise((resolve, reject) => {
    const proc = spawn(exe, args, { windowsHide: true });
    activeChildProc = proc;
    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      stdout += text;
      onOutput?.(text);
    });

    proc.stderr.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      stderr = (stderr + text).slice(-65_536);
      onOutput?.(text);
    });

    proc.on('error', (err) => {
      activeChildProc = null;
      reject(err);
    });

    proc.on('close', (code) => {
      activeChildProc = null;
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        reject(new Error(`Le processus s'est terminé avec le code ${code}. ${stderr.slice(-300)}`.trim()));
      }
    });
  });
}

async function ensureWav16k(inputPath, tempFiles) {
  const ext = path.extname(inputPath).toLowerCase();
  if (ext === '.wav') return inputPath;

  const ffmpegBin = findFfmpegBinary();
  if (!ffmpegBin) {
    throw new Error(
      `Le format ${ext || 'audio'} nécessite ffmpeg en local pour être converti en WAV 16 kHz. Placez ffmpeg.exe dans le dossier bin ou importez un fichier .wav.`
    );
  }

  const outWav = path.join(os.tmpdir(), `atelier-conv-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`);
  tempFiles.push(outWav);
  await runProcess(ffmpegBin, [
    '-y',
    '-i',
    inputPath,
    '-ar',
    '16000',
    '-ac',
    '1',
    '-c:a',
    'pcm_s16le',
    outWav,
  ]);
  return outWav;
}

function cleanWhisperStdout(raw) {
  return String(raw || '')
    .replace(/\[\d{2}:\d{2}:\d{2}\.\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}\.\d{3}\]\s*/g, '')
    .replace(/\[BLANK_AUDIO\]/gi, '')
    .replace(/\(musique\)/gi, '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join(' ')
    .trim();
}

async function runWhisperTranscription({ audioPath, modelId, language, sendProgress }) {
  const meta = ALLOWED_MODELS[modelId];
  if (!meta) {
    throw new Error(`Modèle Whisper inconnu : ${String(modelId)}`);
  }

  const binaryPath = findWhisperBinary();
  if (!binaryPath) {
    throw new Error(
      'Binaire whisper.cpp introuvable. Placez whisper-cli.exe dans le dossier bin de Atelier Notes (voir BUILD_EXE.md).'
    );
  }

  const { modelsDir } = getWhisperDirs();
  const modelPath = path.join(modelsDir, meta.filename);
  if (!fs.existsSync(modelPath)) {
    throw new Error(
      `Le modèle « ${modelId} » n'est pas encore téléchargé. Cliquez sur « Télécharger » pour l'installer en local.`
    );
  }

  const safeLang = ALLOWED_LANGUAGES.has(language) ? language : 'auto';
  const tempFiles = [];
  const start = Date.now();

  try {
    const wavPath = await ensureWav16k(audioPath, tempFiles);
    const args = ['-m', modelPath, '-f', wavPath, '-l', safeLang, '-nt', '-pp'];

    let lastPercent = -1;
    const { stdout } = await runProcess(binaryPath, args, (chunk) => {
      const pct = parseProgressPercent(chunk);
      if (pct !== null && pct !== lastPercent) {
        lastPercent = pct;
        sendProgress?.({ percent: pct, status: 'transcribing' });
      }
    });

    sendProgress?.({ percent: 100, status: 'done' });
    return {
      text: cleanWhisperStdout(stdout),
      durationMs: Date.now() - start,
    };
  } finally {
    for (const file of tempFiles) {
      fs.unlink(file, () => {});
    }
  }
}

function registerWhisperIpc() {
  ipcMain.handle('whisper:get-status', async () => getStatus());

  ipcMain.handle('whisper:download-model', async (event, payload) => {
    const modelId = payload?.modelId;
    const meta = ALLOWED_MODELS[modelId];
    if (!meta) {
      throw new Error(`Modèle Whisper invalide : ${String(modelId)}`);
    }
    if (activeDownloadModel) {
      throw new Error(`Un téléchargement est déjà en cours (${activeDownloadModel}).`);
    }

    const { modelsDir } = getWhisperDirs();
    ensureDir(modelsDir);
    const finalPath = path.join(modelsDir, meta.filename);
    const partPath = `${finalPath}.part`;

    activeDownloadModel = modelId;
    const sendProgress = (data) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('whisper:download-progress', data);
      }
    };

    try {
      const dl = await downloadWithRedirects(meta.url, partPath, modelId, meta.expectedBytes, sendProgress);
      fs.renameSync(partPath, finalPath);
      const finalBytes = dl?.receivedBytes || meta.expectedBytes;
      sendProgress({
        modelId,
        receivedBytes: finalBytes,
        totalBytes: dl?.totalBytes || finalBytes,
        percent: 100,
        done: true,
      });
      return { ok: true, modelId, path: finalPath };
    } catch (err) {
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {
        // ignore cleanup error
      }
      throw err;
    } finally {
      activeDownloadReq = null;
      activeDownloadModel = null;
    }
  });

  ipcMain.handle('whisper:cancel-download', async () => {
    if (activeDownloadReq) {
      activeDownloadReq.destroy();
      activeDownloadReq = null;
    }
    activeDownloadModel = null;
    return { ok: true };
  });

  ipcMain.handle('whisper:delete-model', async (_event, payload) => {
    const modelId = payload?.modelId;
    const meta = ALLOWED_MODELS[modelId];
    if (!meta) throw new Error(`Modèle invalide : ${String(modelId)}`);
    if (activeDownloadModel === modelId) {
      throw new Error('Impossible de supprimer ce modèle pendant son téléchargement.');
    }
    const { modelsDir } = getWhisperDirs();
    const fullPath = path.join(modelsDir, meta.filename);
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    return { ok: true };
  });

  ipcMain.handle('whisper:pick-audio-file', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Choisir un fichier audio à transcrire',
      properties: ['openFile'],
      filters: [
        { name: 'Fichiers audio', extensions: ['wav', 'mp3', 'm4a', 'ogg', 'flac', 'webm', 'aac'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const filePath = result.filePaths[0];
    const stat = fs.statSync(filePath);
    return {
      filePath,
      fileName: path.basename(filePath),
      size: stat.size,
    };
  });

  ipcMain.handle('whisper:transcribe-buffer', async (event, payload) => {
    const { bytes, fileName, modelId, language } = payload || {};
    if (!bytes) throw new Error('Données audio manquantes.');

    const extRaw = path.extname(String(fileName || 'audio.wav')).toLowerCase();
    const ext = ALLOWED_AUDIO_EXTS.has(extRaw) ? extRaw : '.wav';
    const tmpPath = path.join(
      os.tmpdir(),
      `atelier-audio-${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`
    );

    const sendProgress = (data) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('whisper:transcribe-progress', data);
      }
    };

    try {
      const buffer = Buffer.from(bytes);
      fs.writeFileSync(tmpPath, buffer);
      return await runWhisperTranscription({
        audioPath: tmpPath,
        modelId,
        language,
        sendProgress,
      });
    } finally {
      fs.unlink(tmpPath, () => {});
    }
  });

  ipcMain.handle('whisper:transcribe-path', async (event, payload) => {
    const { filePath, modelId, language } = payload || {};
    if (typeof filePath !== 'string' || !filePath.trim()) {
      throw new Error('Chemin de fichier audio invalide.');
    }
    const ext = path.extname(filePath).toLowerCase();
    if (!ALLOWED_AUDIO_EXTS.has(ext)) {
      throw new Error(`Format audio non pris en charge : ${ext}`);
    }
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      throw new Error('Fichier audio introuvable.');
    }

    const sendProgress = (data) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send('whisper:transcribe-progress', data);
      }
    };

    return await runWhisperTranscription({
      audioPath: filePath,
      modelId,
      language,
      sendProgress,
    });
  });

  ipcMain.handle('whisper:cancel-transcription', async () => {
    if (activeChildProc) {
      activeChildProc.kill('SIGTERM');
      activeChildProc = null;
    }
    return { ok: true };
  });
}

module.exports = {
  registerWhisperIpc,
  getStatus,
};
