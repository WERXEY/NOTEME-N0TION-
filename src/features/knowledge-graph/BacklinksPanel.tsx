import { ArrowDownLeft, ArrowUpRight, Link2, Network, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { Page } from '../../types';
import { getPageConnections } from './graphLogic';

interface BacklinksPanelProps {
  page: Page;
  allPages: Page[];
  locked: boolean;
  onSelectPage: (pageId: string) => void;
  onInsertWikiLink: (targetTitle: string) => void;
  onCreatePageFromLink: (title: string) => void;
  onOpenGraph: () => void;
}

export function BacklinksPanel({
  page,
  allPages,
  locked,
  onSelectPage,
  onInsertWikiLink,
  onCreatePageFromLink,
  onOpenGraph,
}: BacklinksPanelProps) {
  const [pickerOpen, setPickerOpen] = useState(false);

  const connections = useMemo(
    () => getPageConnections(page, allPages),
    [page, allPages]
  );

  const linkablePages = useMemo(
    () => allPages.filter((p) => !p.isDeleted && p.id !== page.id && p.title.trim()),
    [allPages, page.id]
  );

  const hasAny =
    connections.incoming.length > 0 ||
    connections.outgoing.length > 0 ||
    connections.unresolvedTitles.length > 0;

  return (
    <div className="mt-8 pt-4 border-t border-[#37352F]/10 dark:border-white/10 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-medium text-[#37352F]/65 dark:text-white/60">
          <Link2 className="w-3.5 h-3.5" />
          <span>Liens &amp; rétroliens ([[Page]])</span>
        </div>
        <div className="flex items-center gap-1.5 relative">
          {!locked && linkablePages.length > 0 && (
            <button
              type="button"
              onClick={() => setPickerOpen((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/70 dark:text-white/70"
            >
              <Plus className="w-3 h-3" />
              Lier une page
            </button>
          )}
          <button
            type="button"
            onClick={onOpenGraph}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[#2383E2]/[0.09] text-[#2383E2] dark:text-[#58A6F5] font-medium"
          >
            <Network className="w-3 h-3" />
            Graphe
          </button>

          {pickerOpen && (
            <div className="absolute right-0 bottom-full mb-1.5 w-60 max-h-52 overflow-y-auto notion-scroll rounded-lg bg-white dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 shadow-lg p-1 z-30">
              {linkablePages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    onInsertWikiLink(p.title);
                    setPickerOpen(false);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] truncate"
                >
                  {p.icon} {p.title}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {hasAny ? (
        <div className="flex flex-wrap gap-1.5">
          {connections.incoming.map((p) => (
            <button
              key={`in_${p.id}`}
              type="button"
              onClick={() => onSelectPage(p.id)}
              title="Lien entrant (cette page mentionne la vôtre)"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300 hover:opacity-85"
            >
              <ArrowDownLeft className="w-3 h-3 shrink-0" />
              <span>{p.icon}</span>
              <span className="truncate max-w-[160px]">{p.title}</span>
            </button>
          ))}
          {connections.outgoing.map((p) => (
            <button
              key={`out_${p.id}`}
              type="button"
              onClick={() => onSelectPage(p.id)}
              title="Lien sortant"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F]/80 dark:text-white/80 hover:border-[#2383E2]"
            >
              <ArrowUpRight className="w-3 h-3 shrink-0 text-[#2383E2]" />
              <span>{p.icon}</span>
              <span className="truncate max-w-[160px]">{p.title}</span>
            </button>
          ))}
          {connections.unresolvedTitles.map((title) => (
            <button
              key={`new_${title}`}
              type="button"
              onClick={() => onCreatePageFromLink(title)}
              title="Créer cette page liée"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-dashed border-[#37352F]/25 dark:border-white/25 text-[#37352F]/60 dark:text-white/55 hover:border-[#2383E2] hover:text-[#2383E2]"
            >
              <Plus className="w-3 h-3 shrink-0" />
              <span className="truncate max-w-[160px]">[[{title}]]</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-[#37352F]/45 dark:text-white/40">
          Écrivez <code className="font-mono">[[Nom d’une page]]</code> pour créer un lien bidirectionnel entre vos notes.
        </p>
      )}
    </div>
  );
}
