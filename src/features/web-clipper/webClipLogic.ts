import type { Block } from '../../types';
import { createId, escapeHtml } from '../../utils/workspaceLogic';
import { extractedTextToBlocks, htmlToBlocks } from '../document-import/parsers';

/**
 * Retire les éléments bruyants d'une page HTML (scripts, styles, menus, pieds de page, commentaires).
 */
export function stripHtmlNoise(html: string): string {
  const preBlocks: string[] = [];
  const withoutNoise = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|iframe|canvas|nav|footer|header|aside|form)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi, (match) => {
      const token = `__ATELIER_PRE_BLOCK_${preBlocks.length}__`;
      preBlocks.push(match);
      return token;
    })
    .replace(/\s+/g, ' ');

  const cleaned = withoutNoise.replace(/__ATELIER_PRE_BLOCK_(\d+)__/g, (_, index) => {
    const idx = Number(index);
    return Number.isInteger(idx) && preBlocks[idx] ? preBlocks[idx] : '';
  });

  // Prioriser <article> ou <main> s'ils existent et contiennent assez de contenu
  const articleMatch = cleaned.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i);
  if (articleMatch && articleMatch[1].replace(/<[^>]+>/g, '').trim().length > 120) {
    return articleMatch[1].trim();
  }
  const mainMatch = cleaned.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (mainMatch && mainMatch[1].replace(/<[^>]+>/g, '').trim().length > 120) {
    return mainMatch[1].trim();
  }
  const bodyMatch = cleaned.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  return (bodyMatch ? bodyMatch[1] : cleaned).trim();
}

export function extractHtmlTitle(html: string): string {
  const ogMatch = html.match(
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
  );
  if (ogMatch && ogMatch[1].trim()) return ogMatch[1].trim();

  const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch) {
    const t = titleMatch[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (t) return t;
  }

  const h1Match = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  if (h1Match) {
    const h = h1Match[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (h) return h;
  }
  return '';
}

export function isValidHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface ClipResult {
  title: string;
  blocks: Block[];
}

/**
 * Convertit un extrait HTML ou texte brut web en blocs Atelier Notes propres,
 * avec encadré de source optionnel si une URL valide est renseignée.
 */
export function clipWebContentToBlocks(input: {
  url?: string;
  title?: string;
  rawContent: string;
}): ClipResult {
  const raw = input.rawContent.trim();
  const looksLikeHtml = /<(?:html|body|article|main|div|p|h[1-6]|ul|ol|li|table|blockquote|pre)\b/i.test(raw);
  const detectedTitle = looksLikeHtml ? extractHtmlTitle(raw) : '';
  const finalTitle =
    (input.title || '').trim() ||
    detectedTitle ||
    (input.url && isValidHttpUrl(input.url) ? new URL(input.url.trim()).hostname : 'Extrait web');

  const contentBlocks = looksLikeHtml
    ? htmlToBlocks(stripHtmlNoise(raw)).blocks
    : extractedTextToBlocks(raw);

  const blocks: Block[] = [];
  if (input.url && input.url.trim()) {
    blocks.push({
      id: createId('blk'),
      type: 'callout',
      calloutIcon: '🌐',
      calloutTone: 'blue',
      content: `Source : ${escapeHtml(input.url.trim())}`,
    });
  }

  blocks.push(...contentBlocks);

  return {
    title: finalTitle,
    blocks: blocks.length > 0 ? blocks : [{ id: createId('blk'), type: 'paragraph', content: '' }],
  };
}
