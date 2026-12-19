import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check, Code2, FileText, ScanText, Sigma, X } from 'lucide-react';
import type { DrawingData } from '../drawing-block';
import { clampDrawingHeight, computeEffectiveWidth } from '../drawing-block';
import { runLocalOcrBatch } from '../document-import/ocrService';
import { OCR_LANGUAGES, type OcrLanguage } from '../document-import/types';
import { convertTextToLatex } from './latexConverter';

interface HandwritingOcrModalProps {
  isOpen: boolean;
  drawingData: DrawingData | null;
  onClose: () => void;
  onInsertResult: (content: string, mode: 'paragraph' | 'latex') => void;
}

/**
 * Rend le dessin vectoriel en noir pur sur fond blanc à 2x pour optimiser l'OCR manuscrit.
 */
function renderStrokesForOcr(data: DrawingData): string {
  const width = Math.max(200, data.width || 920);
  const height = clampDrawingHeight(data.height);
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.scale(scale, scale);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  for (const stroke of data.strokes) {
    const pts = stroke.points;
    if (pts.length === 0) continue;
    ctx.save();
    ctx.strokeStyle = stroke.tool === 'highlighter' ? '#666666' : '#000000';
    ctx.fillStyle = '#000000';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = stroke.tool === 'highlighter' ? 0.25 : 1;

    if (pts.length === 1) {
      const r = Math.max(1.2, computeEffectiveWidth(stroke.size, pts[0], stroke.tool) / 2);
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, r, 0, Math.PI * 2);
      ctx.fill();
    } else {
      for (let i = 1; i < pts.length; i++) {
        ctx.lineWidth = Math.max(2, computeEffectiveWidth(stroke.size, pts[i], stroke.tool));
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  return canvas.toDataURL('image/png');
}

export function HandwritingOcrModal({
  isOpen,
  drawingData,
  onClose,
  onInsertResult,
}: HandwritingOcrModalProps) {
  const [language, setLanguage] = useState<OcrLanguage>('fra');
  const [mode, setMode] = useState<'paragraph' | 'latex'>('paragraph');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [rawText, setRawText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen || !drawingData) return;
    setPreviewUrl(renderStrokesForOcr(drawingData));
    setError(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, drawingData, handleClose]);

  const handleRecognize = async () => {
    if (!previewUrl) return;
    setBusy(true);
    setError(null);
    setProgress(5);
    setStage('Lancement de Tesseract local…');
    try {
      const [text] = await runLocalOcrBatch([{ source: previewUrl }], language, {
        onProgress: (p) => {
          setProgress(p.percent);
          setStage(p.stage);
        },
      });
      setRawText(text || '');
      if (!text?.trim()) {
        setError('Aucun caractère détecté. Écrivez plus grand ou plus lisiblement, ou saisissez le texte ci-dessous.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur OCR manuscrit.');
    } finally {
      setBusy(false);
    }
  };

  if (!isOpen || !drawingData) return null;

  const latexPreview = convertTextToLatex(rawText);
  const finalOutput = mode === 'latex' ? latexPreview : rawText.trim();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Reconnaissance d'écriture manuscrite"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="w-full max-w-[640px] max-h-[90vh] flex flex-col overflow-hidden rounded-xl bg-white dark:bg-[#1E1E1E] border border-[#37352F]/12 dark:border-white/12 shadow-[0_24px_64px_rgba(0,0,0,0.28)]">
        <div className="px-5 py-3.5 border-b border-[#37352F]/10 dark:border-white/10 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Sigma className="w-4 h-4 text-[#2383E2] dark:text-[#58A6F5]" />
            <div>
              <h2 className="text-sm font-semibold text-[#37352F] dark:text-white">
                Écriture manuscrite → Texte / LaTeX
              </h2>
              <p className="text-[11px] text-[#37352F]/55 dark:text-white/50">
                Conversion locale d’un bloc dessin via Tesseract Web Worker
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Fermer"
            className="p-1.5 rounded-md hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08] text-[#37352F]/60 dark:text-white/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto notion-scroll p-5 space-y-4">
          {previewUrl && (
            <div className="rounded-lg border border-[#37352F]/12 dark:border-white/12 bg-white overflow-hidden">
              <img
                src={previewUrl}
                alt="Aperçu noir et blanc pour OCR"
                className="w-full max-h-40 object-contain"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as OcrLanguage)}
              className="px-2.5 py-1.5 text-xs rounded-md bg-[#F7F7F5] dark:bg-[#262626] border border-[#37352F]/12 dark:border-white/12 text-[#37352F] dark:text-white"
            >
              {OCR_LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={busy || drawingData.strokes.length === 0}
              onClick={() => void handleRecognize()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#2383E2] text-white hover:bg-[#1A6FC4] disabled:opacity-45"
            >
              <ScanText className="w-3.5 h-3.5" />
              {busy ? `Analyse ${progress}%…` : 'Reconnaître (OCR local)'}
            </button>
          </div>

          {busy && (
            <div className="space-y-1">
              <div className="h-1.5 rounded-full bg-[#37352F]/10 dark:bg-white/10 overflow-hidden">
                <div className="h-full bg-[#2383E2] transition-all" style={{ width: `${progress}%` }} />
              </div>
              <div className="text-[11px] text-[#37352F]/55 dark:text-white/50">{stage}</div>
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/40 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#37352F]/75 dark:text-white/75">
              Texte reconnu (modifiable)
            </label>
            <textarea
              rows={3}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Ex. x^2 + sqrt(a+b) <= pi"
              className="w-full p-2.5 rounded-lg bg-[#F7F7F5] dark:bg-[#252525] border border-[#37352F]/12 dark:border-white/12 text-xs font-mono text-[#37352F] dark:text-white"
            />
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setMode('paragraph')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-medium ${
                mode === 'paragraph'
                  ? 'border-[#2383E2] bg-[#2383E2]/[0.08] text-[#2383E2] dark:text-[#58A6F5]'
                  : 'border-[#37352F]/12 dark:border-white/12 text-[#37352F]/70 dark:text-white/70'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Texte simple
            </button>
            <button
              type="button"
              onClick={() => setMode('latex')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-medium ${
                mode === 'latex'
                  ? 'border-[#2383E2] bg-[#2383E2]/[0.08] text-[#2383E2] dark:text-[#58A6F5]'
                  : 'border-[#37352F]/12 dark:border-white/12 text-[#37352F]/70 dark:text-white/70'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              Formule LaTeX
            </button>
          </div>

          {mode === 'latex' && latexPreview && (
            <div className="p-3 rounded-lg bg-[#F7F7F5] dark:bg-[#252525] border border-[#37352F]/10 dark:border-white/10 text-xs font-mono text-[#37352F] dark:text-white/90 break-all">
              $${latexPreview}$$
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[#37352F]/10 dark:border-white/10 flex justify-end gap-2 bg-[#FAFAF9] dark:bg-[#222222] shrink-0">
          <button
            type="button"
            onClick={handleClose}
            className="px-3 py-1.5 text-xs rounded-md text-[#37352F]/70 dark:text-white/70 hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08]"
          >
            Fermer
          </button>
          <button
            type="button"
            disabled={!finalOutput}
            onClick={() => {
              onInsertResult(mode === 'latex' ? `$$${finalOutput}$$` : finalOutput, mode);
              handleClose();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#2383E2] text-white hover:bg-[#1A6FC4] disabled:opacity-40"
          >
            <Check className="w-3.5 h-3.5" />
            Insérer sous le dessin
          </button>
        </div>
      </div>
    </div>
  );
}
