import type { Block, TableData } from '../../types';
import { createId, sanitizeInlineHtml } from '../../utils/workspaceLogic';
import type { DocumentFormat } from './types';

export function stripFileExtension(fileName: string): string {
  const cleaned = fileName.replace(/\.[^./\\]+$/, '').trim();
  return cleaned || 'Document importé';
}

export function detectDocumentFormat(
  fileName: string,
  mimeType = ''
): DocumentFormat | null {
  const lower = fileName.toLowerCase();
  const mime = mimeType.toLowerCase();

  if (lower.endsWith('.pdf') || mime === 'application/pdf') return 'pdf';
  if (
    lower.endsWith('.docx') ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (
    lower.endsWith('.pptx') ||
    mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    return 'pptx';
  }
  if (lower.endsWith('.csv') || mime === 'text/csv') return 'csv';
  if (lower.endsWith('.md') || lower.endsWith('.markdown') || mime === 'text/markdown') {
    return 'md';
  }
  if (lower.endsWith('.txt') || mime === 'text/plain') return 'txt';
  if (
    /\.(png|jpe?g|webp|bmp)$/i.test(lower) ||
    /^image\/(png|jpe?g|webp|bmp)$/i.test(mime)
  ) {
    return 'image';
  }
  return null;
}

export function detectCsvDelimiter(sample: string): ',' | ';' | '\t' {
  const firstLines = sample.split(/\r?\n/).slice(0, 5).join('\n');
  const candidates: Array<',' | ';' | '\t'> = [';', ',', '\t'];
  let best: ',' | ';' | '\t' = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < firstLines.length; i++) {
      const ch = firstLines[i];
      if (ch === '"') {
        if (inQuotes && firstLines[i + 1] === '"') {
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (!inQuotes && ch === delim) {
        count++;
      }
    }
    if (count > bestScore) {
      bestScore = count;
      best = delim;
    }
  }
  return bestScore > 0 ? best : ',';
}

/**
 * Parseur CSV conforme RFC-4180 (guillemets, échappement "", séparateur auto).
 */
export function parseCsvRows(
  raw: string,
  explicitDelimiter?: ',' | ';' | '\t'
): string[][] {
  const cleaned = raw.replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return [];
  const delimiter = explicitDelimiter ?? detectCsvDelimiter(cleaned);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c !== '')) rows.push(row);

  return rows;
}

export function csvToTableBlock(
  raw: string,
  fileName?: string
): { blocks: Block[]; plainText: string; tableData: TableData } {
  const rows = parseCsvRows(raw);
  if (rows.length === 0) {
    return {
      blocks: [{ id: createId('blk'), type: 'paragraph', content: '' }],
      plainText: '',
      tableData: { headers: [], rows: [] },
    };
  }

  const colCount = Math.max(...rows.map((r) => r.length));
  const normalized = rows.map((r) => {
    const copy = [...r];
    while (copy.length < colCount) copy.push('');
    return copy;
  });

  const headers = normalized[0];
  const bodyRows = normalized.slice(1);
  const tableData: TableData = { headers, rows: bodyRows };

  const blocks: Block[] = [];
  if (fileName) {
    blocks.push({
      id: createId('blk'),
      type: 'h2',
      content: stripFileExtension(fileName),
    });
  }
  blocks.push({
    id: createId('blk'),
    type: 'table',
    content: '',
    tableData,
  });

  const plainLines = [
    headers.join(' | '),
    ...bodyRows.map((r) => r.join(' | ')),
  ];

  return { blocks, plainText: plainLines.join('\n'), tableData };
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_m, dec) => {
      const cp = Number(dec);
      return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function stripTags(html: string): string {
  return decodeXmlEntities(html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}

/**
 * Convertit le HTML généré par Mammoth (.docx) en blocs Atelier Notes natifs et assainis.
 */
export function htmlToBlocks(html: string): { blocks: Block[]; plainText: string } {
  const blocks: Block[] = [];
  const plainParts: string[] = [];

  // 1. Découper autour des tableaux pour préserver l'ordre
  const tokenRegex =
    /<(table|h1|h2|h3|h4|h5|h6|p|blockquote|pre)\b[^>]*>([\s\S]*?)<\/\1>|<(ul|ol)\b[^>]*>([\s\S]*?)<\/\3>/gi;

  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(html)) !== null) {
    const tag = (match[1] || match[3] || '').toLowerCase();
    const inner = match[2] ?? match[4] ?? '';

    if (tag === 'table') {
      const trMatches = Array.from(inner.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi));
      const matrix = trMatches
        .map((tr) =>
          Array.from(tr[1].matchAll(/<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi)).map((cell) =>
            stripTags(cell[2])
          )
        )
        .filter((r) => r.length > 0);
      if (matrix.length > 0) {
        const colCount = Math.max(...matrix.map((r) => r.length));
        const normalized = matrix.map((r) => {
          const copy = [...r];
          while (copy.length < colCount) copy.push('');
          return copy;
        });
        blocks.push({
          id: createId('blk'),
          type: 'table',
          content: '',
          tableData: { headers: normalized[0], rows: normalized.slice(1) },
        });
        plainParts.push(normalized.map((r) => r.join(' | ')).join('\n'));
      }
      continue;
    }

    if (tag === 'ul' || tag === 'ol') {
      const liMatches = Array.from(inner.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi));
      for (const li of liMatches) {
        const clean = sanitizeInlineHtml(li[1].replace(/<\/?p\b[^>]*>/gi, '').trim());
        const textOnly = stripTags(clean);
        if (!textOnly) continue;
        blocks.push({
          id: createId('blk'),
          type: tag === 'ol' ? 'numbered' : 'bullet',
          content: clean,
        });
        plainParts.push(`${tag === 'ol' ? '1.' : '-'} ${textOnly}`);
      }
      continue;
    }

    if (tag === 'pre') {
      const code = decodeXmlEntities(inner.replace(/<[^>]+>/g, '')).trim();
      if (!code) continue;
      blocks.push({
        id: createId('blk'),
        type: 'code',
        language: 'plaintext',
        content: code,
      });
      plainParts.push(code);
      continue;
    }

    const cleanInline = sanitizeInlineHtml(inner.trim());
    const textOnly = stripTags(cleanInline);
    if (!textOnly) continue;

    if (tag === 'h1') {
      blocks.push({ id: createId('blk'), type: 'h1', content: cleanInline });
    } else if (tag === 'h2') {
      blocks.push({ id: createId('blk'), type: 'h2', content: cleanInline });
    } else if (tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
      blocks.push({ id: createId('blk'), type: 'h3', content: cleanInline });
    } else if (tag === 'blockquote') {
      blocks.push({ id: createId('blk'), type: 'quote', content: cleanInline });
    } else {
      blocks.push({ id: createId('blk'), type: 'paragraph', content: cleanInline });
    }
    plainParts.push(textOnly);
  }

  if (blocks.length === 0) {
    const fallback = stripTags(html);
    if (fallback) {
      blocks.push({ id: createId('blk'), type: 'paragraph', content: fallback });
      plainParts.push(fallback);
    }
  }

  return { blocks, plainText: plainParts.join('\n\n') };
}

/**
 * Extrait les paragraphes texte d'un XML de diapositive PowerPoint (<a:p> / <a:t>).
 */
export function extractXmlParagraphs(xml: string): string[] {
  const paragraphs: string[] = [];
  const pMatches = xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/gi);
  for (const pMatch of pMatches) {
    const runs = Array.from(pMatch[1].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/gi)).map(
      (r) => decodeXmlEntities(r[1])
    );
    const joined = runs.join('').replace(/\s+/g, ' ').trim();
    if (joined) paragraphs.push(joined);
  }
  return paragraphs;
}

export function pptxSlideXmlToBlocks(
  slideNumber: number,
  slideXml: string,
  notesXml?: string
): { title: string; blocks: Block[]; plainText: string } {
  const lines = extractXmlParagraphs(slideXml);
  const title = lines[0] || `Diapositive ${slideNumber}`;
  const bodyLines = lines.slice(1);
  const blocks: Block[] = [
    {
      id: createId('blk'),
      type: 'h2',
      content: `${slideNumber}. ${title}`,
    },
  ];

  const plainParts: string[] = [`## ${slideNumber}. ${title}`];

  for (const line of bodyLines) {
    blocks.push({
      id: createId('blk'),
      type: 'bullet',
      content: line,
    });
    plainParts.push(`- ${line}`);
  }

  if (notesXml) {
    const noteLines = extractXmlParagraphs(notesXml).filter(
      (n) => !/^\d+$/.test(n)
    );
    if (noteLines.length > 0) {
      const noteText = noteLines.join(' ');
      blocks.push({
        id: createId('blk'),
        type: 'callout',
        calloutIcon: '🗒️',
        calloutTone: 'neutral',
        content: noteText,
      });
      plainParts.push(`Notes : ${noteText}`);
    }
  }

  return {
    title,
    blocks,
    plainText: plainParts.join('\n'),
  };
}

/**
 * Transforme le texte brut extrait d'une page PDF ou d'un OCR en blocs structurés simples.
 */
export function extractedTextToBlocks(
  rawText: string,
  options?: { heading?: string }
): Block[] {
  const blocks: Block[] = [];
  if (options?.heading) {
    blocks.push({
      id: createId('blk'),
      type: 'h2',
      content: options.heading,
    });
  }

  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim());

  let buffer: string[] = [];
  const flushParagraph = () => {
    const joined = buffer.join(' ').replace(/\s+/g, ' ').trim();
    if (joined) {
      blocks.push({ id: createId('blk'), type: 'paragraph', content: joined });
    }
    buffer = [];
  };

  for (const line of lines) {
    if (!line) {
      flushParagraph();
      continue;
    }
    if (/^([•●▪◦\-*])\s+(.+)/.test(line)) {
      flushParagraph();
      blocks.push({
        id: createId('blk'),
        type: 'bullet',
        content: line.replace(/^([•●▪◦\-*])\s+/, '').trim(),
      });
      continue;
    }
    if (/^\d+[.)]\s+(.+)/.test(line) && line.length < 180) {
      flushParagraph();
      blocks.push({
        id: createId('blk'),
        type: 'numbered',
        content: line.replace(/^\d+[.)]\s+/, '').trim(),
      });
      continue;
    }
    // Heuristique de titre court sans ponctuation finale
    if (
      buffer.length === 0 &&
      line.length >= 4 &&
      line.length <= 72 &&
      !/[.,;:!?]$/.test(line) &&
      (/^[A-ZÀ-ÖØ-Ý0-9]/.test(line) && line === line.toUpperCase() && /[A-ZÀ-ÖØ-Ý]/.test(line))
    ) {
      blocks.push({ id: createId('blk'), type: 'h3', content: line });
      continue;
    }
    buffer.push(line);
  }
  flushParagraph();

  if (blocks.length === (options?.heading ? 1 : 0)) {
    blocks.push({ id: createId('blk'), type: 'paragraph', content: '' });
  }
  return blocks;
}
