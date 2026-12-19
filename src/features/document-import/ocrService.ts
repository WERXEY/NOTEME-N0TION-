import { createWorker, type Worker } from 'tesseract.js';
import type { ImportProgress, OcrLanguage } from './types';

function translateTesseractStatus(status: string): string {
  switch (status) {
    case 'loading tesseract core':
      return 'Chargement du moteur OCR local…';
    case 'initializing tesseract':
      return 'Initialisation de Tesseract…';
    case 'loading language traineddata':
      return 'Chargement du modèle de langue OCR…';
    case 'initializing api':
      return 'Préparation de l’analyse OCR…';
    case 'recognizing text':
      return 'Reconnaissance de texte (OCR)…';
    default:
      return 'OCR local en cours…';
  }
}

export interface OcrImageTask {
  source: string | Blob | HTMLCanvasElement;
  label?: string;
}

/**
 * Exécute Tesseract OCR en local dans un Web Worker (ne bloque pas l'UI).
 */
export async function runLocalOcrBatch(
  tasks: OcrImageTask[],
  language: OcrLanguage,
  options?: {
    onProgress?: (progress: ImportProgress) => void;
    signal?: AbortSignal;
  }
): Promise<string[]> {
  if (tasks.length === 0) return [];
  let worker: Worker | null = null;
  let aborted = false;

  const onAbort = () => {
    aborted = true;
    if (worker) {
      void worker.terminate();
      worker = null;
    }
  };

  if (options?.signal) {
    if (options.signal.aborted) {
      throw new DOMException('OCR annulé', 'AbortError');
    }
    options.signal.addEventListener('abort', onAbort, { once: true });
  }

  let currentTaskIndex = 0;

  try {
    options?.onProgress?.({ stage: 'Démarrage du worker OCR local…', percent: 5 });

    worker = await createWorker(language, 1, {
      logger: (msg) => {
        if (aborted) return;
        const rawProgress = typeof msg.progress === 'number' ? msg.progress : 0;
        const overall = Math.min(
          99,
          Math.round(((currentTaskIndex + rawProgress) / tasks.length) * 100)
        );
        const prefix = tasks.length > 1 ? `(${currentTaskIndex + 1}/${tasks.length}) ` : '';
        options?.onProgress?.({
          stage: `${prefix}${translateTesseractStatus(String(msg.status ?? ''))}`,
          percent: Math.max(5, overall),
        });
      },
    });

    if (aborted) {
      throw new DOMException('OCR annulé', 'AbortError');
    }

    const results: string[] = [];
    for (let i = 0; i < tasks.length; i++) {
      if (aborted || !worker) {
        throw new DOMException('OCR annulé', 'AbortError');
      }
      currentTaskIndex = i;
      const ret = await worker.recognize(tasks[i].source);
      results.push((ret.data.text || '').trim());
    }

    options?.onProgress?.({ stage: 'OCR terminé', percent: 100 });
    return results;
  } catch (err) {
    if (aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      throw new DOMException('OCR annulé', 'AbortError');
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (/fetch|network|failed to load|traineddata/i.test(rawMsg)) {
      throw new Error(
        `Modèle OCR « ${language} » inaccessible. La première exécution nécessite de télécharger les données de langue Tesseract (.traineddata) une seule fois (ensuite elles sont mises en cache localement).`
      );
    }
    throw new Error(`Échec de l’OCR local : ${rawMsg}`);
  } finally {
    if (options?.signal) {
      options.signal.removeEventListener('abort', onAbort);
    }
    if (worker) {
      try {
        await worker.terminate();
      } catch {
        // ignore terminate error
      }
    }
  }
}
