import type {
  AISettings,
  Block,
  BlockType,
  Page,
  SlashCommandItem,
} from '../types';

export function createId(prefix = 'id'): string {
  const random = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

export function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function buildChatEndpoint(settings: AISettings): string {
  const base = normalizeBaseUrl(settings.baseUrl);
  if (settings.provider === 'ollama') {
    if (base.endsWith('/api/chat')) return base;
    if (base.endsWith('/v1')) return `${base.slice(0, -3)}/api/chat`;
    return `${base}/api/chat`;
  }
  if (base.endsWith('/chat/completions')) return base;
  if (base.endsWith('/v1')) return `${base}/chat/completions`;
  return `${base}/v1/chat/completions`;
}

export function buildModelsEndpoint(settings: AISettings): string {
  const base = normalizeBaseUrl(settings.baseUrl);
  if (settings.provider === 'ollama') {
    if (base.endsWith('/api/tags')) return base;
    if (base.endsWith('/v1')) return `${base.slice(0, -3)}/api/tags`;
    return `${base}/api/tags`;
  }
  if (base.endsWith('/models')) return base;
  if (base.endsWith('/v1')) return `${base}/models`;
  return `${base}/v1/models`;
}

export function buildBreadcrumbs(pages: Page[], pageId: string): Page[] {
  const byId = new Map<string, Page>();
  for (const p of pages) {
    byId.set(p.id, p);
  }
  const chain: Page[] = [];
  const visited = new Set<string>();
  let current = byId.get(pageId);
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    chain.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return chain;
}

export function getDescendantIds(pages: Page[], rootId: string): string[] {
  const ids: string[] = [];
  const queue = [rootId];
  const visited = new Set<string>([rootId]);

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const p of pages) {
      if (p.parentId === current && !visited.has(p.id)) {
        visited.add(p.id);
        ids.push(p.id);
        queue.push(p.id);
      }
    }
  }
  return ids;
}

export function getChildPages(pages: Page[], parentId: string | null): Page[] {
  return pages
    .filter((p) => !p.isDeleted && p.parentId === parentId)
    .sort((a, b) => {
      const orderA = a.order ?? a.createdAt;
      const orderB = b.order ?? b.createdAt;
      if (orderA !== orderB) return orderA - orderB;
      return a.createdAt - b.createdAt;
    });
}

/**
 * Déplace une page dans l'arborescence (avant, après ou à l'intérieur d'une autre page)
 * tout en empêchant de déplacer une page dans elle-même ou dans l'un de ses descendants.
 */
export function movePageInTree(
  pages: Page[],
  draggedId: string,
  targetId: string,
  position: 'before' | 'after' | 'inside'
): Page[] {
  if (!draggedId || !targetId || draggedId === targetId) return pages;
  const dragged = pages.find((p) => p.id === draggedId && !p.isDeleted);
  const target = pages.find((p) => p.id === targetId && !p.isDeleted);
  if (!dragged || !target) return pages;

  const descendants = new Set(getDescendantIds(pages, draggedId));
  if (descendants.has(targetId)) return pages;

  const nextParentId = position === 'inside' ? target.id : target.parentId;
  const siblings = getChildPages(pages, nextParentId).filter((p) => p.id !== draggedId);

  if (position === 'inside') {
    siblings.push(dragged);
  } else {
    const targetIdx = siblings.findIndex((p) => p.id === targetId);
    const insertIdx = targetIdx === -1 ? siblings.length : position === 'before' ? targetIdx : targetIdx + 1;
    siblings.splice(insertIdx, 0, dragged);
  }

  const orderById = new Map<string, number>();
  siblings.forEach((p, idx) => {
    orderById.set(p.id, idx * 10);
  });

  return pages.map((p) => {
    if (p.id === draggedId) {
      return {
        ...p,
        parentId: nextParentId,
        order: orderById.get(p.id) ?? 0,
      };
    }
    if (orderById.has(p.id)) {
      return {
        ...p,
        order: orderById.get(p.id),
      };
    }
    return p;
  });
}

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/\s+/g, '-');
}

/**
 * Extrait les étiquettes explicites (page.tags) et les #tags en ligne d'une page
 * (en ignorant les blocs de code et les codes couleur hexadécimaux).
 */
export function extractTagsFromPage(page: Page): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];

  const pushTag = (raw: string) => {
    const norm = normalizeTag(raw);
    if (!norm || norm.length < 2 || norm.length > 32) return;
    if (/^[0-9a-f]{3}$|^[0-9a-f]{6}$|^[0-9a-f]{8}$/i.test(norm)) return;
    if (/^\d+$/.test(norm)) return;
    if (!seen.has(norm)) {
      seen.add(norm);
      tags.push(norm);
    }
  };

  if (Array.isArray(page.tags)) {
    for (const t of page.tags) {
      if (typeof t === 'string') pushTag(t);
    }
  }

  const tagRegex = /(?:^|[\s(\[{,;])#([a-zA-ZÀ-ÿ][a-zA-ZÀ-ÿ0-9_-]{1,31})/g;
  for (const block of page.blocks) {
    if (block.type === 'code') continue;
    const text = stripHtml([block.content, block.toggleBody ?? ''].join(' '));
    let m: RegExpExecArray | null;
    while ((m = tagRegex.exec(text)) !== null) {
      pushTag(m[1]);
    }
  }

  return tags;
}

export function getAllWorkspaceTags(pages: Page[]): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const p of pages) {
    if (p.isDeleted) continue;
    for (const tag of extractTagsFromPage(p)) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'fr'));
}

export function filterPagesByTag(pages: Page[], tag: string | null): Page[] {
  const active = pages.filter((p) => !p.isDeleted);
  if (!tag) return active;
  const target = normalizeTag(tag);
  return active.filter((p) => extractTagsFromPage(p).includes(target));
}

export interface MarkdownShortcutResult {
  type: BlockType;
  content: string;
  checked?: boolean;
}

export function detectMarkdownShortcut(rawText: string): MarkdownShortcutResult | null {
  const text = rawText.replace(/\u00a0/g, ' ');
  if (text === '### ') return { type: 'h3', content: '' };
  if (text === '## ') return { type: 'h2', content: '' };
  if (text === '# ') return { type: 'h1', content: '' };
  if (text === '- ' || text === '* ') return { type: 'bullet', content: '' };
  if (/^\d+\.\s$/.test(text)) return { type: 'numbered', content: '' };
  if (text === '[] ' || text === '[ ] ') return { type: 'todo', content: '', checked: false };
  if (text === '[x] ' || text === '[X] ') return { type: 'todo', content: '', checked: true };
  if (text === '> ') return { type: 'quote', content: '' };
  if (text === '---') return { type: 'divider', content: '' };
  if (text === '```') return { type: 'code', content: '' };
  return null;
}

export function pageToPlainText(page: Page): string {
  const lines: string[] = [];
  if (page.title.trim()) lines.push(`# ${page.title.trim()}`);

  for (const block of page.blocks) {
    const text = stripHtml(block.content);
    switch (block.type) {
      case 'h1':
        if (text) lines.push(`# ${text}`);
        break;
      case 'h2':
        if (text) lines.push(`## ${text}`);
        break;
      case 'h3':
        if (text) lines.push(`### ${text}`);
        break;
      case 'bullet':
        if (text) lines.push(`- ${text}`);
        break;
      case 'numbered':
        if (text) lines.push(`1. ${text}`);
        break;
      case 'todo':
        if (text) lines.push(`- [${block.checked ? 'x' : ' '}] ${text}`);
        break;
      case 'toggle':
        if (text) lines.push(`▸ ${text}`);
        if (block.toggleBody?.trim()) lines.push(`  ${stripHtml(block.toggleBody)}`);
        break;
      case 'quote':
        if (text) lines.push(`> ${text}`);
        break;
      case 'callout':
        if (text) lines.push(`> ${block.calloutIcon ?? ''} ${text}`.trim());
        break;
      case 'code':
        lines.push(`\`\`\`${block.language ?? ''}\n${block.content}\n\`\`\``);
        break;
      case 'divider':
        lines.push('---');
        break;
      case 'table':
        if (block.tableData) {
          lines.push(`| ${block.tableData.headers.join(' | ')} |`);
          lines.push(`| ${block.tableData.headers.map(() => '---').join(' | ')} |`);
          for (const row of block.tableData.rows) {
            lines.push(`| ${row.join(' | ')} |`);
          }
        }
        break;
      case 'database':
        if (block.databaseData) {
          lines.push(`Base de données : ${block.databaseData.title}`);
          for (const row of block.databaseData.rows) {
            lines.push(`- ${row.title} (${row.status}, ${row.priority}${row.category ? `, ${row.category}` : ''})`);
          }
        }
        break;
      case 'drawing':
        if (block.drawingData) {
          lines.push(
            `[Zone de dessin : ${block.drawingData.title || 'Dessin'} (${block.drawingData.strokes.length} traits)]`
          );
        }
        break;
      case 'math':
        if (block.latex || text) {
          lines.push(`$$\n${block.latex || text}\n$$`);
        }
        break;
      case 'mermaid':
        if (block.mermaidCode || text) {
          lines.push(`\`\`\`mermaid\n${block.mermaidCode || text}\n\`\`\``);
        }
        break;
      case 'image':
        lines.push(`![${block.attachment?.caption || block.attachment?.name || 'Image'}]()`);
        break;
      case 'file':
        if (block.attachment?.name) {
          lines.push(`[Pièce jointe : ${block.attachment.name}]`);
        }
        break;
      case 'synced':
        if (text) lines.push(text);
        break;
      default:
        if (text) lines.push(text);
    }
  }
  return lines.join('\n\n');
}

export function pageToMarkdown(page: Page): string {
  return pageToPlainText(page) + '\n';
}

export function parseSimpleMarkdownToBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let inCode = false;
  let codeLang = '';
  let codeLines: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (trimmed.startsWith('```')) {
      if (!inCode) {
        inCode = true;
        codeLang = trimmed.slice(3).trim() || 'plaintext';
        codeLines = [];
      } else {
        blocks.push({
          id: createId('blk'),
          type: 'code',
          language: codeLang,
          content: codeLines.join('\n'),
        });
        inCode = false;
        codeLang = '';
        codeLines = [];
      }
      continue;
    }

    if (inCode) {
      codeLines.push(rawLine);
      continue;
    }

    if (!trimmed) continue;

    if (trimmed === '---' || trimmed === '***') {
      blocks.push({ id: createId('blk'), type: 'divider', content: '' });
      continue;
    }

    const todoMatch = trimmed.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/);
    if (todoMatch) {
      blocks.push({
        id: createId('blk'),
        type: 'todo',
        checked: todoMatch[1].toLowerCase() === 'x',
        content: sanitizeInlineHtml(todoMatch[2]),
      });
      continue;
    }

    if (trimmed.startsWith('### ')) {
      blocks.push({ id: createId('blk'), type: 'h3', content: sanitizeInlineHtml(trimmed.slice(4)) });
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push({ id: createId('blk'), type: 'h2', content: sanitizeInlineHtml(trimmed.slice(3)) });
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push({ id: createId('blk'), type: 'h1', content: sanitizeInlineHtml(trimmed.slice(2)) });
      continue;
    }
    if (trimmed.startsWith('> ')) {
      blocks.push({ id: createId('blk'), type: 'quote', content: sanitizeInlineHtml(trimmed.slice(2)) });
      continue;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      blocks.push({ id: createId('blk'), type: 'bullet', content: sanitizeInlineHtml(trimmed.replace(/^[-*]\s+/, '')) });
      continue;
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      blocks.push({ id: createId('blk'), type: 'numbered', content: sanitizeInlineHtml(trimmed.replace(/^\d+\.\s+/, '')) });
      continue;
    }

    blocks.push({ id: createId('blk'), type: 'paragraph', content: sanitizeInlineHtml(trimmed) });
  }

  if (inCode && codeLines.length > 0) {
    blocks.push({
      id: createId('blk'),
      type: 'code',
      language: codeLang || 'plaintext',
      content: codeLines.join('\n'),
    });
  }

  if (blocks.length === 0) {
    blocks.push({ id: createId('blk'), type: 'paragraph', content: '' });
  }

  return blocks;
}

export interface SearchMatch {
  page: Page;
  snippet: string;
  matchedInTitle: boolean;
}

export function searchPages(pages: Page[], query: string): SearchMatch[] {
  const active = pages.filter((p) => !p.isDeleted);
  const q = query.trim().toLowerCase();

  if (!q) {
    return active
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((page) => {
        const firstText = page.blocks
          .map((b) => stripHtml(b.content))
          .find((t) => t.length > 0);
        return {
          page,
          snippet: firstText ? firstText.slice(0, 96) : 'Page vide',
          matchedInTitle: true,
        };
      });
  }

  const results: SearchMatch[] = [];
  for (const page of active) {
    const titleLower = page.title.toLowerCase();
    const matchedInTitle = titleLower.includes(q);
    let snippet = '';

    for (const b of page.blocks) {
      const plain = stripHtml(b.content);
      const idx = plain.toLowerCase().indexOf(q);
      if (idx !== -1) {
        const start = Math.max(0, idx - 24);
        const end = Math.min(plain.length, idx + q.length + 56);
        snippet = `${start > 0 ? '…' : ''}${plain.slice(start, end)}${end < plain.length ? '…' : ''}`;
        break;
      }
      if (b.databaseData) {
        const row = b.databaseData.rows.find(
          (r) =>
            r.title.toLowerCase().includes(q) ||
            r.category.toLowerCase().includes(q) ||
            r.notes.toLowerCase().includes(q)
        );
        if (row) {
          snippet = `${b.databaseData.title} · ${row.title}`;
          break;
        }
      }
    }

    if (matchedInTitle || snippet) {
      results.push({
        page,
        snippet: snippet || 'Correspondance dans le titre',
        matchedInTitle,
      });
    }
  }

  return results.sort((a, b) => {
    if (a.matchedInTitle !== b.matchedInTitle) return a.matchedInTitle ? -1 : 1;
    return b.page.updatedAt - a.page.updatedAt;
  });
}

export interface TodoEntry {
  pageId: string;
  pageTitle: string;
  pageIcon: string;
  blockId: string;
  text: string;
  checked: boolean;
}

export function extractAllTodos(pages: Page[]): TodoEntry[] {
  const todos: TodoEntry[] = [];
  for (const page of pages) {
    if (page.isDeleted) continue;
    for (const block of page.blocks) {
      if (block.type === 'todo') {
        const text = stripHtml(block.content);
        if (text) {
          todos.push({
            pageId: page.id,
            pageTitle: page.title || 'Sans titre',
            pageIcon: page.icon,
            blockId: block.id,
            text,
            checked: Boolean(block.checked),
          });
        }
      }
    }
  }
  return todos;
}

function normalizeForSearch(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function filterSlashCommands(
  commands: SlashCommandItem[],
  query: string
): SlashCommandItem[] {
  const q = normalizeForSearch(query);
  if (!q) return commands;
  return commands.filter(
    (cmd) =>
      normalizeForSearch(cmd.label).includes(q) ||
      normalizeForSearch(cmd.description).includes(q) ||
      cmd.keywords.some((kw) => normalizeForSearch(kw).includes(q))
  );
}

export function formatRelativeDate(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return "À l'instant";
  if (minutes < 60) return `Il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Hier';
  if (days < 7) return `Il y a ${days} j`;
  return new Date(timestamp).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
  });
}

export function countWordsInPage(page: Page): number {
  const text = pageToPlainText(page);
  const cleaned = text.replace(/[#>*`\-|[\]()]/g, ' ').trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SAFE_INLINE_TAGS = new Set([
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'strike',
  'del',
  'code',
  'br',
  'a',
]);

/**
 * Conserve uniquement les balises de mise en forme inline sûres et les liens http(s).
 * Supprime scripts, styles, gestionnaires on* et schémas javascript:/data:.
 */
export function sanitizeInlineHtml(raw: string): string {
  if (!raw) return '';
  // Supprimer intégralement les blocs dangereux et leur contenu
  const withoutDangerousBlocks = raw
    .replace(/<(script|style|iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  return withoutDangerousBlocks.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (full, rawTag, rawAttrs) => {
    const tag = String(rawTag).toLowerCase();
    const isClosing = full.startsWith('</');
    if (!SAFE_INLINE_TAGS.has(tag)) {
      return '';
    }
    if (isClosing) {
      return tag === 'br' ? '' : `</${tag}>`;
    }
    if (tag === 'br') return '<br>';
    if (tag === 'a') {
      const hrefMatch = String(rawAttrs).match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '').trim();
      if (!/^https?:\/\//i.test(href)) {
        return '';
      }
      return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">`;
    }
    return `<${tag}>`;
  });
}

