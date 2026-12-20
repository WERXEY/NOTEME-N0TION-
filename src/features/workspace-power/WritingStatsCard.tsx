import React, { useMemo } from 'react';
import { BarChart3, CheckCircle2, Flame } from 'lucide-react';
import type { Page } from '../../types';
import { computeWorkspaceStats } from './writingStatsLogic';

interface WritingStatsCardProps {
  pages: Page[];
}

export const WritingStatsCard: React.FC<WritingStatsCardProps> = ({ pages }) => {
  const stats = useMemo(() => computeWorkspaceStats(pages), [pages]);
  const maxDay = Math.max(1, ...stats.last7Days.map((d) => d.count));

  return (
    <section
      aria-label="Statistiques locales d’écriture"
      className="mb-8 rounded-2xl border border-neutral-200/80 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-neutral-900/50"
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200">
          <BarChart3 className="h-3.5 w-3.5 text-blue-500" />
          Activité locale
        </span>
        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
          <Flame className="h-3.5 w-3.5" />
          {stats.streakDays} jour{stats.streakDays > 1 ? 's' : ''} de série
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl bg-white p-2.5 shadow-xs dark:bg-neutral-950/60">
          <p className="text-[11px] text-neutral-500">Pages actives</p>
          <p className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">{stats.totalPages}</p>
        </div>
        <div className="rounded-xl bg-white p-2.5 shadow-xs dark:bg-neutral-950/60">
          <p className="text-[11px] text-neutral-500">Mots écrits</p>
          <p className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            {stats.totalWords.toLocaleString('fr-FR')}
          </p>
        </div>
        <div className="rounded-xl bg-white p-2.5 shadow-xs dark:bg-neutral-950/60">
          <p className="text-[11px] text-neutral-500">Tâches bouclées</p>
          <p className="inline-flex items-center gap-1 text-lg font-semibold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
            {stats.totalTodosDone}/{stats.totalTodosDone + stats.totalTodosOpen}
          </p>
        </div>
        <div className="rounded-xl bg-white p-2.5 shadow-xs dark:bg-neutral-950/60">
          <p className="mb-1 text-[11px] text-neutral-500">7 derniers jours</p>
          <div className="flex h-7 items-end gap-1">
            {stats.last7Days.map((d) => (
              <div
                key={d.date}
                title={`${d.date} : ${d.count} mots`}
                className="flex h-full flex-1 flex-col items-center justify-end"
              >
                <div
                  style={{ height: `${Math.max(14, Math.round((d.count / maxDay) * 100))}%` }}
                  className={`w-full rounded-sm ${d.count > 0 ? 'bg-blue-500' : 'bg-neutral-200 dark:bg-neutral-800'}`}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
