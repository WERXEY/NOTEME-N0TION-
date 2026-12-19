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
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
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
    .sort((a, b) => a.createdAt - b.createdAt);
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
        content: todoMatch[2],
      });
      continue;
    }

    if (trimmed.startsWith('### ')) {
      blocks.push({ id: createId('blk'), type: 'h3', content: trimmed.slice(4) });
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push({ id: createId('blk'), type: 'h2', content: trimmed.slice(3) });
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push({ id: createId('blk'), type: 'h1', content: trimmed.slice(2) });
      continue;
    }
    if (trimmed.startsWith('> ')) {
      blocks.push({ id: createId('blk'), type: 'quote', content: trimmed.slice(2) });
      continue;
    }
    if (/^[-*]\s+/.test(trimmed)) {
      blocks.push({ id: createId('blk'), type: 'bullet', content: trimmed.replace(/^[-*]\s+/, '') });
      continue;
    }
    if (/^\d+\.\s+/.test(trimmed)) {
      blocks.push({ id: createId('blk'), type: 'numbered', content: trimmed.replace(/^\d+\.\s+/, '') });
      continue;
    }

    blocks.push({ id: createId('blk'), type: 'paragraph', content: trimmed });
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

