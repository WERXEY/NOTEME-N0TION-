import React from 'react';
import { ChevronRight, List, X } from 'lucide-react';
import type { TocHeading } from './tocLogic';

interface TocPanelProps {
  headings: TocHeading[];
  foldedIds: string[];
  onJump: (blockId: string) => void;
  onClose: () => void;
}

export const TocPanel: React.FC<TocPanelProps> = ({ headings, foldedIds, onJump, onClose }) => {
  const foldedSet = new Set(foldedIds);
  return (
    <aside
      aria-label="Table des matières"
      className="fixed right-5 top-20 z-30 hidden w-60 rounded-xl border border-neutral-200 bg-white/95 p-3 shadow-lg backdrop-blur-md lg:block dark:border-neutral-800 dark:bg-neutral-900/95"
    >
      <div className="mb-2 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200">
          <List className="h-3.5 w-3.5" />
          Table des matières
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer la table des matières"
          className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {headings.length === 0 ? (
        <p className="py-2 text-[11px] text-neutral-400">
          Ajoutez des titres H1, H2 ou H3 pour naviguer rapidement.
        </p>
      ) : (
        <nav className="max-h-80 space-y-0.5 overflow-y-auto pr-1">
          {headings.map((h) => (
            <button
              key={h.id}
              type="button"
              onClick={() => onJump(h.id)}
              style={{ paddingLeft: `${(h.level - 1) * 10 + 6}px` }}
              className="flex w-full items-center gap-1 rounded-md py-1 pr-2 text-left text-xs text-neutral-600 transition hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
            >
              {foldedSet.has(h.id) && <ChevronRight className="h-3 w-3 shrink-0 text-neutral-400" />}
              <span className={`truncate ${h.level === 1 ? 'font-semibold' : h.level === 2 ? 'font-medium' : ''}`}>
                {h.text}
              </span>
            </button>
          ))}
        </nav>
      )}
    </aside>
  );
};
