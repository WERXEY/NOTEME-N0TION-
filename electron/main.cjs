const { app, BrowserWindow, globalShortcut, ipcMain, protocol, session, shell, net } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs');
const { registerWhisperIpc } = require('./whisper-service.cjs');
const { registerVaultIpc } = require('./vault-service.cjs');

const DIST_DIR = path.join(__dirname, '..', 'dist');
const APP_ORIGIN = 'app://atelier-notes';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

// Protocole stable app:// pour conserver localStorage entre les redémarrages
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

function isLocalAiUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

function resolveDistFile(pathname) {
  let decoded = '/';
  try {
    decoded = decodeURIComponent(pathname || '/');
  } catch {
    return path.join(DIST_DIR, 'index.html');
  }
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
  const resolved = path.resolve(DIST_DIR, relative);

  // Protection contre la traversée de répertoire
  if (!resolved.startsWith(DIST_DIR + path.sep) && resolved !== DIST_DIR) {
    return path.join(DIST_DIR, 'index.html');
  }

  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    return resolved;
  }

  return path.join(DIST_DIR, 'index.html');
}

function isDisallowedClipHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::'
  ) {
    return true;
  }
  // IPv4 loopback, private RFC1918, link-local / cloud metadata, CGNAT
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  // IPv6 unique local / link-local / mapped IPv4 loopback
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:') || host.startsWith('::ffff:')) {
    return true;
  }
  return false;
}

async function readResponseTextCapped(res, maxBytes = 2_000_000) {
  if (!res.body) {
    const text = await res.text();
    return text.length > maxBytes ? text.slice(0, maxBytes) : text;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let total = 0;
  let out = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        const remaining = Math.max(0, value.byteLength - (total - maxBytes));
        if (remaining > 0) {
          out += decoder.decode(value.subarray(0, remaining), { stream: false });
        }
        await reader.cancel();
        break;
      }
      out += decoder.decode(value, { stream: true });
    }
    out += decoder.decode();
    return out;
  } finally {
    reader.releaseLock();
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'Atelier Notes',
    backgroundColor: '#191919',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Ouvrir les liens externes dans le navigateur par défaut
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !isLocalAiUrl(url)) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(APP_ORIGIN)) return;
    if (/^https?:\/\//i.test(url)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  win.loadURL(`${APP_ORIGIN}/`);
}

app.whenReady().then(() => {
  registerWhisperIpc();
  registerVaultIpc();
  ipcMain.handle('webclip:fetch-url', async (_event, payload) => {
    try {
      let currentUrl = typeof payload?.url === 'string' ? payload.url.trim() : '';
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        let res = null;
        for (let hop = 0; hop < 5; hop++) {
          const parsed = new URL(currentUrl);
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return { ok: false, error: 'Seules les URL http:// et https:// sont autorisées.' };
          }
          if (isDisallowedClipHost(parsed.hostname)) {
            return { ok: false, error: 'Les adresses locales ou privées ne sont pas autorisées pour le clip web.' };
          }
          res = await fetch(parsed.toString(), {
            signal: controller.signal,
            redirect: 'manual',
            headers: { 'User-Agent': 'AtelierNotes-WebClipper/1.0' },
          });
          if (res.status >= 300 && res.status < 400) {
            const loc = res.headers.get('location');
            if (!loc) return { ok: false, error: `Redirection invalide (HTTP ${res.status}).` };
            currentUrl = new URL(loc, parsed).toString();
            continue;
          }
          break;
        }
        if (!res) {
          return { ok: false, error: 'Trop de redirections.' };
        }
        if (!res.ok) {
          return { ok: false, error: `HTTP ${res.status}` };
        }
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (
          contentType &&
          !contentType.includes('text/html') &&
          !contentType.includes('text/plain') &&
          !contentType.includes('application/xhtml+xml')
        ) {
          return { ok: false, error: 'Format non pris en charge (attendu HTML ou texte).' };
        }
        const html = await readResponseTextCapped(res, 2_000_000);
        return { ok: true, html };
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erreur réseau' };
    }
  });
  // Servir dist/ via app://atelier-notes/
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    const filePath = resolveDistFile(url.pathname);
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const response = await net.fetch(pathToFileURL(filePath).toString());
    return new Response(response.body, {
      status: response.status,
      headers: { 'content-type': contentType },
    });
  });

  // Autoriser automatiquement l'accès direct à Ollama / LM Studio sur localhost sans configurer CORS
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (isLocalAiUrl(details.url)) {
      const headers = { ...(details.responseHeaders || {}) };
      delete headers['access-control-allow-origin'];
      delete headers['Access-Control-Allow-Origin'];
      delete headers['access-control-allow-headers'];
      delete headers['Access-Control-Allow-Headers'];
      delete headers['access-control-allow-methods'];
      delete headers['Access-Control-Allow-Methods'];

      headers['Access-Control-Allow-Origin'] = [APP_ORIGIN];
      headers['Access-Control-Allow-Headers'] = ['Content-Type, Authorization'];
      headers['Access-Control-Allow-Methods'] = ['GET, POST, OPTIONS'];
      callback({ responseHeaders: headers });
      return;
    }
    callback({ responseHeaders: details.responseHeaders });
  });

  createWindow();

  try {
    globalShortcut.register('CommandOrControl+Shift+Space', () => {
      let win = BrowserWindow.getAllWindows()[0];
      if (!win) {
        createWindow();
        win = BrowserWindow.getAllWindows()[0];
      }
      if (win) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
        win.webContents.send('quick-capture:open');
      }
    });
  } catch {
    // Raccourci global déjà utilisé par le système
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => {
  try {
    globalShortcut.unregisterAll();
  } catch {
    // ignore
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
