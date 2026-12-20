import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Columns3,
  LayoutGrid,
  Plus,
  Search,
  Table as TableIcon,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DatabaseData,
  DatabasePriority,
  DatabaseRow,
  DatabaseStatus,
  DatabaseViewMode,
} from '../types';
import { createId } from '../utils/workspaceLogic';
import {
  computeRelationProgress,
  toggleDatabaseRowLink,
  type IndexedDatabaseRow,
} from '../features/workspace-power/databaseRelationsLogic';

const STATUSES: DatabaseStatus[] = ['À faire', 'En cours', 'En revue', 'Terminé'];
const PRIORITIES: DatabasePriority[] = ['Haute', 'Moyenne', 'Basse'];

const STATUS_DOT: Record<DatabaseStatus, string> = {
  'À faire': 'bg-slate-400',
  'En cours': 'bg-[#2383E2]',
  'En revue': 'bg-amber-500',
  Terminé: 'bg-emerald-600',
};

const PRIORITY_TEXT: Record<DatabasePriority, string> = {
  Haute: 'text-rose-700 dark:text-rose-400',
  Moyenne: 'text-amber-700 dark:text-amber-400',
  Basse: 'text-[#37352F]/60 dark:text-white/55',
};

interface DatabaseBlockProps {
  data: DatabaseData;
  locked: boolean;
  onChange: (next: DatabaseData) => void;
  onAskAiForRow?: (row: DatabaseRow) => void;
  allDatabaseRows?: IndexedDatabaseRow[];
  currentPageId?: string;
  currentBlockId?: string;
}

export function DatabaseBlock({
  data,
  locked,
  onChange,
  onAskAiForRow,
  allDatabaseRows = [],
  currentPageId,
  currentBlockId,
}: DatabaseBlockProps) {
  const [statusFilter, setStatusFilter] = useState<'Tous' | DatabaseStatus>('Tous');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'default' | 'dueDate' | 'priority'>('default');
  const [activeRowId, setActiveRowId] = useState<string | null>(null);
  const [monthOffset, setMonthOffset] = useState(0);

  useEffect(() => {
    if (!activeRowId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setActiveRowId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeRowId]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = data.rows.filter((row) => {
      if (statusFilter !== 'Tous' && row.status !== statusFilter) return false;
      if (
        q &&
        !row.title.toLowerCase().includes(q) &&
        !row.category.toLowerCase().includes(q) &&
        !row.assignee.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    if (sortBy === 'dueDate') {
      list = [...list].sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'));
    } else if (sortBy === 'priority') {
      const rank: Record<DatabasePriority, number> = { Haute: 0, Moyenne: 1, Basse: 2 };
      list = [...list].sort((a, b) => rank[a.priority] - rank[b.priority]);
    }
    return list;
  }, [data.rows, statusFilter, searchQuery, sortBy]);

  const activeRow = data.rows.find((r) => r.id === activeRowId) ?? null;

  const updateRow = (rowId: string, patch: Partial<DatabaseRow>) => {
    if (locked) return;
    onChange({
      ...data,
      rows: data.rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)),
    });
  };

  const addRow = (status: DatabaseStatus = 'À faire', dueDate = '') => {
    if (locked) return;
    const newRow: DatabaseRow = {
      id: createId('row'),
      title: 'Nouvelle fiche',
      status,
      priority: 'Moyenne',
      category: 'Général',
      assignee: 'Moi',
      dueDate,
      notes: '',
    };
    onChange({
      ...data,
      rows: [...data.rows, newRow],
    });
    setActiveRowId(newRow.id);
  };

  const deleteRow = (rowId: string) => {
    if (locked) return;
    onChange({
      ...data,
      rows: data.rows.filter((r) => r.id !== rowId),
    });
    if (activeRowId === rowId) setActiveRowId(null);
  };

  const setViewMode = (viewMode: DatabaseViewMode) => {
    onChange({ ...data, viewMode });
  };

  return (
    <div className="my-4 rounded-lg border border-[#37352F]/10 dark:border-white/10 bg-white dark:bg-[#1E1E1E]">
      {/* En-tête de la base */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#37352F]/10 dark:border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <input
            type="text"
            aria-label="Titre de la base de données"
            value={data.title}
            disabled={locked}
            onChange={(e) => onChange({ ...data, title: e.target.value })}
            className="text-[15px] font-semibold bg-transparent text-[#37352F] dark:text-white/90 focus:outline-none min-w-[140px]"
          />
          <span className="text-xs text-[#37352F]/50 dark:text-white/45 tabular-nums whitespace-nowrap shrink-0">
            {filteredRows.length} entrée{filteredRows.length > 1 ? 's' : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Sélecteur de vue segmenté */}
          <div
            role="tablist"
            aria-label="Mode d'affichage de la base"
            className="inline-flex items-center p-0.5 rounded-md bg-[#F7F7F5] dark:bg-[#2A2A2A] border border-[#37352F]/8 dark:border-white/8"
          >
            {(
              [
                { id: 'table', label: 'Tableau', icon: TableIcon },
                { id: 'kanban', label: 'Kanban', icon: Columns3 },
                { id: 'gallery', label: 'Galerie', icon: LayoutGrid },
                { id: 'calendar', label: 'Calendrier', icon: Calendar },
              ] as const
            ).map((view) => {
              const Icon = view.icon;
              const isActive = data.viewMode === view.id;
              return (
                <button
                  key={view.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setViewMode(view.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? 'bg-white dark:bg-[#3A3A3A] text-[#37352F] dark:text-white shadow-xs'
                      : 'text-[#37352F]/60 dark:text-white/55 hover:text-[#37352F] dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {view.label}
                </button>
              );
            })}
          </div>

          {!locked && (
            <button
              type="button"
              onClick={() => addRow(statusFilter === 'Tous' ? 'À faire' : statusFilter)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#2383E2] hover:bg-[#1A6FC4] text-white whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Nouveau
            </button>
          )}
        </div>
      </div>

      {/* Barre de filtres et recherche */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-[#37352F]/8 dark:border-white/8 bg-[#FAFAF9] dark:bg-[#222222]">
        <div className="flex items-center gap-1 overflow-x-auto">
          {(['Tous', ...STATUSES] as const).map((status) => {
            const active = statusFilter === status;
            return (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-2 py-1 text-xs rounded whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#37352F]/10 dark:bg-white/12 text-[#37352F] dark:text-white font-medium'
                    : 'text-[#37352F]/60 dark:text-white/55 hover:bg-[#37352F]/5 dark:hover:bg-white/5'
                }`}
              >
                {status}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[#37352F]/40 dark:text-white/40" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrer…"
              aria-label="Filtrer les entrées de la base"
              className="pl-7 pr-2 py-1 w-36 text-xs rounded bg-white dark:bg-[#2B2B2B] border border-[#37352F]/10 dark:border-white/10 text-[#37352F] dark:text-white/90 placeholder:text-[#37352F]/40 dark:placeholder:text-white/35"
            />
          </div>
          <button
            type="button"
            onClick={() =>
              setSortBy((prev) =>
                prev === 'default' ? 'priority' : prev === 'priority' ? 'dueDate' : 'default'
              )
            }
            className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded text-[#37352F]/65 dark:text-white/60 hover:bg-[#37352F]/6 dark:hover:bg-white/8 whitespace-nowrap shrink-0"
          >
            <ArrowUpDown className="w-3 h-3" />
            {sortBy === 'default' ? 'Tri' : sortBy === 'priority' ? 'Priorité' : 'Échéance'}
          </button>
        </div>
      </div>

      {/* Corps des vues */}
      {data.viewMode === 'table' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-[#37352F]/10 dark:border-white/10 text-xs font-medium text-[#37352F]/55 dark:text-white/50">
                <th className="px-4 py-2 font-medium w-[34%]">Titre</th>
                <th className="px-3 py-2 font-medium">Statut</th>
                <th className="px-3 py-2 font-medium">Priorité</th>
                <th className="px-3 py-2 font-medium">Catégorie</th>
                <th className="px-3 py-2 font-medium">Responsable</th>
                <th className="px-3 py-2 font-medium text-right">Échéance</th>
                {!locked && <th className="px-2 py-2 w-10" aria-label="Actions" />}
              </tr>
            </thead>
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={locked ? 6 : 7}
                    className="px-4 py-8 text-center text-sm text-[#37352F]/50 dark:text-white/45"
                  >
                    Aucune fiche ne correspond à ce filtre.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => (
                  <tr
                    key={row.id}
                    className="border-b last:border-b-0 border-[#37352F]/8 dark:border-white/8 hover:bg-[#37352F]/[0.025] dark:hover:bg-white/[0.03] text-[13px]"
                  >
                    <td className="px-4 py-2">
                      <button
                        type="button"
                        onClick={() => setActiveRowId(row.id)}
                        className="font-medium text-left text-[#37352F] dark:text-white/90 hover:text-[#2383E2] dark:hover:text-[#3D98F0] transition-colors"
                      >
                        {row.title || 'Sans titre'}
                      </button>
                    </td>
                    <td className="px-3 py-2">
                      <div className="inline-flex items-center gap-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[row.status]}`} />
                        <select
                          aria-label={`Statut de ${row.title}`}
                          value={row.status}
                          disabled={locked}
                          onChange={(e) =>
                            updateRow(row.id, { status: e.target.value as DatabaseStatus })
                          }
                          className="bg-transparent pr-1 text-xs text-[#37352F]/85 dark:text-white/80 cursor-pointer focus:outline-none"
                        >
                          {STATUSES.map((s) => (
                            <option key={s} value={s} className="bg-white dark:bg-[#252525]">
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <select
                        aria-label={`Priorité de ${row.title}`}
                        value={row.priority}
                        disabled={locked}
                        onChange={(e) =>
                          updateRow(row.id, { priority: e.target.value as DatabasePriority })
                        }
                        className={`bg-transparent pr-1 text-xs font-medium cursor-pointer focus:outline-none ${PRIORITY_TEXT[row.priority]}`}
                      >
                        {PRIORITIES.map((p) => (
                          <option key={p} value={p} className="bg-white dark:bg-[#252525] text-[#37352F] dark:text-white">
                            {p}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2 text-xs text-[#37352F]/70 dark:text-white/65">
                      {row.category || '—'}
                    </td>
                    <td className="px-3 py-2 text-xs text-[#37352F]/70 dark:text-white/65">
                      {row.assignee || '—'}
                    </td>
                    <td className="px-3 py-2 text-xs text-right font-mono tabular-nums text-[#37352F]/60 dark:text-white/55">
                      {row.dueDate ? row.dueDate : '—'}
                    </td>
                    {!locked && (
                      <td className="px-2 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => deleteRow(row.id)}
                          aria-label={`Supprimer ${row.title}`}
                          className="p-1 rounded text-[#37352F]/40 dark:text-white/40 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {data.viewMode === 'kanban' && (
        <div className="p-4 overflow-x-auto notion-scroll">
          <div className="grid grid-cols-4 gap-3 min-w-[780px]">
            {STATUSES.map((status) => {
              const colRows = filteredRows.filter((r) => r.status === status);
              return (
                <div key={status} className="flex flex-col gap-2 min-w-0">
                  <div className="flex items-center justify-between px-1 py-1">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#37352F]/80 dark:text-white/80">
                      <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[status]}`} />
                      <span>{status}</span>
                      <span className="text-[#37352F]/45 dark:text-white/40 tabular-nums">
                        {colRows.length}
                      </span>
                    </div>
                    {!locked && (
                      <button
                        type="button"
                        onClick={() => addRow(status)}
                        aria-label={`Ajouter dans ${status}`}
                        className="p-1 rounded text-[#37352F]/45 dark:text-white/45 hover:bg-[#37352F]/8 dark:hover:bg-white/10"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="flex flex-col gap-2 min-h-[120px] p-1.5 rounded-md bg-[#F7F7F5]/70 dark:bg-[#252525]/60">
                    {colRows.map((row) => (
                      <button
                        key={row.id}
                        type="button"
                        onClick={() => setActiveRowId(row.id)}
                        className="w-full min-w-0 text-left p-3 rounded-md bg-white dark:bg-[#2B2B2B] border border-[#37352F]/10 dark:border-white/10 hover:border-[#37352F]/25 dark:hover:border-white/25 transition-colors overflow-hidden"
                      >
                        <div className="text-[13px] font-medium text-[#37352F] dark:text-white/90 leading-snug break-words [overflow-wrap:anywhere]">
                          {row.title || 'Sans titre'}
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[#37352F]/55 dark:text-white/50">
                          <span className={PRIORITY_TEXT[row.priority]}>{row.priority}</span>
                          {row.category && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[110px]">{row.category}</span>
                            </>
                          )}
                          {row.dueDate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{row.dueDate.slice(5)}</span>
                            </>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {data.viewMode === 'gallery' && (
        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredRows.length === 0 ? (
            <div className="col-span-full py-8 text-center text-sm text-[#37352F]/50 dark:text-white/45">
              Aucune fiche à afficher.
            </div>
          ) : (
            filteredRows.map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => setActiveRowId(row.id)}
                className="text-left p-4 rounded-lg bg-[#FAFAF9] dark:bg-[#252525] border border-[#37352F]/10 dark:border-white/10 hover:border-[#37352F]/25 dark:hover:border-white/25 transition-colors flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="text-[11px] text-[#37352F]/55 dark:text-white/50 flex items-center gap-1.5">
                    <span>{row.status}</span>
                    <span aria-hidden="true">·</span>
                    <span className={PRIORITY_TEXT[row.priority]}>{row.priority}</span>
                  </div>
                  <div className="mt-1.5 text-sm font-semibold text-[#37352F] dark:text-white/90">
                    {row.title || 'Sans titre'}
                  </div>
                  {row.notes && (
                    <p className="mt-1.5 text-xs text-[#37352F]/65 dark:text-white/60 line-clamp-2 leading-relaxed">
                      {row.notes}
                    </p>
                  )}
                </div>
                <div className="pt-2 border-t border-[#37352F]/8 dark:border-white/8 flex items-center justify-between text-[11px] text-[#37352F]/50 dark:text-white/45">
                  <span>{row.category || 'Général'}</span>
                  <span className="font-mono tabular-nums">{row.dueDate || 'Sans date'}</span>
                </div>
              </button>
            ))
          )}
        </div>
      )}

      {data.viewMode === 'calendar' && (() => {
        const baseDate = new Date();
        // Si des fiches ont des dates mais rien ce mois-ci, le sélecteur permet d'y naviguer librement
        const viewDate = new Date(baseDate.getFullYear(), baseDate.getMonth() + monthOffset, 1);
        const year = viewDate.getFullYear();
        const month = viewDate.getMonth();
        const monthLabel = viewDate.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
        const firstDayWeekday = (viewDate.getDay() + 6) % 7; // Lundi = 0
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const pad = (n: number) => String(n).padStart(2, '0');
        const todayStr = `${baseDate.getFullYear()}-${pad(baseDate.getMonth() + 1)}-${pad(baseDate.getDate())}`;

        const rowsByDate = new Map<string, DatabaseRow[]>();
        const undatedRows: DatabaseRow[] = [];
        for (const r of filteredRows) {
          if (r.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(r.dueDate)) {
            const list = rowsByDate.get(r.dueDate) ?? [];
            list.push(r);
            rowsByDate.set(r.dueDate, list);
          } else {
            undatedRows.push(r);
          }
        }

        const totalCells = Math.ceil((firstDayWeekday + daysInMonth) / 7) * 7;
        const cells: Array<{ day: number | null; dateStr: string }> = [];
        for (let i = 0; i < totalCells; i++) {
          const dayNum = i - firstDayWeekday + 1;
          if (dayNum >= 1 && dayNum <= daysInMonth) {
            cells.push({
              day: dayNum,
              dateStr: `${year}-${pad(month + 1)}-${pad(dayNum)}`,
            });
          } else {
            cells.push({ day: null, dateStr: `empty-${i}` });
          }
        }

        return (
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold capitalize text-[#37352F] dark:text-white">
                  {monthLabel}
                </h3>
                <button
                  type="button"
                  onClick={() => setMonthOffset(0)}
                  className="px-2 py-0.5 text-[11px] font-medium rounded border border-[#37352F]/12 dark:border-white/12 text-[#37352F]/70 dark:text-white/70 hover:bg-[#37352F]/5 dark:hover:bg-white/8"
                >
                  Aujourd’hui
                </button>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setMonthOffset((m) => m - 1)}
                  aria-label="Mois précédent"
                  className="p-1.5 rounded hover:bg-[#37352F]/8 dark:hover:bg-white/10 text-[#37352F]/70 dark:text-white/70"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setMonthOffset((m) => m + 1)}
                  aria-label="Mois suivant"
                  className="p-1.5 rounded hover:bg-[#37352F]/8 dark:hover:bg-white/10 text-[#37352F]/70 dark:text-white/70"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="overflow-x-auto notion-scroll">
              <div className="min-w-[660px] grid grid-cols-7 border-t border-l border-[#37352F]/10 dark:border-white/10 rounded-md overflow-hidden">
                {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((d) => (
                  <div
                    key={d}
                    className="px-2 py-1.5 text-[11px] font-medium text-center bg-[#FAFAF9] dark:bg-[#252525] text-[#37352F]/60 dark:text-white/55 border-r border-b border-[#37352F]/10 dark:border-white/10"
                  >
                    {d}
                  </div>
                ))}
                {cells.map((cell) => {
                  if (cell.day === null) {
                    return (
                      <div
                        key={cell.dateStr}
                        className="min-h-[86px] bg-[#FAFAF9]/60 dark:bg-[#1B1B1B] border-r border-b border-[#37352F]/10 dark:border-white/10"
                      />
                    );
                  }
                  const dayRows = rowsByDate.get(cell.dateStr) ?? [];
                  const isToday = cell.dateStr === todayStr;
                  return (
                    <div
                      key={cell.dateStr}
                      className="group min-h-[86px] p-1.5 bg-white dark:bg-[#1E1E1E] border-r border-b border-[#37352F]/10 dark:border-white/10 flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between">
                        <span
                          className={`text-[11px] tabular-nums inline-flex items-center justify-center w-5 h-5 rounded-full ${
                            isToday
                              ? 'bg-[#2383E2] text-white font-semibold'
                              : 'text-[#37352F]/70 dark:text-white/65'
                          }`}
                        >
                          {cell.day}
                        </span>
                        {!locked && (
                          <button
                            type="button"
                            onClick={() =>
                              addRow(statusFilter === 'Tous' ? 'À faire' : statusFilter, cell.dateStr)
                            }
                            aria-label={`Ajouter une fiche le ${cell.dateStr}`}
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-[#37352F]/45 dark:text-white/45 hover:bg-[#37352F]/8 dark:hover:bg-white/10 transition-opacity"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <div className="flex flex-col gap-1">
                        {dayRows.map((row) => (
                          <button
                            key={row.id}
                            type="button"
                            onClick={() => setActiveRowId(row.id)}
                            className="w-full text-left px-1.5 py-1 rounded text-[11px] leading-tight bg-[#F3F3F1] dark:bg-[#2B2B2B] hover:border-[#2383E2] border border-transparent text-[#37352F] dark:text-white/90 truncate flex items-center gap-1"
                          >
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT[row.status]}`} />
                            <span className="truncate">{row.title || 'Sans titre'}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {undatedRows.length > 0 && (
              <div className="pt-2 border-t border-[#37352F]/8 dark:border-white/8">
                <div className="text-[11px] font-medium text-[#37352F]/55 dark:text-white/50 mb-1.5">
                  Sans échéance ({undatedRows.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {undatedRows.map((row) => (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => setActiveRowId(row.id)}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded text-xs bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/10 dark:border-white/10 text-[#37352F] dark:text-white/85 hover:border-[#2383E2]"
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${STATUS_DOT[row.status]}`} />
                      {row.title || 'Sans titre'}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Tiroir d'édition d'une fiche */}
      {activeRow && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/25 dark:bg-black/50"
          onClick={() => setActiveRowId(null)}
        >
          <div
            role="dialog"
            aria-label={`Détails de ${activeRow.title}`}
            className="w-full max-w-md h-full bg-white dark:bg-[#1E1E1E] border-l border-[#37352F]/12 dark:border-white/12 p-6 overflow-y-auto notion-scroll flex flex-col gap-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#37352F]/55 dark:text-white/50">
                Fiche · {data.title}
              </span>
              <button
                type="button"
                onClick={() => setActiveRowId(null)}
                aria-label="Fermer la fiche"
                className="p-1.5 rounded-md hover:bg-[#37352F]/8 dark:hover:bg-white/10 text-[#37352F]/65 dark:text-white/65"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="text"
              value={activeRow.title}
              disabled={locked}
              onChange={(e) => updateRow(activeRow.id, { title: e.target.value })}
              aria-label="Titre de la fiche"
              className="text-2xl font-bold bg-transparent text-[#37352F] dark:text-white focus:outline-none border-b border-transparent focus:border-[#2383E2] pb-1"
            />

            <div className="grid grid-cols-[110px_1fr] gap-y-3 gap-x-2 text-xs items-center">
              <label htmlFor="row-status" className="text-[#37352F]/55 dark:text-white/50">
                Statut
              </label>
              <select
                id="row-status"
                value={activeRow.status}
                disabled={locked}
                onChange={(e) =>
                  updateRow(activeRow.id, { status: e.target.value as DatabaseStatus })
                }
                className="px-2.5 py-1.5 rounded bg-[#F7F7F5] dark:bg-[#2A2A2A] text-[#37352F] dark:text-white border border-[#37352F]/10 dark:border-white/10"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <label htmlFor="row-priority" className="text-[#37352F]/55 dark:text-white/50">
                Priorité
              </label>
              <select
                id="row-priority"
                value={activeRow.priority}
                disabled={locked}
                onChange={(e) =>
                  updateRow(activeRow.id, { priority: e.target.value as DatabasePriority })
                }
                className="px-2.5 py-1.5 rounded bg-[#F7F7F5] dark:bg-[#2A2A2A] text-[#37352F] dark:text-white border border-[#37352F]/10 dark:border-white/10"
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>

              <label htmlFor="row-category" className="text-[#37352F]/55 dark:text-white/50">
                Catégorie
              </label>
              <input
                id="row-category"
                type="text"
                value={activeRow.category}
                disabled={locked}
                onChange={(e) => updateRow(activeRow.id, { category: e.target.value })}
                className="px-2.5 py-1.5 rounded bg-[#F7F7F5] dark:bg-[#2A2A2A] text-[#37352F] dark:text-white border border-[#37352F]/10 dark:border-white/10"
              />

              <label htmlFor="row-assignee" className="text-[#37352F]/55 dark:text-white/50">
                Responsable
              </label>
              <input
                id="row-assignee"
                type="text"
                value={activeRow.assignee}
                disabled={locked}
                onChange={(e) => updateRow(activeRow.id, { assignee: e.target.value })}
                className="px-2.5 py-1.5 rounded bg-[#F7F7F5] dark:bg-[#2A2A2A] text-[#37352F] dark:text-white border border-[#37352F]/10 dark:border-white/10"
              />

              <label htmlFor="row-date" className="text-[#37352F]/55 dark:text-white/50">
                Échéance
              </label>
              <input
                id="row-date"
                type="date"
                value={activeRow.dueDate}
                disabled={locked}
                onChange={(e) => updateRow(activeRow.id, { dueDate: e.target.value })}
                className="px-2.5 py-1.5 rounded bg-[#F7F7F5] dark:bg-[#2A2A2A] text-[#37352F] dark:text-white font-mono tabular-nums border border-[#37352F]/10 dark:border-white/10"
              />
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label htmlFor="row-notes" className="text-xs font-medium text-[#37352F]/65 dark:text-white/60">
                  Notes détaillées
                </label>
                {onAskAiForRow && (
                  <button
                    type="button"
                    onClick={() => {
                      onAskAiForRow(activeRow);
                      setActiveRowId(null);
                    }}
                    className="text-xs font-medium text-[#2383E2] dark:text-[#3D98F0] hover:underline"
                  >
                    Développer avec GPT OSS
                  </button>
                )}
              </div>
              <textarea
                id="row-notes"
                rows={5}
                value={activeRow.notes}
                disabled={locked}
                onChange={(e) => updateRow(activeRow.id, { notes: e.target.value })}
                placeholder="Ajoutez du contexte, des critères de réussite ou des liens…"
                className="w-full p-3 rounded-md bg-[#F7F7F5] dark:bg-[#252525] border border-[#37352F]/10 dark:border-white/10 text-sm leading-relaxed text-[#37352F] dark:text-white/90 focus:outline-none focus:border-[#2383E2]"
              />
            </div>

            {allDatabaseRows.length > 1 && (() => {
              const otherRows = allDatabaseRows.filter(
                (r) =>
                  !(
                    r.pageId === currentPageId &&
                    r.blockId === currentBlockId &&
                    r.rowId === activeRow.id
                  )
              );
              if (otherRows.length === 0) return null;
              const progress = computeRelationProgress(activeRow.linkedRows, allDatabaseRows);
              const linkedKeys = new Set(
                (activeRow.linkedRows ?? []).map((l) => `${l.pageId}:${l.blockId}:${l.rowId}`)
              );
              return (
                <div className="space-y-2 pt-2 border-t border-[#37352F]/10 dark:border-white/10">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#37352F]/70 dark:text-white/65">
                      Relations (autres fiches)
                    </span>
                    {progress.total > 0 && (
                      <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                        {progress.done}/{progress.total} ({progress.percent}%)
                      </span>
                    )}
                  </div>
                  {progress.total > 0 && (
                    <div className="h-1.5 w-full rounded-full bg-[#37352F]/10 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all"
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                  )}
                  <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                    {otherRows.slice(0, 30).map((cand) => {
                      const key = `${cand.pageId}:${cand.blockId}:${cand.rowId}`;
                      const checked = linkedKeys.has(key);
                      return (
                        <label
                          key={key}
                          className="flex items-center gap-2 px-2 py-1 rounded hover:bg-[#37352F]/[0.04] dark:hover:bg-white/[0.05] text-xs cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            disabled={locked}
                            checked={checked}
                            onChange={() =>
                              updateRow(activeRow.id, {
                                linkedRows: toggleDatabaseRowLink(activeRow.linkedRows, {
                                  pageId: cand.pageId,
                                  blockId: cand.blockId,
                                  rowId: cand.rowId,
                                }),
                              })
                            }
                            className="accent-[#2383E2]"
                          />
                          <span className="truncate flex-1">{cand.title}</span>
                          <span className="text-[10px] text-[#37352F]/50 dark:text-white/45 shrink-0">
                            {cand.databaseTitle} · {cand.status}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {!locked && (
              <div className="mt-auto pt-4 border-t border-[#37352F]/10 dark:border-white/10 flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => deleteRow(activeRow.id)}
                  className="inline-flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400 hover:underline"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Supprimer cette fiche
                </button>
                <button
                  type="button"
                  onClick={() => setActiveRowId(null)}
                  className="px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#37352F] dark:bg-white text-white dark:text-[#191919]"
                >
                  Fermer
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
