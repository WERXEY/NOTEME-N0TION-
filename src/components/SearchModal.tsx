import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Cpu,
  FilePlus2,
  Moon,
  Search,
  Settings,
  Sun,
  Trash2,
} from 'lucide-react';
import type { Page } from '../types';
import { formatRelativeDate, searchPages } from '../utils/workspaceLogic';

interface SearchModalProps {
  isOpen: boolean;
  pages: Page[];
  isDark: boolean;
  onClose: () => void;
  onSelectPage: (pageId: string) => void;
  onCreatePage: () => void;
  onOpenAiPanel: () => void;
  onOpenAiSettings: () => void;
  onOpenTrash: () => void;
  onToggleTheme: () => void;
}

export function SearchModal({
  isOpen,
  pages,
  isDark,
  onClose,
  onSelectPage,
  onCreatePage,
  onOpenAiPanel,
  onOpenAiSettings,
  onOpenTrash,
  onToggleTheme,
}: SearchModalProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  const matches = useMemo(() => searchPages(pages, query), [pages, query]);

  if (!isOpen) return null;

  const quickActions = [
    {
      id: 'act_new',
      label: 'Nouvelle page',
      icon: FilePlus2,
      run: () => onCreatePage(),
    },
    {
      id: 'act_ai',
      label: 'Demander à GPT OSS 20B',
      icon: Cpu,
      run: () => onOpenAiPanel(),
    },
    {
      id: 'act_settings',
      label: 'Paramètres GPT OSS 20B',
      icon: Settings,
      run: () => onOpenAiSettings(),
    },
    {
      id: 'act_theme',
      label: isDark ? 'Passer en mode clair' : 'Passer en mode sombre',
      icon: isDark ? Sun : Moon,
      run: () => onToggleTheme(),
    },
    {
      id: 'act_trash',
      label: 'Ouvrir la corbeille',
      icon: Trash2,
      run: () => onOpenTrash(),
    },
  ];

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(matches.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter' && matches[activeIndex]) {
      e.preventDefault();
      onSelectPage(matches[activeIndex].page.id);
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/30 dark:bg-black/60"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Recherche rapide dans l'espace"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full max-w-xl rounded-xl bg-white dark:bg-[#222222] border border-[#37352F]/14 dark:border-white/14 shadow-[0_20px_56px_rgba(15,15,15,0.24)] overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[#37352F]/10 dark:border-white/10">
          <Search className="w-4 h-4 text-[#37352F]/45 dark:text-white/45 shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Rechercher une page, une note ou une fiche…"
            aria-label="Rechercher dans vos pages"
            className="flex-1 bg-transparent text-sm text-[#37352F] dark:text-white placeholder:text-[#37352F]/40 dark:placeholder:text-white/35 focus:outline-none"
          />
          <kbd className="text-[11px] font-mono text-[#37352F]/40 dark:text-white/35">
            Échap
          </kbd>
        </div>

        <div className="max-h-[380px] overflow-y-auto notion-scroll p-2 space-y-3">
          <div>
            <div className="px-2.5 py-1 text-[11px] font-medium text-[#37352F]/45 dark:text-white/40">
              {query.trim() ? `Résultats (${matches.length})` : 'Pages récentes'}
            </div>
            {matches.length === 0 ? (
              <div className="px-3 py-6 text-center text-sm text-[#37352F]/50 dark:text-white/45">
                Aucun résultat pour « {query} ».
              </div>
            ) : (
              matches.map((match, idx) => (
                <button
                  key={match.page.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onSelectPage(match.page.id);
                    onClose();
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-md text-left transition-colors ${
                    idx === activeIndex
                      ? 'bg-[#37352F]/[0.07] dark:bg-white/[0.09]'
                      : 'hover:bg-[#37352F]/[0.04] dark:hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="text-base leading-none mt-0.5 shrink-0" aria-hidden="true">
                      {match.page.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[#37352F] dark:text-white/90 truncate">
                        {match.page.title || 'Sans titre'}
                      </div>
                      <div className="text-[11px] text-[#37352F]/55 dark:text-white/45 truncate">
                        {match.snippet}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] text-[#37352F]/40 dark:text-white/35 whitespace-nowrap shrink-0 tabular-nums">
                    {formatRelativeDate(match.page.updatedAt)}
                  </span>
                </button>
              ))
            )}
          </div>

          {!query.trim() && (
            <div className="pt-2 border-t border-[#37352F]/8 dark:border-white/8">
              <div className="px-2.5 py-1 text-[11px] font-medium text-[#37352F]/45 dark:text-white/40">
                Actions rapides
              </div>
              {quickActions.map((act) => {
                const Icon = act.icon;
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => {
                      act.run();
                      onClose();
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-[13px] text-[#37352F]/80 dark:text-white/80 hover:bg-[#37352F]/[0.05] dark:hover:bg-white/[0.07]"
                  >
                    <Icon className="w-3.5 h-3.5 text-[#37352F]/55 dark:text-white/50" />
                    <span>{act.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
