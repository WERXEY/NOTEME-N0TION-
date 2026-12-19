import { useState } from 'react';
import { RotateCcw, Search, Trash2, X } from 'lucide-react';
import type { Page } from '../types';
import { formatRelativeDate } from '../utils/workspaceLogic';

interface TrashModalProps {
  isOpen: boolean;
  pages: Page[];
  onClose: () => void;
  onRestore: (pageId: string) => void;
  onDeleteForever: (pageId: string) => void;
  onEmptyTrash: () => void;
}

export function TrashModal({
  isOpen,
  pages,
  onClose,
  onRestore,
  onDeleteForever,
  onEmptyTrash,
}: TrashModalProps) {
  const [query, setQuery] = useState('');
  const [confirmEmpty, setConfirmEmpty] = useState(false);

  if (!isOpen) return null;

  const deleted = pages
    .filter((p) => p.isDeleted)
    .filter((p) =>
      query.trim() ? p.title.toLowerCase().includes(query.trim().toLowerCase()) : true
    )
    .sort((a, b) => (b.deletedAt ?? b.updatedAt) - (a.deletedAt ?? a.updatedAt));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30 dark:bg-black/60"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Corbeille"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-xl bg-white dark:bg-[#222222] border border-[#37352F]/14 dark:border-white/14 shadow-[0_20px_56px_rgba(15,15,15,0.24)] overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[#37352F]/10 dark:border-white/10 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#37352F] dark:text-white">
            Corbeille ({deleted.length})
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la corbeille"
            className="p-1 rounded hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.1]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 border-b border-[#37352F]/8 dark:border-white/8">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#37352F]/40 dark:text-white/40" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher dans la corbeille…"
              aria-label="Rechercher dans la corbeille"
              className="w-full pl-8 pr-3 py-1.5 rounded-md text-xs bg-[#F7F7F5] dark:bg-[#2A2A2A] border border-[#37352F]/10 dark:border-white/10"
            />
          </div>
        </div>

        <div className="max-h-72 overflow-y-auto notion-scroll p-2">
          {deleted.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#37352F]/50 dark:text-white/45">
              La corbeille est vide.
            </div>
          ) : (
            deleted.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-3 px-3 py-2 rounded-md hover:bg-[#37352F]/[0.04] dark:hover:bg-white/[0.05]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span aria-hidden="true">{p.icon}</span>
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-[#37352F] dark:text-white/90 truncate">
                      {p.title || 'Sans titre'}
                    </div>
                    <div className="text-[11px] text-[#37352F]/45 dark:text-white/40 tabular-nums">
                      Supprimé {formatRelativeDate(p.deletedAt ?? p.updatedAt).toLowerCase()}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onRestore(p.id)}
                    aria-label={`Restaurer ${p.title}`}
                    title="Restaurer"
                    className="p-1.5 rounded hover:bg-[#37352F]/10 dark:hover:bg-white/10 text-[#37352F]/70 dark:text-white/70"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteForever(p.id)}
                    aria-label={`Supprimer définitivement ${p.title}`}
                    title="Supprimer définitivement"
                    className="p-1.5 rounded hover:bg-rose-100 dark:hover:bg-rose-950/50 text-rose-600 dark:text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {deleted.length > 0 && (
          <div className="px-5 py-3 border-t border-[#37352F]/10 dark:border-white/10 flex items-center justify-end gap-2 bg-[#FAFAF9] dark:bg-[#1E1E1E]">
            {confirmEmpty ? (
              <>
                <span className="text-xs text-rose-600 dark:text-rose-400 mr-auto">
                  Suppression irréversible.
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmEmpty(false)}
                  className="px-2.5 py-1 text-xs rounded hover:bg-[#37352F]/8 dark:hover:bg-white/10"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onEmptyTrash();
                    setConfirmEmpty(false);
                  }}
                  className="px-3 py-1 text-xs font-medium rounded bg-rose-600 text-white hover:bg-rose-700"
                >
                  Confirmer
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmEmpty(true)}
                className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline"
              >
                Vider la corbeille
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
