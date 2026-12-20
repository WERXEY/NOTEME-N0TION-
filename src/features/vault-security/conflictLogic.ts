import type { Page } from '../../types';
import { createId } from '../../utils/workspaceLogic';

/**
 * Empreinte déterministe rapide (FNV-1a 32-bit étendue) pour détecter les modifications externes.
 */
export function computePagesFingerprint(pages: Page[]): string {
  const normalized = JSON.stringify(
    pages.map((p) => ({
      id: p.id,
      title: p.title,
      updatedAt: p.updatedAt,
      isDeleted: p.isDeleted,
      blockCount: p.blocks.length,
    }))
  );
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}-${pages.length}`;
}

export interface SyncConflict {
  detectedAt: number;
  externalMtimeMs: number | null;
  externalPages: Page[];
  externalCount: number;
  localCount: number;
}

export function shouldTriggerConflict(params: {
  lastSavedFingerprint: string | null;
  localPages: Page[];
  externalPages: Page[];
}): boolean {
  const localFp = computePagesFingerprint(params.localPages);
  const externalFp = computePagesFingerprint(params.externalPages);
  if (localFp === externalFp) return false;
  if (!params.lastSavedFingerprint) return false;
  // Conflit uniquement si les DEUX côtés ont divergé par rapport à la dernière sauvegarde connue
  return externalFp !== params.lastSavedFingerprint && localFp !== params.lastSavedFingerprint;
}

/**
 * Fusionne sans perte : conserve toutes les pages locales et ajoute en copie "(Conflit)"
 * les pages externes qui diffèrent ou qui n'existent pas en local.
 */
export function mergePagesWithConflictCopies(localPages: Page[], externalPages: Page[]): Page[] {
  const byId = new Map(localPages.map((p) => [p.id, p]));
  const result = [...localPages];

  for (const ext of externalPages) {
    const local = byId.get(ext.id);
    if (!local) {
      result.push(ext);
      continue;
    }
    const localContent = JSON.stringify({ title: local.title, blocks: local.blocks, tags: local.tags });
    const extContent = JSON.stringify({ title: ext.title, blocks: ext.blocks, tags: ext.tags });
    if (localContent !== extContent) {
      result.push({
        ...ext,
        id: createId('page'),
        title: `${ext.title || 'Sans titre'} (Copie conflit)`,
        updatedAt: Date.now(),
      });
    }
  }
  return result;
}
