import type { Page } from '../../types';
import { createId, stripHtml } from '../../utils/workspaceLogic';

export interface Flashcard {
  id: string;
  pageId: string;
  question: string;
  answer: string;
  sourceLabel?: string;
  intervalDays: number;
  repetitions: number;
  easeFactor: number;
  nextReviewAt: string;
}

export interface QuizQuestion {
  id: string;
  cardId: string;
  question: string;
  correctAnswer: string;
  options: string[];
}

export type ReviewRating = 'again' | 'good' | 'easy';

export const FLASHCARDS_STORAGE_KEY = 'atelier_notes_flashcards_v1';

/**
 * Planifie la prochaine révision d'une carte mémoire (algorithme SM-2 simplifié).
 */
export function scheduleReview(card: Flashcard, rating: ReviewRating, now = new Date()): Flashcard {
  let intervalDays = card.intervalDays || 0;
  let repetitions = card.repetitions || 0;
  let easeFactor = card.easeFactor || 2.5;

  if (rating === 'again') {
    repetitions = 0;
    intervalDays = 0;
    easeFactor = Math.max(1.3, Math.round((easeFactor - 0.2) * 100) / 100);
  } else if (rating === 'good') {
    repetitions += 1;
    intervalDays = repetitions === 1 ? 1 : repetitions === 2 ? 3 : Math.max(1, Math.round(intervalDays * easeFactor));
  } else {
    repetitions += 1;
    easeFactor = Math.min(3.2, Math.round((easeFactor + 0.15) * 100) / 100);
    intervalDays = repetitions === 1 ? 4 : Math.max(2, Math.round(intervalDays * easeFactor * 1.3));
  }

  const nextDate = new Date(now.getTime());
  if (intervalDays === 0) {
    nextDate.setMinutes(nextDate.getMinutes() + 10);
  } else {
    nextDate.setDate(nextDate.getDate() + intervalDays);
  }

  return {
    ...card,
    intervalDays,
    repetitions,
    easeFactor,
    nextReviewAt: nextDate.toISOString(),
  };
}

function cleanText(raw: string): string {
  return stripHtml(raw || '').replace(/\s+/g, ' ').trim();
}

/**
 * Extrait localement des cartes mémoire depuis une page (titres + contenu, toggles, définitions « Terme : Explication »).
 */
export function extractFlashcardsLocally(page: Page, maxCards = 16): Flashcard[] {
  const cards: Flashcard[] = [];
  const seen = new Set<string>();
  const nowIso = new Date().toISOString();

  const pushCard = (question: string, answer: string, sourceLabel?: string) => {
    const q = question.trim();
    const a = answer.trim();
    if (q.length < 4 || a.length < 4) return;
    const key = q.toLowerCase();
    if (seen.has(key) || cards.length >= maxCards) return;
    seen.add(key);
    cards.push({
      id: createId('fc'),
      pageId: page.id,
      question: q,
      answer: a.length > 420 ? `${a.slice(0, 417)}…` : a,
      sourceLabel,
      intervalDays: 0,
      repetitions: 0,
      easeFactor: 2.5,
      nextReviewAt: nowIso,
    });
  };

  let currentHeading = '';
  let headingBuffer: string[] = [];

  const flushHeading = () => {
    if (currentHeading && headingBuffer.length > 0) {
      pushCard(
        `Que faut-il retenir sur « ${currentHeading} » ?`,
        headingBuffer.slice(0, 4).join(' • '),
        'Section'
      );
    }
    headingBuffer = [];
  };

  for (const block of page.blocks) {
    const text = cleanText(block.content);

    if (block.type === 'h1' || block.type === 'h2' || block.type === 'h3') {
      flushHeading();
      currentHeading = text.replace(/^\d+[.)]\s*/, '');
      continue;
    }

    if (block.type === 'toggle' && text) {
      const bodyText = cleanText(block.toggleBody || '');
      if (bodyText) {
        pushCard(text.endsWith('?') ? text : `${text} ?`, bodyText, 'Dépliable');
      }
      continue;
    }

    if (text && (block.type === 'bullet' || block.type === 'paragraph' || block.type === 'numbered' || block.type === 'callout')) {
      const defMatch = text.match(/^([^:]{3,65})\s*:\s*(.{10,})$/);
      if (defMatch && !/^https?$/i.test(defMatch[1].trim())) {
        pushCard(`Définir : ${defMatch[1].trim()}`, defMatch[2].trim(), 'Définition');
      } else if (currentHeading && block.type !== 'callout') {
        headingBuffer.push(text);
      }
    }

    if (block.type === 'table' && block.tableData) {
      const headers = block.tableData.headers;
      for (const row of block.tableData.rows.slice(0, 6)) {
        if (row[0] && row[1]) {
          pushCard(
            `${headers[0] || 'Élément'} « ${row[0]} » — ${headers[1] || 'détail'} ?`,
            row.slice(1).filter(Boolean).join(' · '),
            'Tableau'
          );
        }
      }
    }

    if (block.type === 'database' && block.databaseData) {
      for (const row of block.databaseData.rows.slice(0, 8)) {
        const detail = [
          row.notes?.trim(),
          `Statut : ${row.status}`,
          `Priorité : ${row.priority}`,
          row.category ? `Catégorie : ${row.category}` : '',
        ]
          .filter(Boolean)
          .join(' · ');
        if (row.title && detail) {
          pushCard(`Fiche « ${row.title} » : quel est son état / contenu ?`, detail, 'Base');
        }
      }
    }
  }

  flushHeading();
  return cards;
}

/**
 * Parse une sortie JSON produite par l'IA locale en cartes mémoire.
 */
export function parseAiFlashcardsJson(raw: string, pageId: string): Flashcard[] {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('[');
  const objStart = candidate.indexOf('{');

  let jsonSlice = candidate;
  if (start !== -1 && (objStart === -1 || start < objStart)) {
    const end = candidate.lastIndexOf(']');
    if (end > start) jsonSlice = candidate.slice(start, end + 1);
  } else if (objStart !== -1) {
    const end = candidate.lastIndexOf('}');
    if (end > objStart) jsonSlice = candidate.slice(objStart, end + 1);
  }

  const parsed: unknown = JSON.parse(jsonSlice);
  const items = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { cards?: unknown }).cards)
    ? (parsed as { cards: unknown[] }).cards
    : [];

  const nowIso = new Date().toISOString();
  const result: Flashcard[] = [];

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const q = typeof rec.question === 'string' ? rec.question.trim() : '';
    const a = typeof rec.answer === 'string' ? rec.answer.trim() : '';
    if (!q || !a) continue;
    result.push({
      id: createId('fc'),
      pageId,
      question: q,
      answer: a,
      sourceLabel: 'IA locale',
      intervalDays: 0,
      repetitions: 0,
      easeFactor: 2.5,
      nextReviewAt: nowIso,
    });
  }

  return result;
}

/**
 * Génère un quiz QCM déterministe à partir des cartes mémoire disponibles.
 */
export function generateQuizFromCards(cards: Flashcard[]): QuizQuestion[] {
  if (cards.length === 0) return [];

  const allAnswers = Array.from(new Set(cards.map((c) => c.answer)));
  return cards.map((card, idx) => {
    const distractors = allAnswers.filter((ans) => ans !== card.answer);
    // Mélange déterministe basé sur l'index pour faciliter les tests
    const picked: string[] = [];
    for (let i = 0; i < distractors.length && picked.length < 3; i++) {
      picked.push(distractors[(idx + i) % distractors.length]);
    }
    const rawOptions = [card.answer, ...picked];
    const rotate = idx % rawOptions.length;
    const options = [...rawOptions.slice(rotate), ...rawOptions.slice(0, rotate)];
    return {
      id: createId('qz'),
      cardId: card.id,
      question: card.question,
      correctAnswer: card.answer,
      options,
    };
  });
}

export function loadSavedFlashcards(pageId: string): Flashcard[] {
  try {
    const raw = localStorage.getItem(FLASHCARDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Record<string, Flashcard[]>;
    return Array.isArray(parsed[pageId]) ? parsed[pageId] : [];
  } catch {
    return [];
  }
}

export function saveFlashcardsForPage(pageId: string, cards: Flashcard[]): void {
  try {
    const raw = localStorage.getItem(FLASHCARDS_STORAGE_KEY);
    const all: Record<string, Flashcard[]> = raw ? (JSON.parse(raw) as Record<string, Flashcard[]>) : {};
    all[pageId] = cards;
    localStorage.setItem(FLASHCARDS_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore quota errors
  }
}

export interface DueFlashcardsSummary {
  dueCount: number;
  totalCount: number;
  pageIdsWithDue: string[];
}

export function getDueFlashcardsSummary(
  activePageIds?: string[],
  now = new Date()
): DueFlashcardsSummary {
  try {
    const raw = localStorage.getItem(FLASHCARDS_STORAGE_KEY);
    if (!raw) return { dueCount: 0, totalCount: 0, pageIdsWithDue: [] };
    const parsed = JSON.parse(raw) as Record<string, Flashcard[]>;
    const allowed = activePageIds ? new Set(activePageIds) : null;
    const nowMs = now.getTime();
    let dueCount = 0;
    let totalCount = 0;
    const pageIdsWithDue: string[] = [];

    for (const [pageId, cards] of Object.entries(parsed)) {
      if (allowed && !allowed.has(pageId)) continue;
      if (!Array.isArray(cards)) continue;
      let pageHasDue = false;
      for (const c of cards) {
        totalCount++;
        const dueMs = new Date(c.nextReviewAt).getTime();
        if (!Number.isFinite(dueMs) || dueMs <= nowMs) {
          dueCount++;
          pageHasDue = true;
        }
      }
      if (pageHasDue) pageIdsWithDue.push(pageId);
    }

    return { dueCount, totalCount, pageIdsWithDue };
  } catch {
    return { dueCount: 0, totalCount: 0, pageIdsWithDue: [] };
  }
}
