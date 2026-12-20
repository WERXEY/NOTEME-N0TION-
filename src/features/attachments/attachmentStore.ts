import type { AttachmentMeta } from '../../types';
import { createId } from '../../utils/workspaceLogic';

const ATTACHMENTS_DB_NAME = 'atelier_notes_attachments_v1';
const ATTACHMENTS_STORE = 'blobs';
export const MAX_ATTACHMENT_SIZE_BYTES = 25 * 1024 * 1024;

let dbPromise: Promise<IDBDatabase> | null = null;

function openAttachmentsDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(ATTACHMENTS_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ATTACHMENTS_STORE)) {
        db.createObjectStore(ATTACHMENTS_STORE);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => {
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Impossible d’ouvrir le stockage local de fichiers.'));
    };
  });
  return dbPromise;
}

function safeExtension(fileName: string, mimeType: string): string {
  const fromName = fileName.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (fromName && fromName.length >= 1 && fromName.length <= 8) return fromName;
  if (mimeType.includes('png')) return 'png';
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return 'jpg';
  if (mimeType.includes('webp')) return 'webp';
  if (mimeType.includes('gif')) return 'gif';
  if (mimeType.includes('pdf')) return 'pdf';
  return 'bin';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

export function isImageMime(mimeType: string): boolean {
  return /^image\/(png|jpeg|jpg|webp|gif|bmp)$/i.test(mimeType);
}

export async function saveAttachmentFile(file: File): Promise<AttachmentMeta> {
  if (file.size > MAX_ATTACHMENT_SIZE_BYTES) {
    throw new Error(`Fichier trop volumineux (${formatBytes(file.size)} — max 25 Mo).`);
  }
  const id = createId('att');
  const ext = safeExtension(file.name, file.type);
  const vaultFileName = `${id.replace(/[^a-zA-Z0-9_-]/g, '')}.${ext}`;
  const buffer = await file.arrayBuffer();

  // 1) Préférer le dossier attachments/ du coffre local Electron
  const vault = typeof window !== 'undefined' ? window.atelierDesktop?.vault : undefined;
  if (vault?.saveAttachment) {
    const res = await vault.saveAttachment({ fileName: vaultFileName, bytes: buffer });
    if (res.ok && res.vaultFileName) {
      return {
        id,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        storage: 'vault',
        vaultFileName: res.vaultFileName,
      };
    }
  }

  // 2) Repli IndexedDB dans le navigateur
  if (typeof indexedDB !== 'undefined') {
    const db = await openAttachmentsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(ATTACHMENTS_STORE, 'readwrite');
      tx.objectStore(ATTACHMENTS_STORE).put(new Blob([buffer], { type: file.type }), id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Erreur d’écriture du fichier local.'));
    });
    return {
      id,
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      size: file.size,
      storage: 'idb',
    };
  }

  throw new Error('Stockage local indisponible pour ce fichier.');
}

export async function loadAttachmentBlobUrl(meta: AttachmentMeta): Promise<string | null> {
  if (meta.storage === 'dataurl' && meta.dataUrl && meta.dataUrl.startsWith('data:image/')) {
    return meta.dataUrl;
  }
  if (meta.storage === 'vault' && meta.vaultFileName) {
    const vault = typeof window !== 'undefined' ? window.atelierDesktop?.vault : undefined;
    if (vault?.loadAttachment) {
      const res = await vault.loadAttachment(meta.vaultFileName);
      if (res.ok && res.bytes) {
        const blob = new Blob([res.bytes], { type: meta.mimeType || 'application/octet-stream' });
        return URL.createObjectURL(blob);
      }
    }
  }
  if (meta.storage === 'idb' && typeof indexedDB !== 'undefined') {
    try {
      const db = await openAttachmentsDb();
      const blob = await new Promise<Blob | null>((resolve, reject) => {
        const tx = db.transaction(ATTACHMENTS_STORE, 'readonly');
        const req = tx.objectStore(ATTACHMENTS_STORE).get(meta.id);
        req.onsuccess = () => resolve((req.result as Blob) ?? null);
        req.onerror = () => reject(req.error);
      });
      if (blob) return URL.createObjectURL(blob);
    } catch {
      return null;
    }
  }
  return null;
}

export async function deleteAttachmentBinary(meta: AttachmentMeta): Promise<void> {
  if (meta.storage === 'vault' && meta.vaultFileName) {
    const vault = typeof window !== 'undefined' ? window.atelierDesktop?.vault : undefined;
    await vault?.deleteAttachment?.(meta.vaultFileName);
    return;
  }
  if (meta.storage === 'idb' && typeof indexedDB !== 'undefined') {
    try {
      const db = await openAttachmentsDb();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(ATTACHMENTS_STORE, 'readwrite');
        tx.objectStore(ATTACHMENTS_STORE).delete(meta.id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch {
      // ignore
    }
  }
}
