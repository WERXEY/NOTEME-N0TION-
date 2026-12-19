import { useRef, useState } from 'react';
import { Download, FileJson, FileText, ScanText, Upload, X } from 'lucide-react';
import type { Page } from '../types';

interface ImportExportModalProps {
  isOpen: boolean;
  activePage: Page | null;
  pages: Page[];
  onClose: () => void;
  onExportActiveMarkdown: (page: Page) => void;
  onExportJson: () => void;
  onImportMarkdown: (title: string, content: string) => void;
  onImportJson: (pages: Page[]) => void;
  onOpenDocumentImport?: () => void;
}

export function ImportExportModal({
  isOpen,
  activePage,
  pages,
  onClose,
  onExportActiveMarkdown,
  onExportJson,
  onImportMarkdown,
  onImportJson,
  onOpenDocumentImport,
}: ImportExportModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      if (file.name.endsWith('.json')) {
        const parsed = JSON.parse(text) as { pages?: Page[] } | Page[];
        const importedPages = Array.isArray(parsed) ? parsed : parsed.pages;
        if (!Array.isArray(importedPages) || importedPages.length === 0) {
          throw new Error('Fichier JSON invalide : aucune page trouvée.');
        }
        onImportJson(importedPages);
        onClose();
      } else {
        const title = file.name.replace(/\.(md|markdown|txt)$/i, '');
        onImportMarkdown(title, text);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Impossible d'importer ce fichier.");
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30 dark:bg-black/60"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Importer ou exporter vos données"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl bg-white dark:bg-[#222222] border border-[#37352F]/14 dark:border-white/14 shadow-[0_20px_56px_rgba(15,15,15,0.24)] overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[#37352F]/10 dark:border-white/10 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#37352F] dark:text-white">
            Importer / Exporter
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="p-1 rounded hover:bg-[#37352F]/[0.07] dark:hover:bg-white/[0.1]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-medium text-[#37352F]/65 dark:text-white/60">
              Exporter vos notes locales
            </div>
            {activePage && (
              <button
                type="button"
                onClick={() => {
                  onExportActiveMarkdown(activePage);
                  onClose();
                }}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-[#37352F]/10 dark:border-white/10 hover:bg-[#F7F7F5] dark:hover:bg-[#2A2A2A] text-left"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <FileText className="w-4 h-4 text-[#37352F]/65 dark:text-white/65 shrink-0" />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium truncate">
                      Exporter « {activePage.title || 'Sans titre'} »
                    </span>
                    <span className="block text-[11px] text-[#37352F]/50 dark:text-white/45">
                      Format Markdown (.md)
                    </span>
                  </span>
                </span>
                <Download className="w-4 h-4 text-[#37352F]/45 shrink-0" />
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onExportJson();
                onClose();
              }}
              className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg border border-[#37352F]/10 dark:border-white/10 hover:bg-[#F7F7F5] dark:hover:bg-[#2A2A2A] text-left"
            >
              <span className="flex items-center gap-2.5">
                <FileJson className="w-4 h-4 text-[#37352F]/65 dark:text-white/65 shrink-0" />
                <span>
                  <span className="block text-[13px] font-medium">
                    Sauvegarder tout l’espace
                  </span>
                  <span className="block text-[11px] text-[#37352F]/50 dark:text-white/45 tabular-nums">
                    {pages.filter((p) => !p.isDeleted).length} pages · Archive JSON
                  </span>
                </span>
              </span>
              <Download className="w-4 h-4 text-[#37352F]/45 shrink-0" />
            </button>
          </div>

          <div className="pt-3 border-t border-[#37352F]/10 dark:border-white/10 space-y-2.5">
            {onOpenDocumentImport && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDocumentImport();
                }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#2383E2]/[0.08] dark:bg-[#3D98F0]/14 border border-[#2383E2]/25 hover:bg-[#2383E2]/[0.14] text-left transition-colors"
              >
                <ScanText className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5] shrink-0" />
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-[#2383E2] dark:text-[#58A6F5]">
                    Importer PDF, DOCX, PPTX, CSV ou Image (OCR)
                  </span>
                  <span className="block text-[11px] text-[#37352F]/60 dark:text-white/55">
                    Extraction locale, OCR Tesseract &amp; fond annotable
                  </span>
                </span>
              </button>
            )}
            <div className="text-xs font-medium text-[#37352F]/65 dark:text-white/60">
              Importer une sauvegarde (.json) ou Markdown (.md, .txt)
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".md,.markdown,.txt,.json"
              onChange={(e) => void handleFile(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-dashed border-[#37352F]/22 dark:border-white/22 hover:bg-[#F7F7F5] dark:hover:bg-[#2A2A2A] text-xs font-medium text-[#37352F] dark:text-white/90"
            >
              <Upload className="w-4 h-4" />
              Choisir un fichier sur l’ordinateur
            </button>
            {error && (
              <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
