import type { Page } from '../../types';
import {
  createPageSnapshot,
  MAX_SNAPSHOTS_PER_PAGE,
  trimSnapshots,
  type PageSnapshot,
} from './versionLogic';

const DB_NAME = 'atelier_notes_versions_v1';
const STORE_NAME = 'snapshots';

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openVersionsDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('by_page', 'pageId', { unique: false });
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
      reject(req.error ?? new Error('Impossible d’ouvrir la base d’historique.'));
    };
  });
  return cachedDbPromise;
}

export async function listSnapshotsForPage(pageId: string): Promise<PageSnapshot[]> {
  if (typeof indexedDB === 'undefined') return [];
  try {
    const db = await openVersionsDb();
    return await new Promise<PageSnapshot[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const idx = tx.objectStore(STORE_NAME).index('by_page');
      const req = idx.getAll(pageId);
      req.onsuccess = () => {
        const list = (req.result as PageSnapshot[]) ?? [];
        resolve(list.sort((a, b) => b.createdAt - a.createdAt));
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function savePageSnapshot(
  page: Page,
  reason: PageSnapshot['reason'],
  label?: string
): Promise<PageSnapshot | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const snap = createPageSnapshot(page, reason, label);
    const existing = await listSnapshotsForPage(page.id);
    const kept = trimSnapshots([snap, ...existing], MAX_SNAPSHOTS_PER_PAGE);
    const keptIds = new Set(kept.map((s) => s.id));
    const toDelete = existing.filter((s) => !keptIds.has(s.id)).map((s) => s.id);

    const db = await openVersionsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(snap);
      for (const id of toDelete) {
        store.delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return snap;
  } catch {
    return null;
  }
}

export async function deleteSnapshot(snapshotId: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openVersionsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(snapshotId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}
