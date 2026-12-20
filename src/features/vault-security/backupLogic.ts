import JSZip from 'jszip';
import type { Page } from '../../types';
import { pageToMarkdown } from '../../utils/workspaceLogic';

export const DEFAULT_BACKUP_RETENTION = 14;

export interface BackupEntry {
  fileName: string;
  createdAt: string;
  sizeBytes: number;
}

export function buildDailyBackupFileName(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `atelier-backup-${stamp}.zip`;
}

export async function buildWorkspaceBackupZip(pages: Page[]): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    'workspace.json',
    JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        pages,
      },
      null,
      2
    )
  );
  const mdFolder = zip.folder('markdown');
  if (mdFolder) {
    for (const p of pages) {
      if (p.isDeleted) continue;
      const slug = (p.title || 'page')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 50);
      const safeId = p.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(-8);
      mdFolder.file(`${slug || 'page'}-${safeId}.md`, pageToMarkdown(p));
    }
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export async function extractPagesFromBackupZip(bytes: Uint8Array): Promise<Page[]> {
  const zip = await JSZip.loadAsync(bytes);
  const wsFile = zip.file('workspace.json');
  if (!wsFile) {
    throw new Error('Archive de sauvegarde invalide : workspace.json manquant.');
  }
  const raw = await wsFile.async('string');
  const parsed = JSON.parse(raw) as { pages?: unknown } | unknown[];
  const pages = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray(parsed.pages)
    ? parsed.pages
    : null;
  if (!pages) {
    throw new Error('Archive de sauvegarde invalide : liste des pages illisible.');
  }
  return pages as Page[];
}

export function selectBackupsToPrune(
  fileNames: string[],
  maxKeep = DEFAULT_BACKUP_RETENTION
): string[] {
  const sorted = [...fileNames]
    .filter((name) => /^atelier-backup-\d{4}-\d{2}-\d{2}.*\.zip$/.test(name))
    .sort((a, b) => b.localeCompare(a)); // plus récents en premier
  return sorted.slice(Math.max(1, maxKeep));
}

export function downloadBackupZipInBrowser(bytes: Uint8Array, fileName?: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName ?? buildDailyBackupFileName();
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
