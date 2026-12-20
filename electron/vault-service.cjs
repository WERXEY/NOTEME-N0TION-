const { app, dialog, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const CONFIG_FILENAME = 'vault-config.json';
const WORKSPACE_FILENAME = 'workspace.json';
const MARKDOWN_DIRNAME = 'markdown';
const BACKUPS_DIRNAME = 'backups';
const ATTACHMENTS_DIRNAME = 'attachments';
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const SAFE_BACKUP_NAME = /^atelier-backup-\d{4}-\d{2}-\d{2}(?:-[a-zA-Z0-9_-]{1,20})?\.zip$/;
const SAFE_ATTACHMENT_NAME = /^[a-zA-Z0-9_-]{4,80}\.[a-zA-Z0-9]{1,10}$/;

function resolveConfinedSubdir(validVault, subDirName) {
  const dir = path.resolve(validVault, subDirName);
  if (!dir.startsWith(validVault + path.sep)) return null;
  return dir;
}

function getConfigPath() {
  return path.join(app.getPath('userData'), CONFIG_FILENAME);
}

function readConfig() {
  try {
    const raw = fs.readFileSync(getConfigPath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.vaultPath === 'string' && parsed.vaultPath.trim()) {
      return { vaultPath: parsed.vaultPath.trim() };
    }
  } catch {
    // Aucun coffre configuré
  }
  return { vaultPath: null };
}

function writeConfig(config) {
  const dir = app.getPath('userData');
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${getConfigPath()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify({ vaultPath: config.vaultPath || null }, null, 2), 'utf8');
  fs.renameSync(tmpPath, getConfigPath());
}

function ensureValidVaultPath(vaultPath) {
  if (!vaultPath || typeof vaultPath !== 'string') return null;
  const resolved = path.resolve(vaultPath);
  try {
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) return null;
    return resolved;
  } catch {
    return null;
  }
}

function atomicWriteFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  if (typeof content === 'string') {
    fs.writeFileSync(tmpPath, content, 'utf8');
  } else {
    fs.writeFileSync(tmpPath, content);
  }
  fs.renameSync(tmpPath, filePath);
}

function slugifyFileName(title, fallbackId) {
  const base = String(title || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const safeId = String(fallbackId || 'page').replace(/[^a-zA-Z0-9_-]/g, '').slice(-10);
  return `${base || 'page'}-${safeId || 'note'}.md`;
}

function getWorkspaceMtimeMs(wsPath) {
  try {
    if (!fs.existsSync(wsPath)) return null;
    return Math.round(fs.statSync(wsPath).mtimeMs);
  } catch {
    return null;
  }
}

function registerVaultIpc() {
  ipcMain.handle('vault:get-info', async () => {
    const cfg = readConfig();
    const valid = ensureValidVaultPath(cfg.vaultPath);
    if (!valid) {
      return { ok: true, vaultPath: null, exists: false, lastSavedAt: null, mtimeMs: null, encrypted: false };
    }
    const wsPath = path.join(valid, WORKSPACE_FILENAME);
    const exists = fs.existsSync(wsPath);
    let lastSavedAt = null;
    let mtimeMs = null;
    let encrypted = false;
    if (exists) {
      try {
        const stat = fs.statSync(wsPath);
        lastSavedAt = stat.mtime.toISOString();
        mtimeMs = Math.round(stat.mtimeMs);
        const head = fs.readFileSync(wsPath, 'utf8').slice(0, 200);
        encrypted = head.includes('"atelier_encrypted_v1"');
      } catch {
        lastSavedAt = null;
      }
    }
    return { ok: true, vaultPath: valid, exists, lastSavedAt, mtimeMs, encrypted };
  });

  ipcMain.handle('vault:choose-folder', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Choisir le dossier du coffre Atelier Notes',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }
    const chosen = path.resolve(result.filePaths[0]);
    fs.mkdirSync(chosen, { recursive: true });
    writeConfig({ vaultPath: chosen });
    return { ok: true, vaultPath: chosen };
  });

  ipcMain.handle('vault:clear-folder', async () => {
    writeConfig({ vaultPath: null });
    return { ok: true };
  });

  ipcMain.handle('vault:save-all', async (_event, payload) => {
    try {
      const cfg = readConfig();
      const valid = ensureValidVaultPath(cfg.vaultPath);
      if (!valid) {
        return { ok: false, error: 'Aucun dossier de coffre configuré.' };
      }
      const wsPath = path.join(valid, WORKSPACE_FILENAME);
      const expectedMtimeMs =
        typeof payload?.expectedMtimeMs === 'number' ? payload.expectedMtimeMs : null;
      const force = Boolean(payload?.force);
      const currentMtimeMs = getWorkspaceMtimeMs(wsPath);

      // Détection de conflit optimiste : le fichier a été modifié par un outil externe (Syncthing, OneDrive...)
      if (!force && expectedMtimeMs !== null && currentMtimeMs !== null && Math.abs(currentMtimeMs - expectedMtimeMs) > 1500) {
        return { ok: false, conflict: true, externalMtimeMs: currentMtimeMs };
      }

      let json;
      if (payload?.encryptedEnvelope && payload.encryptedEnvelope.format === 'atelier_encrypted_v1') {
        json = JSON.stringify(payload.encryptedEnvelope, null, 2);
      } else {
        const pages = Array.isArray(payload?.pages) ? payload.pages : null;
        if (!pages) {
          return { ok: false, error: 'Données de pages invalides.' };
        }
        json = JSON.stringify(
          {
            version: 1,
            updatedAt: new Date().toISOString(),
            pages,
          },
          null,
          2
        );
      }
      atomicWriteFile(wsPath, json);
      const newMtimeMs = getWorkspaceMtimeMs(wsPath);
      return {
        ok: true,
        vaultPath: valid,
        savedAt: new Date().toISOString(),
        mtimeMs: newMtimeMs,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur d’écriture du coffre.' };
    }
  });

  ipcMain.handle('vault:load-all', async () => {
    try {
      const cfg = readConfig();
      const valid = ensureValidVaultPath(cfg.vaultPath);
      if (!valid) return { ok: true, vaultPath: null, pages: null, mtimeMs: null };
      const wsPath = path.join(valid, WORKSPACE_FILENAME);
      if (!fs.existsSync(wsPath)) return { ok: true, vaultPath: valid, pages: null, mtimeMs: null };
      const mtimeMs = getWorkspaceMtimeMs(wsPath);
      const raw = fs.readFileSync(wsPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && parsed.format === 'atelier_encrypted_v1') {
        return { ok: true, vaultPath: valid, pages: null, encryptedEnvelope: parsed, mtimeMs };
      }
      const pages = Array.isArray(parsed?.pages) ? parsed.pages : Array.isArray(parsed) ? parsed : null;
      return { ok: true, vaultPath: valid, pages, mtimeMs };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur de lecture du coffre.' };
    }
  });

  ipcMain.handle('vault:export-markdown-dir', async (_event, payload) => {
    try {
      const cfg = readConfig();
      const valid = ensureValidVaultPath(cfg.vaultPath);
      if (!valid) {
        return { ok: false, error: 'Aucun dossier de coffre configuré.' };
      }
      const items = Array.isArray(payload?.files) ? payload.files : [];
      const mdDir = resolveConfinedSubdir(valid, MARKDOWN_DIRNAME);
      if (!mdDir) return { ok: false, error: 'Chemin de coffre invalide.' };
      fs.mkdirSync(mdDir, { recursive: true });
      let count = 0;
      for (const item of items) {
        if (!item || typeof item.id !== 'string' || typeof item.markdown !== 'string') continue;
        const filename = slugifyFileName(item.title, item.id);
        const target = path.resolve(mdDir, filename);
        if (!target.startsWith(mdDir + path.sep)) continue;
        atomicWriteFile(target, item.markdown);
        count++;
      }
      return { ok: true, count, dir: mdDir };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur export Markdown.' };
    }
  });

  // --- Sauvegardes automatiques tournantes (.zip) ---
  ipcMain.handle('vault:save-backup', async (_event, payload) => {
    try {
      const cfg = readConfig();
      const valid = ensureValidVaultPath(cfg.vaultPath);
      if (!valid) return { ok: false, error: 'Aucun dossier de coffre configuré.' };
      const backupsDir = resolveConfinedSubdir(valid, BACKUPS_DIRNAME);
      if (!backupsDir) return { ok: false, error: 'Chemin de sauvegarde invalide.' };
      const fileName = String(payload?.fileName || '');
      if (!SAFE_BACKUP_NAME.test(fileName)) {
        return { ok: false, error: 'Nom de sauvegarde invalide.' };
      }
      const rawBytes = payload?.bytes;
      if (!rawBytes || !(rawBytes instanceof ArrayBuffer || ArrayBuffer.isView(rawBytes))) {
        return { ok: false, error: 'Archive de sauvegarde invalide.' };
      }
      const buf = rawBytes instanceof ArrayBuffer
        ? Buffer.from(rawBytes)
        : Buffer.from(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
      fs.mkdirSync(backupsDir, { recursive: true });
      const target = path.resolve(backupsDir, fileName);
      if (!target.startsWith(backupsDir + path.sep)) {
        return { ok: false, error: 'Chemin cible hors du coffre.' };
      }
      atomicWriteFile(target, buf);

      // Rotation : garder les N plus récentes
      const maxKeep = Math.max(3, Math.min(90, Number(payload?.maxKeep) || 14));
      const all = fs
        .readdirSync(backupsDir)
        .filter((f) => SAFE_BACKUP_NAME.test(f))
        .sort((a, b) => b.localeCompare(a));
      for (const obsolete of all.slice(maxKeep)) {
        const obsPath = path.resolve(backupsDir, obsolete);
        if (obsPath.startsWith(backupsDir + path.sep)) {
          try {
            fs.unlinkSync(obsPath);
          } catch {
            // ignore
          }
        }
      }
      return { ok: true, fileName, dir: backupsDir, kept: Math.min(all.length, maxKeep) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur sauvegarde ZIP.' };
    }
  });

  ipcMain.handle('vault:list-backups', async () => {
    try {
      const cfg = readConfig();
      const valid = ensureValidVaultPath(cfg.vaultPath);
      if (!valid) return { ok: true, backups: [] };
      const backupsDir = resolveConfinedSubdir(valid, BACKUPS_DIRNAME);
      if (!backupsDir || !fs.existsSync(backupsDir)) return { ok: true, backups: [] };
      const backups = fs
        .readdirSync(backupsDir)
        .filter((f) => SAFE_BACKUP_NAME.test(f))
        .sort((a, b) => b.localeCompare(a))
        .map((fileName) => {
          const stat = fs.statSync(path.resolve(backupsDir, fileName));
          return { fileName, createdAt: stat.mtime.toISOString(), sizeBytes: stat.size };
        });
      return { ok: true, backups };
    } catch (err) {
      return { ok: false, backups: [], error: err instanceof Error ? err.message : 'Erreur lecture sauvegardes.' };
    }
  });

  ipcMain.handle('vault:load-backup', async (_event, payload) => {
    try {
      const cfg = readConfig();
      const valid = ensureValidVaultPath(cfg.vaultPath);
      if (!valid) return { ok: false, error: 'Aucun dossier de coffre configuré.' };
      const backupsDir = resolveConfinedSubdir(valid, BACKUPS_DIRNAME);
      if (!backupsDir) return { ok: false, error: 'Chemin invalide.' };
      const fileName = String(payload?.fileName || '');
      if (!SAFE_BACKUP_NAME.test(fileName)) return { ok: false, error: 'Nom invalide.' };
      const target = path.resolve(backupsDir, fileName);
      if (!target.startsWith(backupsDir + path.sep) || !fs.existsSync(target)) {
        return { ok: false, error: 'Sauvegarde introuvable.' };
      }
      const data = fs.readFileSync(target);
      return { ok: true, bytes: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur ouverture sauvegarde.' };
    }
  });

  // --- Pièces jointes & images locales (attachments/) ---
  ipcMain.handle('vault:save-attachment', async (_event, payload) => {
    try {
      const cfg = readConfig();
      const valid = ensureValidVaultPath(cfg.vaultPath);
      if (!valid) return { ok: false, error: 'Aucun dossier de coffre configuré.' };
      const attachDir = resolveConfinedSubdir(valid, ATTACHMENTS_DIRNAME);
      if (!attachDir) return { ok: false, error: 'Chemin invalide.' };
      const fileName = String(payload?.fileName || '');
      if (!SAFE_ATTACHMENT_NAME.test(fileName)) {
        return { ok: false, error: 'Nom de pièce jointe invalide.' };
      }
      const rawBytes = payload?.bytes;
      if (!rawBytes || !(rawBytes instanceof ArrayBuffer || ArrayBuffer.isView(rawBytes))) {
        return { ok: false, error: 'Contenu invalide.' };
      }
      const buf = rawBytes instanceof ArrayBuffer
        ? Buffer.from(rawBytes)
        : Buffer.from(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
      if (buf.byteLength > MAX_ATTACHMENT_BYTES) {
        return { ok: false, error: 'Fichier trop volumineux (max 25 Mo).' };
      }
      fs.mkdirSync(attachDir, { recursive: true });
      const target = path.resolve(attachDir, fileName);
      if (!target.startsWith(attachDir + path.sep)) return { ok: false, error: 'Chemin hors coffre.' };
      atomicWriteFile(target, buf);
      return { ok: true, vaultFileName: fileName };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur enregistrement fichier.' };
    }
  });

  ipcMain.handle('vault:load-attachment', async (_event, payload) => {
    try {
      const cfg = readConfig();
      const valid = ensureValidVaultPath(cfg.vaultPath);
      if (!valid) return { ok: false, error: 'Aucun dossier de coffre configuré.' };
      const attachDir = resolveConfinedSubdir(valid, ATTACHMENTS_DIRNAME);
      if (!attachDir) return { ok: false, error: 'Chemin invalide.' };
      const fileName = String(payload?.fileName || '');
      if (!SAFE_ATTACHMENT_NAME.test(fileName)) return { ok: false, error: 'Nom invalide.' };
      const target = path.resolve(attachDir, fileName);
      if (!target.startsWith(attachDir + path.sep) || !fs.existsSync(target)) {
        return { ok: false, error: 'Fichier introuvable.' };
      }
      const data = fs.readFileSync(target);
      return { ok: true, bytes: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur lecture fichier.' };
    }
  });

  ipcMain.handle('vault:delete-attachment', async (_event, payload) => {
    try {
      const cfg = readConfig();
      const valid = ensureValidVaultPath(cfg.vaultPath);
      if (!valid) return { ok: false };
      const attachDir = resolveConfinedSubdir(valid, ATTACHMENTS_DIRNAME);
      if (!attachDir) return { ok: false };
      const fileName = String(payload?.fileName || '');
      if (!SAFE_ATTACHMENT_NAME.test(fileName)) return { ok: false };
      const target = path.resolve(attachDir, fileName);
      if (target.startsWith(attachDir + path.sep) && fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });
}

module.exports = { registerVaultIpc };
