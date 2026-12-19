import { AlertCircle, Check, Cpu, Pencil, Plus, RotateCcw, Square, Trash2, X } from 'lucide-react';
import type { Block } from '../../types';
import { stripHtml } from '../../utils/workspaceLogic';
import { BLOCK_TYPE_LABELS, type AIBlockResponse } from './schema';
import { applyToolCalls, type ToolExecutionEntry } from './tools';

interface StructuredPreviewProps {
  title: string;
  modelName: string;
  status: 'loading' | 'done' | 'error';
  attempt?: number;
  maxAttempts?: number;
  phase?: 'generating' | 'retrying' | 'fallback_no_schema';
  rawText?: string;
  response?: AIBlockResponse | null;
  currentBlocks: Block[];
  error?: string;
  usedSchemaConstraint?: boolean;
  onAccept: (nextBlocks: Block[], summary: string) => void;
  onRegenerate: () => void;
  onCancel: () => void;
  onStop?: () => void;
  onOpenSettings?: () => void;
}

function renderEntryIcon(entry: ToolExecutionEntry) {
  if (entry.tool === 'insert_block') return <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />;
  if (entry.tool === 'update_block') return <Pencil className="w-3.5 h-3.5 text-[#2383E2] dark:text-[#58A6F5]" />;
  return <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />;
}

/**
 * Aperçu clair des opérations structurées (insert_block, update_block, delete_block)
 * avant d'accepter, régénérer ou refuser les modifications dans la page.
 */
export function AiBlocksPreview({
  title,
  modelName,
  status,
  attempt = 1,
  maxAttempts = 3,
  phase = 'generating',
  rawText = '',
  response,
  currentBlocks,
  error,
  usedSchemaConstraint,
  onAccept,
  onRegenerate,
  onCancel,
  onStop,
  onOpenSettings,
}: StructuredPreviewProps) {
  const report =
    status === 'done' && response ? applyToolCalls(currentBlocks, response.actions) : null;

  return (
    <div
      role="region"
      aria-label="Aperçu des modifications de blocs par l'IA locale"
      className="mb-6 rounded-lg border border-[#2383E2]/25 dark:border-[#3D98F0]/30 bg-[#F6F8FB] dark:bg-[#1D222A] p-4"
    >
      {/* En-tête */}
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 min-w-0 text-xs font-medium text-[#2383E2] dark:text-[#58A6F5]">
          <Cpu className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            {modelName} · {title}
            {status === 'loading' &&
              (phase === 'retrying'
                ? ` · Correction JSON (${attempt}/${maxAttempts})…`
                : phase === 'fallback_no_schema'
                  ? ' · Mode JSON compatible…'
                  : ' · Génération structurée…')}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {status === 'loading' && onStop && (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded text-[#37352F]/70 dark:text-white/70 hover:bg-[#37352F]/8 dark:hover:bg-white/10"
            >
              <Square className="w-3 h-3" />
              Arrêter
            </button>
          )}
          <button
            type="button"
            onClick={onCancel}
            aria-label="Refuser et fermer l'aperçu"
            className="p-1 rounded text-[#37352F]/55 dark:text-white/55 hover:bg-[#37352F]/8 dark:hover:bg-white/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Erreur */}
      {status === 'error' && (
        <div className="space-y-3">
          <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-400 leading-relaxed">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="px-3 py-1.5 text-xs font-medium rounded-md bg-[#2383E2] text-white hover:bg-[#1A6FC4]"
              >
                Configurer le serveur local
              </button>
            )}
            <button
              type="button"
              onClick={onRegenerate}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-md border border-[#37352F]/15 dark:border-white/15 hover:bg-[#37352F]/5 dark:hover:bg-white/5"
            >
              <RotateCcw className="w-3 h-3" />
              Réessayer
            </button>
          </div>
        </div>
      )}

      {/* Chargement */}
      {status === 'loading' && (
        <div className="space-y-2">
          <div className="text-xs text-[#37352F]/60 dark:text-white/55">
            Construction du plan de blocs conforme au schéma JSON…
          </div>
          {rawText && (
            <pre className="text-[11px] font-mono leading-relaxed text-[#37352F]/75 dark:text-white/70 bg-white/70 dark:bg-[#15181E] border border-[#37352F]/8 dark:border-white/8 rounded-md p-2.5 max-h-40 overflow-y-auto notion-scroll whitespace-pre-wrap break-words">
              {rawText}
            </pre>
          )}
        </div>
      )}

      {/* Aperçu prêt à valider */}
      {status === 'done' && response && report && (
        <div className="space-y-3">
          <div className="text-[13px] font-medium text-[#37352F] dark:text-white/90">
            {response.summary}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#37352F]/65 dark:text-white/60">
            {report.insertedCount > 0 && (
              <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                +{report.insertedCount} inséré{report.insertedCount > 1 ? 's' : ''}
              </span>
            )}
            {report.updatedCount > 0 && (
              <span className="text-[#2383E2] dark:text-[#58A6F5] font-medium">
                ~{report.updatedCount} modifié{report.updatedCount > 1 ? 's' : ''}
              </span>
            )}
            {report.deletedCount > 0 && (
              <span className="text-rose-700 dark:text-rose-400 font-medium">
                -{report.deletedCount} supprimé{report.deletedCount > 1 ? 's' : ''}
              </span>
            )}
            {report.skippedCount > 0 && (
              <span className="text-amber-700 dark:text-amber-400">
                {report.skippedCount} ignoré{report.skippedCount > 1 ? 's' : ''}
              </span>
            )}
            {usedSchemaConstraint !== undefined && (
              <span className="text-[#37352F]/45 dark:text-white/40">
                · {usedSchemaConstraint ? 'Schéma JSON contraint' : 'JSON validé + réessai'}
              </span>
            )}
          </div>

          {/* Liste des opérations */}
          <div className="max-h-64 overflow-y-auto notion-scroll space-y-1.5 pr-1">
            {report.entries.map((entry) => (
              <div
                key={`${entry.index}_${entry.tool}`}
                className={`flex items-start gap-2.5 p-2.5 rounded-md border text-xs ${
                  entry.status === 'skipped'
                    ? 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/40 opacity-80'
                    : 'bg-white dark:bg-[#232830] border-[#37352F]/10 dark:border-white/10'
                }`}
              >
                <span className="mt-0.5 shrink-0">{renderEntryIcon(entry)}</span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="font-medium text-[#37352F] dark:text-white/90">
                    {entry.label}
                    {entry.call.tool === 'insert_block' && entry.call.block.props?.language && (
                      <span className="ml-1.5 font-mono text-[10px] text-[#37352F]/50 dark:text-white/45">
                        {entry.call.block.props.language}
                      </span>
                    )}
                  </div>
                  <div className="text-[#37352F]/70 dark:text-white/65 break-words">
                    {entry.reason ? entry.reason : stripHtml(entry.detail)}
                  </div>
                  {entry.call.tool === 'insert_block' &&
                    entry.call.block.type === 'table' &&
                    entry.call.block.props?.tableData && (
                      <div className="mt-1 text-[11px] text-[#37352F]/55 dark:text-white/50">
                        {BLOCK_TYPE_LABELS.table} :{' '}
                        {entry.call.block.props.tableData.headers.join(' · ')} (
                        {entry.call.block.props.tableData.rows.length} ligne
                        {entry.call.block.props.tableData.rows.length > 1 ? 's' : ''})
                      </div>
                    )}
                </div>
              </div>
            ))}
          </div>

          {/* Boutons Accepter / Régénérer / Refuser */}
          <div className="pt-2.5 border-t border-[#37352F]/10 dark:border-white/10 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onAccept(report.nextBlocks, response.summary)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#2383E2] text-white hover:bg-[#1A6FC4]"
            >
              <Check className="w-3.5 h-3.5" />
              Accepter
            </button>
            <button
              type="button"
              onClick={onRegenerate}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#2A2A2A] border border-[#37352F]/12 dark:border-white/12 text-[#37352F]/80 dark:text-white/80 hover:bg-[#F7F7F5] dark:hover:bg-[#333333]"
            >
              <RotateCcw className="w-3 h-3" />
              Régénérer
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="px-2.5 py-1.5 text-xs rounded-md text-[#37352F]/60 dark:text-white/55 hover:bg-[#37352F]/6 dark:hover:bg-white/8"
            >
              Refuser
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
