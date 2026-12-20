import { useEffect, useRef, useState } from 'react';
import {
  ClipboardList,
  Columns2,
  Command,
  Copy,
  Cpu,
  Download,
  FileCode2,
  FileText,
  FileUp,
  Globe,
  GraduationCap,
  History,
  LayoutTemplate,
  ListTree,
  Lock,
  Maximize2,
  Menu,
  Mic,
  Minimize2,
  MoreHorizontal,
  Printer,
  Star,
  Trash2,
  Unlock,
} from 'lucide-react';
import type { Page, PageFont } from '../types';
import { buildBreadcrumbs, formatRelativeDate } from '../utils/workspaceLogic';

interface TopBarProps {
  pages: Page[];
  activeMode: 'home' | 'page';
  activePage: Page | null;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onSelectPage: (pageId: string) => void;
  onOpenAiPanel: () => void;
  onOpenVoiceModal?: () => void;
  onOpenDocumentImport?: () => void;
  onOpenMeetingMinutes?: () => void;
  onOpenFlashcards?: () => void;
  onOpenWebClipper?: () => void;
  onOpenVersionHistory?: () => void;
  onOpenCommandPalette?: () => void;
  onToggleToc?: () => void;
  tocOpen?: boolean;
  onToggleSplitView?: () => void;
  splitViewOpen?: boolean;
  onSaveAsTemplate?: (page: Page) => void;
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
  onToggleFavorite: (pageId: string) => void;
  onUpdatePage: (pageId: string, patch: Partial<Page>) => void;
  onDuplicatePage: (pageId: string) => void;
  onExportMarkdown: (page: Page) => void;
  onExportHtml?: (page: Page) => void;
  onExportPdf?: (page: Page) => void;
  onExportDocx?: (page: Page) => void;
  onDeletePage: (pageId: string) => void;
}

export function TopBar({
  pages,
  activeMode,
  activePage,
  sidebarOpen,
  onToggleSidebar,
  onSelectPage,
  onOpenAiPanel,
  onOpenVoiceModal,
  onOpenDocumentImport,
  onOpenMeetingMinutes,
  onOpenFlashcards,
  onOpenWebClipper,
  onOpenVersionHistory,
  onOpenCommandPalette,
  onToggleToc,
  tocOpen = false,
  onToggleSplitView,
  splitViewOpen = false,
  onSaveAsTemplate,
  focusMode = false,
  onToggleFocusMode,
  onToggleFavorite,
  onUpdatePage,
  onDuplicatePage,
  onExportMarkdown,
  onExportHtml,
  onExportPdf,
  onExportDocx,
  onDeletePage,
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  const breadcrumbs =
    activeMode === 'page' && activePage ? buildBreadcrumbs(pages, activePage.id) : [];

  return (
    <header className="h-12 px-3 sm:px-4 flex items-center justify-between gap-4 border-b border-[#37352F]/7 dark:border-white/7 bg-white dark:bg-[#191919] shrink-0">
      {/* Gauche : bouton sidebar + fil d'Ariane */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? 'Masquer la barre latérale' : 'Afficher la barre latérale'}
          className="p-1.5 rounded-md text-[#37352F]/65 dark:text-white/65 hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] shrink-0"
        >
          <Menu className="w-4 h-4" />
        </button>

        {activeMode === 'home' ? (
          <span className="text-[13px] font-medium text-[#37352F] dark:text-white/90 truncate">
            Accueil
          </span>
        ) : (
          <nav
            aria-label="Fil d'Ariane"
            className="flex items-center gap-1 min-w-0 overflow-hidden text-[13px]"
          >
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <div key={crumb.id} className="flex items-center gap-1 min-w-0">
                  {idx > 0 && (
                    <span
                      aria-hidden="true"
                      className="text-[#37352F]/35 dark:text-white/30 shrink-0"
                    >
                      /
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectPage(crumb.id)}
                    className={`inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.07] ${
                      breadcrumbs.length === 1 ? 'max-w-[360px]' : 'max-w-[200px]'
                    } truncate transition-colors ${
                      isLast
                        ? 'text-[#37352F] dark:text-white/90 font-medium'
                        : 'text-[#37352F]/60 dark:text-white/55'
                    }`}
                  >
                    <span aria-hidden="true" className="shrink-0">
                      {crumb.icon}
                    </span>
                    <span className="truncate">{crumb.title || 'Sans titre'}</span>
                  </button>
                </div>
              );
            })}
          </nav>
        )}
      </div>

      {/* Droite : date + GPT OSS + favori + menu page */}
      <div className="flex items-center gap-1.5 shrink-0">
        {activeMode === 'page' && activePage && (
          <span className="hidden md:inline text-xs text-[#37352F]/45 dark:text-white/40 tabular-nums whitespace-nowrap shrink-0 mr-1">
            Modifié {formatRelativeDate(activePage.updatedAt).toLowerCase()}
          </span>
        )}

        {onOpenDocumentImport && (
          <button
            type="button"
            onClick={onOpenDocumentImport}
            aria-label="Importer un document (PDF, DOCX, PPTX, CSV, OCR)"
            title="Importer un document (PDF, DOCX, PPTX, CSV, OCR)"
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs text-[#37352F]/70 dark:text-white/70 hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] whitespace-nowrap shrink-0 transition-colors"
          >
            <FileUp className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Importer</span>
          </button>
        )}

        {onOpenVoiceModal && (
          <button
            type="button"
            onClick={onOpenVoiceModal}
            aria-label="Transcription vocale locale (Whisper)"
            title="Transcription vocale locale (Whisper)"
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-xs text-[#37352F]/70 dark:text-white/70 hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] whitespace-nowrap shrink-0 transition-colors"
          >
            <Mic className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Voix</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenAiPanel}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#2383E2] dark:text-[#58A6F5] hover:bg-[#2383E2]/[0.08] dark:hover:bg-[#3D98F0]/15 whitespace-nowrap shrink-0 transition-colors"
        >
          <Cpu className="w-3.5 h-3.5" />
          <span>GPT OSS</span>
        </button>

        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label="Ouvrir la palette de commandes (Ctrl+Shift+P)"
            title="Palette de commandes (Ctrl+Shift+P)"
            className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/65 dark:text-white/65 shrink-0"
          >
            <Command className="w-4 h-4" />
          </button>
        )}

        {activeMode === 'page' && activePage && (
          <>
            {onToggleToc && (
              <button
                type="button"
                onClick={onToggleToc}
                aria-label="Afficher ou masquer la table des matières"
                title="Table des matières"
                className={`p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] shrink-0 ${
                  tocOpen ? 'text-[#2383E2] dark:text-[#58A6F5]' : 'text-[#37352F]/65 dark:text-white/65'
                }`}
              >
                <ListTree className="w-4 h-4" />
              </button>
            )}

            {onToggleSplitView && (
              <button
                type="button"
                onClick={onToggleSplitView}
                aria-label={splitViewOpen ? 'Fermer la vue scindée' : 'Ouvrir en vue scindée'}
                title="Vue scindée (2 pages côte à côte)"
                className={`hidden md:inline-flex p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] shrink-0 ${
                  splitViewOpen ? 'text-[#2383E2] dark:text-[#58A6F5]' : 'text-[#37352F]/65 dark:text-white/65'
                }`}
              >
                <Columns2 className="w-4 h-4" />
              </button>
            )}

            {onToggleFocusMode && (
              <button
                type="button"
                onClick={onToggleFocusMode}
                aria-label={focusMode ? 'Quitter le mode focus' : 'Activer le mode focus'}
                title={focusMode ? 'Quitter le mode focus' : 'Mode focus & Pomodoro'}
                className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/65 dark:text-white/65 shrink-0"
              >
                {focusMode ? (
                  <Minimize2 className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5]" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            )}

            {onOpenVersionHistory && (
              <button
                type="button"
                onClick={onOpenVersionHistory}
                aria-label="Historique des versions"
                title="Historique des versions"
                className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/65 dark:text-white/65 shrink-0"
              >
                <History className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleFavorite(activePage.id)}
              aria-label={
                activePage.isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'
              }
              className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/65 dark:text-white/65 shrink-0"
            >
              <Star
                className={`w-4 h-4 ${
                  activePage.isFavorite ? 'fill-amber-400 text-amber-500' : ''
                }`}
              />
            </button>

            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="Options de la page"
                aria-expanded={menuOpen}
                className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/65 dark:text-white/65 shrink-0"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-1.5 w-60 rounded-lg bg-white dark:bg-[#252525] border border-[#37352F]/12 dark:border-white/12 shadow-[0_12px_32px_rgba(15,15,15,0.16)] p-2 z-50 text-[13px]">
                  <div className="px-2 py-1 text-[11px] font-medium text-[#37352F]/50 dark:text-white/45">
                    Style de police
                  </div>
                  <div className="grid grid-cols-3 gap-1 mb-2">
                    {(
                      [
                        { id: 'sans', label: 'Sans', sample: 'Ag', cls: 'font-notion-sans' },
                        { id: 'serif', label: 'Serif', sample: 'Ag', cls: 'font-notion-serif' },
                        { id: 'mono', label: 'Mono', sample: 'Ag', cls: 'font-notion-mono' },
                      ] as Array<{ id: PageFont; label: string; sample: string; cls: string }>
                    ).map((f) => {
                      const active = activePage.font === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => onUpdatePage(activePage.id, { font: f.id })}
                          className={`py-1.5 rounded-md flex flex-col items-center transition-colors ${
                            active
                              ? 'bg-[#2383E2]/12 text-[#2383E2] dark:bg-[#3D98F0]/20 dark:text-[#58A6F5]'
                              : 'hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06] text-[#37352F]/80 dark:text-white/80'
                          }`}
                        >
                          <span className={`text-base font-semibold ${f.cls}`}>{f.sample}</span>
                          <span className="text-[11px]">{f.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="h-px bg-[#37352F]/8 dark:bg-white/8 my-1.5" />

                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePage(activePage.id, { smallText: !activePage.smallText })
                    }
                    className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
                  >
                    <span>Petit texte</span>
                    <span className="text-xs text-[#37352F]/50 dark:text-white/45">
                      {activePage.smallText ? 'Activé' : 'Désactivé'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePage(activePage.id, { fullWidth: !activePage.fullWidth })
                    }
                    className="w-full flex items-center justify-between px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
                  >
                    <span>Pleine largeur</span>
                    <span className="text-xs text-[#37352F]/50 dark:text-white/45">
                      {activePage.fullWidth ? 'Activée' : 'Standard'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdatePage(activePage.id, { locked: !activePage.locked })
                    }
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
                  >
                    {activePage.locked ? (
                      <Unlock className="w-3.5 h-3.5" />
                    ) : (
                      <Lock className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {activePage.locked ? 'Déverrouiller la page' : 'Verrouiller la page'}
                    </span>
                  </button>

                  <div className="h-px bg-[#37352F]/8 dark:bg-white/8 my-1.5" />

                  {onOpenMeetingMinutes && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenMeetingMinutes();
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
                    >
                      <ClipboardList className="w-3.5 h-3.5 text-[#2383E2] dark:text-[#58A6F5]" />
                      <span>Compte rendu de réunion</span>
                    </button>
                  )}

                  {onOpenFlashcards && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenFlashcards();
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
                    >
                      <GraduationCap className="w-3.5 h-3.5 text-[#2383E2] dark:text-[#58A6F5]" />
                      <span>Flashcards & Quiz</span>
                    </button>
                  )}

                  {onOpenWebClipper && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenWebClipper();
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
                    >
                      <Globe className="w-3.5 h-3.5 text-[#2383E2] dark:text-[#58A6F5]" />
                      <span>Clip web</span>
                    </button>
                  )}

                  <div className="h-px bg-[#37352F]/8 dark:bg-white/8 my-1.5" />

                  <button
                    type="button"
                    onClick={() => {
                      onDuplicatePage(activePage.id);
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Dupliquer</span>
                  </button>

                  {onSaveAsTemplate && (
                    <button
                      type="button"
                      onClick={() => {
                        onSaveAsTemplate(activePage);
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
                    >
                      <LayoutTemplate className="w-3.5 h-3.5" />
                      <span>Enregistrer comme modèle</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onExportMarkdown(activePage);
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Exporter en Markdown (.md)</span>
                  </button>

                  {onExportHtml && (
                    <button
                      type="button"
                      onClick={() => {
                        onExportHtml(activePage);
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
                    >
                      <FileCode2 className="w-3.5 h-3.5" />
                      <span>Exporter en HTML (.html)</span>
                    </button>
                  )}

                  {onExportPdf && (
                    <button
                      type="button"
                      onClick={() => {
                        onExportPdf(activePage);
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Exporter / Imprimer PDF</span>
                    </button>
                  )}

                  {onExportDocx && (
                    <button
                      type="button"
                      onClick={() => {
                        onExportDocx(activePage);
                        setMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06]"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Exporter en Word (.docx)</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onDeletePage(activePage.id);
                      setMenuOpen(false);
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Déplacer dans la corbeille</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </header>
  );
}
