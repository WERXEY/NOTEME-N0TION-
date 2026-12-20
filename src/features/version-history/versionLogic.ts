import type { Block, Page } from '../../types';
import { countWordsInPage, createId, stripHtml } from '../../utils/workspaceLogic';

export interface PageSnapshot {
  id: string;
  pageId: string;
  title: string;
  icon: string;
  tags?: string[];
  blocks: Block[];
  wordCount: number;
  reason: 'manual' | 'ai' | 'auto';
  label: string;
  createdAt: number;
}

export interface SnapshotDiff {
  addedBlocks: number;
  removedBlocks: number;
  modifiedBlocks: number;
  wordDelta: number;
}

export const MAX_SNAPSHOTS_PER_PAGE = 25;

export function createPageSnapshot(
  page: Page,
  reason: PageSnapshot['reason'],
  label?: string
): PageSnapshot {
  const clonedBlocks = JSON.parse(JSON.stringify(page.blocks)) as Block[];
  return {
    id: createId('snap'),
    pageId: page.id,
    title: page.title || 'Sans titre',
    icon: page.icon,
    tags: page.tags ? [...page.tags] : undefined,
    blocks: clonedBlocks,
    wordCount: countWordsInPage(page),
    reason,
    label:
      label?.trim() ||
      (reason === 'manual'
        ? 'Sauvegarde manuelle'
        : reason === 'ai'
          ? 'Avant modification IA'
          : 'Instantané automatique'),
    createdAt: Date.now(),
  };
}

function blockFingerprint(block: Block): string {
  return `${block.type}|${stripHtml(block.content)}|${block.checked ? '1' : '0'}|${stripHtml(block.toggleBody ?? '')}`;
}

export function computeSnapshotDiff(snapshot: PageSnapshot, currentPage: Page): SnapshotDiff {
  const oldById = new Map(snapshot.blocks.map((b) => [b.id, blockFingerprint(b)]));
  const newById = new Map(currentPage.blocks.map((b) => [b.id, blockFingerprint(b)]));

  let addedBlocks = 0;
  let removedBlocks = 0;
  let modifiedBlocks = 0;

  for (const [id, fp] of newById) {
    if (!oldById.has(id)) addedBlocks++;
    else if (oldById.get(id) !== fp) modifiedBlocks++;
  }
  for (const id of oldById.keys()) {
    if (!newById.has(id)) removedBlocks++;
  }

  return {
    addedBlocks,
    removedBlocks,
    modifiedBlocks,
    wordDelta: countWordsInPage(currentPage) - snapshot.wordCount,
  };
}

export function trimSnapshots(
  snapshots: PageSnapshot[],
  maxPerPage = MAX_SNAPSHOTS_PER_PAGE
): PageSnapshot[] {
  return snapshots
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, maxPerPage);
}

export function shouldAutoSnapshot(
  previous: PageSnapshot | undefined,
  page: Page,
  minIntervalMs = 5 * 60 * 1000
): boolean {
  if (!previous) return page.blocks.some((b) => stripHtml(b.content).length > 0);
  if (Date.now() - previous.createdAt < minIntervalMs) return false;
  const diff = computeSnapshotDiff(previous, page);
  return diff.addedBlocks + diff.removedBlocks + diff.modifiedBlocks >= 2 || Math.abs(diff.wordDelta) >= 15;
}
