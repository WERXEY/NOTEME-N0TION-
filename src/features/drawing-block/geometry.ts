import { escapeHtml } from '../../utils/workspaceLogic';
import {
  DRAWING_MAX_HEIGHT,
  DRAWING_MIN_HEIGHT,
  type DrawingData,
  type DrawingPoint,
  type DrawingStroke,
} from './drawingTypes';

export function clampDrawingHeight(height: number): number {
  if (!Number.isFinite(height)) return 360;
  return Math.round(Math.max(DRAWING_MIN_HEIGHT, Math.min(DRAWING_MAX_HEIGHT, height)));
}

/**
 * Adapte l'encre noire par défaut en mode sombre pour garder un contraste lisible,
 * tout en conservant les couleurs choisies par l'utilisateur.
 */
export function resolveStrokeColor(hex: string, isDark: boolean): string {
  if (isDark && hex.toLowerCase() === '#1f1e1b') {
    return '#ECEBE6';
  }
  return hex;
}

/**
 * Calcule l'épaisseur réelle d'un trait selon la pression et l'inclinaison du stylet.
 * - Stylet : pression réelle + élargissement progressif avec l'angle d'inclinaison.
 * - Souris / fallback : pression neutre (~0.5).
 */
export function computeEffectiveWidth(
  baseSize: number,
  point: DrawingPoint,
  tool: 'pen' | 'highlighter'
): number {
  const pressure = Number.isFinite(point.p) ? Math.max(0.08, Math.min(1, point.p)) : 0.5;
  const tiltMagnitude = Math.min(90, Math.hypot(point.tx ?? 0, point.ty ?? 0));
  const tiltFactor = 1 + (tiltMagnitude / 90) * (tool === 'highlighter' ? 0.55 : 0.35);

  if (tool === 'highlighter') {
    return baseSize * 3.1 * (0.8 + pressure * 0.35) * tiltFactor;
  }

  // Courbe douce pour des pleins et déliés naturels
  const pressureFactor = 0.45 + Math.pow(pressure, 0.85) * 1.15;
  return Math.max(1, baseSize * pressureFactor * tiltFactor);
}

function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Détecte si un trait est touché par la gomme (mode effacement de trait vectoriel).
 */
export function hitTestStroke(
  stroke: DrawingStroke,
  x: number,
  y: number,
  eraserRadius = 14
): boolean {
  const pts = stroke.points;
  if (pts.length === 0) return false;
  const tolerance = eraserRadius + (stroke.tool === 'highlighter' ? stroke.size * 1.4 : stroke.size * 0.7);
  if (pts.length === 1) {
    return Math.hypot(x - pts[0].x, y - pts[0].y) <= tolerance;
  }
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (distToSegment(x, y, a.x, a.y, b.x, b.y) <= tolerance) {
      return true;
    }
  }
  return false;
}

/**
 * Génère un chemin SVG lissé (courbes quadratiques aux points médians).
 */
export function strokePointsToSvgPath(points: DrawingPoint[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    const p = points[0];
    return `M ${p.x.toFixed(1)} ${p.y.toFixed(1)} L ${(p.x + 0.1).toFixed(1)} ${p.y.toFixed(1)}`;
  }
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

/**
 * Construit un polygone vectoriel à épaisseur variable pour rendre la pression du stylet en SVG.
 */
function buildVariableWidthPolygonPath(stroke: DrawingStroke): string {
  const pts = stroke.points;
  if (pts.length < 2) return '';

  const leftEdge: Array<[number, number]> = [];
  const rightEdge: Array<[number, number]> = [];

  for (let i = 0; i < pts.length; i++) {
    const curr = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const halfW = computeEffectiveWidth(stroke.size, curr, stroke.tool) / 2;
    leftEdge.push([curr.x + nx * halfW, curr.y + ny * halfW]);
    rightEdge.push([curr.x - nx * halfW, curr.y - ny * halfW]);
  }

  const all = [...leftEdge, ...rightEdge.reverse()];
  const segments = all.map(
    ([x, y], idx) => `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`
  );
  return `${segments.join(' ')} Z`;
}

/**
 * Calcule la zone centrée préservant le ratio d'aspect pour un fond image/PDF.
 */
export function computeFittedBackgroundRect(
  containerW: number,
  containerH: number,
  naturalW: number,
  naturalH: number
): { x: number; y: number; width: number; height: number } {
  const cw = Math.max(1, containerW);
  const ch = Math.max(1, containerH);
  const nw = Math.max(1, naturalW || cw);
  const nh = Math.max(1, naturalH || ch);
  const scale = Math.min(cw / nw, ch / nh);
  const width = nw * scale;
  const height = nh * scale;
  return {
    x: (cw - width) / 2,
    y: (ch - height) / 2,
    width,
    height,
  };
}

function isSafeImageDataUrl(url?: string): boolean {
  return typeof url === 'string' && /^data:image\/(png|jpeg|jpg|webp|bmp);base64,/i.test(url);
}

/**
 * Génère un document SVG autonome et propre à partir du JSON vectoriel du dessin.
 */
export function buildDrawingSvg(
  data: DrawingData,
  options?: { isDark?: boolean; includeBackground?: boolean }
): string {
  const isDark = Boolean(options?.isDark);
  const includeBackground = options?.includeBackground ?? true;
  const bgColor = isDark ? '#202020' : '#FFFFFF';
  const guideColor = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(55,53,47,0.12)';
  const width = Math.max(100, data.width || 920);
  const height = clampDrawingHeight(data.height);

  let defs = '';
  let bgLayer = '';
  let imageLayer = '';

  if (includeBackground) {
    if (data.background === 'dots') {
      defs = `<defs><pattern id="bg-pattern" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.2" fill="${guideColor}"/></pattern></defs>`;
      bgLayer = `<rect width="${width}" height="${height}" fill="${bgColor}"/><rect width="${width}" height="${height}" fill="url(#bg-pattern)"/>`;
    } else if (data.background === 'grid') {
      defs = `<defs><pattern id="bg-pattern" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M 24 0 L 0 0 0 24" fill="none" stroke="${guideColor}" stroke-width="0.8"/></pattern></defs>`;
      bgLayer = `<rect width="${width}" height="${height}" fill="${bgColor}"/><rect width="${width}" height="${height}" fill="url(#bg-pattern)"/>`;
    } else if (data.background === 'lined') {
      defs = `<defs><pattern id="bg-pattern" width="24" height="28" patternUnits="userSpaceOnUse"><line x1="0" y1="27" x2="24" y2="27" stroke="${guideColor}" stroke-width="0.9"/></pattern></defs>`;
      bgLayer = `<rect width="${width}" height="${height}" fill="${bgColor}"/><rect width="${width}" height="${height}" fill="url(#bg-pattern)"/>`;
    } else {
      bgLayer = `<rect width="${width}" height="${height}" fill="${bgColor}"/>`;
    }
  }

  if (data.backgroundImage && isSafeImageDataUrl(data.backgroundImage.dataUrl)) {
    const fitted = computeFittedBackgroundRect(
      width,
      height,
      data.backgroundImage.naturalWidth,
      data.backgroundImage.naturalHeight
    );
    const opacity = Math.max(0.15, Math.min(1, data.backgroundImage.opacity ?? 1)).toFixed(2);
    imageLayer = `<image href="${escapeHtml(data.backgroundImage.dataUrl)}" x="${fitted.x.toFixed(1)}" y="${fitted.y.toFixed(1)}" width="${fitted.width.toFixed(1)}" height="${fitted.height.toFixed(1)}" preserveAspectRatio="xMidYMid meet" opacity="${opacity}"/>`;
  }

  const paths = data.strokes
    .map((stroke) => {
      if (stroke.points.length === 0) return '';
      const color = escapeHtml(resolveStrokeColor(stroke.color, isDark));
      const opacity = Math.max(0.05, Math.min(1, stroke.opacity)).toFixed(2);

      if (stroke.points.length === 1) {
        const pt = stroke.points[0];
        const r = Math.max(0.7, computeEffectiveWidth(stroke.size, pt, stroke.tool) / 2);
        return `<circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${r.toFixed(1)}" fill="${color}" fill-opacity="${opacity}"/>`;
      }

      if (stroke.tool === 'highlighter') {
        const d = strokePointsToSvgPath(stroke.points);
        const w = computeEffectiveWidth(stroke.size, stroke.points[0], 'highlighter');
        return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="${opacity}"/>`;
      }

      const polygon = buildVariableWidthPolygonPath(stroke);
      return `<path d="${polygon}" fill="${color}" fill-opacity="${opacity}" stroke="none"/>`;
    })
    .filter(Boolean)
    .join('\n  ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  ${defs}
  ${bgLayer}
  ${imageLayer}
  ${paths}
</svg>`;
}
