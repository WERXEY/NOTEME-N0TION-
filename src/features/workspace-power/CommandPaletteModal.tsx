import React, { useEffect, useMemo, useState } from 'react';
import { Command, FileText, Search, X } from 'lucide-react';
import type { Page } from '../../types';

export interface PaletteAction {
  id: string;
  label: string;
  hint?: string;
  group: string;
  run: () => void;
}

interface CommandPaletteModalProps {
  open: boolean;
  pages: Page[];
  actions: PaletteAction[];
  onClose: () => void;
  onSelectPage: (pageId: string) => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  pages,
  actions,
  onClose,
  onSelectPage,
}) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
    }
  }, [open]);

  const entries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedActions = actions
      .filter((a) => !q || `${a.label} ${a.hint ?? ''} ${a.group}`.toLowerCase().includes(q))
      .map((a) => ({ kind: 'action' as const, id: `act:${a.id}`, label: a.label, hint: a.hint ?? a.group, run: a.run }));
    const matchedPages = pages
      .filter((p) => !p.isDeleted)
      .filter((p) => !q || (p.title || '').toLowerCase().includes(q))
      .slice(0, 8)
      .map((p) => ({
        kind: 'page' as const,
        id: `page:${p.id}`,
        label: `${p.icon || '📄'} ${p.title || 'Sans titre'}`,
        hint: 'Ouvrir la page',
        run: () => onSelectPage(p.id),
      }));
    return [...matchedActions, ...matchedPages];
  }, [actions, pages, query, onSelectPage]);

  if (!open) return null;

  const safeIdx = Math.min(activeIdx, Math.max(0, entries.length - 1));

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 p-4 pt-20 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Palette de commandes"
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
      >
        <div className="flex items-center gap-2 border-b border-neutral-200 px-3.5 py-2.5 dark:border-neutral-800">
          <Search className="h-4 w-4 text-neutral-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => (entries.length ? (i + 1) % entries.length : 0));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => (entries.length ? (i - 1 + entries.length) % entries.length : 0));
              } else if (e.key === 'Enter' && entries[safeIdx]) {
                e.preventDefault();
                entries[safeIdx].run();
                onClose();
              } else if (e.key === 'Escape') {
                onClose();
              }
            }}
            placeholder="Tapez une commande ou un nom de page…"
            className="flex-1 bg-transparent text-sm text-neutral-900 outline-none placeholder:text-neutral-400 dark:text-neutral-100"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la palette"
            className="rounded p-1 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-96 overflow-y-auto p-1.5">
          {entries.length === 0 ? (
            <p className="py-8 text-center text-xs text-neutral-400">Aucun résultat.</p>
          ) : (
            entries.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => {
                  item.run();
                  onClose();
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-xs transition ${
                  idx === safeIdx
                    ? 'bg-blue-600 text-white'
                    : 'text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800'
                }`}
              >
                <span className="inline-flex min-w-0 items-center gap-2 truncate font-medium">
                  {item.kind === 'action' ? (
                    <Command className="h-3.5 w-3.5 shrink-0 opacity-80" />
                  ) : (
                    <FileText className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  )}
                  <span className="truncate">{item.label}</span>
                </span>
                <span className={`shrink-0 text-[11px] ${idx === safeIdx ? 'text-blue-100' : 'text-neutral-400'}`}>
                  {item.hint}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
