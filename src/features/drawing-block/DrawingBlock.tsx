import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  Download,
  Eraser,
  GripHorizontal,
  Highlighter,
  ImagePlus,
  PenTool,
  Redo2,
  Sigma,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { createId } from '../../utils/workspaceLogic';
import {
  DRAWING_DEFAULT_COLORS,
  DRAWING_SIZES,
  type DrawingBackground,
  type DrawingData,
  type DrawingPoint,
  type DrawingStroke,
  type DrawingTool,
} from './drawingTypes';
import { exportDrawingAsPng, exportDrawingAsSvg } from './exportUtils';
import {
  clampDrawingHeight,
  computeEffectiveWidth,
  computeFittedBackgroundRect,
  hitTestStroke,
  resolveStrokeColor,
} from './geometry';

interface DrawingBlockProps {
  data: DrawingData;
  locked: boolean;
  onChange: (next: DrawingData) => void;
  onNotify?: (msg: string) => void;
  onRecognizeHandwriting?: (data: DrawingData) => void;
}

const BACKGROUNDS: ReadonlyArray<{ id: DrawingBackground; label: string }> = [
  { id: 'plain', label: 'Uni' },
  { id: 'dots', label: 'Points' },
  { id: 'grid', label: 'Grille' },
  { id: 'lined', label: 'Ligné' },
];

function useIsDark(): boolean {
  const [dark, setDark] = useState(() =>
    typeof document !== 'undefined'
      ? document.documentElement.classList.contains('dark')
      : false
  );

  useEffect(() => {
    const root = document.documentElement;
    const obs = new MutationObserver(() => {
      setDark(root.classList.contains('dark'));
    });
    obs.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  return dark;
}

function drawStrokeOnCtx(
  ctx: CanvasRenderingContext2D,
  stroke: DrawingStroke,
  isDark: boolean
) {
  const pts = stroke.points;
  if (pts.length === 0) return;

  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, stroke.opacity));
  const color = resolveStrokeColor(stroke.color, isDark);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (pts.length === 1) {
    const r = Math.max(0.7, computeEffectiveWidth(stroke.size, pts[0], stroke.tool) / 2);
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (stroke.tool === 'highlighter') {
    ctx.lineWidth = computeEffectiveWidth(stroke.size, pts[0], 'highlighter');
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i].x + pts[i + 1].x) / 2;
      const my = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.stroke();
  } else {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      ctx.lineWidth = computeEffectiveWidth(stroke.size, b, 'pen');
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function DrawingBlock({ data, locked, onChange, onNotify, onRecognizeHandwriting }: DrawingBlockProps) {
  const isDark = useIsDark();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [tool, setTool] = useState<DrawingTool>('pen');
  const [color, setColor] = useState<string>(DRAWING_DEFAULT_COLORS[0].hex);
  const [size, setSize] = useState<number>(4);
  const [confirmClear, setConfirmClear] = useState(false);
  const [undoStack, setUndoStack] = useState<DrawingStroke[][]>([]);
  const [redoStack, setRedoStack] = useState<DrawingStroke[][]>([]);
  const [pointerHint, setPointerHint] = useState<'idle' | 'pen' | 'touch' | 'mouse'>('idle');
  const [canvasBox, setCanvasBox] = useState<{ w: number; h: number }>({
    w: data.width || 920,
    h: clampDrawingHeight(data.height),
  });

  const activeStrokeRef = useRef<DrawingStroke | null>(null);
  const isErasingRef = useRef(false);
  const eraserHistorySavedRef = useRef(false);
  const workingStrokesRef = useRef<DrawingStroke[]>(data.strokes);
  const resizeStartRef = useRef<{ startY: number; startHeight: number } | null>(null);
  const bgImageRef = useRef<HTMLImageElement | null>(null);
  const bgFileInputRef = useRef<HTMLInputElement>(null);
  const [bgLoadedKey, setBgLoadedKey] = useState('');

  useEffect(() => {
    workingStrokesRef.current = data.strokes;
  }, [data.strokes]);

  useEffect(() => {
    const src = data.backgroundImage?.dataUrl;
    if (!src) {
      bgImageRef.current = null;
      setBgLoadedKey('');
      return;
    }
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      bgImageRef.current = img;
      setBgLoadedKey(`${src.length}:${src.slice(-24)}`);
    };
    img.onerror = () => {
      if (cancelled) return;
      bgImageRef.current = null;
      setBgLoadedKey('');
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [data.backgroundImage?.dataUrl]);

  // Suivre la taille du conteneur pour un rendu HiDPI net
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      setCanvasBox({
        w: Math.max(180, Math.round(rect.width)),
        h: clampDrawingHeight(data.height),
      });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [data.height]);

  const redraw = useCallback(
    (strokesToDraw?: DrawingStroke[]) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      const cssW = canvasBox.w;
      const cssH = canvasBox.h;
      const logicalW = Math.max(100, data.width || 920);
      const logicalH = clampDrawingHeight(data.height);

      if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
        canvas.width = Math.round(cssW * dpr);
        canvas.height = Math.round(cssH * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.scale((cssW * dpr) / logicalW, (cssH * dpr) / logicalH);

      // Motif de papier léger
      const guideColor = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(55,53,47,0.11)';
      if (data.background === 'dots') {
        ctx.fillStyle = guideColor;
        for (let y = 12; y < logicalH; y += 24) {
          for (let x = 12; x < logicalW; x += 24) {
            ctx.beginPath();
            ctx.arc(x, y, 1.25, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (data.background === 'grid') {
        ctx.strokeStyle = guideColor;
        ctx.lineWidth = 0.8;
        for (let x = 24; x < logicalW; x += 24) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, logicalH);
          ctx.stroke();
        }
        for (let y = 24; y < logicalH; y += 24) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(logicalW, y);
          ctx.stroke();
        }
      } else if (data.background === 'lined') {
        ctx.strokeStyle = guideColor;
        ctx.lineWidth = 0.9;
        for (let y = 28; y < logicalH; y += 28) {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(logicalW, y);
          ctx.stroke();
        }
      }

      const bgImg = bgImageRef.current;
      if (bgImg && data.backgroundImage) {
        const fitted = computeFittedBackgroundRect(
          logicalW,
          logicalH,
          data.backgroundImage.naturalWidth || bgImg.naturalWidth,
          data.backgroundImage.naturalHeight || bgImg.naturalHeight
        );
        ctx.save();
        ctx.globalAlpha = Math.max(0.15, Math.min(1, data.backgroundImage.opacity ?? 1));
        ctx.drawImage(bgImg, fitted.x, fitted.y, fitted.width, fitted.height);
        ctx.restore();
      }

      const list = strokesToDraw ?? workingStrokesRef.current;
      for (const stroke of list) {
        drawStrokeOnCtx(ctx, stroke, isDark);
      }
      if (activeStrokeRef.current) {
        drawStrokeOnCtx(ctx, activeStrokeRef.current, isDark);
      }
    },
    [
      bgLoadedKey,
      canvasBox.h,
      canvasBox.w,
      data.background,
      data.backgroundImage,
      data.height,
      data.width,
      isDark,
    ]
  );

  useEffect(() => {
    redraw(data.strokes);
  }, [data.strokes, redraw]);

  const toLogicalPoint = (e: PointerEvent | ReactPointerEvent<HTMLCanvasElement>): DrawingPoint => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const logicalW = Math.max(100, data.width || 920);
    const logicalH = clampDrawingHeight(data.height);
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * logicalW;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * logicalH;
    const rawP = e.pointerType === 'pen' ? e.pressure : e.pressure > 0 ? e.pressure : 0.5;
    return {
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      p: Math.round(Math.max(0.05, Math.min(1, rawP)) * 100) / 100,
      ...(e.tiltX ? { tx: Math.round(e.tiltX) } : {}),
      ...(e.tiltY ? { ty: Math.round(e.tiltY) } : {}),
    };
  };

  const pushHistorySnapshot = (snapshot: DrawingStroke[]) => {
    setUndoStack((prev) => [...prev.slice(-39), snapshot]);
    setRedoStack([]);
  };

  const handleEraseAt = (x: number, y: number) => {
    const current = workingStrokesRef.current;
    const filtered = current.filter((s) => !hitTestStroke(s, x, y, 12 + size * 1.6));
    if (filtered.length !== current.length) {
      if (!eraserHistorySavedRef.current) {
        pushHistorySnapshot(current);
        eraserHistorySavedRef.current = true;
      }
      workingStrokesRef.current = filtered;
      redraw(filtered);
    }
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (locked || e.button === 2) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setConfirmClear(false);

    if (e.pointerType === 'pen' || e.pointerType === 'touch' || e.pointerType === 'mouse') {
      setPointerHint(e.pointerType);
    }

    const pt = toLogicalPoint(e);

    if (tool === 'eraser') {
      isErasingRef.current = true;
      eraserHistorySavedRef.current = false;
      handleEraseAt(pt.x, pt.y);
      return;
    }

    const stroke: DrawingStroke = {
      id: createId('str'),
      tool,
      color,
      size,
      opacity: tool === 'highlighter' ? 0.36 : 1,
      points: [pt],
    };
    activeStrokeRef.current = stroke;
    redraw();
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (locked) return;
    if (isErasingRef.current) {
      e.stopPropagation();
      const pt = toLogicalPoint(e);
      handleEraseAt(pt.x, pt.y);
      return;
    }
    const active = activeStrokeRef.current;
    if (!active) return;
    e.stopPropagation();

    const native = e.nativeEvent;
    const coalesced =
      typeof native.getCoalescedEvents === 'function'
        ? native.getCoalescedEvents()
        : [native];

    for (const ev of coalesced) {
      const pt = toLogicalPoint(ev);
      const last = active.points[active.points.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 1.2) {
        active.points.push(pt);
      }
    }
    redraw();
  };

  const finishPointer = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (locked) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (isErasingRef.current) {
      isErasingRef.current = false;
      if (eraserHistorySavedRef.current) {
        onChange({ ...data, strokes: workingStrokesRef.current });
      }
      eraserHistorySavedRef.current = false;
      return;
    }

    const active = activeStrokeRef.current;
    if (!active) return;
    activeStrokeRef.current = null;
    pushHistorySnapshot(data.strokes);
    const nextStrokes = [...data.strokes, active];
    workingStrokesRef.current = nextStrokes;
    onChange({ ...data, strokes: nextStrokes });
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, data.strokes]);
    onChange({ ...data, strokes: prev });
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s, data.strokes]);
    onChange({ ...data, strokes: next });
  };

  const handleClear = () => {
    if (data.strokes.length === 0) return;
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 3000);
      return;
    }
    pushHistorySnapshot(data.strokes);
    setConfirmClear(false);
    onChange({ ...data, strokes: [] });
  };

  const handleResizeStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (locked) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeStartRef.current = {
      startY: e.clientY,
      startHeight: clampDrawingHeight(data.height),
    };
  };

  const handleResizeMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = resizeStartRef.current;
    if (!start) return;
    e.stopPropagation();
    const nextHeight = clampDrawingHeight(start.startHeight + (e.clientY - start.startY));
    onChange({ ...data, height: nextHeight });
  };

  const handleResizeEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!resizeStartRef.current) return;
    resizeStartRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const heightPx = clampDrawingHeight(data.height);

  return (
    <div
      draggable={false}
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className="my-3 rounded-lg border border-[#37352F]/12 dark:border-white/12 bg-white dark:bg-[#202020] overflow-hidden select-none"
    >
      {/* Barre d'outils compacte */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 bg-[#F7F7F5] dark:bg-[#262626] border-b border-[#37352F]/10 dark:border-white/10">
        <div className="flex flex-wrap items-center gap-1">
          {/* Outils */}
          {!locked && (
            <>
              <button
                type="button"
                onClick={() => setTool('pen')}
                title="Stylo (pression & inclinaison)"
                aria-label="Stylo"
                aria-pressed={tool === 'pen'}
                className={`p-1.5 rounded-md transition-colors ${
                  tool === 'pen'
                    ? 'bg-[#2383E2] text-white'
                    : 'text-[#37352F]/75 dark:text-white/75 hover:bg-[#37352F]/[0.08] dark:hover:bg-white/[0.1]'
                }`}
              >
                <PenTool className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTool('highlighter')}
                title="Surligneur"
                aria-label="Surligneur"
                aria-pressed={tool === 'highlighter'}
                className={`p-1.5 rounded-md transition-colors ${
                  tool === 'highlighter'
                    ? 'bg-[#2383E2] text-white'
                    : 'text-[#37352F]/75 dark:text-white/75 hover:bg-[#37352F]/[0.08] dark:hover:bg-white/[0.1]'
                }`}
              >
                <Highlighter className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTool('eraser')}
                title="Gomme (efface le trait touché)"
                aria-label="Gomme"
                aria-pressed={tool === 'eraser'}
                className={`p-1.5 rounded-md transition-colors ${
                  tool === 'eraser'
                    ? 'bg-[#2383E2] text-white'
                    : 'text-[#37352F]/75 dark:text-white/75 hover:bg-[#37352F]/[0.08] dark:hover:bg-white/[0.1]'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" />
              </button>

              <div className="w-px h-4 bg-[#37352F]/12 dark:bg-white/12 mx-1" />

              {/* Couleurs */}
              <div className="flex items-center gap-1" role="group" aria-label="Couleurs">
                {DRAWING_DEFAULT_COLORS.map((c) => {
                  const selected = color === c.hex && tool !== 'eraser';
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.label}
                      aria-label={`Couleur ${c.label}`}
                      onClick={() => {
                        setColor(c.hex);
                        if (tool === 'eraser') setTool('pen');
                      }}
                      className={`w-4 h-4 rounded-full border transition-transform ${
                        selected
                          ? 'scale-115 ring-2 ring-offset-1 ring-[#2383E2] dark:ring-offset-[#262626] border-white'
                          : 'border-[#37352F]/20 dark:border-white/25 hover:scale-110'
                      }`}
                      style={{ backgroundColor: resolveStrokeColor(c.hex, isDark) }}
                    />
                  );
                })}
              </div>

              <div className="w-px h-4 bg-[#37352F]/12 dark:bg-white/12 mx-1" />

              {/* Épaisseurs */}
              <div className="flex items-center gap-0.5" role="group" aria-label="Épaisseur du trait">
                {DRAWING_SIZES.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    title={`Épaisseur : ${s.label}`}
                    aria-label={`Épaisseur ${s.label}`}
                    aria-pressed={size === s.value}
                    onClick={() => setSize(s.value)}
                    className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${
                      size === s.value
                        ? 'bg-[#37352F]/12 dark:bg-white/15'
                        : 'hover:bg-[#37352F]/[0.06] dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    <span
                      className="rounded-full bg-[#37352F] dark:bg-white/90"
                      style={{
                        width: Math.min(12, 3 + s.value * 0.75),
                        height: Math.min(12, 3 + s.value * 0.75),
                      }}
                    />
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Actions droite : fond, undo/redo, export */}
        <div className="flex flex-wrap items-center gap-1 ml-auto">
          <select
            aria-label="Style de fond"
            disabled={locked}
            value={data.background}
            onChange={(e) =>
              onChange({ ...data, background: e.target.value as DrawingBackground })
            }
            className="text-[11px] bg-white dark:bg-[#1E1E1E] border border-[#37352F]/12 dark:border-white/12 rounded px-1.5 py-1 text-[#37352F]/80 dark:text-white/80 focus:outline-none focus:border-[#2383E2]"
          >
            {BACKGROUNDS.map((bg) => (
              <option key={bg.id} value={bg.id}>
                {bg.label}
              </option>
            ))}
          </select>

          {!locked && (
            <>
              <input
                ref={bgFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/bmp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => {
                    const dataUrl = String(reader.result || '');
                    const probe = new Image();
                    probe.onload = () => {
                      const nextH = clampDrawingHeight(
                        Math.round(((data.width || 920) * probe.naturalHeight) / Math.max(1, probe.naturalWidth))
                      );
                      onChange({
                        ...data,
                        height: Math.max(data.height, nextH),
                        backgroundImage: {
                          dataUrl,
                          name: file.name,
                          opacity: 0.92,
                          naturalWidth: probe.naturalWidth,
                          naturalHeight: probe.naturalHeight,
                        },
                      });
                      onNotify?.(`Image « ${file.name} » placée en fond.`);
                    };
                    probe.src = dataUrl;
                  };
                  reader.readAsDataURL(file);
                }}
              />
              <button
                type="button"
                onClick={() => bgFileInputRef.current?.click()}
                title="Importer une image en fond à annoter"
                aria-label="Importer une image en fond"
                className="p-1.5 rounded-md text-[#37352F]/70 dark:text-white/70 hover:bg-[#37352F]/[0.08] dark:hover:bg-white/[0.1]"
              >
                <ImagePlus className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {!locked && (
            <>
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Annuler"
                aria-label="Annuler le dernier trait"
                className="p-1.5 rounded-md text-[#37352F]/70 dark:text-white/70 hover:bg-[#37352F]/[0.08] dark:hover:bg-white/[0.1] disabled:opacity-35"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Rétablir"
                aria-label="Rétablir le trait"
                className="p-1.5 rounded-md text-[#37352F]/70 dark:text-white/70 hover:bg-[#37352F]/[0.08] dark:hover:bg-white/[0.1] disabled:opacity-35"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleClear}
                disabled={data.strokes.length === 0}
                title={confirmClear ? 'Cliquez à nouveau pour tout effacer' : 'Effacer la zone'}
                aria-label="Effacer le dessin"
                className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] disabled:opacity-35 ${
                  confirmClear
                    ? 'bg-rose-600 text-white'
                    : 'text-[#37352F]/70 dark:text-white/70 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                {confirmClear && <span>Confirmer</span>}
              </button>
            </>
          )}

          <div className="w-px h-4 bg-[#37352F]/12 dark:bg-white/12 mx-0.5" />

          <button
            type="button"
            onClick={() => {
              void exportDrawingAsPng(data, isDark).then(() =>
                onNotify?.('Dessin exporté en PNG.')
              );
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[#37352F]/75 dark:text-white/75 hover:bg-[#37352F]/[0.08] dark:hover:bg-white/[0.1]"
          >
            <Download className="w-3 h-3" />
            PNG
          </button>
          <button
            type="button"
            onClick={() => {
              exportDrawingAsSvg(data, isDark);
              onNotify?.('Dessin exporté en SVG.');
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[#37352F]/75 dark:text-white/75 hover:bg-[#37352F]/[0.08] dark:hover:bg-white/[0.1]"
          >
            <Download className="w-3 h-3" />
            SVG
          </button>
          {onRecognizeHandwriting && (
            <button
              type="button"
              disabled={data.strokes.length === 0}
              onClick={() => onRecognizeHandwriting(data)}
              title="Convertir l'écriture manuscrite en texte ou LaTeX"
              aria-label="Convertir l'écriture manuscrite en texte ou LaTeX"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-[#2383E2] dark:text-[#58A6F5] hover:bg-[#2383E2]/[0.08] disabled:opacity-35"
            >
              <Sigma className="w-3 h-3" />
              Manuscrit
            </button>
          )}
        </div>
      </div>

      {/* Bandeau discret si un document/image est imprimé en fond */}
      {data.backgroundImage && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[#FAFAF9] dark:bg-[#232323] border-b border-[#37352F]/8 dark:border-white/8 text-[11px] text-[#37352F]/65 dark:text-white/60">
          <span className="truncate max-w-[280px]">
            Fond : <strong className="font-medium text-[#37352F]/85 dark:text-white/85">{data.backgroundImage.name || 'Document'}</strong>
            {data.backgroundImage.pageNumber ? ` · Page ${data.backgroundImage.pageNumber}` : ''}
          </span>
          {!locked && (
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5">
                <span>Opacité</span>
                <input
                  type="range"
                  min={15}
                  max={100}
                  step={5}
                  value={Math.round((data.backgroundImage.opacity ?? 1) * 100)}
                  onChange={(e) =>
                    onChange({
                      ...data,
                      backgroundImage: {
                        ...data.backgroundImage!,
                        opacity: Number(e.target.value) / 100,
                      },
                    })
                  }
                  className="w-20 accent-[#2383E2]"
                />
                <span className="tabular-nums w-8 text-right">
                  {Math.round((data.backgroundImage.opacity ?? 1) * 100)} %
                </span>
              </label>
              <button
                type="button"
                onClick={() => onChange({ ...data, backgroundImage: undefined })}
                title="Retirer le fond document (les traits sont conservés)"
                aria-label="Retirer le fond document"
                className="p-0.5 rounded hover:bg-[#37352F]/[0.08] dark:hover:bg-white/[0.1] hover:text-rose-600 dark:hover:text-rose-400"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Toile vectorielle Pointer Events */}
      <div
        ref={containerRef}
        className="relative w-full"
        style={{ height: `${heightPx}px` }}
      >
        <canvas
          ref={canvasRef}
          aria-label="Zone de dessin libre"
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={finishPointer}
          style={{ touchAction: 'none' }}
          className={`w-full h-full block ${
            locked
              ? 'cursor-default'
              : tool === 'eraser'
                ? 'cursor-cell'
                : 'cursor-crosshair'
          }`}
        />

        {data.strokes.length === 0 && !data.backgroundImage && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-[#37352F]/40 dark:text-white/35">
            Dessinez au stylet, au doigt ou à la souris — sauvegardé en JSON vectoriel
          </div>
        )}

        <div className="pointer-events-none absolute right-2.5 bottom-2 text-[10px] text-[#37352F]/40 dark:text-white/35 tabular-nums">
          {pointerHint === 'pen' ? 'Stylet détecté · ' : pointerHint === 'touch' ? 'Tactile · ' : ''}
          {data.strokes.length} trait{data.strokes.length > 1 ? 's' : ''} · {heightPx} px
        </div>
      </div>

      {/* Poignée de redimensionnement vertical */}
      {!locked && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Redimensionner la hauteur de la zone de dessin"
          onPointerDown={handleResizeStart}
          onPointerMove={handleResizeMove}
          onPointerUp={handleResizeEnd}
          onPointerCancel={handleResizeEnd}
          style={{ touchAction: 'none' }}
          className="h-5 flex items-center justify-center cursor-ns-resize bg-[#FAFAF9] dark:bg-[#242424] border-t border-[#37352F]/8 dark:border-white/8 text-[#37352F]/35 dark:text-white/30 hover:text-[#37352F]/70 dark:hover:text-white/60 transition-colors"
        >
          <GripHorizontal className="w-4 h-4" />
        </div>
      )}
    </div>
  );
}
