import type { AISettings, Page } from '../../types';
import { normalizeBaseUrl } from '../../utils/workspaceLogic';
import { resolveTaskModel } from '../model-routing';
import { chunkPagesForIndex, type IndexedNoteChunk } from './engine';

const DB_NAME = 'atelier_notes_vectors_v1';
const STORE_NAME = 'chunks';

function openVectorDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Impossible d’ouvrir IndexedDB.'));
  });
}

export async function loadIndexedChunks(): Promise<IndexedNoteChunk[]> {
  if (typeof indexedDB === 'undefined') return [];
  try {
    const db = await openVectorDb();
    return await new Promise<IndexedNoteChunk[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as IndexedNoteChunk[]) ?? []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveIndexedChunks(chunks: IndexedNoteChunk[]): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openVectorDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    for (const chunk of chunks) {
      store.put(chunk);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Erreur d’écriture IndexedDB.'));
  });
}

export async function clearIndexedChunks(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openVectorDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Appelle l'endpoint local d'embeddings (Ollama /api/embed ou OpenAI-compatible /v1/embeddings).
 */
export async function fetchLocalEmbedding(
  text: string,
  settings: AISettings,
  signal?: AbortSignal
): Promise<number[]> {
  const base = normalizeBaseUrl(settings.baseUrl);
  const model = resolveTaskModel(settings, 'embeddings');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings.apiKey.trim()) {
    headers.Authorization = `Bearer ${settings.apiKey.trim()}`;
  }

  const isOllama = settings.provider === 'ollama';
  const endpoint = isOllama ? `${base}/api/embed` : `${base}/embeddings`;
  const body = isOllama
    ? { model, input: text.slice(0, 2000) }
    : { model, input: text.slice(0, 2000) };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    throw new Error(
      `Embeddings indisponibles (HTTP ${res.status}). Installez « ${model} » (ex. ollama pull ${model}).`
    );
  }

  const json = (await res.json()) as {
    embeddings?: number[][];
    embedding?: number[];
    data?: Array<{ embedding?: number[] }>;
  };

  const vec =
    json.embeddings?.[0] ?? json.embedding ?? json.data?.[0]?.embedding ?? null;
  if (!Array.isArray(vec) || vec.length === 0) {
    throw new Error('Réponse d’embedding locale invalide.');
  }
  return vec;
}

/**
 * Indexe toutes les pages actives dans IndexedDB avec embeddings locaux.
 * Si le serveur d'embeddings n'est pas joignable, stocke l'index lexical et renvoie une alerte honnête.
 */
export async function buildLocalVectorIndex(
  pages: Page[],
  settings: AISettings,
  options?: {
    onProgress?: (pct: number, label: string) => void;
    signal?: AbortSignal;
  }
): Promise<{ chunks: IndexedNoteChunk[]; embeddingsCount: number; warning?: string }> {
  const chunks = chunkPagesForIndex(pages);
  if (chunks.length === 0) {
    await saveIndexedChunks([]);
    return { chunks: [], embeddingsCount: 0 };
  }

  let embeddingsCount = 0;
  let warning: string | undefined;
  let embeddingOffline = false;

  for (let i = 0; i < chunks.length; i++) {
    if (options?.signal?.aborted) {
      throw new DOMException('Indexation annulée', 'AbortError');
    }
    const pct = Math.round(((i + 1) / chunks.length) * 100);
    options?.onProgress?.(pct, `Indexation ${i + 1}/${chunks.length} — ${chunks[i].pageTitle}`);

    if (!embeddingOffline) {
      try {
        chunks[i].embedding = await fetchLocalEmbedding(chunks[i].text, settings, options?.signal);
        embeddingsCount++;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        embeddingOffline = true;
        warning = err instanceof Error
          ? `${err.message} — l’index lexical hybride reste disponible.`
          : 'Serveur d’embeddings local inaccessible — index lexical enregistré.';
      }
    }
  }

  await saveIndexedChunks(chunks);
  return { chunks, embeddingsCount, warning };
}
