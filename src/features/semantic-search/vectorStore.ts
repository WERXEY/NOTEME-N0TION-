import type { AISettings, Page } from '../../types';
import { normalizeBaseUrl } from '../../utils/workspaceLogic';
import { resolveTaskModel } from '../model-routing';
import { chunkPagesForIndex, type IndexedNoteChunk } from './engine';

const DB_NAME = 'atelier_notes_vectors_v1';
const STORE_NAME = 'chunks';

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openVectorDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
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

export function buildEmbeddingsEndpoint(settings: AISettings): string {
  const base = normalizeBaseUrl(settings.baseUrl);
  if (settings.provider === 'ollama') {
    if (base.endsWith('/api/embed')) return base;
    if (base.endsWith('/v1')) return `${base.slice(0, -3)}/api/embed`;
    return `${base}/api/embed`;
  }
  if (base.endsWith('/embeddings')) return base;
  if (base.endsWith('/v1')) return `${base}/embeddings`;
  return `${base}/v1/embeddings`;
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
  const model = resolveTaskModel(settings, 'embeddings');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings.apiKey.trim()) {
    headers.Authorization = `Bearer ${settings.apiKey.trim()}`;
  }

  const endpoint = buildEmbeddingsEndpoint(settings);
  const body = { model, input: text.slice(0, 2000) };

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

const EMBED_BATCH_SIZE = 16;

/**
 * Appelle l'endpoint local d'embeddings par lot (Ollama /api/embed ou OpenAI-compatible /v1/embeddings).
 * Retourne un tableau de vecteurs aligné sur `texts`.
 */
export async function fetchLocalEmbeddingsBatch(
  texts: string[],
  settings: AISettings,
  signal?: AbortSignal
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const model = resolveTaskModel(settings, 'embeddings');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings.apiKey.trim()) {
    headers.Authorization = `Bearer ${settings.apiKey.trim()}`;
  }

  const endpoint = buildEmbeddingsEndpoint(settings);
  const clipped = texts.map((t) => t.slice(0, 2000));
  const body = { model, input: clipped };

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
    data?: Array<{ embedding?: number[]; index?: number }>;
  };

  if (Array.isArray(json.embeddings) && json.embeddings.length === texts.length) {
    return json.embeddings;
  }
  if (Array.isArray(json.data) && json.data.length === texts.length) {
    const ordered = json.data
      .slice()
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .map((item) => item.embedding ?? []);
    if (ordered.every((v) => Array.isArray(v) && v.length > 0)) {
      return ordered;
    }
  }
  throw new Error('Réponse d’embeddings par lot invalide.');
}

/**
 * Indexe toutes les pages actives dans IndexedDB avec embeddings locaux :
 * - incrémental (réutilise les vecteurs déjà calculés pour les extraits inchangés)
 * - par lot (jusqu'à 16 extraits par requête, avec repli unitaire si besoin)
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

  const existing = await loadIndexedChunks();
  const existingById = new Map(existing.map((c) => [c.id, c]));

  let embeddingsCount = 0;
  let warning: string | undefined;
  let embeddingOffline = false;
  const toEmbed: IndexedNoteChunk[] = [];

  for (const chunk of chunks) {
    const cached = existingById.get(chunk.id);
    if (
      cached &&
      cached.updatedAt === chunk.updatedAt &&
      cached.text === chunk.text &&
      Array.isArray(cached.embedding) &&
      cached.embedding.length > 0
    ) {
      chunk.embedding = cached.embedding;
      embeddingsCount++;
    } else {
      toEmbed.push(chunk);
    }
  }

  let processed = chunks.length - toEmbed.length;
  if (processed > 0) {
    options?.onProgress?.(
      Math.round((processed / chunks.length) * 100),
      `${processed}/${chunks.length} extraits réutilisés depuis le cache`
    );
  }

  for (let start = 0; start < toEmbed.length; start += EMBED_BATCH_SIZE) {
    if (options?.signal?.aborted) {
      throw new DOMException('Indexation annulée', 'AbortError');
    }
    const batch = toEmbed.slice(start, start + EMBED_BATCH_SIZE);
    if (embeddingOffline) {
      processed += batch.length;
      continue;
    }

    options?.onProgress?.(
      Math.round(((processed + batch.length) / chunks.length) * 100),
      `Embeddings par lot ${processed + 1}–${processed + batch.length}/${chunks.length}…`
    );

    try {
      const vectors = await fetchLocalEmbeddingsBatch(
        batch.map((c) => c.text),
        settings,
        options?.signal
      );
      batch.forEach((chunk, idx) => {
        if (Array.isArray(vectors[idx]) && vectors[idx].length > 0) {
          chunk.embedding = vectors[idx];
          embeddingsCount++;
        }
      });
      processed += batch.length;
    } catch (batchErr) {
      if (batchErr instanceof DOMException && batchErr.name === 'AbortError') throw batchErr;
      // Repli unitaire si le serveur local n'accepte pas les requêtes par lot
      for (const chunk of batch) {
        if (options?.signal?.aborted) {
          throw new DOMException('Indexation annulée', 'AbortError');
        }
        try {
          chunk.embedding = await fetchLocalEmbedding(chunk.text, settings, options?.signal);
          embeddingsCount++;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') throw err;
          embeddingOffline = true;
          warning = err instanceof Error
            ? `${err.message} — l’index lexical hybride reste disponible.`
            : 'Serveur d’embeddings local inaccessible — index lexical enregistré.';
          break;
        } finally {
          processed++;
        }
      }
    }
  }

  options?.onProgress?.(100, `Index enregistré (${embeddingsCount}/${chunks.length} vecteurs)`);
  await saveIndexedChunks(chunks);
  return { chunks, embeddingsCount, warning };
}
