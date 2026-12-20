import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  AlertCircle,
  Check,
  Cpu,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Layers,
  PenTool,
  Presentation,
  ScanText,
  Upload,
  X,
} from 'lucide-react';
import type { AISettings, Block, Page } from '../../types';
import { describeLocalError } from '../../utils/localAi';
import {
  AiBlocksPreview,
  runStructuredAiBlocks,
  type AIBlockResponse,
} from '../ai-blocks';
import { applyTaskModel, resolveTaskModel } from '../model-routing';
import { buildDrawingBlockFromPage, parseLocalDocument } from './documentImportService';
import {
  OCR_LANGUAGES,
  SUPPORTED_IMPORT_EXTENSIONS,
  type DocumentFormat,
  type ImportDestination,
  type ImportOutputMode,
  type ImportProgress,
  type OcrLanguage,
  type OcrMode,
  type ParsedDocumentResult,
} from './types';

interface DocumentImportModalProps {
  isOpen: boolean;
  activePage: Page | null;
  aiSettings: AISettings;
  onClose: () => void;
  onOpenAiSettings: () => void;
  onInsertIntoActivePage: (blocks: Block[], summary: string) => void;
  onCreateNewPage: (title: string, icon: string, blocks: Block[]) => void;
}

const FORMAT_META: Record<DocumentFormat, { label: string; icon: string }> = {
  pdf: { label: 'PDF', icon: '📄' },
  docx: { label: 'DOCX', icon: '📝' },
  pptx: { label: 'PPTX', icon: '📊' },
  txt: { label: 'TXT', icon: '📃' },
  md: { label: 'Markdown', icon: '📑' },
  csv: { label: 'CSV', icon: '📋' },
  image: { label: 'Image (OCR)', icon: '🖼️' },
};

function renderFormatIcon(format: DocumentFormat) {
  switch (format) {
    case 'csv':
      return <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
    case 'pptx':
      return <Presentation className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
    case 'image':
      return <ImageIcon className="w-4 h-4 text-purple-600 dark:text-purple-400" />;
    default:
      return <FileText className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5]" />;
  }
}

export function DocumentImportModal({
  isOpen,
  activePage,
  aiSettings,
  onClose,
  onOpenAiSettings,
  onInsertIntoActivePage,
  onCreateNewPage,
}: DocumentImportModalProps) {
  const [ocrMode, setOcrMode] = useState<OcrMode>('auto');
  const [ocrLanguage, setOcrLanguage] = useState<OcrLanguage>('fra');
  const [maxRenderPages, setMaxRenderPages] = useState<number>(8);
  const [destination, setDestination] = useState<ImportDestination>('new_page');
  const [outputMode, setOutputMode] = useState<ImportOutputMode>('blocks');

  const [dragActive, setDragActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [parsed, setParsed] = useState<ParsedDocumentResult | null>(null);
  const [selectedPages, setSelectedPages] = useState<number[]>([]);

  const [aiPreview, setAiPreview] = useState<{
    status: 'loading' | 'done' | 'error';
    attempt: number;
    maxAttempts: number;
    phase: 'generating' | 'retrying' | 'fallback_no_schema';
    rawText: string;
    response: AIBlockResponse | null;
    usedSchemaConstraint?: boolean;
    error?: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);

  const handleClose = useCallback(() => {
    abortRef.current?.abort();
    aiAbortRef.current?.abort();
    setBusy(false);
    setProgress(null);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleClose]);

  const handleReset = () => {
    abortRef.current?.abort();
    aiAbortRef.current?.abort();
    setParsed(null);
    setSelectedPages([]);
    setAiPreview(null);
    setError(null);
    setProgress(null);
    setBusy(false);
  };

  const processFile = async (file: File) => {
    abortRef.current?.abort();
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setParsed(null);
    setAiPreview(null);
    setBusy(true);
    setProgress({ stage: `Analyse de « ${file.name} »…`, percent: 3 });

    try {
      const result = await parseLocalDocument(file, {
        ocrMode,
        ocrLanguage,
        maxRenderPages,
        signal: controller.signal,
        onProgress: (p) => setProgress(p),
      });
      setParsed(result);
      setSelectedPages(result.renderedPages.map((p) => p.pageNumber));
      if (result.format === 'image' && !result.plainText.trim()) {
        setOutputMode('drawing_bg');
      } else {
        setOutputMode('blocks');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Import annulé.');
      } else {
        setError(err instanceof Error ? err.message : 'Erreur lors de la lecture du document.');
      }
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  const togglePageSelection = (pageNumber: number) => {
    setSelectedPages((prev) =>
      prev.includes(pageNumber)
        ? prev.filter((n) => n !== pageNumber)
        : [...prev, pageNumber].sort((a, b) => a - b)
    );
  };

  const runAiStructureOnDocument = async () => {
    if (!parsed || !parsed.plainText.trim()) return;
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    const previewPage: Page = activePage ?? {
      id: 'temp_import_page',
      parentId: null,
      title: parsed.title,
      icon: FORMAT_META[parsed.format].icon,
      cover: null,
      font: 'sans',
      fullWidth: false,
      smallText: false,
      locked: false,
      isFavorite: false,
      isDeleted: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      blocks: [],
    };

    const clipped = parsed.plainText.slice(0, 14_000);
    setAiPreview({
      status: 'loading',
      attempt: 1,
      maxAttempts: 3,
      phase: 'generating',
      rawText: '',
      response: null,
    });

    const routedSettings = applyTaskModel(aiSettings, 'structured');
    try {
      const res = await runStructuredAiBlocks({
        settings: routedSettings,
        page: { ...previewPage, blocks: [] },
        instruction: `Convertis et structure ce document importé (${FORMAT_META[parsed.format].label}) en blocs Atelier Notes propres et fidèles (titres h1/h2/h3, paragraphes, listes à puces, tâches, tableaux si pertinent) sans inventer d'informations :\n\n"""\n${clipped}\n"""`,
        signal: controller.signal,
        onProgress: (p) => {
          setAiPreview((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'loading',
                  attempt: p.attempt,
                  maxAttempts: p.maxAttempts,
                  phase: p.phase,
                  rawText: p.rawText,
                }
              : null
          );
        },
      });
      setAiPreview((prev) =>
        prev
          ? {
              ...prev,
              status: 'done',
              attempt: res.attempts,
              rawText: res.rawText,
              response: res.response,
              usedSchemaConstraint: res.usedSchemaConstraint,
            }
          : null
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setAiPreview(null);
        return;
      }
      setAiPreview((prev) =>
        prev
          ? {
              ...prev,
              status: 'error',
              error: describeLocalError(err, routedSettings),
            }
          : null
      );
    }
  };

  const commitBlocks = (blocksToInsert: Block[], summary: string) => {
    if (!parsed) return;
    if (destination === 'active_page' && activePage) {
      onInsertIntoActivePage(blocksToInsert, summary);
    } else {
      const cleanedBlocks =
        blocksToInsert.length > 1 &&
        blocksToInsert[0].type === 'h2' &&
        blocksToInsert[0].content.trim() === parsed.title.trim()
          ? blocksToInsert.slice(1)
          : blocksToInsert;
      onCreateNewPage(parsed.title, FORMAT_META[parsed.format].icon, cleanedBlocks);
    }
    handleReset();
    onClose();
  };

  const handleConfirmImport = () => {
    if (!parsed) return;
    const drawingBlocks = parsed.renderedPages
      .filter((p) => selectedPages.includes(p.pageNumber))
      .map((p) => buildDrawingBlockFromPage(p, parsed.title));

    if (outputMode === 'drawing_bg') {
      if (drawingBlocks.length === 0) return;
      commitBlocks(
        drawingBlocks,
        `${drawingBlocks.length} page${drawingBlocks.length > 1 ? 's' : ''} imprimée${drawingBlocks.length > 1 ? 's' : ''} en fond annotable`
      );
      return;
    }

    if (outputMode === 'both') {
      const combined = [...parsed.blocks, ...drawingBlocks];
      commitBlocks(
        combined,
        `${parsed.blocks.length} bloc${parsed.blocks.length > 1 ? 's' : ''} + ${drawingBlocks.length} fond${drawingBlocks.length > 1 ? 's' : ''} annotable${drawingBlocks.length > 1 ? 's' : ''}`
      );
      return;
    }

    commitBlocks(
      parsed.blocks,
      `${parsed.blocks.length} bloc${parsed.blocks.length > 1 ? 's' : ''} importé${parsed.blocks.length > 1 ? 's' : ''}`
    );
  };

  if (!isOpen) return null;

  const hasRenderablePages = Boolean(parsed && parsed.renderedPages.length > 0);
  const canConfirm =
    Boolean(parsed) &&
    (outputMode === 'drawing_bg' ? selectedPages.length > 0 : true) &&
    (destination === 'new_page' || Boolean(activePage));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Importer un document (PDF, DOCX, PPTX, CSV, OCR)"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="w-full max-w-[720px] max-h-[90vh] flex flex-col overflow-hidden rounded-xl bg-white dark:bg-[#1E1E1E] border border-[#37352F]/12 dark:border-white/12 shadow-[0_24px_64px_rgba(0,0,0,0.28)]">
        {/* En-tête */}
        <div className="px-5 py-3.5 border-b border-[#37352F]/10 dark:border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <ScanText className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#37352F] dark:text-white truncate">
                Importer un document &amp; OCR local
              </h2>
              <p className="text-[11px] text-[#37352F]/55 dark:text-white/50 truncate">
                PDF, DOCX, PPTX, TXT, MD, CSV &amp; Images — 100 % local (Tesseract Web Worker)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fermer la fenêtre d'import"
            className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/60 dark:text-white/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corps scrollable */}
        <div className="flex-1 overflow-y-auto notion-scroll p-5 space-y-4">
          {/* Options OCR & Destination */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-[#37352F]/60 dark:text-white/55 mb-1">
                OCR Tesseract local
              </label>
              <select
                value={ocrMode}
                onChange={(e) => setOcrMode(e.target.value as OcrMode)}
                disabled={busy}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white/90 focus:outline-none focus:border-[#2383E2] cursor-pointer"
              >
                <option value="auto">Auto (PDF scanné / image)</option>
                <option value="always">Toujours exécuter l’OCR</option>
                <option value="off">Désactivé</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#37352F]/60 dark:text-white/55 mb-1">
                Langue OCR
              </label>
              <select
                value={ocrLanguage}
                onChange={(e) => setOcrLanguage(e.target.value as OcrLanguage)}
                disabled={busy || ocrMode === 'off'}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white/90 focus:outline-none focus:border-[#2383E2] disabled:opacity-45 cursor-pointer"
              >
                {OCR_LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#37352F]/60 dark:text-white/55 mb-1">
                Pages PDF / diapos max (fond)
              </label>
              <select
                value={maxRenderPages}
                onChange={(e) => setMaxRenderPages(Number(e.target.value))}
                disabled={busy}
                className="w-full px-2.5 py-1.5 text-xs rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white/90 focus:outline-none focus:border-[#2383E2] cursor-pointer"
              >
                <option value={4}>4 pages max</option>
                <option value={8}>8 pages max</option>
                <option value={12}>12 pages max</option>
                <option value={20}>20 pages max</option>
              </select>
            </div>
          </div>

          {/* Zone de dépôt */}
          {!parsed && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              className={`p-7 rounded-lg border-2 border-dashed text-center space-y-3 transition-colors ${
                dragActive
                  ? 'border-[#2383E2] bg-[#2383E2]/[0.06]'
                  : 'border-[#37352F]/15 dark:border-white/15 bg-[#FAFAF9] dark:bg-[#232323]'
              }`}
            >
              <Upload className="w-7 h-7 mx-auto text-[#37352F]/45 dark:text-white/40" />
              <div className="space-y-1">
                <div className="text-xs font-medium text-[#37352F] dark:text-white/90">
                  Glissez-déposez un document ici
                </div>
                <div className="text-[11px] text-[#37352F]/55 dark:text-white/50">
                  PDF, DOCX, PPTX, TXT, MD, CSV, PNG, JPG, WEBP, BMP
                </div>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept={SUPPORTED_IMPORT_EXTENSIONS}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void processFile(file);
                }}
              />

              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#2383E2] text-white text-xs font-medium hover:bg-[#1A6FC4] disabled:opacity-45"
              >
                <FileText className="w-3.5 h-3.5" />
                Choisir un fichier sur l’ordinateur
              </button>

              {busy && progress && (
                <div className="pt-3 max-w-sm mx-auto space-y-1.5">
                  <div className="h-1.5 w-full rounded-full bg-[#37352F]/10 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-[#2383E2] transition-all duration-150"
                      style={{ width: `${Math.max(4, progress.percent)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#37352F]/65 dark:text-white/60">
                    <span className="truncate">{progress.stage}</span>
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="ml-2 text-rose-600 dark:text-rose-400 hover:underline shrink-0"
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/40 flex items-start gap-2 text-xs text-rose-800 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Résultat analysé */}
          {parsed && (
            <div className="space-y-4">
              {/* Carte résumé du fichier */}
              <div className="p-3.5 rounded-lg bg-[#F7F7F5] dark:bg-[#252525] border border-[#37352F]/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {renderFormatIcon(parsed.format)}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#37352F] dark:text-white truncate">
                      {parsed.fileName}
                    </div>
                    <div className="text-[11px] text-[#37352F]/55 dark:text-white/50 tabular-nums">
                      {FORMAT_META[parsed.format].label} · {parsed.blocks.length} bloc
                      {parsed.blocks.length > 1 ? 's' : ''}
                      {parsed.pageCount > 1 ? ` · ${parsed.pageCount} pages` : ''}
                      {parsed.ocrUsed ? ' · OCR Tesseract effectué' : ''}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-xs text-[#2383E2] dark:text-[#58A6F5] hover:underline shrink-0"
                >
                  Changer de fichier
                </button>
              </div>

              {parsed.warnings.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/40 space-y-1 text-xs text-amber-900 dark:text-amber-200">
                  {parsed.warnings.map((w, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Choix du mode de sortie */}
              <div className="space-y-2">
                <div className="text-[11px] font-medium text-[#37352F]/60 dark:text-white/55">
                  Mode d’intégration dans Atelier Notes
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setOutputMode('blocks')}
                    className={`p-2.5 rounded-lg border text-left transition-colors ${
                      outputMode === 'blocks'
                        ? 'border-[#2383E2] bg-[#2383E2]/[0.07] text-[#37352F] dark:text-white'
                        : 'border-[#37352F]/12 dark:border-white/12 hover:bg-[#F7F7F5] dark:hover:bg-[#262626] text-[#37352F]/75 dark:text-white/75'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      <FileText className="w-3.5 h-3.5" />
                      Blocs éditables
                    </div>
                    <div className="text-[10px] opacity-70 mt-0.5">
                      Titres, texte, listes ou tableau
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={!hasRenderablePages}
                    onClick={() => setOutputMode('drawing_bg')}
                    className={`p-2.5 rounded-lg border text-left transition-colors disabled:opacity-40 ${
                      outputMode === 'drawing_bg'
                        ? 'border-[#2383E2] bg-[#2383E2]/[0.07] text-[#37352F] dark:text-white'
                        : 'border-[#37352F]/12 dark:border-white/12 hover:bg-[#F7F7F5] dark:hover:bg-[#262626] text-[#37352F]/75 dark:text-white/75'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      <PenTool className="w-3.5 h-3.5" />
                      Fond de dessin
                    </div>
                    <div className="text-[10px] opacity-70 mt-0.5">
                      Annoter au stylet / surligneur
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={!hasRenderablePages}
                    onClick={() => setOutputMode('both')}
                    className={`p-2.5 rounded-lg border text-left transition-colors disabled:opacity-40 ${
                      outputMode === 'both'
                        ? 'border-[#2383E2] bg-[#2383E2]/[0.07] text-[#37352F] dark:text-white'
                        : 'border-[#37352F]/12 dark:border-white/12 hover:bg-[#F7F7F5] dark:hover:bg-[#262626] text-[#37352F]/75 dark:text-white/75'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      <Layers className="w-3.5 h-3.5" />
                      Texte + Fonds
                    </div>
                    <div className="text-[10px] opacity-70 mt-0.5">
                      Blocs extraits suivis des pages
                    </div>
                  </button>
                </div>
              </div>

              {/* Sélection des pages rendues pour fond de dessin */}
              {hasRenderablePages && (outputMode === 'drawing_bg' || outputMode === 'both') && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] text-[#37352F]/60 dark:text-white/55">
                    <span>
                      Pages à imprimer en fond de dessin ({selectedPages.length}/{parsed.renderedPages.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedPages(
                          selectedPages.length === parsed.renderedPages.length
                            ? []
                            : parsed.renderedPages.map((p) => p.pageNumber)
                        )
                      }
                      className="text-[#2383E2] dark:text-[#58A6F5] hover:underline"
                    >
                      {selectedPages.length === parsed.renderedPages.length
                        ? 'Tout désélectionner'
                        : 'Tout sélectionner'}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-[210px] overflow-y-auto notion-scroll pr-1">
                    {parsed.renderedPages.map((rp) => {
                      const active = selectedPages.includes(rp.pageNumber);
                      return (
                        <button
                          key={rp.pageNumber}
                          type="button"
                          onClick={() => togglePageSelection(rp.pageNumber)}
                          className={`relative rounded-lg overflow-hidden border-2 transition-colors text-left ${
                            active
                              ? 'border-[#2383E2]'
                              : 'border-[#37352F]/12 dark:border-white/12 opacity-65 hover:opacity-100'
                          }`}
                        >
                          <img
                            src={rp.dataUrl}
                            alt={rp.label}
                            className="w-full h-24 object-contain bg-white"
                          />
                          <div className="px-2 py-1 text-[10px] font-medium flex items-center justify-between bg-[#F7F7F5] dark:bg-[#2A2A2A] text-[#37352F] dark:text-white/85">
                            <span>{rp.label}</span>
                            {active && <Check className="w-3 h-3 text-[#2383E2]" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Aperçu texte + option IA locale */}
              {outputMode !== 'drawing_bg' && parsed.plainText.trim() && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#37352F]/60 dark:text-white/55">
                      Aperçu du texte extrait
                    </span>
                    <button
                      type="button"
                      onClick={() => void runAiStructureOnDocument()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#2383E2]/10 text-[#2383E2] dark:bg-[#3D98F0]/15 dark:text-[#58A6F5] hover:bg-[#2383E2]/20"
                    >
                      <Cpu className="w-3 h-3" />
                      Structurer avec GPT OSS 20B
                    </button>
                  </div>
                  <pre className="max-h-[140px] overflow-y-auto notion-scroll p-3 rounded-lg bg-[#F7F7F5] dark:bg-[#252525] border border-[#37352F]/10 dark:border-white/10 text-[11px] font-mono whitespace-pre-wrap text-[#37352F]/80 dark:text-white/80 leading-relaxed">
                    {parsed.plainText.slice(0, 2200)}
                    {parsed.plainText.length > 2200 ? '\n…' : ''}
                  </pre>
                </div>
              )}

              {/* Aperçu IA structuré (Phase 1 réutilisée) */}
              {aiPreview && (
                <AiBlocksPreview
                  title="Structuration du document importé"
                  modelName={resolveTaskModel(aiSettings, 'structured')}
                  status={aiPreview.status}
                  attempt={aiPreview.attempt}
                  maxAttempts={aiPreview.maxAttempts}
                  phase={aiPreview.phase}
                  rawText={aiPreview.rawText}
                  response={aiPreview.response}
                  currentBlocks={[]}
                  error={aiPreview.error}
                  usedSchemaConstraint={aiPreview.usedSchemaConstraint}
                  onAccept={(nextBlocks, summary) => {
                    const extraDrawings =
                      outputMode === 'both'
                        ? parsed.renderedPages
                            .filter((p) => selectedPages.includes(p.pageNumber))
                            .map((p) => buildDrawingBlockFromPage(p, parsed.title))
                        : [];
                    commitBlocks([...nextBlocks, ...extraDrawings], summary);
                    setAiPreview(null);
                  }}
                  onRegenerate={() => void runAiStructureOnDocument()}
                  onCancel={() => {
                    aiAbortRef.current?.abort();
                    setAiPreview(null);
                  }}
                  onStop={() => aiAbortRef.current?.abort()}
                  onOpenSettings={onOpenAiSettings}
                />
              )}
            </div>
          )}
        </div>

        {/* Pied fixe */}
        <div className="px-5 py-3 border-t border-[#37352F]/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 bg-[#FAFAF9] dark:bg-[#222222] shrink-0">
          <div className="flex items-center gap-2 text-xs">
            <label className="text-[11px] text-[#37352F]/60 dark:text-white/55">
              Destination :
            </label>
            <select
              value={destination}
              onChange={(e) => setDestination(e.target.value as ImportDestination)}
              className="px-2 py-1 text-xs rounded-md bg-white dark:bg-[#2A2A2A] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white/90 focus:outline-none focus:border-[#2383E2] cursor-pointer"
            >
              <option value="new_page">Nouvelle page</option>
              <option value="active_page" disabled={!activePage}>
                Page active{activePage ? ` (${activePage.title || 'Sans titre'})` : ''}
              </option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="px-3 py-1.5 text-xs rounded-md text-[#37352F]/70 dark:text-white/70 hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08]"
            >
              Fermer
            </button>
            <button
              type="button"
              disabled={!canConfirm}
              onClick={handleConfirmImport}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#2383E2] text-white hover:bg-[#1A6FC4] disabled:opacity-40"
            >
              {outputMode === 'drawing_bg'
                ? 'Insérer comme fond annotable'
                : destination === 'new_page'
                  ? 'Créer la page'
                  : 'Insérer dans la page'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
