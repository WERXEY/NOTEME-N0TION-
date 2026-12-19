import type { DrawingData } from './drawingTypes';
import {
  buildDrawingSvg,
  clampDrawingHeight,
  computeEffectiveWidth,
  computeFittedBackgroundRect,
  resolveStrokeColor,
} from './geometry';

function slugifyTitle(raw?: string): string {
  const cleaned = (raw || 'dessin')
    .toLowerCase()
    .replace(/[^a-z0-9àâéèêîïôùûç]+/gi, '-')
    .replace(/^-|-$/g, '');
  return cleaned || 'dessin';
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function loadImage(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export function exportDrawingAsSvg(data: DrawingData, isDark: boolean): void {
  const svg = buildDrawingSvg(data, { isDark, includeBackground: true });
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, `${slugifyTitle(data.title)}.svg`);
}

export async function exportDrawingAsPng(
  data: DrawingData,
  isDark: boolean,
  scale = 2
): Promise<void> {
  const width = Math.max(100, data.width || 920);
  const height = clampDrawingHeight(data.height);
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(scale, scale);

  // Fond
  ctx.fillStyle = isDark ? '#202020' : '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  const guideColor = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(55,53,47,0.12)';
  if (data.background === 'dots') {
    ctx.fillStyle = guideColor;
    for (let y = 12; y < height; y += 24) {
      for (let x = 12; x < width; x += 24) {
        ctx.beginPath();
        ctx.arc(x, y, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (data.background === 'grid') {
    ctx.strokeStyle = guideColor;
    ctx.lineWidth = 0.8;
    for (let x = 24; x < width; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 24; y < height; y += 24) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  } else if (data.background === 'lined') {
    ctx.strokeStyle = guideColor;
    ctx.lineWidth = 0.9;
    for (let y = 28; y < height; y += 28) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  }

  // Image / PDF imprimé en fond
  if (data.backgroundImage?.dataUrl) {
    const img = await loadImage(data.backgroundImage.dataUrl);
    if (img) {
      const fitted = computeFittedBackgroundRect(
        width,
        height,
        data.backgroundImage.naturalWidth || img.naturalWidth,
        data.backgroundImage.naturalHeight || img.naturalHeight
      );
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, Math.min(1, data.backgroundImage.opacity ?? 1));
      ctx.drawImage(img, fitted.x, fitted.y, fitted.width, fitted.height);
      ctx.restore();
    }
  }

  // Traits vectoriels
  for (const stroke of data.strokes) {
    const pts = stroke.points;
    if (pts.length === 0) continue;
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
      continue;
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

  canvas.toBlob((blob) => {
    if (blob) triggerDownload(blob, `${slugifyTitle(data.title)}.png`);
  }, 'image/png');
}
