import React from 'react';
import { AlertTriangle, GitMerge, HardDriveDownload, ShieldCheck } from 'lucide-react';
import type { SyncConflict } from './conflictLogic';

interface ConflictBannerProps {
  conflict: SyncConflict;
  onKeepLocal: () => void;
  onLoadExternal: () => void;
  onMergeBoth: () => void;
}

export const ConflictBanner: React.FC<ConflictBannerProps> = ({
  conflict,
  onKeepLocal,
  onLoadExternal,
  onMergeBoth,
}) => {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/30 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 dark:bg-amber-950/50 dark:text-amber-100"
    >
      <div className="flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <span>
          <strong>Conflit de synchronisation détecté :</strong> le coffre sur disque a été modifié en dehors de
          l’application ({conflict.externalCount} pages externes vs {conflict.localCount} locales).
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onMergeBoth}
          className="inline-flex items-center gap-1 rounded-md bg-amber-600 px-2.5 py-1 font-medium text-white hover:bg-amber-500"
        >
          <GitMerge className="h-3.5 w-3.5" />
          Fusionner sans perte
        </button>
        <button
          type="button"
          onClick={onLoadExternal}
          className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-white/80 px-2.5 py-1 font-medium hover:bg-white dark:bg-neutral-900 dark:hover:bg-neutral-800"
        >
          <HardDriveDownload className="h-3.5 w-3.5" />
          Charger la version disque
        </button>
        <button
          type="button"
          onClick={onKeepLocal}
          className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-white/80 px-2.5 py-1 font-medium hover:bg-white dark:bg-neutral-900 dark:hover:bg-neutral-800"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          Garder la mienne
        </button>
      </div>
    </div>
  );
};
