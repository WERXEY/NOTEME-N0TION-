import type { Page } from '../../types';
import { pageToMarkdown } from '../../utils/workspaceLogic';

const WORKSPACE_DB_NAME = 'atelier_notes_workspace_v1';
const WORKSPACE_STORE = 'pages';
const WORKSPACE_KEY = 'all_pages';

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openWorkspaceDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(WORKSPACE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(WORKSPACE_STORE)) {
        db.createObjectStore(WORKSPACE_STORE);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      cachedDbPromise = null;
      reject(req.error ?? new Error('Impossible d’ouvrir IndexedDB.'));
    };
  });
  return cachedDbPromise;
}

export async function loadPagesFromIndexedDb(): Promise<Page[] | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openWorkspaceDb();
    return await new Promise<Page[] | null>((resolve, reject) => {
      const tx = db.transaction(WORKSPACE_STORE, 'readonly');
      const req = tx.objectStore(WORKSPACE_STORE).get(WORKSPACE_KEY);
      req.onsuccess = () => {
        const value = req.result as Page[] | undefined;
        resolve(Array.isArray(value) && value.length > 0 ? value : null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function savePagesToIndexedDb(pages: Page[]): Promise<boolean> {
  if (typeof indexedDB === 'undefined') return false;
  try {
    const db = await openWorkspaceDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(WORKSPACE_STORE, 'readwrite');
      tx.objectStore(WORKSPACE_STORE).put(pages, WORKSPACE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Erreur d’écriture IndexedDB.'));
    });
    return true;
  } catch {
    return false;
  }
}

export function getDesktopVaultBridge() {
  if (typeof window === 'undefined') return null;
  return window.atelierDesktop?.vault ?? null;
}

export async function loadPagesFromDesktopVault(): Promise<Page[] | null> {
  const bridge = getDesktopVaultBridge();
  if (!bridge) return null;
  try {
    const res = await bridge.loadAll();
    if (res.ok && Array.isArray(res.pages) && res.pages.length > 0) {
      return res.pages as Page[];
    }
  } catch {
    // ignore
  }
  return null;
}

export async function savePagesToDesktopVault(pages: Page[]): Promise<{ ok: boolean; error?: string }> {
  const bridge = getDesktopVaultBridge();
  if (!bridge) return { ok: false, error: 'Coffre disque disponible dans la version bureau.' };
  try {
    const res = await bridge.saveAll(pages);
    return { ok: res.ok, error: res.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Erreur coffre disque.' };
  }
}

export async function exportWorkspaceMarkdownToVault(
  pages: Page[]
): Promise<{ ok: boolean; count?: number; dir?: string; error?: string }> {
  const bridge = getDesktopVaultBridge();
  if (!bridge) return { ok: false, error: 'Export dossier disponible dans la version bureau.' };
  const files = pages
    .filter((p) => !p.isDeleted)
    .map((p) => ({
      id: p.id,
      title: p.title || 'Sans titre',
      markdown: pageToMarkdown(p),
    }));
  return bridge.exportMarkdownDir(files);
}
