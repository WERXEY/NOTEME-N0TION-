import { useMemo, useState } from 'react';
import { ArrowRight, Calendar, CalendarClock, CheckSquare, Cpu, FilePlus2, GraduationCap, Hash, Settings, Trash2 } from 'lucide-react';
import type { AIConnectionInfo, AISettings, Page, TemplateDef } from '../types';
import { TEMPLATES } from '../data/seedData';
import { WritingStatsCard, type CustomPageTemplate } from '../features/workspace-power';
import {
  extractAllTodos,
  filterPagesByTag,
  formatRelativeDate,
  getAllWorkspaceTags,
} from '../utils/workspaceLogic';

interface HomeViewProps {
  pages: Page[];
  aiSettings: AISettings;
  aiConnection: AIConnectionInfo;
  dueFlashcardsCount?: number;
  customTemplates?: CustomPageTemplate[];
  onOpenFlashcardsReview?: () => void;
  onOpenDailyNote?: () => void;
  onOpenUpcoming?: () => void;
  onUseCustomTemplate?: (tpl: CustomPageTemplate) => void;
  onDeleteCustomTemplate?: (tplId: string) => void;
  onSelectPage: (pageId: string) => void;
  onCreatePage: () => void;
  onCreateFromTemplate: (tpl: TemplateDef) => void;
  onToggleTodo: (pageId: string, blockId: string, checked: boolean) => void;
  onOpenAiPanel: () => void;
  onOpenAiSettings: () => void;
}

export function HomeView({
  pages,
  aiSettings,
  aiConnection,
  dueFlashcardsCount = 0,
  customTemplates = [],
  onOpenFlashcardsReview,
  onOpenDailyNote,
  onOpenUpcoming,
  onUseCustomTemplate,
  onDeleteCustomTemplate,
  onSelectPage,
  onCreatePage,
  onCreateFromTemplate,
  onToggleTodo,
  onOpenAiPanel,
  onOpenAiSettings,
}: HomeViewProps) {
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const allTags = useMemo(() => getAllWorkspaceTags(pages), [pages]);

  const recentPages = filterPagesByTag(pages, selectedTag)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 6);

  const todos = extractAllTodos(pages);
  const openTodos = todos.filter((t) => !t.checked);
  const doneCount = todos.length - openTodos.length;

  const hour = new Date().getHours();
  const greeting = hour < 18 ? 'Bonjour' : 'Bonsoir';

  return (
    <div className="flex-1 overflow-y-auto notion-scroll bg-white dark:bg-[#191919]">
      <div className="max-w-[960px] mx-auto px-6 sm:px-12 py-12 space-y-12">
        {/* En-tête de bienvenue */}
        <section className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[clamp(1.85rem,3vw,2.25rem)] font-bold tracking-[-0.02em] text-[#37352F] dark:text-white text-balance">
              {greeting}, prêt à avancer ?
            </h1>
            <p className="mt-1.5 text-sm text-[#37352F]/60 dark:text-white/55">
              {recentPages.length} page{recentPages.length > 1 ? 's' : ''} active
              {recentPages.length > 1 ? 's' : ''} · {openTodos.length} tâche
              {openTodos.length > 1 ? 's' : ''} ouverte{openTodos.length > 1 ? 's' : ''} ·
              Modèle local <span className="font-mono text-xs">{aiSettings.model}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenDailyNote && (
              <button
                type="button"
                onClick={onOpenDailyNote}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium border border-[#37352F]/15 dark:border-white/15 hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06] whitespace-nowrap shrink-0 transition-colors"
              >
                <Calendar className="w-3.5 h-3.5" />
                Note du jour
              </button>
            )}
            {onOpenUpcoming && (
              <button
                type="button"
                onClick={onOpenUpcoming}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium border border-[#37352F]/15 dark:border-white/15 hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.06] whitespace-nowrap shrink-0 transition-colors"
              >
                <CalendarClock className="w-3.5 h-3.5" />
                Échéances (.ics)
              </button>
            )}
            <button
              type="button"
              onClick={onCreatePage}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium bg-[#37352F] dark:bg-white text-white dark:text-[#191919] hover:opacity-90 whitespace-nowrap shrink-0 transition-opacity"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              Nouvelle page
            </button>
            <button
              type="button"
              onClick={onOpenAiPanel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium text-[#2383E2] dark:text-[#58A6F5] border border-[#2383E2]/25 dark:border-[#3D98F0]/30 hover:bg-[#2383E2]/[0.06] whitespace-nowrap shrink-0 transition-colors"
            >
              <Cpu className="w-3.5 h-3.5" />
              Ouvrir GPT OSS
            </button>
          </div>
        </section>

        <WritingStatsCard pages={pages} />

        {/* Rappel des flashcards dues */}
        {dueFlashcardsCount > 0 && onOpenFlashcardsReview && (
          <section className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg border border-[#2383E2]/25 dark:border-[#3D98F0]/30 bg-[#F4F8FD] dark:bg-[#1C2530]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#2383E2]/12 dark:bg-[#3D98F0]/20 flex items-center justify-center shrink-0">
                <GraduationCap className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5]" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#37352F] dark:text-white">
                  {dueFlashcardsCount} flashcard{dueFlashcardsCount > 1 ? 's' : ''} à réviser aujourd’hui
                </div>
                <div className="text-[11px] text-[#37352F]/60 dark:text-white/55">
                  Reprenez votre session espacée locale pour consolider vos notes.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenFlashcardsReview}
              className="px-3 py-1.5 rounded-md text-xs font-medium bg-[#2383E2] hover:bg-[#1A6FC4] text-white whitespace-nowrap shrink-0"
            >
              Réviser maintenant
            </button>
          </section>
        )}

        {/* Pages récentes + filtre par étiquettes */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#37352F]/75 dark:text-white/75">
              Consultées récemment
            </h2>
            {allTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedTag(null)}
                  className={`px-2 py-0.5 rounded text-[11px] transition-colors ${
                    !selectedTag
                      ? 'bg-[#37352F] dark:bg-white text-white dark:text-[#191919] font-medium'
                      : 'bg-[#37352F]/[0.05] dark:bg-white/[0.06] text-[#37352F]/65 dark:text-white/60 hover:bg-[#37352F]/[0.1]'
                  }`}
                >
                  Toutes
                </button>
                {allTags.slice(0, 8).map((item) => (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() =>
                      setSelectedTag((prev) => (prev === item.tag ? null : item.tag))
                    }
                    className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded text-[11px] transition-colors ${
                      selectedTag === item.tag
                        ? 'bg-[#2383E2] text-white font-medium'
                        : 'bg-[#37352F]/[0.05] dark:bg-white/[0.06] text-[#37352F]/70 dark:text-white/65 hover:bg-[#37352F]/[0.1]'
                    }`}
                  >
                    <Hash className="w-2.5 h-2.5" />
                    {item.tag}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {recentPages.map((page) => (
              <button
                key={page.id}
                type="button"
                onClick={() => onSelectPage(page.id)}
                className="group text-left rounded-lg border border-[#37352F]/10 dark:border-white/10 bg-[#FAFAF9] dark:bg-[#222222] hover:border-[#37352F]/22 dark:hover:border-white/22 overflow-hidden transition-colors"
              >
                <div className="h-14 w-full bg-[#EFEFEC] dark:bg-[#2B2B2B] overflow-hidden">
                  {page.cover ? (
                    page.cover.startsWith('/') || page.cover.startsWith('http') ? (
                      <img
                        src={page.cover}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full" style={{ background: page.cover }} />
                    )
                  ) : null}
                </div>
                <div className="p-3.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-base leading-none shrink-0" aria-hidden="true">
                      {page.icon}
                    </span>
                    <span className="text-[13.5px] font-semibold text-[#37352F] dark:text-white/90 truncate">
                      {page.title || 'Sans titre'}
                    </span>
                  </div>
                  <div className="mt-1.5 text-[11px] text-[#37352F]/50 dark:text-white/45 tabular-nums">
                    Modifié {formatRelativeDate(page.updatedAt).toLowerCase()}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Tâches en cours + État du modèle local */}
        <section className="grid grid-cols-1 lg:grid-cols-[1.5fr_1fr] gap-8">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#37352F]/75 dark:text-white/75 flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-[#37352F]/50 dark:text-white/50" />
                Tâches de l’espace
              </h2>
              <span className="text-xs text-[#37352F]/45 dark:text-white/40 tabular-nums">
                {doneCount}/{todos.length} terminées
              </span>
            </div>

            {openTodos.length === 0 ? (
              <div className="p-6 rounded-lg border border-[#37352F]/10 dark:border-white/10 text-sm text-[#37352F]/55 dark:text-white/50">
                Toutes vos tâches sont cochées.
              </div>
            ) : (
              <div className="divide-y divide-[#37352F]/8 dark:divide-white/8 border border-[#37352F]/10 dark:border-white/10 rounded-lg">
                {openTodos.slice(0, 7).map((todo) => (
                  <div
                    key={`${todo.pageId}_${todo.blockId}`}
                    className="flex items-start gap-3 px-4 py-2.5 hover:bg-[#37352F]/[0.02] dark:hover:bg-white/[0.025]"
                  >
                    <input
                      type="checkbox"
                      checked={todo.checked}
                      aria-label={todo.text}
                      onChange={(e) => onToggleTodo(todo.pageId, todo.blockId, e.target.checked)}
                      className="mt-1 w-4 h-4 rounded accent-[#2383E2] cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] text-[#37352F] dark:text-white/90 leading-snug">
                        {todo.text}
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectPage(todo.pageId)}
                        className="mt-0.5 text-[11px] text-[#37352F]/50 dark:text-white/45 hover:text-[#2383E2] truncate"
                      >
                        {todo.pageIcon} {todo.pageTitle}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-[#37352F]/75 dark:text-white/75 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5]" />
              IA locale GPT OSS 20B
            </h2>
            <div className="p-5 rounded-lg border border-[#37352F]/10 dark:border-white/10 bg-[#FAFAF9] dark:bg-[#222222] space-y-4">
              <div className="space-y-1">
                <div className="text-xs text-[#37352F]/55 dark:text-white/50">
                  Moteur configuré
                </div>
                <div className="text-sm font-semibold text-[#37352F] dark:text-white font-mono">
                  {aiSettings.model}
                </div>
                <div className="text-xs text-[#37352F]/55 dark:text-white/50 font-mono truncate">
                  {aiSettings.baseUrl}
                </div>
              </div>

              <div className="pt-3 border-t border-[#37352F]/8 dark:border-white/8 text-xs">
                <span className="text-[#37352F]/55 dark:text-white/50">État : </span>
                <span
                  className={`font-medium ${
                    aiConnection.status === 'connected'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : aiConnection.status === 'error'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-[#37352F]/80 dark:text-white/80'
                  }`}
                >
                  {aiConnection.status === 'connected'
                    ? `Connecté (${aiConnection.latencyMs ?? 0} ms)`
                    : aiConnection.status === 'error'
                      ? 'Serveur local hors ligne'
                      : 'Non vérifié'}
                </span>
              </div>

              <button
                type="button"
                onClick={onOpenAiSettings}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md text-xs font-medium bg-white dark:bg-[#2C2C2C] border border-[#37352F]/12 dark:border-white/12 hover:bg-[#EFEFEC] dark:hover:bg-[#353535] transition-colors"
              >
                <Settings className="w-3.5 h-3.5" />
                Configurer et tester la connexion
              </button>
            </div>
          </div>
        </section>

        {/* Modèles prêts à l'emploi + modèles personnels */}
        <section className="space-y-4">
          <h2 className="text-sm font-semibold text-[#37352F]/75 dark:text-white/75">
            Démarrer à partir d’un modèle
          </h2>
          {customTemplates.length > 0 && onUseCustomTemplate && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-2">
              {customTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="group relative text-left p-4 rounded-lg border border-blue-500/25 bg-blue-50/30 dark:bg-blue-950/15 hover:border-blue-500/50 transition-colors flex flex-col justify-between gap-3"
                >
                  {onDeleteCustomTemplate && (
                    <button
                      type="button"
                      onClick={() => onDeleteCustomTemplate(tpl.id)}
                      aria-label={`Supprimer le modèle ${tpl.title}`}
                      className="absolute right-2 top-2 p-1 rounded opacity-0 group-hover:opacity-100 text-rose-500 hover:bg-rose-500/10 transition-opacity"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onUseCustomTemplate(tpl)}
                    className="text-left flex-1"
                  >
                    <span className="text-2xl leading-none" aria-hidden="true">
                      {tpl.icon}
                    </span>
                    <div className="mt-2.5 text-[13.5px] font-semibold text-[#37352F] dark:text-white/90 truncate">
                      {tpl.title}
                    </div>
                    <p className="mt-1 text-xs text-[#37352F]/55 dark:text-white/50">
                      Modèle perso · {tpl.blocks.length} blocs
                    </p>
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onCreateFromTemplate(tpl)}
                className="group text-left p-4 rounded-lg border border-[#37352F]/10 dark:border-white/10 hover:border-[#37352F]/25 dark:hover:border-white/25 hover:bg-[#FAFAF9] dark:hover:bg-[#222222] transition-colors flex flex-col justify-between gap-3"
              >
                <div>
                  <span className="text-2xl leading-none" aria-hidden="true">
                    {tpl.icon}
                  </span>
                  <div className="mt-2.5 text-[13.5px] font-semibold text-[#37352F] dark:text-white/90">
                    {tpl.title}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#37352F]/55 dark:text-white/50">
                    {tpl.description}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2383E2] dark:text-[#58A6F5]">
                  Utiliser
                  <ArrowRight className="w-3 h-3 transition-transform group-hover:translate-x-0.5" />
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
