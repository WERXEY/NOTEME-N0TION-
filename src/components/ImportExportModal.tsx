import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Download,
  FileCode2,
  FileJson,
  FileText,
  FolderOpen,
  Lock,
  Printer,
  RotateCcw,
  ScanText,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import type { Page } from '../types';
import {
  exportWorkspaceMarkdownToVault,
  getDesktopVaultBridge,
  savePagesToDesktopVault,
} from '../features/local-vault';
import {
  buildDailyBackupFileName,
  buildWorkspaceBackupZip,
  downloadBackupZipInBrowser,
  extractPagesFromBackupZip,
  type BackupEntry,
} from '../features/vault-security';

interface ImportExportModalProps {
  isOpen: boolean;
  activePage: Page | null;
  pages: Page[];
  onClose: () => void;
  onExportActiveMarkdown: (page: Page) => void;
  onExportActiveHtml?: (page: Page) => void;
  onExportActivePdf?: (page: Page) => void;
  onExportActiveDocx?: (page: Page) => void;
  onExportJson: () => void;
  onImportMarkdown: (title: string, content: string) => void;
  onImportJson: (pages: Page[]) => void;
  onOpenDocumentImport?: () => void;
  onNotify?: (msg: string) => void;
  vaultEncrypted?: boolean;
  onSetVaultEncryption?: (passphrase: string | null) => Promise<void>;
  onRestoreBackupPages?: (pages: Page[]) => void;
}

export function ImportExportModal({
  isOpen,
  activePage,
  pages,
  onClose,
  onExportActiveMarkdown,
  onExportActiveHtml,
  onExportActivePdf,
  onExportActiveDocx,
  onExportJson,
  onImportMarkdown,
  onImportJson,
  onOpenDocumentImport,
  onNotify,
  vaultEncrypted = false,
  onSetVaultEncryption,
  onRestoreBackupPages,
}: ImportExportModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [vaultPath, setVaultPath] = useState<string | null>(null);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [passphraseInput, setPassphraseInput] = useState('');
  const [busyBackup, setBusyBackup] = useState(false);
  const vaultBridge = getDesktopVaultBridge();

  useEffect(() => {
    if (!isOpen || !vaultBridge) return;
    void vaultBridge.getInfo().then((info) => {
      if (info.ok) setVaultPath(info.vaultPath);
    });
    if (vaultBridge.listBackups) {
      void vaultBridge.listBackups().then((res) => {
        if (res.ok) setBackups(res.backups);
      });
    }
  }, [isOpen, vaultBridge]);

  const handleCreateBackup = async () => {
    setBusyBackup(true);
    setError(null);
    try {
      const bytes = await buildWorkspaceBackupZip(pages);
      const fileName = buildDailyBackupFileName();
      if (vaultBridge?.saveBackup && vaultPath) {
        const res = await vaultBridge.saveBackup({ fileName, bytes, maxKeep: 14 });
        if (!res.ok) throw new Error(res.error || 'Échec sauvegarde ZIP.');
        if (vaultBridge.listBackups) {
          const listRes = await vaultBridge.listBackups();
          if (listRes.ok) setBackups(listRes.backups);
        }
        onNotify?.(`Sauvegarde enregistrée : ${fileName} (rotation 14 jours).`);
      } else {
        downloadBackupZipInBrowser(bytes, fileName);
        onNotify?.(`Archive ZIP téléchargée : ${fileName}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur création sauvegarde.');
    } finally {
      setBusyBackup(false);
    }
  };

  const handleRestoreBackup = async (fileName: string) => {
    if (!vaultBridge?.loadBackup) return;
    setError(null);
    try {
      const res = await vaultBridge.loadBackup(fileName);
      if (!res.ok || !res.bytes) throw new Error(res.error || 'Sauvegarde introuvable.');
      const restored = await extractPagesFromBackupZip(new Uint8Array(res.bytes));
      if (onRestoreBackupPages) onRestoreBackupPages(restored);
      else onImportJson(restored);
      onNotify?.(`Sauvegarde restaurée (${restored.length} pages).`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de restaurer cette archive.');
    }
  };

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
              <div className="space-y-1.5">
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

                {(onExportActiveHtml || onExportActivePdf || onExportActiveDocx) && (
                  <div className="grid grid-cols-3 gap-1.5">
                    {onExportActiveHtml && (
                      <button
                        type="button"
                        onClick={() => {
                          onExportActiveHtml(activePage);
                          onClose();
                        }}
                        className="flex items-center justify-center gap-1.5 py-2 rounded-lg border border-[#37352F]/10 dark:border-white/10 hover:bg-[#F7F7F5] dark:hover:bg-[#2A2A2A] text-xs font-medium"
                      >
                        <FileCode2 className="w-3.5 h-3.5" />
                        HTML
                      </button>
                    )}
                    {onExportActivePdf && (
                      <button
                        type="button"
                        onClick={() => {
                          onExportActivePdf(activePage);
                          onClose();
                        }}
                        className="flex items-center justify-center gap-1.5 py-2 rounded-lg border border-[#37352F]/10 dark:border-white/10 hover:bg-[#F7F7F5] dark:hover:bg-[#2A2A2A] text-xs font-medium"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        PDF
                      </button>
                    )}
                    {onExportActiveDocx && (
                      <button
                        type="button"
                        onClick={() => {
                          onExportActiveDocx(activePage);
                          onClose();
                        }}
                        className="flex items-center justify-center gap-1.5 py-2 rounded-lg border border-[#37352F]/10 dark:border-white/10 hover:bg-[#F7F7F5] dark:hover:bg-[#2A2A2A] text-xs font-medium"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        DOCX
                      </button>
                    )}
                  </div>
                )}
              </div>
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

            {vaultBridge && (
              <div className="p-3 rounded-lg border border-[#37352F]/10 dark:border-white/10 bg-[#FAFAF9] dark:bg-[#262626] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#37352F] dark:text-white flex items-center gap-1.5">
                    <FolderOpen className="w-3.5 h-3.5 text-[#2383E2] dark:text-[#58A6F5]" />
                    Coffre sur disque local
                  </span>
                  {vaultPath && (
                    <button
                      type="button"
                      onClick={() => {
                        void vaultBridge.clearFolder().then(() => {
                          setVaultPath(null);
                          onNotify?.('Dossier de coffre détaché.');
                        });
                      }}
                      className="text-[11px] text-rose-600 dark:text-rose-400 hover:underline"
                    >
                      Détacher
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-[#37352F]/60 dark:text-white/55 truncate">
                  {vaultPath || 'Aucun dossier choisi (compatible dossier partagé / synchro).'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      void vaultBridge.chooseFolder().then(async (res) => {
                        if (res.ok && res.vaultPath) {
                          setVaultPath(res.vaultPath);
                          await savePagesToDesktopVault(pages);
                          onNotify?.('Coffre disque configuré et synchronisé.');
                        }
                      });
                    }}
                    className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#37352F]/15 dark:border-white/15 bg-white dark:bg-[#2F2F2F] hover:bg-[#F1F1EE]"
                  >
                    {vaultPath ? 'Changer de dossier' : 'Choisir un dossier'}
                  </button>
                  {vaultPath && (
                    <button
                      type="button"
                      onClick={() => {
                        void exportWorkspaceMarkdownToVault(pages).then((res) => {
                          if (res.ok) {
                            onNotify?.(`${res.count ?? 0} notes exportées en Markdown dans le coffre.`);
                          } else {
                            setError(res.error || 'Export Markdown échoué.');
                          }
                        });
                      }}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-[#2383E2] text-white hover:bg-[#1A6FC4]"
                    >
                      Miroir Markdown (.md)
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Sauvegardes automatiques tournantes (.zip) & Chiffrement AES-GCM */}
            <div className="p-3 rounded-lg border border-[#37352F]/10 dark:border-white/10 bg-[#FAFAF9] dark:bg-[#262626] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#37352F] dark:text-white flex items-center gap-1.5">
                  <Archive className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Sauvegarde complète (.zip)
                </span>
                <button
                  type="button"
                  disabled={busyBackup}
                  onClick={() => void handleCreateBackup()}
                  className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  {busyBackup ? 'Création…' : 'Sauvegarder maintenant'}
                </button>
              </div>
              {backups.length > 0 && (
                <div className="max-h-24 overflow-y-auto space-y-1">
                  {backups.slice(0, 5).map((b) => (
                    <div
                      key={b.fileName}
                      className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-white/70 dark:bg-neutral-900/60"
                    >
                      <span className="truncate font-mono">{b.fileName}</span>
                      <button
                        type="button"
                        onClick={() => void handleRestoreBackup(b.fileName)}
                        className="inline-flex items-center gap-1 text-[#2383E2] hover:underline shrink-0 ml-2"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Restaurer
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {onSetVaultEncryption && vaultPath && (
                <div className="pt-2 border-t border-[#37352F]/10 dark:border-white/10 space-y-2">
                  <div className="flex items-center justify-between text-xs font-medium text-[#37352F] dark:text-white">
                    <span className="inline-flex items-center gap-1.5">
                      {vaultEncrypted ? (
                        <Lock className="w-3.5 h-3.5 text-amber-500" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5 text-[#37352F]/50 dark:text-white/50" />
                      )}
                      Chiffrement du coffre (AES-GCM)
                    </span>
                    <span className="text-[11px] font-normal text-[#37352F]/55 dark:text-white/50">
                      {vaultEncrypted ? 'Actif' : 'Inactif'}
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="password"
                      value={passphraseInput}
                      onChange={(e) => setPassphraseInput(e.target.value)}
                      placeholder={vaultEncrypted ? 'Nouveau mot de passe…' : 'Définir un mot de passe (min 4 car.)'}
                      aria-label="Mot de passe de chiffrement du coffre"
                      className="flex-1 min-w-0 rounded-md border border-[#37352F]/15 dark:border-white/15 bg-white dark:bg-[#1E1E1E] px-2 py-1 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        void onSetVaultEncryption(passphraseInput.trim() || null)
                          .then(() => {
                            setPassphraseInput('');
                          })
                          .catch((err) => {
                            setError(err instanceof Error ? err.message : 'Erreur chiffrement.');
                          });
                      }}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#37352F]/15 dark:border-white/15 bg-white dark:bg-[#2F2F2F] hover:bg-[#F1F1EE]"
                    >
                      {passphraseInput.trim() ? 'Activer' : vaultEncrypted ? 'Désactiver' : 'Activer'}
                    </button>
                  </div>
                </div>
              )}
            </div>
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
