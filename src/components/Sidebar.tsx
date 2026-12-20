import { useMemo, useState } from 'react';
import type { DragEvent } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  Hash,
  Home,
  Moon,
  Network,
  Plus,
  Search,
  Settings,
  Sparkles,
  Star,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { AIConnectionInfo, AISettings, Page } from '../types';
import { USER_AVATAR } from '../data/covers';
import {
  filterPagesByTag,
  getAllWorkspaceTags,
  getChildPages,
} from '../utils/workspaceLogic';

interface SidebarProps {
  pages: Page[];
  activeMode: 'home' | 'page';
  activePageId: string;
  isDark: boolean;
  isOpen: boolean;
  aiSettings: AISettings;
  aiConnection: AIConnectionInfo;
  trashCount: number;
  onCloseMobile: () => void;
  onGoHome: () => void;
  onSelectPage: (pageId: string) => void;
  onCreatePage: (parentId: string | null) => void;
  onMovePage?: (draggedId: string, targetId: string, position: 'before' | 'after' | 'inside') => void;
  onToggleFavorite: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onOpenSearch: () => void;
  onOpenSemanticSearch?: () => void;
  onOpenGraph?: () => void;
  onOpenAiPanel: () => void;
  onOpenAiSettings: () => void;
  onOpenTrash: () => void;
  onOpenImportExport: () => void;
  onToggleTheme: () => void;
}

export function Sidebar({
  pages,
  activeMode,
  activePageId,
  isDark,
  isOpen,
  aiSettings,
  aiConnection,
  trashCount,
  onCloseMobile,
  onGoHome,
  onSelectPage,
  onCreatePage,
  onMovePage,
  onToggleFavorite,
  onDeletePage,
  onOpenSearch,
  onOpenSemanticSearch,
  onOpenGraph,
  onOpenAiPanel,
  onOpenAiSettings,
  onOpenTrash,
  onOpenImportExport,
  onToggleTheme,
}: SidebarProps) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    page_roadmap: true,
  });
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const [dragPageId, setDragPageId] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{
    targetId: string;
    position: 'before' | 'after' | 'inside';
  } | null>(null);

  const allTags = useMemo(() => getAllWorkspaceTags(pages), [pages]);
  const favorites = pages.filter((p) => !p.isDeleted && p.isFavorite);
  const rootPages = getChildPages(pages, null);
  const filteredPages = activeTagFilter ? filterPagesByTag(pages, activeTagFilter) : null;

  const toggleExpand = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleDragOverRow = (e: DragEvent<HTMLDivElement>, targetId: string) => {
    if (!onMovePage || !dragPageId || dragPageId === targetId) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
    const position: 'before' | 'after' | 'inside' =
      relY < 0.25 ? 'before' : relY > 0.75 ? 'after' : 'inside';
    setDropHint({ targetId, position });
  };

  const handleDropOnRow = (e: DragEvent<HTMLDivElement>, targetId: string) => {
    e.preventDefault();
    if (onMovePage && dragPageId && dropHint && dropHint.targetId === targetId) {
      onMovePage(dragPageId, targetId, dropHint.position);
      if (dropHint.position === 'inside') {
        setExpanded((prev) => ({ ...prev, [targetId]: true }));
      }
    }
    setDragPageId(null);
    setDropHint(null);
  };

  const renderTree = (list: Page[], depth = 0) => {
    return list.map((page) => {
      const children = getChildPages(pages, page.id);
      const hasChildren = children.length > 0;
      const isExpanded = Boolean(expanded[page.id]);
      const isActive = activeMode === 'page' && activePageId === page.id;
      const isDropTarget = dropHint?.targetId === page.id;

      return (
        <div key={page.id}>
          <div
            draggable={Boolean(onMovePage)}
            onDragStart={(e) => {
              setDragPageId(page.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragEnd={() => {
              setDragPageId(null);
              setDropHint(null);
            }}
            onDragOver={(e) => handleDragOverRow(e, page.id)}
            onDragLeave={() => {
              setDropHint((curr) => (curr?.targetId === page.id ? null : curr));
            }}
            onDrop={(e) => handleDropOnRow(e, page.id)}
            style={{ paddingLeft: `${4 + depth * 12}px` }}
            className={`group flex items-center gap-0.5 pr-1 py-1 rounded-md text-[13px] transition-colors ${
              isActive
                ? 'bg-[#37352F]/[0.08] dark:bg-white/[0.1] text-[#37352F] dark:text-white font-medium'
                : 'text-[#37352F]/75 dark:text-white/70 hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]'
            } ${
              isDropTarget && dropHint.position === 'before'
                ? 'border-t-2 border-[#2383E2]'
                : isDropTarget && dropHint.position === 'after'
                  ? 'border-b-2 border-[#2383E2]'
                  : isDropTarget && dropHint.position === 'inside'
                    ? 'ring-1 ring-[#2383E2] bg-[#2383E2]/[0.08]'
                    : ''
            }`}
          >
            <button
              type="button"
              onClick={() => toggleExpand(page.id)}
              aria-label={isExpanded ? `Replier ${page.title}` : `Déplier ${page.title}`}
              className={`w-4 h-4 flex items-center justify-center rounded shrink-0 text-[#37352F]/40 dark:text-white/40 hover:bg-[#37352F]/10 dark:hover:bg-white/10 ${
                hasChildren ? 'opacity-100' : 'opacity-0 group-hover:opacity-60'
              }`}
            >
              {isExpanded ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectPage(page.id);
                onCloseMobile();
              }}
              className="flex-1 min-w-0 flex items-center gap-2 py-0.5 text-left"
            >
              <span className="text-sm leading-none shrink-0" aria-hidden="true">
                {page.icon}
              </span>
              <span className="truncate">{page.title || 'Sans titre'}</span>
            </button>

            <div className="hidden group-hover:flex items-center shrink-0">
              <button
                type="button"
                onClick={() => onToggleFavorite(page.id)}
                aria-label={
                  page.isFavorite
                    ? `Retirer ${page.title} des favoris`
                    : `Ajouter ${page.title} aux favoris`
                }
                className="p-1 rounded hover:bg-[#37352F]/10 dark:hover:bg-white/10 text-[#37352F]/50 dark:text-white/50"
              >
                <Star
                  className={`w-3 h-3 ${
                    page.isFavorite ? 'fill-amber-400 text-amber-500' : ''
                  }`}
                />
              </button>
              <button
                type="button"
                onClick={() => {
                  setExpanded((prev) => ({ ...prev, [page.id]: true }));
                  onCreatePage(page.id);
                }}
                aria-label={`Créer une sous-page dans ${page.title}`}
                className="p-1 rounded hover:bg-[#37352F]/10 dark:hover:bg-white/10 text-[#37352F]/50 dark:text-white/50"
              >
                <Plus className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onDeletePage(page.id)}
                aria-label={`Mettre ${page.title} à la corbeille`}
                className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-950/50 text-[#37352F]/50 dark:text-white/50 hover:text-rose-600"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>

          {hasChildren && isExpanded && (
            <div className="mt-0.5">{renderTree(children, depth + 1)}</div>
          )}
        </div>
      );
    });
  };

  const connectionLabel =
    aiConnection.status === 'connected'
      ? `Connecté · ${aiConnection.latencyMs ?? 0} ms`
      : aiConnection.status === 'checking'
        ? 'Vérification…'
        : aiConnection.status === 'error'
          ? 'Hors ligne'
          : 'Local · Non vérifié';

  return (
    <>
      {/* Voile mobile */}
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/30 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Navigation de l'espace de travail"
        className={`fixed lg:static inset-y-0 left-0 z-40 w-[268px] shrink-0 bg-[#F7F7F5] dark:bg-[#202020] border-r border-[#37352F]/9 dark:border-white/9 flex flex-col transition-transform duration-200 ${
          isOpen
            ? 'translate-x-0'
            : '-translate-x-full lg:translate-x-0 lg:hidden'
        }`}
      >
        {/* En-tête espace */}
        <div className="h-12 px-3 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              onGoHome();
              onCloseMobile();
            }}
            className="flex items-center gap-2 min-w-0 px-1.5 py-1 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.06] transition-colors"
          >
            <div className="w-5 h-5 rounded overflow-hidden shrink-0 bg-[#37352F]/10">
              <img
                src={USER_AVATAR}
                alt="Portrait du propriétaire de l'espace"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <span className="text-[13px] font-semibold text-[#37352F] dark:text-white/90 truncate">
              Atelier Notes
            </span>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => onCreatePage(null)}
              aria-label="Nouvelle page"
              title="Nouvelle page"
              className="p-1.5 rounded-md text-[#37352F]/60 dark:text-white/60 hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.08]"
            >
              <Plus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Fermer le menu latéral"
              className="p-1.5 rounded-md lg:hidden text-[#37352F]/60 dark:text-white/60 hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.08]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Actions principales */}
        <div className="px-2 pb-2 space-y-0.5 shrink-0">
          <button
            type="button"
            onClick={onOpenSearch}
            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-[13px] text-[#37352F]/75 dark:text-white/70 hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Recherche rapide</span>
            </span>
            <kbd className="text-[10px] font-mono text-[#37352F]/40 dark:text-white/35 shrink-0">
              Ctrl K
            </kbd>
          </button>

          <button
            type="button"
            onClick={() => {
              onGoHome();
              onCloseMobile();
            }}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[13px] transition-colors ${
              activeMode === 'home'
                ? 'bg-[#37352F]/[0.08] dark:bg-white/[0.1] text-[#37352F] dark:text-white font-medium'
                : 'text-[#37352F]/75 dark:text-white/70 hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]'
            }`}
          >
            <Home className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Accueil</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenAiPanel();
              onCloseMobile();
            }}
            className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-[13px] text-[#37352F]/85 dark:text-white/85 hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Cpu className="w-3.5 h-3.5 shrink-0 text-[#2383E2] dark:text-[#3D98F0]" />
              <span className="truncate">Demander à GPT OSS</span>
            </span>
            <kbd className="text-[10px] font-mono text-[#37352F]/40 dark:text-white/35 shrink-0">
              Ctrl J
            </kbd>
          </button>

          {onOpenSemanticSearch && (
            <button
              type="button"
              onClick={() => {
                onOpenSemanticSearch();
                onCloseMobile();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[13px] text-[#37352F]/75 dark:text-white/70 hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#2383E2] dark:text-[#58A6F5]" />
              <span className="truncate">Recherche sémantique</span>
            </button>
          )}

          {onOpenGraph && (
            <button
              type="button"
              onClick={() => {
                onOpenGraph();
                onCloseMobile();
              }}
              className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[13px] text-[#37352F]/75 dark:text-white/70 hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
            >
              <Network className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Graphe & liens</span>
            </button>
          )}
        </div>

        {/* Arborescence scrollable */}
        <div className="flex-1 overflow-y-auto notion-scroll px-2 py-2 space-y-4">
          {favorites.length > 0 && (
            <div>
              <div className="px-2.5 mb-1 text-[11px] font-medium text-[#37352F]/45 dark:text-white/40">
                Favoris
              </div>
              <div className="space-y-0.5">
                {favorites.map((page) => {
                  const isActive = activeMode === 'page' && activePageId === page.id;
                  return (
                    <button
                      key={page.id}
                      type="button"
                      onClick={() => {
                        onSelectPage(page.id);
                        onCloseMobile();
                      }}
                      className={`w-full flex items-center gap-2 px-2.5 py-1 rounded-md text-[13px] text-left transition-colors ${
                        isActive
                          ? 'bg-[#37352F]/[0.08] dark:bg-white/[0.1] text-[#37352F] dark:text-white font-medium'
                          : 'text-[#37352F]/75 dark:text-white/70 hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="text-sm leading-none shrink-0" aria-hidden="true">
                        {page.icon}
                      </span>
                      <span className="truncate">{page.title || 'Sans titre'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {allTags.length > 0 && (
            <div>
              <div className="px-2.5 mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-medium text-[#37352F]/45 dark:text-white/40">
                  Étiquettes
                </span>
                {activeTagFilter && (
                  <button
                    type="button"
                    onClick={() => setActiveTagFilter(null)}
                    className="text-[10px] text-[#2383E2] dark:text-[#58A6F5] hover:underline"
                  >
                    Effacer
                  </button>
                )}
              </div>
              <div className="px-2 flex flex-wrap gap-1">
                {allTags.slice(0, 12).map((item) => (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() =>
                      setActiveTagFilter((prev) => (prev === item.tag ? null : item.tag))
                    }
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10.5px] transition-colors ${
                      activeTagFilter === item.tag
                        ? 'bg-[#2383E2] text-white font-medium'
                        : 'bg-[#37352F]/[0.05] dark:bg-white/[0.06] text-[#37352F]/70 dark:text-white/65 hover:bg-[#37352F]/[0.1]'
                    }`}
                  >
                    <Hash className="w-2.5 h-2.5" />
                    {item.tag}
                    <span className="opacity-60 ml-0.5 tabular-nums">{item.count}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="px-2.5 mb-1 flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#37352F]/45 dark:text-white/40">
                {activeTagFilter ? `Pages · #${activeTagFilter}` : 'Pages privées'}
              </span>
              <button
                type="button"
                onClick={() => onCreatePage(null)}
                aria-label="Ajouter une page racine"
                className="p-0.5 rounded text-[#37352F]/45 dark:text-white/40 hover:bg-[#37352F]/10 dark:hover:bg-white/10"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
            {filteredPages ? (
              <div className="space-y-0.5">
                {filteredPages.map((page) => {
                  const isActive = activeMode === 'page' && activePageId === page.id;
                  return (
                    <button
                      key={page.id}
                      type="button"
                      onClick={() => {
                        onSelectPage(page.id);
                        onCloseMobile();
                      }}
                      className={`w-full flex items-center gap-2 px-2.5 py-1 rounded-md text-[13px] text-left transition-colors ${
                        isActive
                          ? 'bg-[#37352F]/[0.08] dark:bg-white/[0.1] text-[#37352F] dark:text-white font-medium'
                          : 'text-[#37352F]/75 dark:text-white/70 hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="text-sm leading-none shrink-0" aria-hidden="true">
                        {page.icon}
                      </span>
                      <span className="truncate">{page.title || 'Sans titre'}</span>
                    </button>
                  );
                })}
                {filteredPages.length === 0 && (
                  <p className="px-2.5 py-2 text-[11px] text-[#37352F]/45 dark:text-white/40">
                    Aucune page avec cette étiquette.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-0.5">{renderTree(rootPages)}</div>
            )}
          </div>
        </div>

        {/* Pied de barre latérale : Paramètres GPT OSS 20B & utilitaires */}
        <div className="p-2 border-t border-[#37352F]/9 dark:border-white/9 space-y-0.5 shrink-0">
          <button
            type="button"
            onClick={onOpenAiSettings}
            className="w-full flex items-start gap-2 px-2.5 py-2 rounded-md text-left hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06] transition-colors"
          >
            <Settings className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#37352F]/60 dark:text-white/60" />
            <span className="min-w-0 flex-1">
              <span className="block text-[12px] font-medium text-[#37352F] dark:text-white/90 truncate">
                {aiSettings.model || 'GPT OSS 20B'}
              </span>
              <span
                className={`block text-[11px] tabular-nums truncate ${
                  aiConnection.status === 'connected'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : aiConnection.status === 'error'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-[#37352F]/50 dark:text-white/45'
                }`}
              >
                {connectionLabel}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenImportExport}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[13px] text-[#37352F]/70 dark:text-white/65 hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Importer / Exporter</span>
          </button>

          <div className="flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={onOpenTrash}
              className="flex-1 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-[13px] text-[#37352F]/70 dark:text-white/65 hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Corbeille</span>
              </span>
              {trashCount > 0 && (
                <span className="text-[11px] tabular-nums text-[#37352F]/50 dark:text-white/45">
                  {trashCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Passer en mode clair' : 'Passer en mode sombre'}
              title={isDark ? 'Mode clair' : 'Mode sombre'}
              className="p-2 rounded-md text-[#37352F]/65 dark:text-white/65 hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] shrink-0"
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
