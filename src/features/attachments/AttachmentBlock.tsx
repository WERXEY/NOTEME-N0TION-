import React, { useEffect, useRef, useState } from 'react';
import { Download, FileText, Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import type { AttachmentMeta } from '../../types';
import {
  deleteAttachmentBinary,
  formatBytes,
  isImageMime,
  loadAttachmentBlobUrl,
  saveAttachmentFile,
} from './attachmentStore';

interface AttachmentBlockProps {
  mode: 'image' | 'file';
  attachment?: AttachmentMeta;
  readOnly?: boolean;
  onChange: (next: AttachmentMeta | undefined) => void;
}

export const AttachmentBlock: React.FC<AttachmentBlockProps> = ({
  mode,
  attachment,
  readOnly = false,
  onChange,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    if (!attachment) {
      setBlobUrl(null);
      return;
    }
    loadAttachmentBlobUrl(attachment).then((url) => {
      if (!active) {
        if (url && url.startsWith('blob:')) URL.revokeObjectURL(url);
        return;
      }
      if (url && url.startsWith('blob:')) createdUrl = url;
      setBlobUrl(url);
    });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [attachment?.id, attachment?.vaultFileName, attachment?.storage]);

  const handleFile = async (file: File) => {
    setError(null);
    if (mode === 'image' && !isImageMime(file.type)) {
      setError('Veuillez sélectionner une image (PNG, JPG, WebP ou GIF).');
      return;
    }
    setBusy(true);
    try {
      const meta = await saveAttachmentFile(file);
      onChange({ ...meta, width: 100 });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’ajout du fichier.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    if (!attachment) return;
    await deleteAttachmentBinary(attachment);
    onChange(undefined);
  };

  const handleDownload = () => {
    if (!blobUrl || !attachment) return;
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = attachment.name;
    a.click();
  };

  if (!attachment) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!readOnly) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          if (readOnly) return;
          const file = e.dataTransfer.files?.[0];
          if (file) void handleFile(file);
        }}
        className={`rounded-xl border border-dashed p-5 text-center transition ${
          dragOver
            ? 'border-blue-500 bg-blue-500/10'
            : 'border-neutral-300 bg-neutral-50/70 dark:border-neutral-700 dark:bg-neutral-900/50'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={mode === 'image' ? 'image/png,image/jpeg,image/webp,image/gif' : undefined}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.target.value = '';
          }}
        />
        <div className="flex flex-col items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300">
          {mode === 'image' ? (
            <ImageIcon className="h-5 w-5 text-neutral-400" />
          ) : (
            <FileText className="h-5 w-5 text-neutral-400" />
          )}
          <p className="font-medium">
            {busy
              ? 'Enregistrement local en cours…'
              : mode === 'image'
              ? 'Glissez une image ici ou choisissez un fichier'
              : 'Glissez un PDF ou document ici ou choisissez un fichier'}
          </p>
          <p className="text-[11px] text-neutral-400">
            Stocké localement dans votre coffre (max 25 Mo, hors workspace.json)
          </p>
          {!readOnly && (
            <button
              type="button"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
              className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 transition hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
            >
              <Upload className="h-3.5 w-3.5" />
              Choisir un fichier
            </button>
          )}
          {error && <p className="text-xs text-red-500">{error}</p>}
        </div>
      </div>
    );
  }

  if (mode === 'image') {
    const widthPct = Math.max(30, Math.min(100, attachment.width ?? 100));
    return (
      <figure className="group rounded-xl border border-neutral-200/80 bg-neutral-50/40 p-2.5 dark:border-neutral-800 dark:bg-neutral-900/40">
        {blobUrl ? (
          <img
            src={blobUrl}
            alt={attachment.caption || attachment.name}
            style={{ width: `${widthPct}%` }}
            className="mx-auto rounded-lg object-contain shadow-xs"
          />
        ) : (
          <div className="flex h-32 items-center justify-center rounded-lg bg-neutral-200/50 text-xs text-neutral-500 dark:bg-neutral-800/60">
            Image locale introuvable ({attachment.name})
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1">
          <input
            type="text"
            value={attachment.caption ?? ''}
            readOnly={readOnly}
            onChange={(e) => onChange({ ...attachment, caption: e.target.value })}
            placeholder="Ajouter une légende…"
            className="min-w-0 flex-1 bg-transparent text-xs text-neutral-600 outline-none placeholder:text-neutral-400 dark:text-neutral-300"
          />
          <div className="flex items-center gap-2 text-[11px] text-neutral-400">
            {!readOnly && (
              <input
                type="range"
                min={35}
                max={100}
                value={widthPct}
                aria-label="Largeur de l’image"
                onChange={(e) => onChange({ ...attachment, width: Number(e.target.value) })}
                className="w-16 accent-blue-500"
              />
            )}
            <span>{formatBytes(attachment.size)}</span>
            {blobUrl && (
              <button
                type="button"
                onClick={handleDownload}
                aria-label={`Télécharger ${attachment.name}`}
                className="rounded p-1 hover:bg-neutral-200 dark:hover:bg-neutral-700"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            )}
            {!readOnly && (
              <button
                type="button"
                onClick={() => void handleRemove()}
                aria-label={`Supprimer ${attachment.name}`}
                className="rounded p-1 text-red-500 hover:bg-red-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </figure>
    );
  }

  return (
    <div className="flex items-center gap-3 rounded-xl border border-neutral-200 bg-neutral-50/70 px-3.5 py-2.5 dark:border-neutral-800 dark:bg-neutral-900/60">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
        <FileText className="h-4.5 w-4.5" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-neutral-800 dark:text-neutral-100">
          {attachment.name}
        </p>
        <p className="text-[11px] text-neutral-500">
          {formatBytes(attachment.size)} · {attachment.storage === 'vault' ? 'Coffre local' : 'IndexedDB'}
        </p>
      </div>
      <div className="flex items-center gap-1">
        {blobUrl && (
          <button
            type="button"
            onClick={handleDownload}
            aria-label={`Télécharger ${attachment.name}`}
            className="inline-flex items-center gap-1 rounded-lg border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
          >
            <Download className="h-3.5 w-3.5" />
            Ouvrir
          </button>
        )}
        {!readOnly && (
          <button
            type="button"
            onClick={() => void handleRemove()}
            aria-label={`Supprimer ${attachment.name}`}
            className="rounded-lg p-1.5 text-red-500 hover:bg-red-500/10"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
