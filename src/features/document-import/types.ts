import type { Block } from '../../types';

export type DocumentFormat = 'pdf' | 'docx' | 'pptx' | 'txt' | 'md' | 'csv' | 'image';

export type OcrLanguage = 'fra' | 'eng' | 'fra+eng' | 'spa' | 'deu';

export type OcrMode = 'auto' | 'always' | 'off';

export type ImportDestination = 'new_page' | 'active_page';

export type ImportOutputMode = 'blocks' | 'drawing_bg' | 'both';

export const OCR_LANGUAGES: ReadonlyArray<{ id: OcrLanguage; label: string }> = [
  { id: 'fra', label: 'Français' },
  { id: 'eng', label: 'Anglais' },
  { id: 'fra+eng', label: 'Français + Anglais' },
  { id: 'spa', label: 'Espagnol' },
  { id: 'deu', label: 'Allemand' },
];

export const SUPPORTED_IMPORT_EXTENSIONS =
  '.pdf,.docx,.pptx,.txt,.md,.markdown,.csv,.png,.jpg,.jpeg,.webp,.bmp';

export interface ImportProgress {
  stage: string;
  percent: number;
}

export interface RenderedDocumentPage {
  pageNumber: number;
  label: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface ParsedDocumentResult {
  format: DocumentFormat;
  title: string;
  fileName: string;
  blocks: Block[];
  plainText: string;
  pageCount: number;
  ocrUsed: boolean;
  warnings: string[];
  renderedPages: RenderedDocumentPage[];
}

export interface ParseDocumentOptions {
  ocrMode: OcrMode;
  ocrLanguage: OcrLanguage;
  maxRenderPages: number;
  onProgress?: (progress: ImportProgress) => void;
  signal?: AbortSignal;
}
