import type { Block, Page } from '../../types';
import { createId } from '../../utils/workspaceLogic';

const CUSTOM_TEMPLATES_KEY = 'atelier_custom_templates_v1';

export interface CustomPageTemplate {
  id: string;
  title: string;
  icon: string;
  description: string;
  tags?: string[];
  blocks: Block[];
  createdAt: number;
}

export function loadCustomTemplates(): CustomPageTemplate[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CUSTOM_TEMPLATES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomPageTemplate[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomTemplates(templates: CustomPageTemplate[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CUSTOM_TEMPLATES_KEY, JSON.stringify(templates));
  } catch {
    // ignore quota error
  }
}

export function createTemplateFromPage(page: Page, description = 'Modèle personnel'): CustomPageTemplate {
  return {
    id: createId('tpl'),
    title: page.title || 'Modèle sans titre',
    icon: page.icon || '📄',
    description,
    tags: page.tags ? [...page.tags] : [],
    blocks: page.blocks.map((b) => ({ ...b, id: createId('blk') })),
    createdAt: Date.now(),
  };
}

export function instantiateCustomTemplate(tpl: CustomPageTemplate, parentId: string | null = null): Page {
  const now = Date.now();
  return {
    id: createId('page'),
    parentId,
    title: tpl.title,
    icon: tpl.icon,
    cover: null,
    font: 'sans',
    fullWidth: false,
    smallText: false,
    locked: false,
    isFavorite: false,
    isDeleted: false,
    tags: tpl.tags ? [...tpl.tags] : [],
    createdAt: now,
    updatedAt: now,
    blocks: tpl.blocks.map((b) => ({ ...b, id: createId('blk') })),
  };
}

/**
 * Propage la modification d'un bloc synchronisé (même syncedGroupId) vers toutes les pages du coffre.
 * Garantit la cohérence globale sans boucle infinie.
 */
export function propagateSyncedBlockUpdate(
  pages: Page[],
  syncedGroupId: string,
  newContent: string
): Page[] {
  if (!syncedGroupId) return pages;
  const now = Date.now();
  let changedAny = false;
  const next = pages.map((page) => {
    let pageChanged = false;
    const blocks = page.blocks.map((block) => {
      if (block.type === 'synced' && block.syncedGroupId === syncedGroupId && block.content !== newContent) {
        pageChanged = true;
        return { ...block, content: newContent };
      }
      return block;
    });
    if (!pageChanged) return page;
    changedAny = true;
    return { ...page, blocks, updatedAt: now };
  });
  return changedAny ? next : pages;
}

export function listSyncedBlockGroups(
  pages: Page[]
): Array<{ groupId: string; content: string; pageCount: number; pageTitles: string[] }> {
  const map = new Map<string, { content: string; pages: Set<string>; titles: Set<string> }>();
  for (const p of pages) {
    if (p.isDeleted) continue;
    for (const b of p.blocks) {
      if (b.type !== 'synced' || !b.syncedGroupId) continue;
      const entry = map.get(b.syncedGroupId) ?? {
        content: b.content,
        pages: new Set<string>(),
        titles: new Set<string>(),
      };
      entry.pages.add(p.id);
      entry.titles.add(p.title || 'Sans titre');
      map.set(b.syncedGroupId, entry);
    }
  }
  return Array.from(map.entries()).map(([groupId, v]) => ({
    groupId,
    content: v.content,
    pageCount: v.pages.size,
    pageTitles: Array.from(v.titles),
  }));
}
