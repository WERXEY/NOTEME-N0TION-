export type DrawingTool = 'pen' | 'highlighter' | 'eraser';
export type DrawingBackground = 'plain' | 'dots' | 'grid' | 'lined';

export interface DrawingBackgroundImage {
  /** Image encodée en data URL (PNG/JPEG/WEBP) stockée localement dans le bloc. */
  dataUrl: string;
  name?: string;
  pageNumber?: number;
  /** Opacité du fond document entre 0.15 et 1 (défaut 1). */
  opacity?: number;
  naturalWidth: number;
  naturalHeight: number;
}

export interface DrawingPoint {
  x: number;
  y: number;
  /** Pression normalisée entre 0 et 1 (stylet ou fallback souris). */
  p: number;
  /** Inclinaison horizontale du stylet (-90 à 90). */
  tx?: number;
  /** Inclinaison verticale du stylet (-90 à 90). */
  ty?: number;
}

export interface DrawingStroke {
  id: string;
  tool: 'pen' | 'highlighter';
  color: string;
  size: number;
  opacity: number;
  points: DrawingPoint[];
}

export interface DrawingData {
  version: 1;
  width: number;
  height: number;
  background: DrawingBackground;
  backgroundImage?: DrawingBackgroundImage;
  title?: string;
  strokes: DrawingStroke[];
}

export const DRAWING_DEFAULT_WIDTH = 920;
export const DRAWING_MIN_HEIGHT = 220;
export const DRAWING_MAX_HEIGHT = 1200;

export const DRAWING_DEFAULT_COLORS: ReadonlyArray<{ hex: string; label: string }> = [
  { hex: '#1F1E1B', label: 'Encre' },
  { hex: '#6B6A66', label: 'Ardoise' },
  { hex: '#2383E2', label: 'Bleu' },
  { hex: '#6940A5', label: 'Prune' },
  { hex: '#0F7B6C', label: 'Émeraude' },
  { hex: '#D9730D', label: 'Ambre' },
  { hex: '#E03E3E', label: 'Corail' },
  { hex: '#AD1A72', label: 'Magenta' },
];

export const DRAWING_SIZES: ReadonlyArray<{ value: number; label: string }> = [
  { value: 2, label: 'Fin' },
  { value: 4, label: 'Moyen' },
  { value: 7, label: 'Épais' },
  { value: 12, label: 'Large' },
];

export function createDefaultDrawingData(): DrawingData {
  return {
    version: 1,
    width: DRAWING_DEFAULT_WIDTH,
    height: 360,
    background: 'dots',
    title: 'Zone de dessin',
    strokes: [],
  };
}
