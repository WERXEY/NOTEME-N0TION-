import type { Block } from '../../types';
import { stripHtml } from '../../utils/workspaceLogic';

export interface TocHeading {
  id: string;
  level: 1 | 2 | 3;
  text: string;
  index: number;
}

export function extractTocHeadings(blocks: Block[]): TocHeading[] {
  const out: TocHeading[] = [];
  blocks.forEach((b, index) => {
    if (b.type === 'h1' || b.type === 'h2' || b.type === 'h3') {
      const level: 1 | 2 | 3 = b.type === 'h1' ? 1 : b.type === 'h2' ? 2 : 3;
      const text = stripHtml(b.content).trim() || `Titre ${level}`;
      out.push({ id: b.id, level, text, index });
    }
  });
  return out;
}

function headingRank(type: Block['type']): number {
  if (type === 'h1') return 1;
  if (type === 'h2') return 2;
  if (type === 'h3') return 3;
  return 99;
}

/**
 * Calcule l'ensemble des IDs de blocs masqués lorsqu'un ou plusieurs titres H1/H2/H3 sont repliés.
 * Ne modifie jamais les données de la page : pur calcul d'affichage.
 */
export function computeHiddenBlockIds(blocks: Block[], foldedHeadingIds: string[] = []): Set<string> {
  const hidden = new Set<string>();
  if (foldedHeadingIds.length === 0) return hidden;
  const foldedSet = new Set(foldedHeadingIds);
  let activeFoldRank: number | null = null;

  for (const b of blocks) {
    const rank = headingRank(b.type);
    if (activeFoldRank !== null) {
      if (rank <= activeFoldRank) {
        activeFoldRank = null;
      } else {
        hidden.add(b.id);
        continue;
      }
    }
    if (rank <= 3 && foldedSet.has(b.id)) {
      activeFoldRank = rank;
    }
  }
  return hidden;
}
