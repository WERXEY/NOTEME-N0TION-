import type { Page } from '../../types';
import { pageToPlainText } from '../../utils/workspaceLogic';

export interface IndexedNoteChunk {
  id: string;
  pageId: string;
  pageTitle: string;
  pageIcon: string;
  text: string;
  embedding?: number[];
  updatedAt: number;
}

export interface SearchHit {
  pageId: string;
  pageTitle: string;
  pageIcon: string;
  snippet: string;
  fullText?: string;
  score: number;
  lexicalScore: number;
  semanticScore: number;
  mode: 'hybrid' | 'semantic' | 'lexical';
}

const STOP_WORDS = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'd', 'l', 'et', 'ou', 'en',
  'dans', 'sur', 'pour', 'par', 'avec', 'sans', 'ce', 'cet', 'cette', 'ces', 'que',
  'qui', 'quoi', 'est', 'sont', 'etre', 'avoir', 'aux', 'au', 'ne', 'pas', 'plus',
  'tout', 'tous', 'mais', 'comme', 'the', 'and', 'for', 'with', 'that', 'this',
  'from', 'are', 'was', 'were', 'not', 'you', 'your', 'on', 'in', 'to', 'of', 'a',
]);

export function normalizeTextForSearch(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function tokenize(raw: string): string[] {
  return normalizeTextForSearch(raw)
    .split(/[^a-z0-9]+/)
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
}

export function cosineSimilarity(a?: number[], b?: number[]): number {
  if (!a || !b || a.length === 0 || b.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function chunkPagesForIndex(pages: Page[], maxChunkChars = 520): IndexedNoteChunk[] {
  const chunks: IndexedNoteChunk[] = [];
  for (const page of pages) {
    if (page.isDeleted) continue;
    const body = pageToPlainText(page).trim();
    const title = page.title || 'Sans titre';
    if (!body) {
      chunks.push({
        id: `${page.id}::0`,
        pageId: page.id,
        pageTitle: title,
        pageIcon: page.icon,
        text: title,
        updatedAt: page.updatedAt,
      });
      continue;
    }

    const paragraphs = body.split(/\n+/).map((p) => p.trim()).filter(Boolean);
    let buffer = '';
    let idx = 0;

    for (const para of paragraphs) {
      if (buffer && buffer.length + para.length + 1 > maxChunkChars) {
        chunks.push({
          id: `${page.id}::${idx++}`,
          pageId: page.id,
          pageTitle: title,
          pageIcon: page.icon,
          text: `${title} — ${buffer}`,
          updatedAt: page.updatedAt,
        });
        buffer = para;
      } else {
        buffer = buffer ? `${buffer} ${para}` : para;
      }
    }
    if (buffer) {
      chunks.push({
        id: `${page.id}::${idx}`,
        pageId: page.id,
        pageTitle: title,
        pageIcon: page.icon,
        text: `${title} — ${buffer}`,
        updatedAt: page.updatedAt,
      });
    }
  }
  return chunks;
}

/**
 * Recherche hybride : fusionne score lexical (fréquence pondérée + bonus titre)
 * et similarité cosinus sur embeddings locaux lorsqu'ils sont disponibles.
 */
export function rankHybridSearch(
  query: string,
  chunks: IndexedNoteChunk[],
  queryEmbedding?: number[],
  limit = 8
): SearchHit[] {
  const qTokens = tokenize(query);
  const normQuery = normalizeTextForSearch(query.trim());
  if (qTokens.length === 0 && !queryEmbedding) return [];

  const byPage = new Map<string, SearchHit>();

  for (const chunk of chunks) {
    const normChunk = normalizeTextForSearch(chunk.text);
    const normTitle = normalizeTextForSearch(chunk.pageTitle);

    let lexicalRaw = 0;
    if (qTokens.length > 0) {
      const cTokens = tokenize(chunk.text);
      const counts = new Map<string, number>();
      for (const t of cTokens) counts.set(t, (counts.get(t) ?? 0) + 1);

      let matched = 0;
      for (const qt of qTokens) {
        const tf = counts.get(qt) ?? 0;
        if (tf > 0) {
          matched++;
          lexicalRaw += Math.min(3, tf) * 0.65;
        } else if (normChunk.includes(qt)) {
          matched += 0.5;
          lexicalRaw += 0.35;
        }
        if (normTitle.includes(qt)) {
          lexicalRaw += 0.8;
        }
      }
      if (normQuery.length >= 3 && normChunk.includes(normQuery)) {
        lexicalRaw += 1.2;
      }
      const coverage = matched / qTokens.length;
      lexicalRaw = (lexicalRaw / (qTokens.length * 1.4)) * (0.45 + 0.55 * coverage);
    }

    const lexicalScore = Math.max(0, Math.min(1, lexicalRaw));
    const hasVec = Boolean(queryEmbedding && chunk.embedding && chunk.embedding.length === queryEmbedding.length);
    const semanticScore = hasVec ? Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding)) : 0;

    let score = 0;
    let mode: SearchHit['mode'] = 'lexical';
    if (hasVec && lexicalScore > 0) {
      score = semanticScore * 0.62 + lexicalScore * 0.38;
      mode = 'hybrid';
    } else if (hasVec) {
      score = semanticScore;
      mode = 'semantic';
    } else {
      score = lexicalScore;
      mode = 'lexical';
    }

    if (score < 0.08) continue;

    const rawBody = chunk.text.replace(`${chunk.pageTitle} — `, '');
    const cleanSnippet = rawBody.slice(0, 220);
    const existing = byPage.get(chunk.pageId);
    if (!existing || score > existing.score) {
      byPage.set(chunk.pageId, {
        pageId: chunk.pageId,
        pageTitle: chunk.pageTitle,
        pageIcon: chunk.pageIcon,
        snippet: cleanSnippet,
        fullText: rawBody,
        score,
        lexicalScore,
        semanticScore,
        mode,
      });
    }
  }

  return Array.from(byPage.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function buildRagPrompt(question: string, hits: SearchHit[]): string {
  const contextBlock = hits
    .map(
      (h, i) =>
        `[Source ${i + 1} — ${h.pageTitle}]\n${h.fullText ?? h.snippet}`
    )
    .join('\n\n');

  return `Réponds en français uniquement à partir des notes locales suivantes. Cite explicitement les sources entre crochets (ex. [Source 1]). Si l'information n'est pas présente dans les extraits, dis-le honnêtement.\n\nExtraits :\n${contextBlock}\n\nQuestion : ${question}`;
}
