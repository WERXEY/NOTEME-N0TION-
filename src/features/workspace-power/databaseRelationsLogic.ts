import type { DatabaseRowLink, DatabaseStatus, Page } from '../../types';

export interface IndexedDatabaseRow {
  pageId: string;
  pageTitle: string;
  blockId: string;
  databaseTitle: string;
  rowId: string;
  title: string;
  status: DatabaseStatus;
}

export function indexAllDatabaseRows(pages: Page[]): IndexedDatabaseRow[] {
  const rows: IndexedDatabaseRow[] = [];
  for (const page of pages) {
    if (page.isDeleted) continue;
    for (const block of page.blocks) {
      if (block.type !== 'database' || !block.databaseData) continue;
      for (const row of block.databaseData.rows) {
        rows.push({
          pageId: page.id,
          pageTitle: page.title || 'Sans titre',
          blockId: block.id,
          databaseTitle: block.databaseData.title || 'Base',
          rowId: row.id,
          title: row.title || 'Sans titre',
          status: row.status,
        });
      }
    }
  }
  return rows;
}

export function computeRelationProgress(
  links: DatabaseRowLink[] | undefined,
  indexed: IndexedDatabaseRow[]
): { done: number; total: number; percent: number } {
  if (!links || links.length === 0) return { done: 0, total: 0, percent: 0 };
  const map = new Map(indexed.map((r) => [`${r.pageId}:${r.blockId}:${r.rowId}`, r]));
  let total = 0;
  let done = 0;
  for (const l of links) {
    const target = map.get(`${l.pageId}:${l.blockId}:${l.rowId}`);
    if (!target) continue;
    total++;
    if (target.status === 'Terminé') done++;
  }
  return {
    done,
    total,
    percent: total === 0 ? 0 : Math.round((done / total) * 100),
  };
}

export function toggleDatabaseRowLink(
  existing: DatabaseRowLink[] | undefined,
  target: DatabaseRowLink
): DatabaseRowLink[] {
  const list = existing ?? [];
  const key = `${target.pageId}:${target.blockId}:${target.rowId}`;
  const found = list.some((l) => `${l.pageId}:${l.blockId}:${l.rowId}` === key);
  if (found) {
    return list.filter((l) => `${l.pageId}:${l.blockId}:${l.rowId}` !== key);
  }
  return [...list, target];
}
