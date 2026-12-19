import type { Block } from '../../types';
import { createId } from '../../utils/workspaceLogic';

export interface MeetingMinutesResult {
  title: string;
  summary: string[];
  decisions: string[];
  actions: string[];
  openQuestions: string[];
}

/**
 * Extraction locale heuristique (fonctionne sans serveur IA) d'un compte rendu
 * à partir d'une transcription brute ou de notes de réunion.
 */
export function extractMeetingMinutesLocally(
  rawText: string,
  fallbackTitle = 'Compte rendu de réunion'
): MeetingMinutesResult {
  const sentences = rawText
    .replace(/\r\n/g, '\n')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^[-*•\d.)]+\s*/, '').trim())
    .filter((s) => s.length >= 6);

  const decisions: string[] = [];
  const actions: string[] = [];
  const openQuestions: string[] = [];
  const summary: string[] = [];

  for (const s of sentences) {
    const low = s.toLowerCase();
    if (/\?$/.test(s) || /(question|à vérifier|à clarifier|reste à savoir|savoir si)/i.test(low)) {
      openQuestions.push(s);
    } else if (
      /(décidé|décision|validé|convenu|acté|retenu|on part sur|approuvé)/i.test(low)
    ) {
      decisions.push(s);
    } else if (
      /(il faut|doit|devra|action|tâche|todo|préparer|envoyer|finaliser|planifier|livrer|tester|mettre à jour|contacter)/i.test(
        low
      )
    ) {
      actions.push(s);
    } else if (summary.length < 4) {
      summary.push(s);
    }
  }

  if (summary.length === 0 && sentences.length > 0) {
    summary.push(sentences[0]);
  }

  return {
    title: fallbackTitle,
    summary,
    decisions,
    actions,
    openQuestions,
  };
}

export function meetingMinutesToBlocks(
  minutes: MeetingMinutesResult,
  meta?: { date?: string; participants?: string }
): Block[] {
  const blocks: Block[] = [
    {
      id: createId('blk'),
      type: 'callout',
      calloutIcon: '📋',
      calloutTone: 'blue',
      content: `Date : ${meta?.date || new Date().toLocaleDateString('fr-FR')}${
        meta?.participants?.trim() ? ` · Participants : ${meta.participants.trim()}` : ''
      }`,
    },
    { id: createId('blk'), type: 'h2', content: 'Résumé' },
  ];

  if (minutes.summary.length > 0) {
    for (const s of minutes.summary) {
      blocks.push({ id: createId('blk'), type: 'paragraph', content: s });
    }
  } else {
    blocks.push({ id: createId('blk'), type: 'paragraph', content: '—' });
  }

  blocks.push({ id: createId('blk'), type: 'h2', content: 'Décisions prises' });
  if (minutes.decisions.length > 0) {
    for (const d of minutes.decisions) {
      blocks.push({ id: createId('blk'), type: 'bullet', content: d });
    }
  } else {
    blocks.push({ id: createId('blk'), type: 'bullet', content: 'Aucune décision explicite détectée.' });
  }

  blocks.push({ id: createId('blk'), type: 'h2', content: 'Actions & tâches' });
  if (minutes.actions.length > 0) {
    for (const a of minutes.actions) {
      blocks.push({ id: createId('blk'), type: 'todo', checked: false, content: a });
    }
  } else {
    blocks.push({ id: createId('blk'), type: 'todo', checked: false, content: 'Ajouter les prochaines actions…' });
  }

  if (minutes.openQuestions.length > 0) {
    blocks.push({ id: createId('blk'), type: 'h2', content: 'Questions ouvertes' });
    for (const q of minutes.openQuestions) {
      blocks.push({ id: createId('blk'), type: 'bullet', content: q });
    }
  }

  return blocks;
}
