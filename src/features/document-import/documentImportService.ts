import JSZip from 'jszip';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Block } from '../../types';
import { createId, parseSimpleMarkdownToBlocks } from '../../utils/workspaceLogic';
import { DRAWING_DEFAULT_WIDTH, clampDrawingHeight } from '../drawing-block';
import { runLocalOcrBatch } from './ocrService';
import {
  csvToTableBlock,
  detectDocumentFormat,
  extractedTextToBlocks,
  htmlToBlocks,
  pptxSlideXmlToBlocks,
  stripFileExtension,
} from './parsers';
import type {
  ParseDocumentOptions,
  ParsedDocumentResult,
  RenderedDocumentPage,
} from './types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function checkAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException('Import annulé', 'AbortError');
  }
}

/**
 * Construit un bloc Zone de dessin annotable avec une page/image imprimée en fond.
 */
export function buildDrawingBlockFromPage(
  page: RenderedDocumentPage,
  docTitle: string
): Block {
  const targetWidth = DRAWING_DEFAULT_WIDTH;
  const aspectHeight = Math.round(
    (targetWidth * Math.max(1, page.height)) / Math.max(1, page.width)
  );
  const clampedH = clampDrawingHeight(Math.max(420, aspectHeight));

  return {
    id: createId('blk'),
    type: 'drawing',
    content: '',
    drawingData: {
      version: 1,
      width: targetWidth,
      height: clampedH,
      background: 'plain',
      title: `${docTitle} — ${page.label}`,
      backgroundImage: {
        dataUrl: page.dataUrl,
        name: docTitle,
        pageNumber: page.pageNumber,
        opacity: 1,
        naturalWidth: page.width,
        naturalHeight: page.height,
      },
      strokes: [],
    },
  };
}

/**
 * Redimensionne une image importée pour garder une bonne netteté sans saturer le stockage local.
 */
async function readAndResizeImage(
  file: File,
  maxWidth = 1320
): Promise<{ dataUrl: string; width: number; height: number }> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossible de lire l’image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Format d’image illisible.'));
    el.src = rawUrl;
  });

  const scale = Math.min(1, maxWidth / Math.max(1, img.naturalWidth));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: rawUrl, width: img.naturalWidth, height: img.naturalHeight };
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  // PNG si transparent ou petit, sinon JPEG haute qualité pour ménager localStorage
  const dataUrl =
    file.type === 'image/png' && file.size < 450_000
      ? canvas.toDataURL('image/png')
      : canvas.toDataURL('image/jpeg', 0.86);

  return { dataUrl, width, height };
}

/**
 * Génère une vignette propre d'une diapositive PPTX pour annotation sur la zone de dessin.
 */
function renderSlideTextPreview(
  slideNumber: number,
  title: string,
  bulletLines: string[]
): RenderedDocumentPage {
  const width = 1280;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    // Barre d'accent discrète en haut
    ctx.fillStyle = '#2383E2';
    ctx.fillRect(0, 0, width, 10);

    // Numéro de slide
    ctx.fillStyle = 'rgba(55,53,47,0.45)';
    ctx.font = '500 22px system-ui, -apple-system, sans-serif';
    ctx.fillText(`Diapositive ${slideNumber}`, 72, 74);

    // Titre
    ctx.fillStyle = '#2F2E2A';
    ctx.font = '700 44px system-ui, -apple-system, sans-serif';
    const titleLines = wrapCanvasText(ctx, title, width - 144).slice(0, 2);
    let y = 148;
    for (const line of titleLines) {
      ctx.fillText(line, 72, y);
      y += 54;
    }

    // Ligne fine
    ctx.strokeStyle = 'rgba(55,53,47,0.12)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(72, y - 16);
    ctx.lineTo(width - 72, y - 16);
    ctx.stroke();

    // Points
    ctx.fillStyle = '#37352F';
    ctx.font = '400 28px system-ui, -apple-system, sans-serif';
    y += 38;
    for (const bullet of bulletLines.slice(0, 10)) {
      const wrapped = wrapCanvasText(ctx, `•  ${bullet}`, width - 156);
      for (const wLine of wrapped) {
        if (y > height - 64) break;
        ctx.fillText(wLine, 78, y);
        y += 40;
      }
      y += 8;
      if (y > height - 64) break;
    }
  }

  return {
    pageNumber: slideNumber,
    label: `Diapo ${slideNumber}`,
    dataUrl: canvas.toDataURL('image/png'),
    width,
    height,
  };
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function parsePdfFile(
  file: File,
  options: ParseDocumentOptions
): Promise<ParsedDocumentResult> {
  const warnings: string[] = [];
  const bytes = new Uint8Array(await file.arrayBuffer());
  options.onProgress?.({ stage: 'Ouverture du PDF en local…', percent: 8 });
  checkAborted(options.signal);

  const loadingTask = pdfjsLib.getDocument({ data: bytes });
  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;
  const renderLimit = Math.min(pageCount, Math.max(1, options.maxRenderPages));

  if (pageCount > renderLimit) {
    warnings.push(
      `PDF de ${pageCount} pages : les ${renderLimit} premières pages ont été rendues en fond annotable (tout le texte extrait reste conservé).`
    );
  }

  const pageTexts: string[] = [];
  const renderedPages: RenderedDocumentPage[] = [];

  try {
  for (let p = 1; p <= pageCount; p++) {
    checkAborted(options.signal);
    const pct = 10 + Math.round(((p - 1) / pageCount) * 55);
    options.onProgress?.({ stage: `Analyse PDF page ${p}/${pageCount}…`, percent: pct });

    const page = await pdf.getPage(p);
    const textContent = await page.getTextContent();

    // Regrouper les items texte par ligne Y pour respecter les retours à la ligne
    let lastY: number | null = null;
    const lines: string[] = [];
    let currentLine = '';

    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const y = Array.isArray(item.transform) ? Math.round(item.transform[5]) : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 5) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        currentLine = item.str;
      } else {
        currentLine += currentLine && item.str && !currentLine.endsWith(' ') ? ` ${item.str}` : item.str;
      }
      if (y !== null) lastY = y;
      if ('hasEOL' in item && item.hasEOL && currentLine.trim()) {
        lines.push(currentLine.trim());
        currentLine = '';
        lastY = null;
      }
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    pageTexts.push(lines.join('\n').trim());

    if (p <= renderLimit) {
      const baseViewport = page.getViewport({ scale: 1 });
      const targetScale = Math.min(2, 1240 / Math.max(1, baseViewport.width));
      const viewport = page.getViewport({ scale: targetScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, viewport }).promise;
        renderedPages.push({
          pageNumber: p,
          label: `Page ${p}`,
          dataUrl: canvas.toDataURL('image/jpeg', 0.86),
          width: canvas.width,
          height: canvas.height,
        });
      }
    }
  }
  } finally {
    await loadingTask.destroy();
  }

  const totalExtractedChars = pageTexts.join('').replace(/\s+/g, '').length;
  const shouldRunOcr =
    options.ocrMode === 'always' ||
    (options.ocrMode === 'auto' && totalExtractedChars < pageCount * 24 && renderedPages.length > 0);

  let ocrUsed = false;
  let finalTexts = pageTexts;

  if (shouldRunOcr && renderedPages.length > 0) {
    try {
      const ocrResults = await runLocalOcrBatch(
        renderedPages.map((rp) => ({ source: rp.dataUrl, label: rp.label })),
        options.ocrLanguage,
        {
          signal: options.signal,
          onProgress: (op) => {
            options.onProgress?.({
              stage: op.stage,
              percent: 65 + Math.round((op.percent / 100) * 33),
            });
          },
        }
      );
      ocrUsed = true;
      finalTexts = pageTexts.map((txt, idx) => {
        if (options.ocrMode === 'always' && ocrResults[idx]) return ocrResults[idx];
        return txt.length < 24 && ocrResults[idx] ? ocrResults[idx] : txt;
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      warnings.push(err instanceof Error ? err.message : 'OCR local indisponible.');
    }
  }

  const blocks: Block[] = [];
  const plainParts: string[] = [];

  finalTexts.forEach((txt, idx) => {
    if (!txt.trim()) return;
    const heading = pageCount > 1 ? `Page ${idx + 1}` : undefined;
    blocks.push(...extractedTextToBlocks(txt, { heading }));
    plainParts.push(heading ? `## ${heading}\n${txt}` : txt);
  });

  if (blocks.length === 0) {
    blocks.push({
      id: createId('blk'),
      type: 'paragraph',
      content: 'Aucun texte détecté dans ce PDF. Vous pouvez l’imprimer en fond de dessin pour l’annoter au stylet.',
    });
  }

  options.onProgress?.({ stage: 'Import PDF prêt', percent: 100 });

  return {
    format: 'pdf',
    title: stripFileExtension(file.name),
    fileName: file.name,
    blocks,
    plainText: plainParts.join('\n\n'),
    pageCount,
    ocrUsed,
    warnings,
    renderedPages,
  };
}

async function parseDocxFile(
  file: File,
  options: ParseDocumentOptions
): Promise<ParsedDocumentResult> {
  options.onProgress?.({ stage: 'Lecture du document DOCX…', percent: 25 });
  checkAborted(options.signal);
  const arrayBuffer = await file.arrayBuffer();
  options.onProgress?.({ stage: 'Conversion en blocs natifs…', percent: 65 });
  const result = await mammoth.convertToHtml({ arrayBuffer });
  const { blocks, plainText } = htmlToBlocks(result.value);
  const warnings = result.messages
    .filter((m) => m.type === 'warning')
    .slice(0, 3)
    .map((m) => m.message);

  options.onProgress?.({ stage: 'Import DOCX prêt', percent: 100 });
  return {
    format: 'docx',
    title: stripFileExtension(file.name),
    fileName: file.name,
    blocks,
    plainText,
    pageCount: 1,
    ocrUsed: false,
    warnings,
    renderedPages: [],
  };
}

async function parsePptxFile(
  file: File,
  options: ParseDocumentOptions
): Promise<ParsedDocumentResult> {
  options.onProgress?.({ stage: 'Ouverture de la présentation PPTX…', percent: 20 });
  checkAborted(options.signal);
  const zip = await JSZip.loadAsync(await file.arrayBuffer());

  const slidePaths = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)\.xml/i)?.[1] ?? '0', 10);
      const nb = parseInt(b.match(/slide(\d+)\.xml/i)?.[1] ?? '0', 10);
      return na - nb;
    });

  if (slidePaths.length === 0) {
    throw new Error('Aucune diapositive lisible trouvée dans ce fichier PPTX.');
  }

  const blocks: Block[] = [];
  const plainParts: string[] = [];
  const renderedPages: RenderedDocumentPage[] = [];
  const renderLimit = Math.min(slidePaths.length, Math.max(1, options.maxRenderPages));

  for (let i = 0; i < slidePaths.length; i++) {
    checkAborted(options.signal);
    const slidePath = slidePaths[i];
    const num = parseInt(slidePath.match(/slide(\d+)\.xml/i)?.[1] ?? String(i + 1), 10);
    const pct = 25 + Math.round(((i + 1) / slidePaths.length) * 65);
    options.onProgress?.({
      stage: `Extraction diapositive ${i + 1}/${slidePaths.length}…`,
      percent: pct,
    });

    const slideXml = await zip.files[slidePath].async('string');
    const notesPath = `ppt/notesSlides/notesSlide${num}.xml`;
    const notesXml = zip.files[notesPath] ? await zip.files[notesPath].async('string') : undefined;

    const parsed = pptxSlideXmlToBlocks(num, slideXml, notesXml);
    blocks.push(...parsed.blocks);
    plainParts.push(parsed.plainText);

    if (i < renderLimit) {
      const bulletLines = parsed.blocks
        .filter((b) => b.type === 'bullet')
        .map((b) => b.content);
      renderedPages.push(renderSlideTextPreview(num, parsed.title, bulletLines));
    }
  }

  options.onProgress?.({ stage: 'Import PPTX prêt', percent: 100 });
  return {
    format: 'pptx',
    title: stripFileExtension(file.name),
    fileName: file.name,
    blocks,
    plainText: plainParts.join('\n\n'),
    pageCount: slidePaths.length,
    ocrUsed: false,
    warnings: [],
    renderedPages,
  };
}

async function parseImageFile(
  file: File,
  options: ParseDocumentOptions
): Promise<ParsedDocumentResult> {
  options.onProgress?.({ stage: 'Préparation de l’image en local…', percent: 15 });
  checkAborted(options.signal);
  const { dataUrl, width, height } = await readAndResizeImage(file);
  const warnings: string[] = [];
  let ocrText = '';
  let ocrUsed = false;

  if (options.ocrMode !== 'off') {
    try {
      const [result] = await runLocalOcrBatch(
        [{ source: dataUrl, label: file.name }],
        options.ocrLanguage,
        {
          signal: options.signal,
          onProgress: (op) => {
            options.onProgress?.({
              stage: op.stage,
              percent: 20 + Math.round((op.percent / 100) * 78),
            });
          },
        }
      );
      ocrText = result || '';
      ocrUsed = true;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      warnings.push(err instanceof Error ? err.message : 'OCR local indisponible.');
    }
  }

  const blocks = ocrText
    ? extractedTextToBlocks(ocrText)
    : [
        {
          id: createId('blk'),
          type: 'paragraph' as const,
          content: 'Aucun texte extrait — utilisez le mode « Fond de dessin » pour annoter cette image.',
        },
      ];

  options.onProgress?.({ stage: 'Image prête', percent: 100 });

  return {
    format: 'image',
    title: stripFileExtension(file.name),
    fileName: file.name,
    blocks,
    plainText: ocrText,
    pageCount: 1,
    ocrUsed,
    warnings,
    renderedPages: [
      {
        pageNumber: 1,
        label: 'Image',
        dataUrl,
        width,
        height,
      },
    ],
  };
}

export async function parseLocalDocument(
  file: File,
  options: ParseDocumentOptions
): Promise<ParsedDocumentResult> {
  const format = detectDocumentFormat(file.name, file.type);
  if (!format) {
    throw new Error(
      `Format non supporté : « ${file.name} ». Formats acceptés : PDF, DOCX, PPTX, TXT, MD, CSV, PNG, JPG, WEBP, BMP.`
    );
  }

  if (format === 'pdf') return parsePdfFile(file, options);
  if (format === 'docx') return parseDocxFile(file, options);
  if (format === 'pptx') return parsePptxFile(file, options);
  if (format === 'image') return parseImageFile(file, options);

  options.onProgress?.({ stage: 'Lecture du fichier texte…', percent: 50 });
  const text = await file.text();
  checkAborted(options.signal);

  if (format === 'csv') {
    const { blocks, plainText } = csvToTableBlock(text, file.name);
    options.onProgress?.({ stage: 'Tableau CSV prêt', percent: 100 });
    return {
      format: 'csv',
      title: stripFileExtension(file.name),
      fileName: file.name,
      blocks,
      plainText,
      pageCount: 1,
      ocrUsed: false,
      warnings: [],
      renderedPages: [],
    };
  }

  const blocks = parseSimpleMarkdownToBlocks(text);
  options.onProgress?.({ stage: 'Import prêt', percent: 100 });
  return {
    format,
    title: stripFileExtension(file.name),
    fileName: file.name,
    blocks,
    plainText: text,
    pageCount: 1,
    ocrUsed: false,
    warnings: [],
    renderedPages: [],
  };
}
