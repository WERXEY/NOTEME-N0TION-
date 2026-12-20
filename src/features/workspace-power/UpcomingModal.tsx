import React, { useMemo } from 'react';
import { Calendar, Download, ExternalLink, X } from 'lucide-react';
import type { Page } from '../../types';
import { collectUpcomingItems, downloadIcsFile } from './upcomingAndIcsLogic';

interface UpcomingModalProps {
  open: boolean;
  pages: Page[];
  onClose: () => void;
  onOpenPage: (pageId: string) => void;
}

export const UpcomingModal: React.FC<UpcomingModalProps> = ({
  open,
  pages,
  onClose,
  onOpenPage,
}) => {
  const items = useMemo(() => (open ? collectUpcomingItems(pages) : []), [open, pages]);
  const today = new Date().toISOString().slice(0, 10);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Échéances à venir"
        className="w-full max-w-2xl rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
      >
        <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-3.5 dark:border-neutral-800">
          <div className="flex items-center gap-2">
            <Calendar className="h-4.5 w-4.5 text-blue-500" />
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Échéances à venir ({items.length})
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={items.length === 0}
              onClick={() => downloadIcsFile(items)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Exporter .ics
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer les échéances"
              className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-4">
          {items.length === 0 ? (
            <p className="py-10 text-center text-xs text-neutral-400">
              Aucune échéance datée détectée. Ajoutez une date (format AAAA-MM-JJ) dans une tâche ou une base de
              données pour la retrouver ici et l’exporter en .ics.
            </p>
          ) : (
            <div className="space-y-2">
              {items.map((item) => {
                const overdue = item.dueDate < today;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onOpenPage(item.pageId);
                      onClose();
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-neutral-200 px-3.5 py-2.5 text-left transition hover:border-blue-400 hover:bg-blue-50/40 dark:border-neutral-800 dark:hover:bg-neutral-800/70"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                        {item.title}
                      </p>
                      <p className="truncate text-[11px] text-neutral-500">
                        {item.pageIcon} {item.pageTitle}
                        {item.databaseTitle ? ` · ${item.databaseTitle}` : ''}
                        {item.status ? ` · ${item.status}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-medium ${
                          overdue
                            ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                            : 'bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300'
                        }`}
                      >
                        {item.dueDate}
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-neutral-400" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
