import { useEffect, useMemo, useState } from 'react';
import { Clock, History, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { Page } from '../../types';
import { formatRelativeDate, stripHtml } from '../../utils/workspaceLogic';
import { computeSnapshotDiff, type PageSnapshot } from './versionLogic';
import { deleteSnapshot, listSnapshotsForPage, savePageSnapshot } from './versionStore';

interface VersionHistoryModalProps {
  isOpen: boolean;
  page: Page;
  onClose: () => void;
  onRestore: (snapshot: PageSnapshot) => void;
}

export function VersionHistoryModal({
  isOpen,
  page,
  onClose,
  onRestore,
}: VersionHistoryModalProps) {
  const [snapshots, setSnapshots] = useState<PageSnapshot[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [loading, setLoading] = useState(false);

  const reload = async () => {
    setLoading(true);
    const list = await listSnapshotsForPage(page.id);
    setSnapshots(list);
    setSelectedId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0]?.id ?? null));
    setLoading(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    void reload();
  }, [isOpen, page.id]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const selected = useMemo(
    () => snapshots.find((s) => s.id === selectedId) ?? null,
    [snapshots, selectedId]
  );

  const diff = useMemo(
    () => (selected ? computeSnapshotDiff(selected, page) : null),
    [selected, page]
  );

  if (!isOpen) return null;

  const handleSaveManual = async () => {
    await savePageSnapshot(page, 'manual', label.trim() || undefined);
    setLabel('');
    await reload();
  };

  const handleDelete = async (id: string) => {
    await deleteSnapshot(id);
    await reload();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Historique des versions"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[780px] h-[540px] max-h-[88vh] flex flex-col overflow-hidden rounded-xl bg-white dark:bg-[#1E1E1E] border border-[#37352F]/12 dark:border-white/12 shadow-[0_24px_64px_rgba(0,0,0,0.28)]">
        <div className="px-5 py-3.5 border-b border-[#37352F]/10 dark:border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <History className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#37352F] dark:text-white truncate">
                Historique des versions · {page.title || 'Sans titre'}
              </h2>
              <p className="text-[11px] text-[#37352F]/55 dark:text-white/50">
                Instantanés locaux conservés dans le navigateur / bureau (max. 25 par page)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer l’historique"
            className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-2.5 border-b border-[#37352F]/8 dark:border-white/8 bg-[#FAFAF9] dark:bg-[#232323] flex items-center gap-2 shrink-0">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Nom de l’instantané (ex. Avant refonte)…"
            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#1C1C1C] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white focus:outline-none focus:border-[#2383E2]"
          />
          <button
            type="button"
            onClick={() => void handleSaveManual()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#2383E2] text-white hover:bg-[#1A6FC4] shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Enregistrer une version
          </button>
        </div>

        <div className="flex-1 min-h-0 flex flex-col sm:flex-row">
          {/* Liste des versions */}
          <div className="w-full sm:w-72 border-b sm:border-b-0 sm:border-r border-[#37352F]/10 dark:border-white/10 overflow-y-auto notion-scroll p-2 space-y-1">
            {loading ? (
              <div className="p-4 text-xs text-[#37352F]/50 dark:text-white/45">Chargement…</div>
            ) : snapshots.length === 0 ? (
              <div className="p-4 text-xs text-[#37352F]/55 dark:text-white/50 leading-relaxed">
                Aucune version enregistrée pour cette page. Créez un instantané ci-dessus ou utilisez
                l’IA pour sauvegarder automatiquement l’état précédent.
              </div>
            ) : (
              snapshots.map((snap) => {
                const isSelected = snap.id === selected?.id;
                return (
                  <button
                    key={snap.id}
                    type="button"
                    onClick={() => setSelectedId(snap.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg transition-colors ${
                      isSelected
                        ? 'bg-[#2383E2]/12 dark:bg-[#3D98F0]/20 text-[#37352F] dark:text-white'
                        : 'hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06] text-[#37352F]/80 dark:text-white/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium truncate">{snap.label}</span>
                      <span className="text-[10px] tabular-nums text-[#37352F]/50 dark:text-white/45 shrink-0">
                        {snap.wordCount} mots
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#37352F]/50 dark:text-white/45">
                      <Clock className="w-3 h-3 shrink-0" />
                      <span className="truncate">{formatRelativeDate(snap.createdAt)}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Aperçu et restauration */}
          <div className="flex-1 min-w-0 flex flex-col">
            {selected && diff ? (
              <>
                <div className="px-4 py-3 border-b border-[#37352F]/8 dark:border-white/8 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs space-y-0.5">
                    <div className="font-semibold text-[#37352F] dark:text-white">
                      {selected.icon} {selected.title}
                    </div>
                    <div className="text-[11px] text-[#37352F]/55 dark:text-white/50 tabular-nums">
                      {new Date(selected.createdAt).toLocaleString('fr-FR')} · Écart actuel :{' '}
                      <span className="text-emerald-700 dark:text-emerald-400">
                        +{diff.addedBlocks}
                      </span>{' '}
                      /{' '}
                      <span className="text-rose-600 dark:text-rose-400">
                        -{diff.removedBlocks}
                      </span>{' '}
                      /{' '}
                      <span className="text-amber-600 dark:text-amber-400">
                        ~{diff.modifiedBlocks}
                      </span>{' '}
                      bloc(s) ({diff.wordDelta >= 0 ? `+${diff.wordDelta}` : diff.wordDelta} mots)
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleDelete(selected.id)}
                      aria-label="Supprimer cette version"
                      className="p-1.5 rounded-md text-[#37352F]/55 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onRestore(selected);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#37352F] dark:bg-white text-white dark:text-[#191919] hover:opacity-90"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Restaurer
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto notion-scroll p-4 space-y-2 text-xs text-[#37352F]/85 dark:text-white/85">
                  {selected.blocks.map((b) => {
                    const text = stripHtml(b.content);
                    return (
                      <div
                        key={b.id}
                        className="px-3 py-2 rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/6 dark:border-white/6"
                      >
                        <div className="text-[10px] font-mono uppercase text-[#37352F]/45 dark:text-white/40 mb-0.5">
                          {b.type}
                        </div>
                        <div className="whitespace-pre-wrap break-words leading-relaxed">
                          {b.type === 'divider'
                            ? '────────'
                            : b.type === 'drawing'
                              ? `Dessin (${b.drawingData?.strokes.length ?? 0} traits)`
                              : b.type === 'table'
                                ? `Tableau (${b.tableData?.headers.length ?? 0} col., ${b.tableData?.rows.length ?? 0} lignes)`
                                : b.type === 'database'
                                  ? `Base « ${b.databaseData?.title ?? 'Base'} » (${b.databaseData?.rows.length ?? 0} fiches)`
                                  : text || '(vide)'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center p-6 text-xs text-[#37352F]/45 dark:text-white/40">
                Sélectionnez une version pour afficher son contenu et ses différences.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
