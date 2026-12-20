import type { Block, Page } from '../../types';
import { createId } from '../../utils/workspaceLogic';

export function formatIsoDate(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatFrenchDateLabel(date = new Date()): string {
  return date.toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function findDailyNote(pages: Page[], isoDate = formatIsoDate()): Page | undefined {
  return pages.find((p) => !p.isDeleted && (p.dailyDate === isoDate || p.title === isoDate));
}

export function ensureJournalFolder(pages: Page[]): { folder: Page; created: boolean } {
  const existing = pages.find(
    (p) => !p.isDeleted && p.parentId === null && p.title.toLowerCase() === 'journal'
  );
  if (existing) return { folder: existing, created: false };
  const now = Date.now();
  const folder: Page = {
    id: createId('page'),
    parentId: null,
    title: 'Journal',
    icon: '📅',
    cover: null,
    font: 'sans',
    fullWidth: false,
    smallText: false,
    locked: false,
    isFavorite: false,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
    tags: ['journal'],
    blocks: [
      {
        id: createId('blk'),
        type: 'callout',
        content: 'Toutes vos notes quotidiennes (Ctrl+Shift+J) sont regroupées ici.',
        calloutIcon: '🗓️',
        calloutTone: 'blue',
      },
    ],
  };
  return { folder, created: true };
}

export function buildDailyNotePage(parentId: string | null, date = new Date()): Page {
  const iso = formatIsoDate(date);
  const frLabel = formatFrenchDateLabel(date);
  const now = Date.now();
  const blocks: Block[] = [
    {
      id: createId('blk'),
      type: 'callout',
      content: `Note quotidienne du ${frLabel}`,
      calloutIcon: '☀️',
      calloutTone: 'amber',
    },
    { id: createId('blk'), type: 'h2', content: 'Priorités du jour' },
    { id: createId('blk'), type: 'todo', content: '', checked: false },
    { id: createId('blk'), type: 'h2', content: 'Notes & idées' },
    { id: createId('blk'), type: 'paragraph', content: '' },
    { id: createId('blk'), type: 'h2', content: 'Bilan du soir' },
    { id: createId('blk'), type: 'paragraph', content: '' },
  ];
  return {
    id: createId('page'),
    parentId,
    isDailyNote: true,
    dailyDate: iso,
    title: iso,
    icon: '📅',
    cover: null,
    font: 'sans',
    fullWidth: false,
    smallText: false,
    locked: false,
    isFavorite: false,
    isDeleted: false,
    createdAt: now,
    updatedAt: now,
    tags: ['journal', 'quotidien'],
    blocks,
  };
}

/**
 * Insère une capture rapide (note ou tâche) en fin de la note du jour.
 */
export function appendQuickCaptureBlock(
  page: Page,
  text: string,
  kind: 'paragraph' | 'todo' | 'bullet'
): Page {
  const trimmed = text.trim();
  if (!trimmed) return page;
  const newBlock: Block = {
    id: createId('blk'),
    type: kind,
    content: trimmed,
    ...(kind === 'todo' ? { checked: false } : {}),
  };
  return {
    ...page,
    updatedAt: Date.now(),
    blocks: [...page.blocks, newBlock],
  };
}
