import type { DatabasePriority, DatabaseStatus, Page } from '../../types';
import { stripHtml } from '../../utils/workspaceLogic';

export interface UpcomingItem {
  id: string;
  source: 'database' | 'todo';
  title: string;
  dueDate: string; // YYYY-MM-DD
  pageId: string;
  pageTitle: string;
  pageIcon: string;
  blockId: string;
  status?: DatabaseStatus;
  priority?: DatabasePriority;
  databaseTitle?: string;
}

const ISO_DATE_RE = /\b(\d{4}-\d{2}-\d{2})\b/;

export function collectUpcomingItems(pages: Page[]): UpcomingItem[] {
  const items: UpcomingItem[] = [];
  for (const page of pages) {
    if (page.isDeleted) continue;
    for (const block of page.blocks) {
      if (block.type === 'database' && block.databaseData) {
        for (const row of block.databaseData.rows) {
          const match = (row.dueDate || '').trim().match(ISO_DATE_RE);
          if (!match) continue;
          if (row.status === 'Terminé') continue;
          items.push({
            id: `db:${block.id}:${row.id}`,
            source: 'database',
            title: row.title || 'Tâche sans titre',
            dueDate: match[1],
            pageId: page.id,
            pageTitle: page.title || 'Sans titre',
            pageIcon: page.icon || '📄',
            blockId: block.id,
            status: row.status,
            priority: row.priority,
            databaseTitle: block.databaseData.title,
          });
        }
      } else if (block.type === 'todo' && !block.checked) {
        const plain = stripHtml(block.content).trim();
        const match = plain.match(ISO_DATE_RE);
        if (!match) continue;
        items.push({
          id: `todo:${block.id}`,
          source: 'todo',
          title: plain.replace(ISO_DATE_RE, '').replace(/\s{2,}/g, ' ').trim() || plain,
          dueDate: match[1],
          pageId: page.id,
          pageTitle: page.title || 'Sans titre',
          pageIcon: page.icon || '📄',
          blockId: block.id,
        });
      }
    }
  }
  return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

function compactIsoDate(iso: string): string {
  return iso.replace(/-/g, '').slice(0, 8);
}

function nextDayIso(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + 1));
  return `${dt.getUTCFullYear()}${String(dt.getUTCMonth() + 1).padStart(2, '0')}${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

export function buildIcsCalendar(items: UpcomingItem[], calendarName = 'Atelier Notes'): string {
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Atelier Notes//Local Calendar//FR',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  for (const item of items) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item.dueDate)) continue;
    const uid = `${item.id.replace(/[^a-zA-Z0-9_-]/g, '_')}@atelier-notes.local`;
    const desc = [
      `Page : ${item.pageTitle}`,
      item.databaseTitle ? `Base : ${item.databaseTitle}` : '',
      item.status ? `Statut : ${item.status}` : '',
      item.priority ? `Priorité : ${item.priority}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${nowStamp}`,
      `DTSTART;VALUE=DATE:${compactIsoDate(item.dueDate)}`,
      `DTEND;VALUE=DATE:${nextDayIso(item.dueDate)}`,
      `SUMMARY:${escapeIcsText(item.title)}`,
      `DESCRIPTION:${escapeIcsText(desc)}`,
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

export function downloadIcsFile(items: UpcomingItem[]): void {
  const ics = buildIcsCalendar(items);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `atelier-notes-echeances.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
