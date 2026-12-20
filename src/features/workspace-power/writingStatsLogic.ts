import type { Page } from '../../types';
import { countWordsInPage } from '../../utils/workspaceLogic';

export interface DailyActivityPoint {
  date: string; // YYYY-MM-DD
  label: string;
  count: number;
}

export interface WorkspaceStats {
  totalPages: number;
  totalWords: number;
  totalTodosDone: number;
  totalTodosOpen: number;
  totalDatabases: number;
  totalDrawings: number;
  streakDays: number;
  last7Days: DailyActivityPoint[];
}

function toIsoDay(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeWorkspaceStats(pages: Page[], now = Date.now()): WorkspaceStats {
  const active = pages.filter((p) => !p.isDeleted);
  let totalWords = 0;
  let totalTodosDone = 0;
  let totalTodosOpen = 0;
  let totalDatabases = 0;
  let totalDrawings = 0;
  const activeDays = new Set<string>();
  const wordsByDay = new Map<string, number>();

  for (const page of active) {
    const words = countWordsInPage(page);
    totalWords += words;
    const updDay = toIsoDay(page.updatedAt || page.createdAt);
    activeDays.add(updDay);
    activeDays.add(toIsoDay(page.createdAt));
    wordsByDay.set(updDay, (wordsByDay.get(updDay) ?? 0) + words);

    for (const b of page.blocks) {
      if (b.type === 'todo') {
        if (b.checked) totalTodosDone++;
        else totalTodosOpen++;
      } else if (b.type === 'database' && b.databaseData) {
        totalDatabases++;
        for (const r of b.databaseData.rows) {
          if (r.status === 'Terminé') totalTodosDone++;
          else totalTodosOpen++;
        }
      } else if (b.type === 'drawing') {
        totalDrawings++;
      }
    }
  }

  // Série de jours actifs consécutifs jusqu'à aujourd'hui (ou hier)
  let streakDays = 0;
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0);
  if (!activeDays.has(toIsoDay(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  for (let i = 0; i < 365; i++) {
    const iso = toIsoDay(cursor.getTime());
    if (!activeDays.has(iso)) break;
    streakDays++;
    cursor.setDate(cursor.getDate() - 1);
  }

  const last7Days: DailyActivityPoint[] = [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(now);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - offset);
    const iso = toIsoDay(d.getTime());
    last7Days.push({
      date: iso,
      label: d.toLocaleDateString('fr-FR', { weekday: 'short' }).slice(0, 2),
      count: wordsByDay.get(iso) ?? 0,
    });
  }

  return {
    totalPages: active.length,
    totalWords,
    totalTodosDone,
    totalTodosOpen,
    totalDatabases,
    totalDrawings,
    streakDays,
    last7Days,
  };
}
